// 6.1: the antique shop — halls, furniture tiers, prices and bonuses.
import { describe, expect, it } from 'vitest';
import {
  BASE_DISPLAY_SLOTS, FURNITURE, FURNITURE_MAX_TIER, HALLS, OFFLINE_CAP_MAX_SECONDS, RARITIES, activeTool, basePrice, bonuses,
  createState, furnitureCost, hallFurniture, hallOpen, hallProgress, helperIncome, offlineCap, rollRarity, shopBonuses,
  startNextItem, tickHelpers, totalHelperRate, upgradeFurniture,
} from '../src/core';
import { SaveService } from '../src/core/save';

const rich = () => {
  const s = createState(1);
  s.economy.shine = 1e6;
  s.economy.coins = 1e9;
  s.restored = 100;
  s.freeRestore = false;
  return s;
};
const maxAll = (s: ReturnType<typeof createState>) => {
  for (const f of FURNITURE) for (let t = 0; t < FURNITURE_MAX_TIER; t++) upgradeFurniture(s, f.id);
};

describe('halls and furniture (6.1)', () => {
  it('3 halls of 8 pieces; the trading hall after 25 items, the attic after 60', () => {
    expect(HALLS.map((h) => [h.id, h.unlockAt])).toEqual([['workshop', 0], ['sales', 25], ['attic', 60]]);
    for (const h of HALLS) expect(hallFurniture(h.id)).toHaveLength(8);
    expect(new Set(FURNITURE.map((f) => f.id)).size).toBe(24);
    expect(hallOpen('sales', 24)).toBe(false);
    expect(hallOpen('sales', 25)).toBe(true);
    expect(hallOpen('attic', 59)).toBe(false);
  });
  it('prices: shine for every tier, coins only for «Работа мастера»; dearer by tier, by index, by hall', () => {
    for (const f of FURNITURE) {
      const c = [1, 2, 3].map((t) => furnitureCost(f.id, t));
      expect(c[0].coins + c[1].coins).toBe(0);
      expect(c[2].coins).toBeGreaterThan(0);
      expect(c[1].shine).toBeGreaterThan(c[0].shine);
      expect(c[2].shine).toBeGreaterThan(c[1].shine);
    }
    for (const h of HALLS) {
      const l = hallFurniture(h.id).map((f) => furnitureCost(f.id, 1).shine);
      for (let i = 1; i < l.length; i++) expect(l[i]).toBeGreaterThan(l[i - 1]);
    }
    expect(furnitureCost('counter', 1).shine).toBeGreaterThan(furnitureCost('bench', 1).shine);
    expect(furnitureCost('boxes', 3).coins).toBeGreaterThan(furnitureCost('counter', 3).coins);
  });
  it('every piece gives a bonus that grows with its tier', () => {
    for (const f of FURNITURE) {
      expect(f.values[0]).toBeGreaterThan(0);
      expect(f.values[1]).toBeGreaterThanOrEqual(f.values[0]);
      expect(f.values[2]).toBeGreaterThan(f.values[0]);
    }
  });
});

describe('upgradeFurniture (6.1)', () => {
  it('spends shine (and coins at the last tier), one tier at a time, up to 3', () => {
    const s = rich();
    const sh = s.economy.shine, co = s.economy.coins;
    expect(upgradeFurniture(s, 'bench')).toMatchObject({ ok: true, tier: 1 });
    expect(s.economy.shine).toBe(sh - furnitureCost('bench', 1).shine);
    expect(s.stats.shineSpent).toBe(furnitureCost('bench', 1).shine);
    upgradeFurniture(s, 'bench');
    expect(upgradeFurniture(s, 'bench')).toMatchObject({ ok: true, tier: 3 });
    expect(s.economy.coins).toBe(co - furnitureCost('bench', 3).coins);
    expect(upgradeFurniture(s, 'bench')).toEqual({ ok: false, reason: 'max' });
  });
  it('not enough shine or coins → nothing changes; a closed hall → locked', () => {
    const s = createState(1);
    s.freeRestore = false;
    s.economy.shine = furnitureCost('bench', 1).shine - 1;
    expect(upgradeFurniture(s, 'bench')).toMatchObject({ ok: false, reason: 'shine' });
    expect(s.furniture).toEqual({});
    s.economy.shine = 1e6;
    expect(upgradeFurniture(s, 'counter')).toEqual({ ok: false, reason: 'locked' });
    s.furniture.bench = 2;
    s.economy.coins = 0;
    expect(upgradeFurniture(s, 'bench')).toMatchObject({ ok: false, reason: 'coins' });
    expect(s.furniture.bench).toBe(2);
    expect(upgradeFurniture(s, 'nope')).toEqual({ ok: false, reason: 'unknown' });
  });
  it('hall progress counts restored and master pieces', () => {
    const s = rich();
    upgradeFurniture(s, 'bench');
    upgradeFurniture(s, 'sink');
    for (let i = 0; i < 3; i++) upgradeFurniture(s, 'lamp');
    expect(hallProgress(s.furniture, 'workshop')).toEqual({ restored: 3, master: 1, total: 8 });
  });
});

