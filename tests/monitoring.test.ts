// 9.2: error reports — nothing without a DSN, nothing personal inside, failures of the start are not lost.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beforeSend, crumbOf, IGNORE_ERRORS, isConnectionError, isMemoryError, scrubText, sentryDsn, sentryEnvironment, sentryRelease } from '../src/monitoring/rules';

const DSN = 'https://abc123@o1.ingest.de.sentry.io/42';

describe('setup', () => {
  it('starts only with a real DSN, on the dev server only when asked', () => {
    expect(sentryDsn({ VITE_SENTRY_DSN: DSN })).toBe(DSN);
    for (const bad of ['', '  ', 'none', 'http://a@b/1', 'https://o1.ingest.sentry.io/42']) expect(sentryDsn({ VITE_SENTRY_DSN: bad }), bad).toBe('');
    expect(sentryDsn({})).toBe('');
    expect(sentryDsn({ VITE_SENTRY_DSN: DSN, DEV: true })).toBe('');
    expect(sentryDsn({ VITE_SENTRY_DSN: DSN, DEV: true, VITE_SENTRY_DEV: '1' })).toBe(DSN);
  });
  it('release and environment', () => {
    expect(sentryRelease('0.1.0')).toBe('shine-shop@0.1.0');
    expect(sentryEnvironment({ DEV: true, VITE_SENTRY_ENV: 'production' })).toBe('development');
    for (const e of ['web', 'testflight', 'closed-test', 'production']) expect(sentryEnvironment({ VITE_SENTRY_ENV: e })).toBe(e);
    expect(sentryEnvironment({ VITE_SENTRY_ENV: 'prod' })).toBe('web');
    expect(sentryEnvironment({})).toBe('web');
  });
});

describe('what leaves the device', () => {
  it('texts lose e-mails, tokens and queries', () => {
    expect(scrubText('to a.b+c@mail.co.uk: no')).toBe('to [email]: no');
    expect(scrubText('Authorization: Bearer abc.def-1')).toBe('Authorization: Bearer [token]');
    expect(scrubText('eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.sig-1 x')).toBe('[token] x');
    expect(scrubText('GET https://x.supabase.co/rest/v1/saves?user_id=eq.1 failed')).toBe('GET https://x.supabase.co/rest/v1/saves failed');
    expect(scrubText('at start (https://site/assets/index-B1.js:12:34)')).toBe('at start (https://site/assets/index-B1.js:12:34)');
  });

  it('of the player — the id, of the page — the address and the browser; the rest is cut', () => {
    const event = {
      message: 'm', server_name: 'mac', user: { id: 'p1', email: 'a@b.co', ip_address: '1.2.3.4', username: 'n' },
      request: { url: 'https://site/?code=123#x', headers: { 'User-Agent': 'UA', Cookie: 'c', Referer: 'https://r' }, cookies: { a: '1' }, query_string: 'code=123' },
      exception: { values: [{ type: 'Error', value: 'mail a@b.co', stacktrace: { frames: [{ filename: 'https://site/a.js?v=1' }] } }] },
      tags: { tool: 'laser' },
    };
    const out = beforeSend(event, { tool: 'brush', item: 'watch' }) as Record<string, unknown>;
    expect(out.user).toEqual({ id: 'p1' });
    expect(out.request).toEqual({ url: 'https://site/', headers: { 'User-Agent': 'UA' } });
    expect(out.server_name).toBeUndefined();
    expect(out.tags).toEqual({ tool: 'laser', item: 'watch' }); // the report's own tag wins
    expect(JSON.stringify(out)).not.toMatch(/a@b\.co|1\.2\.3\.4|code=123|v=1|Cookie/);
    expect(event.user.email).toBe('a@b.co'); // the original is not touched
    expect(beforeSend({ message: 'x' })).toEqual({ message: 'x', tags: {} });
  });

  it('memory failures of every browser are marked; lost connections are not our bugs', () => {
    for (const e of [new RangeError('Array buffer allocation failed'), new RangeError('Invalid typed array length: 99'), new Error('Out of memory'), 'WebAssembly.Memory(): could not allocate, out of memory']) expect(isMemoryError(e), String(e)).toBe(true);
    expect(isMemoryError(new Error('Unexpected token'))).toBe(false);
    expect((beforeSend({ exception: { values: [{ type: 'RangeError', value: 'Array buffer allocation failed' }] } }) as { tags?: object }).tags).toEqual({ memory: 'out' });
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(isConnectionError(new TypeError(m)), m).toBe(true);
      expect(IGNORE_ERRORS.some((r) => r.test(m)), m).toBe(true);
    }
    expect(isConnectionError(new Error('fetch for "models/lamp.glb" responded with 404: Not Found'))).toBe(false);
  });

  it('a breadcrumb is an entry of the event log', () => {
    expect(crumbOf({ t: 1, type: 'sell', data: { item: 'watch', coins: 5 } })).toEqual({ category: 'game', message: 'sell', data: { item: 'watch', coins: 5 } });
  });
});

