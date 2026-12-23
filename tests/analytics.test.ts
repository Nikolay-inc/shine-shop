// 9.1: log entries as Firebase events, player properties, where consent is needed, and nothing sent without it.
import { afterEach, describe, expect, it } from 'vitest';
import { applyRemote, createState, GOLDEN_EVERY, type EventType, type GameEvent } from '../src/core';
import { Telemetry, type Backend } from '../src/analytics';
import { firebaseConfig } from '../src/analytics/config';
import { analyticsAllowed, consentDue, consentRegion, firebaseEvent, playerProperties } from '../src/analytics/events';

afterEach(() => void applyRemote({}));
const ev = (type: EventType, data?: GameEvent['data']): GameEvent => ({ t: 1, type, ...(data && { data }) });

/** Every type of the log with the data the game gives it (names only matter). */
const TYPES: EventType[] = [
  'item_start', 'item_done', 'sell', 'buy_tool', 'buy_skin', 'buy_helper', 'offline_collect', 'session_start', 'session_end', 'polish_done', 'collection_done', 'earn_shine',
  'spend_shine', 'upgrade_tool', 'furniture_up', 'display_put', 'display_sell', 'order_take', 'order_done', 'decor_place', 'daily_claim', 'day_item', 'weekly_done',
];
/** Names Firebase keeps for itself (Analytics → «Reserved event names»). */
const RESERVED = ['ad_activeview', 'ad_click', 'ad_exposure', 'ad_impression', 'ad_query', 'app_exception', 'app_remove', 'app_update', 'error', 'first_open', 'first_visit', 'in_app_purchase', 'os_update', 'session_start', 'user_engagement'];

describe('events', () => {
  it('keep their names and data; reserved names and meanings are avoided', () => {
    expect(firebaseEvent(ev('sell', { item: 'watch', coins: 12, rarity: 'rare', golden: true }))).toEqual({ name: 'sell', params: { item: 'watch', coins: 12, rarity: 'rare', golden: 1 } });
    expect(firebaseEvent(ev('session_start', { first: false }))).toEqual({ name: 'game_session_start', params: { first: 0 } });
    expect(firebaseEvent(ev('offline_collect', { items: 7, coins: 1.23456, skin: '' })).params).toEqual({ items_count: 7, coins: 1.235 });
    expect(firebaseEvent(ev('earn_shine', { amount: 3, source: 'orders' })).params).toEqual({ amount: 3, earned_from: 'orders' });
    for (const t of TYPES) {
      const { name } = firebaseEvent(ev(t));
      expect(RESERVED, name).not.toContain(name);
      expect(name).toMatch(/^(?!firebase_|google_|ga_)[a-z][a-z0-9_]{0,39}$/);
    }
  });

  it('long texts are cut, broken numbers and extra parameters dropped', () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`p${i}`, i]));
    expect(Object.keys(firebaseEvent(ev('sell', many)).params)).toHaveLength(25);
    expect(firebaseEvent(ev('sell', { a: 'x'.repeat(300), b: NaN, c: Infinity })).params).toEqual({ a: 'x'.repeat(100) });
  });

  it('player properties: progress and language, nothing personal', () => {
    const s = createState(1);
    Object.assign(s, { restored: 41, tool: 'washer' });
    s.helpers.bench = 3;
    expect(playerProperties(s, 'uk', '0.1.0 (7)')).toEqual({ items_restored: '41', tool: 'washer', helpers: '1', game_language: 'uk', game_version: '0.1.0 (7)' });
  });
});

