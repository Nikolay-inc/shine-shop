import { describe, expect, it } from 'vitest';
import { EventLog, MAX_EVENTS, SAVE_KEY, SAVE_VERSION, SaveService, addPendingOffline, collectPendingOffline, uuid, type KV } from '../src/core';

class MemKV implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('SaveService', () => {
  it('creates a new save with UUID playerId on first launch', () => {
    const svc = new SaveService(new MemKV(), () => 1000);
    const { data, isNew } = svc.load();
    expect(isNew).toBe(true);
    expect(data.version).toBe(SAVE_VERSION);
    expect(data.playerId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('round-trips state and keeps playerId', () => {
    const kv = new MemKV();
    let now = 1000;
    const svc = new SaveService(kv, () => now);
    const { data } = svc.load();
    data.state.economy.coins = 123;
    svc.save(data);
    now = 61000;
    const again = svc.load();
    expect(again.isNew).toBe(false);
    expect(again.data.state.economy.coins).toBe(123);
    expect(again.data.playerId).toBe(data.playerId);
    expect(svc.secondsAway(again.data)).toBe(60);
  });
  it('stores exit time on save', () => {
    const kv = new MemKV();
    const svc = new SaveService(kv, () => 5555);
    const { data } = svc.load();
    svc.save(data);
    expect(JSON.parse(kv.getItem(SAVE_KEY)!).lastSeen).toBe(5555);
  });
  it('survives corrupted or future saves', () => {
    const kv = new MemKV();
    kv.setItem(SAVE_KEY, '{not json');
    expect(new SaveService(kv).load().isNew).toBe(true);
    kv.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION + 5, state: {} }));
    expect(new SaveService(kv).load().isNew).toBe(true);
  });
  it('fills fields missing in old saves', () => {
    const kv = new MemKV();
    kv.setItem(SAVE_KEY, JSON.stringify({ version: 1, playerId: 'p', lastSeen: 1, state: { coins: 5, helpers: { bench: 2 } } }));
    const { data } = new SaveService(kv).load();
    expect(data.state.economy.coins).toBe(5);
    expect(data.state.helpers).toEqual({ bench: 2, bath: 0, polisher: 0, blaster: 0 });
    expect(data.state.toolLevels).toEqual({});
    expect(data.state.toolsOwned).toEqual(['sponge']);
    expect(data.events).toEqual([]);
  });
  it('old saves get the time/session fields with defaults', () => {
    const kv = new MemKV();
    kv.setItem(SAVE_KEY, JSON.stringify({ version: 1, playerId: 'p', lastSeen: 1, state: { coins: 1, stats: { sessions: 4, playSeconds: 10 } } }));
    const { data } = new SaveService(kv).load();
    expect(data.state.session).toBeNull();
    expect(data.state.stats).toMatchObject({ sessions: 4, playSeconds: 10, activeItemSeconds: 0, timedItems: 0 });
  });
  it('an open session survives save/load (so it can be closed after a killed tab)', () => {
    const kv = new MemKV();
    const svc = new SaveService(kv, () => 5000);
    const { data } = svc.load();
    data.state.session = { startedAt: 1000, lastActive: 4000 };
    svc.save(data);
    expect(new SaveService(kv).load().data.state.session).toEqual({ startedAt: 1000, lastActive: 4000 });
  });
  it('a pending offline reward survives a reload and is collected once (Б14)', () => {
    const kv = new MemKV();
    let now = 1_000_000;
    const svc = new SaveService(kv, () => now);
    const { data } = svc.load();
    data.state.helpers.bench = 2;
    addPendingOffline(data.state, 3 * 3600);
    const pending = data.state.pendingOffline!.coins;
    svc.save(data); // the window is open, the player reloads the page
    now += 5000;
    const again = svc.load().data;
    expect(again.state.pendingOffline?.coins).toBe(pending);
    expect(again.state.economy.coins).toBe(0);
    // the 5 s since the save is a new (tiny) gap; it does not re-add the old 3 hours
    addPendingOffline(again.state, svc.secondsAway(again));
    expect(again.state.pendingOffline!.coins).toBeLessThan(pending + 20);
    expect(collectPendingOffline(again.state)).toBe(again.state.stats.coinsOffline);
    svc.save(again);
    expect(svc.load().data.state.pendingOffline).toBeNull();
  });
  it('drops items that no longer exist in the catalog', () => {
    const kv = new MemKV();
    kv.setItem(SAVE_KEY, JSON.stringify({ version: 1, playerId: 'p', lastSeen: 1, state: { coins: 1, album: { coin: { count: 2, best: 'common', golden: 0 }, watch: { count: 1, best: 'rare', golden: 0 } }, current: { itemId: 'coin', rarity: 'common', golden: false, n: 3, done: false }, lastItem: 'coin' } }));
    const { data } = new SaveService(kv).load();
    expect(Object.keys(data.state.album)).toEqual(['watch']);
    expect(data.state.current).toBeNull();
    expect(data.state.recent).toEqual([]);
  });
  it('works without storage', () => {
    const svc = new SaveService(null);
    const { data } = svc.load();
    expect(() => svc.save(data)).not.toThrow();
  });
  it('uuid is unique', () => {
    expect(new Set(Array.from({ length: 100 }, uuid)).size).toBe(100);
  });
});

describe('EventLog', () => {
  it('logs typed events with time and caps size', () => {
    let t = 0;
    const log = new EventLog([], () => ++t);
    log.log('item_start', { item: 'coin' });
    log.log('sell', { coins: 6 });
    expect(log.events[0]).toEqual({ t: 1, type: 'item_start', data: { item: 'coin' } });
    expect(log.count('sell')).toBe(1);
    for (let i = 0; i < MAX_EVENTS + 50; i++) log.log('item_done');
    expect(log.events).toHaveLength(MAX_EVENTS);
  });
});