describe('monitoring', () => {
  const handlers = new Map<string, (e: unknown) => void>();
  beforeEach(() => {
    vi.resetModules(); // the module keeps the state of one visit
    handlers.clear();
    vi.stubGlobal('addEventListener', (t: string, f: (e: unknown) => void) => handlers.set(t, f));
    vi.stubGlobal('removeEventListener', (t: string) => handlers.delete(t));
  });
  afterEach(() => vi.unstubAllGlobals());

  const fake = () => {
    const calls: unknown[][] = [];
    const put = (name: string) => (...a: unknown[]) => void calls.push([name, ...a]);
    return { calls, sdk: { start: put('start'), user: put('user'), crumb: put('crumb'), error: put('error'), problem: put('problem'), device: put('device') } as never };
  };

  it('no DSN — the SDK is not loaded and calls do nothing', async () => {
    const m = await import('../src/monitoring');
    const load = vi.fn();
    await m.startMonitoring('', load);
    m.reportGl('shader');
    m.reportError(new Error('x'));
    expect([load.mock.calls.length, handlers.size]).toEqual([0, 0]);
  });

  it('errors before the SDK has come are kept; then its own handlers take over', async () => {
    const m = await import('../src/monitoring');
    const { calls, sdk } = fake();
    let ready!: (s: never) => void;
    const started = m.startMonitoring(DSN, () => new Promise((r) => (ready = r)));
    const e = new Error('at the start'), r = new Error('promise');
    handlers.get('error')!({ error: e, message: 'm' });
    handlers.get('unhandledrejection')!({ reason: r });
    m.describePlayer('p1', () => ({ item: 'watch' }));
    expect(calls).toEqual([]);
    ready(sdk);
    await started;
    expect(calls.map((c) => c[0])).toEqual(['start', 'error', 'error', 'user']);
    expect([calls[1][1], calls[2][1], calls[3][1]]).toEqual([e, r, 'p1']);
    expect((calls[0][2] as () => object)()).toEqual({ item: 'watch' });
    expect(handlers.size).toBe(0);
  });

  it('one report per failure and visit; no network — a visit without reports', async () => {
    let m = await import('../src/monitoring');
    const { calls, sdk } = fake();
    await m.startMonitoring(DSN, async () => sdk);
    for (let i = 0; i < 3; i++) {
      m.reportGl('context_lost', {}, { hidden: 'true' });
      m.reportGl('shader', { program: 'a' });
      m.reportModel('lamp', new RangeError('Array buffer allocation failed'), true);
    }
    m.reportGl('shader', { program: 'b' });
    expect(calls.slice(1).map((c) => c[0])).toEqual(['problem', 'problem', 'error', 'problem']);
    expect(calls[1]).toEqual(['problem', 'webgl', 'WebGL: the context is lost', { hidden: 'true', gl: 'context_lost' }, {}]);
    expect(calls[3][2]).toEqual({ model: 'lamp', problem: 'model', memory: 'out' });

    vi.resetModules();
    m = await import('../src/monitoring');
    await m.startMonitoring(DSN, () => Promise.reject(new Error('offline')));
    m.reportGl('shader');
    expect(handlers.size).toBe(0);
  });
});