describe('consent', () => {
  it('is asked in the EU / EEA, the UK and Switzerland', () => {
    for (const z of ['Europe/Berlin', 'Europe/Warsaw', 'Europe/London', 'Europe/Zurich', 'Europe/Oslo', 'Atlantic/Reykjavik', 'Atlantic/Canary', 'Indian/Reunion', 'Asia/Nicosia']) expect(consentRegion(z, ['en-US']), z).toBe(true);
    for (const z of ['Europe/Kyiv', 'Europe/Kiev', 'Europe/Istanbul', 'Europe/Belgrade', 'America/New_York', 'Asia/Tokyo', 'Asia/Almaty']) expect(consentRegion(z, ['de-DE']), z).toBe(false);
  });
  it('goes by the languages when the zone is hidden, and asks when there is nothing to go by', () => {
    expect(consentRegion('UTC', ['de-DE', 'en-US'])).toBe(true);
    expect(consentRegion(undefined, ['uk-UA'])).toBe(false);
    expect(consentRegion(undefined, ['zh-Hant-TW', 'en-US'])).toBe(false);
    expect(consentRegion(undefined, ['de'])).toBe(true);
  });
  it('the answer rules', () => {
    expect([analyticsAllowed('', true), analyticsAllowed('', false), analyticsAllowed('yes', true), analyticsAllowed('no', false)]).toEqual([false, true, true, false]);
    expect([consentDue('', true), consentDue('', false), consentDue('no', true), consentDue('yes', true)]).toEqual([true, false, false, false]);
  });
});

describe('Telemetry', () => {
  const later = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  function fake(remote: Backend['remote'] = async () => ({})) {
    const f = { loads: 0, log: [] as string[], props: {} as Record<string, string>, on: null as boolean | null };
    const load = async (): Promise<Backend> => {
      f.loads++;
      return { log: (n) => void f.log.push(n), properties: (p) => void Object.assign(f.props, p), enable: (on) => void (f.on = on), remote };
    };
    return { f, load };
  }

  it('no keys — nothing at all, whatever the answer', async () => {
    const t = new Telemetry(null, true, '');
    await t.begin(10);
    t.event(ev('sell'), {});
    t.choose('yes');
    expect([t.available, t.on, t.askConsent]).toEqual([false, false, false]);
  });

  it('waits for the answer: «yes» sends what was kept, «no» forgets it and loads nothing', async () => {
    for (const answer of ['yes', 'no'] as const) {
      const { f, load } = fake();
      const t = new Telemetry(load, true, '');
      await t.begin(10);
      t.event(ev('session_start'), { tool: 'sponge' });
      t.event(ev('item_start'), { tool: 'sponge' });
      await later();
      expect([f.loads, t.askConsent]).toEqual([0, true]);
      t.choose(answer);
      await later();
      t.event(ev('sell'), { tool: 'brush' });
      if (answer === 'yes') {
        expect(f.log).toEqual(['game_session_start', 'item_start', 'sell']);
        expect(f.props).toEqual({ tool: 'brush' });
        t.choose('no');
        t.event(ev('sell'), {});
        expect([f.on, f.log.length, t.askConsent]).toEqual([false, 3, false]);
      } else expect([f.loads, f.log.length]).toEqual([0, 0]);
    }
  });

  it('Remote Config sets the balance before the game, but the game does not wait for a slow network', async () => {
    await new Telemetry(fake(async () => ({ golden_every: '9' })).load, false, '').begin(500);
    expect(GOLDEN_EVERY).toBe(9);
    applyRemote({});
    await new Telemetry(fake(async () => (await later(60), { golden_every: '9' })).load, false, '').begin(5);
    await later(90);
    expect(GOLDEN_EVERY).toBe(20); // came during the game: for the next visit
    await new Telemetry(() => Promise.reject(new Error('offline')), false, '').begin(500);
    expect(GOLDEN_EVERY).toBe(20);
  });

  it('keys: all four are needed, the dev server sends nothing by itself', () => {
    const env = { VITE_FIREBASE_API_KEY: 'k', VITE_FIREBASE_PROJECT_ID: 'p', VITE_FIREBASE_APP_ID: 'a', VITE_FIREBASE_MEASUREMENT_ID: 'G-1' };
    expect(firebaseConfig(env)).toMatchObject({ apiKey: 'k', projectId: 'p', appId: 'a', measurementId: 'G-1' });
    expect(firebaseConfig({ ...env, VITE_FIREBASE_APP_ID: ' ' })).toBeNull();
    expect(firebaseConfig({ ...env, DEV: true })).toBeNull();
    expect(firebaseConfig({ ...env, DEV: true, VITE_FIREBASE_DEV: '1' })).not.toBeNull();
    expect(firebaseConfig({})).toBeNull();
  });
});
