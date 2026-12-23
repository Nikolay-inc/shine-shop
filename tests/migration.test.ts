// Save v1 → v2 on real saves captured from the v1 build (tests/fixtures/save-v1-*.json):
// a new player, after 10 items, and with helpers bought (sound switched off).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, SaveService, TIP_HAND, defaultProfile, type KV } from '../src/core';

class MemKV implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const FIXTURES = ['new', '10-items', 'helpers'] as const;
const raw = (name: string) => readFileSync(new URL(`./fixtures/save-v1-${name}.json`, import.meta.url), 'utf8');

function load(name: string) {
  const v1 = JSON.parse(raw(name));
  const kv = new MemKV();
  kv.setItem(SAVE_KEY, raw(name));
  const svc = new SaveService(kv, () => v1.lastSeen + 60_000);
  return { v1, kv, svc, ...svc.load() };
}

describe('save v1 → v2 migration (real v1 saves)', () => {
  it('SAVE_VERSION is 2 and fixtures really are v1', () => {
    expect(SAVE_VERSION).toBe(2);
    for (const f of FIXTURES) expect(JSON.parse(raw(f)).version).toBe(1);
  });

  for (const f of FIXTURES) {
    it(`${f}: no progress is lost`, () => {
      const { v1, data, isNew } = load(f);
      const s1 = v1.state;
      expect(isNew).toBe(false);
      expect(data.version).toBe(2);
      expect(data.playerId).toBe(v1.playerId);
      expect(data.createdAt).toBe(v1.createdAt);
      expect(data.lastSeen).toBe(v1.lastSeen);
      expect(data.events).toEqual(v1.events);
      const s = data.state;
      expect(s.economy).toEqual({ coins: s1.coins, shine: 0 });
      for (const k of ['restored', 'toolsOwned', 'tool', 'skinsOwned', 'skin', 'album', 'bag', 'rng', 'current', 'recent', 'session', 'pendingOffline'])
        expect(s[k as keyof typeof s], k).toEqual(s1[k]);
      // helpers added in 5.2 start at level 0; the bought ones keep their level and cycle
      for (const k of ['helpers', 'helperProgress'] as const) expect(s[k], k).toEqual({ bath: 0, blaster: 0, ...(s1[k] as object) });
      expect(s.toolLevels).toEqual({});
      // stats: every v1 counter kept; counters added later start at 0
      expect(s.stats).toEqual({ ...(s1.stats as object), polished: 0, coinsFromCollections: 0, coinsFromDisplay: 0, shineEarned: 0, shineFromItems: 0, shineFromCollections: 0, shineFromDisplay: 0, shineSpent: 0, ordersDone: 0, coinsFromOrders: 0, shineFromOrders: 0, shineFromReputation: 0, decorBought: 0, coinsFromDaily: 0, shineFromDaily: 0, dayItems: 0, weeklyDone: 0, shineFromWeekly: 0 });
      expect(s.collections).toEqual([]);
      // moved to the profile, not left behind in the state
      expect('coins' in s).toBe(false);
      expect('muted' in s).toBe(false);
      expect('tutorialDone' in s).toBe(false);
    });

    it(`${f}: sound and the hand hint move to the profile`, () => {
      const { v1, data } = load(f);
      expect(data.profile).toEqual({
        ...defaultProfile(),
        muted: v1.state.muted,
        tipsSeen: v1.state.tutorialDone ? [TIP_HAND] : [],
      });
    });

    it(`${f}: migrated save round-trips as v2 unchanged`, () => {
      const { kv, svc, data } = load(f);
      svc.save(data);
      const stored = JSON.parse(kv.getItem(SAVE_KEY)!);
      expect(stored.version).toBe(2);
      expect(new SaveService(kv, () => data.lastSeen).load().data).toEqual(data);
    });
  }

  it('fixtures cover what they claim', () => {
    expect(load('new').data.state.restored).toBe(0);
    expect(load('10-items').data.state.restored).toBeGreaterThanOrEqual(10);
    const h = load('helpers').data;
    expect(Object.values(h.state.helpers).some((n) => n > 0)).toBe(true);
    expect(h.profile.muted).toBe(true);
    expect(h.profile.tipsSeen).toEqual([TIP_HAND]);
  });
});

describe('profile', () => {
  it('bad values are clamped or replaced by defaults', () => {
    const kv = new MemKV();
    const svc = new SaveService(kv);
    const { data } = svc.load();
    kv.setItem(SAVE_KEY, JSON.stringify({ ...data, profile: { name: 7, avatar: 1, lang: '', sound: 3, music: -1, muted: 'yes', tipsSeen: ['a', 'a', 5] } }));
    expect(svc.load().data.profile).toEqual({ ...defaultProfile(), sound: 1, music: 0, tipsSeen: ['a'] });
  });

  it('reset starts the progress over but keeps the profile', () => {
    const kv = new MemKV();
    const svc = new SaveService(kv);
    const { data } = svc.load();
    data.state.economy.coins = 500;
    data.state.restored = 9;
    data.profile = { ...defaultProfile(), name: 'Аня', avatar: 'fox', lang: 'uk', sound: 0.4, music: 0.2, muted: true, tipsSeen: [TIP_HAND], analytics: 'no' };
    svc.save(data);
    svc.reset(data.profile);
    const after = svc.load();
    expect(after.isNew).toBe(false);
    expect(after.data.state.economy.coins).toBe(0);
    expect(after.data.state.restored).toBe(0);
    expect(after.data.playerId).not.toBe(data.playerId);
    expect(after.data.profile).toEqual(data.profile);
    expect(svc.savedLang()).toBe('uk');
  });

  it('savedLang is null without a save or a chosen language', () => {
    const kv = new MemKV();
    expect(new SaveService(kv).savedLang()).toBeNull();
    kv.setItem(SAVE_KEY, '{broken');
    expect(new SaveService(kv).savedLang()).toBeNull();
  });
});