describe('bonuses apply (6.1)', () => {
  it('nothing bought: no bonus, 4 showcase places', () => {
    expect(shopBonuses({})).toEqual({ toolPct: 0, helperPct: 0, offlineHours: 0, rarePct: 0, pricePct: 0, displaySlots: BASE_DISPLAY_SLOTS });
  });
  it('everything at «Работа мастера»: offline cap 8 h, 16 showcase places', () => {
    const s = rich();
    maxAll(s);
    const b = bonuses(s);
    expect(b.offlineHours).toBe(6);
    expect(s.workshopFurniture).toBe(6);
    expect(offlineCap(s)).toBe(OFFLINE_CAP_MAX_SECONDS);
    expect(b.displaySlots).toBe(16);
  });
  it('tool strength, helper income, sale price and rarity follow the furniture', () => {
    const s = rich();
    s.helpers.bench = 3;
    const tool0 = activeTool(s).strength, inc0 = helperIncome(s);
    startNextItem(s);
    const price0 = basePrice(s);
    maxAll(s);
    const b = bonuses(s);
    expect(activeTool(s).strength).toBeCloseTo(tool0 * (1 + b.toolPct / 100));
    expect(helperIncome(s)).toBeCloseTo(totalHelperRate(s.helpers) * (1 + b.helperPct / 100));
    expect(helperIncome(s)).toBeGreaterThan(inc0);
    expect(basePrice(s)).toBe(Math.round(price0 * (1 + b.pricePct / 100)));
    // helpers pay more per cycle
    const t = createState(1);
    t.helpers.bench = 3;
    let plain = 0, boosted = 0;
    for (let i = 0; i < 600; i++) for (const p of tickHelpers(t, 1)) plain += p.coins;
    s.helperProgress.bench = 0;
    for (let i = 0; i < 600; i++) for (const p of tickHelpers(s, 1)) boosted += p.coins;
    expect(boosted / plain).toBeCloseTo(1 + b.helperPct / 100, 1);
  });
  it('the rarity bonus moves chances from common to rare and epic; no bonus = the same draws', () => {
    const n = 10000;
    const count = (pct: number) => {
      const c: Record<string, number> = {};
      for (let i = 0; i < n; i++) {
        const r = rollRarity((i + 0.5) / n, pct);
        c[r] = (c[r] ?? 0) + 1;
      }
      return c;
    };
    const a = count(0), b = count(70);
    expect(a.common / n).toBeCloseTo(RARITIES[0].chance, 2);
    expect(b.rare).toBeGreaterThan(a.rare * 1.6);
    expect(b.epic).toBeGreaterThan(a.epic * 1.6);
  });
});

describe('saves (6.1)', () => {
  it('unknown pieces dropped, tiers clamped, offline hours follow the furniture', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { furniture: { lamp: 9, gone: 2, sink: 1 }, workshopFurniture: 0 } }));
    const st = new SaveService(store).load().data.state;
    expect(st.furniture).toEqual({ lamp: 3, sink: 1 });
    expect(st.workshopFurniture).toBe(3);
  });
});
