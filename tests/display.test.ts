// 6.2: showcases — put instead of selling, income while standing, sell later, replace, offline.
import { describe, expect, it } from 'vitest';
import {
  BASE_DISPLAY_SLOTS, DISPLAY_COINS_PER_HOUR, DISPLAY_SHINE_PER_HOUR, OFFLINE_CAP_SECONDS, collectOffline, completeItem, createState,
  currentPrice, currentShine, displayCount, displayIncome, displayOpen, displayPlaces, displayShineRate, putOnDisplay, sellDisplay,
  startNextItem, suggestPlace, tickDisplay, upgradeFurniture, displayPlaceInfo, displayPlaceOpen, displayPlaceTier, type GameState,
} from '../src/core';
import { SaveService } from '../src/core/save';

/** A state with the sales hall open and a finished current item. */
function ready(restored = 30): GameState {
  const s = createState(3);
  s.restored = restored;
  startNextItem(s);
  completeItem(s);
  return s;
}
const next = (s: GameState) => {
  startNextItem(s);
  completeItem(s);
};

describe('showcases (6.2)', () => {
  it('open with the sales hall; 4 places, up to 16 with the four showcases', () => {
    expect(displayOpen(ready(23))).toBe(false);
    const s = ready(25);
    expect(displayOpen(s)).toBe(true);
    expect(displayPlaces(s)).toBe(BASE_DISPLAY_SLOTS);
    s.economy.shine = 1e6;
    s.economy.coins = 1e9;
    for (const id of ['case1', 'case2', 'case3', 'case4']) for (let i = 0; i < 3; i++) upgradeFurniture(s, id);
    expect(displayPlaces(s)).toBe(16);
  });

  it('places keep their index when a showcase is upgraded: counter 0–3, then 3 per showcase', () => {
    const s = ready();
    s.economy.shine = 1e6;
    s.economy.coins = 1e9;
    expect([0, 1, 2, 3].every((p) => displayPlaceOpen(s.furniture, p))).toBe(true);
    expect(displayPlaceOpen(s.furniture, 4)).toBe(false);
    upgradeFurniture(s, 'case2');
    expect(displayPlaceOpen(s.furniture, 7)).toBe(true);
    expect(displayPlaceOpen(s.furniture, 8)).toBe(false);
    expect(displayPlaceInfo(7)).toMatchObject({ counter: false, caseId: 'case2', slot: 0 });
    putOnDisplay(s, 7);
    upgradeFurniture(s, 'case1');
    upgradeFurniture(s, 'case2');
    expect(s.display[7]).not.toBeNull();
    expect(displayPlaceOpen(s.furniture, 8)).toBe(true);
    expect(displayPlaceTier(8)).toBe(2);
    expect(displayPlaceTier(9)).toBe(3);
    expect(displayPlaceOpen(s.furniture, 16)).toBe(false);
  });

  it('put: the item leaves the bench, gives its shine now, no coins; closed hall or bad place — refused', () => {
    const closed = ready(10);
    expect(putOnDisplay(closed, 0)).toEqual({ ok: false, reason: 'closed' });
    const s = ready();
    const price = currentPrice(s), shine = currentShine(s);
    const coins = s.economy.coins;
    expect(putOnDisplay(s, 4)).toEqual({ ok: false, reason: 'place' });
    expect(putOnDisplay(s, 1)).toMatchObject({ ok: true, place: 1 });
    expect(s.current).toBeNull();
    expect(s.economy.coins).toBe(coins);
    expect(s.economy.shine).toBe(shine);
    expect(s.display[1]).toMatchObject({ price });
    expect(displayCount(s)).toBe(1);
    expect(putOnDisplay(s, 0)).toEqual({ ok: false, reason: 'none' });
  });

  it('sell later pays the price it had; replacing sells the old one', () => {
    const s = ready();
    putOnDisplay(s, 0);
    const p0 = s.display[0]!.price;
    next(s);
    const r = putOnDisplay(s, 0);
    expect(r.ok && r.sold?.coins).toBe(p0);
    expect(s.economy.coins).toBe(p0);
    const p1 = s.display[0]!.price;
    expect(sellDisplay(s, 0)).toBe(p1);
    expect(s.display[0]).toBeNull();
    expect(sellDisplay(s, 0)).toBe(0);
  });

  it('suggests the first free place, then the cheapest item', () => {
    const s = ready();
    for (let i = 0; i < 4; i++) {
      expect(suggestPlace(s)).toBe(i);
      putOnDisplay(s, i);
      next(s);
    }
    const prices = s.display.map((d) => d!.price);
    expect(suggestPlace(s)).toBe(prices.indexOf(Math.min(...prices)));
  });

  it('income: shine by rarity (golden ×3, polish), coins by price; paid in whole units over time, not per frame', () => {
    expect(displayShineRate({ rarity: 'common', golden: false })).toBe(DISPLAY_SHINE_PER_HOUR);
    expect(displayShineRate({ rarity: 'epic', golden: true })).toBe(DISPLAY_SHINE_PER_HOUR * 4 * 3);
    expect(displayShineRate({ rarity: 'common', golden: false, polish: 1 })).toBe(DISPLAY_SHINE_PER_HOUR * 1.5);
    const a = ready(), b = ready();
    putOnDisplay(a, 0);
    putOnDisplay(b, 0);
    a.display[0]!.price = b.display[0]!.price = 1000;
    const inc = displayIncome(a);
    expect(inc.coins).toBe(1000 * DISPLAY_COINS_PER_HOUR);
    const c0 = a.economy.coins, s0 = a.economy.shine;
    for (let i = 0; i < 3600 * 60; i++) tickDisplay(a, 1 / 60);
    tickDisplay(b, 3600);
    expect(a.economy.coins - c0).toBe(Math.floor(inc.coins));
    expect(b.economy.coins - c0).toBe(Math.floor(inc.coins));
    expect(a.stats.coinsFromDisplay).toBe(Math.floor(inc.coins));
    expect(a.economy.shine - s0).toBe(Math.floor(inc.shine));
    expect(a.stats.shineFromDisplay).toBe(Math.floor(inc.shine));
  });

  it('offline: showcases earn under the same cap, shine collected with the coins', () => {
    const s = ready();
    putOnDisplay(s, 0);
    s.display[0]!.price = 2000;
    const inc = displayIncome(s);
    const shine0 = s.economy.shine;
    const coins = collectOffline(s, 10 * 3600);
    const h = OFFLINE_CAP_SECONDS / 3600;
    expect(coins).toBe(Math.floor(inc.coins * h));
    expect(s.economy.shine - shine0).toBe(Math.floor(inc.shine * h));
  });

  it('saves keep showcases; broken entries become free places', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { display: [{ itemId: 'watch', rarity: 'rare', golden: true, price: 120 }, { itemId: 'nope', rarity: 'rare', price: 1 }, null, { itemId: 'watch', rarity: 'bad', price: 1 }] } }));
    const st = new SaveService(store).load().data.state;
    expect(st.display).toEqual([{ itemId: 'watch', rarity: 'rare', golden: true, polish: undefined, price: 120 }, null, null, null]);
    expect(st.displayAcc).toEqual({ coins: 0, shine: 0 });
  });
});
