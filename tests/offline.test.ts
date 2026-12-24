// 5.3: offline cap 2 → 8 h through workshop furniture, items found while away, ×2 collect, time-only income.
import { describe, expect, it } from 'vitest';
import {
  HELPERS, OFFLINE_AD_MUL, OFFLINE_CAP_MAX_SECONDS, OFFLINE_CAP_SECONDS, addPendingOffline, collectPendingOffline,
  creditReturn, OFFLINE_WINDOW_SECONDS, createState, helperCycle, offlineCap, offlineCapSeconds, offlineEarnings, offlineItems, tickHelpers, totalHelperRate,
} from '../src/core';
import { SaveService } from '../src/core/save';

const H = 3600;

describe('offline cap (5.3)', () => {
  it('2 h with no furniture, +1 h per tier, never above 8 h', () => {
    expect(OFFLINE_CAP_SECONDS).toBe(2 * H);
    expect(OFFLINE_CAP_MAX_SECONDS).toBe(8 * H);
    expect(offlineCapSeconds(0)).toBe(2 * H);
    expect(offlineCapSeconds(1)).toBe(3 * H);
    expect(offlineCapSeconds(6)).toBe(8 * H);
    expect(offlineCapSeconds(40)).toBe(8 * H);
    expect(offlineCapSeconds(-3)).toBe(2 * H);
    expect(offlineCapSeconds(NaN)).toBe(2 * H);
  });
  it('the state field drives the cap of the pending reward', () => {
    const s = createState(1);
    s.helpers.bench = 3;
    expect(offlineCap(s)).toBe(2 * H);
    addPendingOffline(s, 10 * H);
    expect(s.pendingOffline).toMatchObject({ seconds: 2 * H, cap: 2 * H, coins: offlineEarnings(s.helpers, 2 * H) });
    const t = createState(1);
    t.helpers.bench = 3;
    t.workshopFurniture = 6;
    addPendingOffline(t, 10 * H);
    expect(t.pendingOffline).toMatchObject({ seconds: 8 * H, cap: 8 * H, coins: offlineEarnings(t.helpers, 8 * H, 8 * H) });
    expect(t.pendingOffline!.coins).toBeGreaterThan(s.pendingOffline!.coins * 3.9);
  });
  it('old saves get workshopFurniture = 0; a broken value is reset', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { economy: { coins: 1, shine: 0 } } }));
    expect(new SaveService(store).load().data.state.workshopFurniture).toBe(0);
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { workshopFurniture: 'x' } }));
    expect(new SaveService(store).load().data.state.workshopFurniture).toBe(0);
  });
});

describe('items found while away (5.3)', () => {
  it('one item per finished work cycle of each helper, over the capped time', () => {
    const lv = { bench: 2, bath: 1 };
    const want = Math.floor(H / helperCycle(HELPERS[0], 2)) + Math.floor(H / helperCycle(HELPERS[1], 1));
    expect(offlineItems(lv, H)).toBe(want);
    expect(offlineItems(lv, 10 * H)).toBe(offlineItems(lv, 2 * H));
    expect(offlineItems({}, H)).toBe(0);
  });
  it('the same count of payouts the helpers make while the game runs', () => {
    const s = createState(1);
    s.helpers.bench = 4;
    s.helpers.polisher = 2;
    let payouts = 0;
    for (let t = 0; t < 1800; t += 0.5) payouts += tickHelpers(s, 0.5).length;
    expect(Math.abs(payouts - offlineItems(s.helpers, 1800))).toBeLessThanOrEqual(2);
  });
  it('several gaps before «Забрать» add up', () => {
    const s = createState(1);
    s.helpers.bench = 1;
    addPendingOffline(s, 600);
    addPendingOffline(s, 600);
    expect(s.pendingOffline!.items).toBe(2 * offlineItems(s.helpers, 600));
  });
});

describe('collect (5.3)', () => {
  it('«Забрать» credits once; ×2 for the video doubles it', () => {
    const s = createState(1);
    s.helpers.bench = 3;
    addPendingOffline(s, H);
    const p = s.pendingOffline!.coins;
    expect(collectPendingOffline(s, OFFLINE_AD_MUL)).toBe(p * 2);
    expect(s.economy.coins).toBe(p * 2);
    expect(s.stats.coinsOffline).toBe(p * 2);
    expect(collectPendingOffline(s, 2)).toBe(0);
  });
});

describe('offline income counts time, not frames (1.2)', () => {
  it('the same coins at 60 fps, at 5 fps and in one step', () => {
    const run = (dt: number) => {
      const s = createState(1);
      s.helpers.bench = 5;
      s.helpers.bath = 3;
      for (let t = 0; t < 600 - 1e-9; t += dt) tickHelpers(s, dt);
      return s.economy.coins;
    };
    const a = run(1 / 60), b = run(1 / 5), c = run(600);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    // one long step pays every finished cycle too
    expect(Math.abs(a - c)).toBeLessThanOrEqual(1);
    // and offline pays rate × time for the same 600 s (cycles in progress count there)
    const rate = totalHelperRate({ bench: 5, bath: 3 });
    expect(Math.abs(offlineEarnings({ bench: 5, bath: 3 }, 600) - rate * 600)).toBeLessThan(1);
    expect(offlineEarnings({ bench: 5, bath: 3 }, 600)).toBeGreaterThanOrEqual(a);
  });
});

describe('the game is opened again', () => {
  it('a break under a minute is paid without the return window, a longer one waits in it', () => {
    const s = createState(1);
    s.helpers.bench = 12;
    creditReturn(s, 20);
    expect(s.pendingOffline).toBeNull();
    const paid = s.economy.coins;
    expect(paid).toBeGreaterThan(0);
    creditReturn(s, OFFLINE_WINDOW_SECONDS);
    expect(s.pendingOffline!.coins).toBeGreaterThan(0);
    expect(s.economy.coins).toBe(paid);
    // a reward that waits already is not lost by a quick reload
    const p = s.pendingOffline!.coins;
    creditReturn(s, 5);
    expect(s.pendingOffline!.coins).toBe(p);
  });
});
