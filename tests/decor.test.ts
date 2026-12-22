import { describe, expect, it } from 'vitest';
import {
  createState, DECOR_KINDS, DECOR_SLOTS, DECOR_VARIANTS, HALL_DECOR, HALLS, decorPlaced, decorPrice, decorVariants,
  furnitureCost, furnitureCostFor, normalizeDecor, placeDecor, upgradeFurniture,
} from '../src/core';
import { SaveService } from '../src/core/save';

const rich = () => {
  const s = createState(1);
  s.restored = 100;
  s.economy.coins = 1e9;
  s.economy.shine = 1e6;
  return s;
};

describe('decor data (6.4)', () => {
  it('12 slots in every hall, every kind present, 3–4 variants per kind', () => {
    expect(HALL_DECOR).toHaveLength(DECOR_SLOTS);
    for (const k of DECOR_KINDS) {
      expect(HALL_DECOR).toContain(k);
      expect(DECOR_VARIANTS[k].length).toBeGreaterThanOrEqual(3);
    }
  });
  it('part of the variants for shine, part for coins; later halls cost more', () => {
    const cur = [0, 1, 2, 3].map((v) => decorPrice('workshop', v).currency);
    expect(cur).toContain('shine');
    expect(cur).toContain('coins');
    for (let v = 0; v < 4; v++) {
      expect(decorPrice('workshop', v).amount).toBeGreaterThan(0);
      expect(decorPrice('attic', v).amount).toBeGreaterThan(decorPrice('workshop', v).amount);
    }
  });
});

describe('placeDecor (6.4)', () => {
  it('buys a variant once; switching between bought ones is free', () => {
    const s = rich();
    const [a, b] = decorVariants(0);
    const c0 = s.economy.coins, sh0 = s.economy.shine;
    expect(placeDecor(s, 'workshop', 0, a)).toEqual({ ok: true, bought: decorPrice('workshop', 0) });
    expect(s.economy.coins).toBe(c0 - decorPrice('workshop', 0).amount);
    expect(placeDecor(s, 'workshop', 0, b)).toEqual({ ok: true, bought: decorPrice('workshop', 1) });
    expect(s.economy.shine).toBe(sh0 - decorPrice('workshop', 1).amount);
    const c1 = s.economy.coins, sh1 = s.economy.shine;
    expect(placeDecor(s, 'workshop', 0, a)).toEqual({ ok: true, bought: null });
    expect(placeDecor(s, 'workshop', 0, b)).toEqual({ ok: true, bought: null });
    expect([s.economy.coins, s.economy.shine]).toEqual([c1, sh1]);
    expect(decorPlaced(s, 'workshop', 0)).toBe(b);
    expect(s.stats.decorBought).toBe(2);
    // bought for slot 0 only: slot 1 pays again
    expect(placeDecor(s, 'workshop', 1, a).ok && placeDecor(s, 'workshop', 1, a)).toEqual({ ok: true, bought: null });
    expect(s.stats.decorBought).toBe(3);
    // clearing is free
    expect(placeDecor(s, 'workshop', 0, null)).toEqual({ ok: true, bought: null });
    expect(decorPlaced(s, 'workshop', 0)).toBeNull();
  });
  it('not enough, a closed hall, a wrong variant → nothing changes', () => {
    const s = createState(1);
    const before = JSON.stringify(s.decor);
    expect(placeDecor(s, 'workshop', 0, decorVariants(0)[0])).toMatchObject({ ok: false, reason: 'coins' });
    expect(placeDecor(s, 'workshop', 0, decorVariants(0)[1])).toMatchObject({ ok: false, reason: 'shine' });
    expect(placeDecor(s, 'sales', 0, decorVariants(0)[0])).toMatchObject({ ok: false, reason: 'locked' });
    expect(placeDecor(s, 'workshop', 0, 'palm-nope')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(placeDecor(s, 'workshop', 0, decorVariants(4)[0])).toMatchObject({ ok: false, reason: 'unknown' });
    expect(placeDecor(s, 'workshop', DECOR_SLOTS, null)).toMatchObject({ ok: false, reason: 'unknown' });
    expect(JSON.stringify(s.decor)).toBe(before);
  });
  it('save: decor survives, junk is dropped, placed needs owned', () => {
    const d = normalizeDecor({
      owned: ['workshop:0:palm', 'workshop:0:palm', 'nohall:0:palm', 'workshop:99:palm', 'workshop:4:palm', 7],
      placed: { 'workshop:0': 'palm', 'workshop:1': 'ficus', 'sales:3': 'x' },
    });
    expect(d).toEqual({ owned: ['workshop:0:palm'], placed: { 'workshop:0': 'palm' }, exclusive: [] });
    expect(normalizeDecor(null)).toEqual({ owned: [], placed: {}, exclusive: [] });
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    const st = createState(2);
    st.restored = 100;
    st.economy.coins = 1e6;
    placeDecor(st, 'attic', 11, decorVariants(11)[0]);
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: st }));
    const back = new SaveService(store).load().data.state;
    expect(back.decor).toEqual(st.decor);
    expect(Object.keys(back.decor.placed)).toEqual(['attic:11']);
    expect(HALLS.length).toBe(3);
  });
});

describe('the first furniture restore is free (6.4)', () => {
  it('tier 0 → 1 of any piece costs nothing once; then prices are normal', () => {
    const s = createState(1);
    expect(furnitureCostFor(s, 'bench', 1)).toEqual({ shine: 0, coins: 0 });
    expect(upgradeFurniture(s, 'sink')).toMatchObject({ ok: true, tier: 1 });
    expect(s.freeRestore).toBe(false);
    expect(s.economy.shine).toBe(0);
    expect(furnitureCostFor(s, 'bench', 1)).toEqual(furnitureCost('bench', 1));
    expect(upgradeFurniture(s, 'bench')).toMatchObject({ ok: false, reason: 'shine' });
  });
  it('old saves: someone who already restored furniture does not get it again', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { furniture: { bench: 1 } } }));
    expect(new SaveService(store).load().data.state.freeRestore).toBe(false);
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { restored: 5 } }));
    expect(new SaveService(store).load().data.state.freeRestore).toBe(true);
  });
});
