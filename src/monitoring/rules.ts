// Pure rules of the error reports (9.2, after src/monitoring/sentryConfig.ts of Glowtrail): the DSN, the environment,
// what is cut from a report, which failures are about memory. Tests — tests/monitoring.test.ts.
import type { GameEvent } from '../core';

type Env = Record<string, unknown>;
const text = (env: Env, k: string) => (typeof env[k] === 'string' ? (env[k] as string).trim() : '');

/** The project's public address; empty or not a DSN — nothing starts. The dev server reports only with VITE_SENTRY_DEV=1. */
export function sentryDsn(env: Env = import.meta.env, test = (globalThis as { __shineSentry?: string }).__shineSentry): string {
  const dsn = test ?? (env.DEV && env.VITE_SENTRY_DEV !== '1' ? '' : text(env, 'VITE_SENTRY_DSN'));
  return /^https:\/\/[^@/]+@[^/]+\/\d+$/.test(dsn) ? dsn : '';
}

export const SENTRY_ENVS = ['development', 'web', 'testflight', 'closed-test', 'production'] as const;
export type SentryEnv = (typeof SENTRY_ENVS)[number];

/** The app's builds say what they are with VITE_SENTRY_ENV; without it they are for testers. A site is `web`. */
export function sentryEnvironment(env: Env = import.meta.env, app: { platform?: string; debug?: boolean } = {}): SentryEnv {
  if (env.DEV || app.debug) return 'development';
  const v = text(env, 'VITE_SENTRY_ENV') as SentryEnv;
  if (SENTRY_ENVS.includes(v)) return v;
  return app.platform === 'ios' ? 'testflight' : app.platform ? 'closed-test' : 'web';
}

export const sentryRelease = (version: string) => `shine-shop@${version}`;

/** Not our bugs: browser noise and a lost connection. */
export const IGNORE_ERRORS = [/ResizeObserver loop/i, /Failed to fetch/i, /NetworkError when attempting/i, /Load failed/i, /network request failed/i, /Internet connection appears to be offline/i, /dynamically imported module/i];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
/** Supabase tokens: base64url parts, the first one is {"alg… */
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/g;
/** The query of any address: ids of rows, codes, keys. */
const QUERY = /(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g;

export const scrubText = (s: string) => s.replace(BEARER, 'Bearer [token]').replace(JWT, '[token]').replace(QUERY, '$1').replace(EMAIL, '[email]');

export function scrubDeep<T>(v: T, depth = 0): T {
  if (typeof v === 'string') return scrubText(v) as T;
  if (depth > 10 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, depth + 1)) as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x, depth + 1)])) as T;
}

/** The parts of a report this file looks at. */
interface Report {
  user?: { id?: string | number };
  request?: { url?: string; headers?: Record<string, string> };
  server_name?: string;
  tags?: Record<string, unknown>;
  exception?: { values?: { type?: string; value?: string }[] };
}

/** Out of memory, in the words of Chrome, Safari and Firefox. */
export function isMemoryError(e: unknown): boolean {
  const s = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return /out of memory|allocation (failed|size overflow)|array buffer allocation|invalid (typed )?array( buffer)? length|cannot allocate/i.test(s);
}

/** The player's connection dropped. Not «responded with 404»: a missing file is our mistake and is reported. */
export const isConnectionError = (e: unknown) => /failed to fetch|load failed|networkerror|network (error|request)|aborted/i.test(String((e as Error)?.message ?? e));

/**
 * Before a report leaves: of the player only the id, of the page only its address without the query and the browser's
 * name; e-mails, tokens and queries are cut from every text. `tags` — what was going on (item, tool, tab, language).
 */
export function beforeSend<T extends object>(event: T, tags: Record<string, string> = {}): T {
  const { user, request, server_name: _host, ...rest } = event as T & Report;
  const id = user?.id;
  const agent = request?.headers?.['User-Agent'];
  const memory = (event as Report).exception?.values?.some((x) => isMemoryError(`${x.type}: ${x.value}`));
  return {
    ...scrubDeep(rest),
    tags: { ...tags, ...(memory && { memory: 'out' }), ...(rest as Report).tags },
    ...(id !== undefined && id !== '' && { user: { id } }),
    ...(request && { request: { ...(request.url && { url: scrubText(request.url) }), ...(agent && { headers: { 'User-Agent': agent } }) } }),
  } as unknown as T;
}

export interface Crumb {
  category: string;
  message: string;
  data?: Record<string, string | number | boolean>;
}

/** An entry of the event log as a breadcrumb: what the player did before the failure. */
export const crumbOf = (e: GameEvent): Crumb => ({ category: 'game', message: e.type, ...(e.data && { data: e.data }) });
