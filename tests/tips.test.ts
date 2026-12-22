import { describe, expect, it } from 'vitest';
import {
  completeOrder, createState, buyTool, giftOrder, ORDER_SLOTS, orderFillable, SaveService, toolById, toolPrice, tickOrders, TOUR_IDS, TOURS, tourLeft, tourTip, type GameState,
} from '../src/core';
import ru from '../src/i18n/ru.json';

const store = (state: object, profile = {}) => {
  const kv = new Map([['shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state, profile })]]);
  return { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
};
const withOrders = (): GameState => {
  const s = createState(3);
  s.restored = 40;
  tickOrders(s, 0);
  return s;
};

describe("the cat's introductions (7.3)", () => {
  it('2–3 steps per screen, each with a text; every step once, a tour goes on where it stopped', () => {
    for (const id of TOUR_IDS) {
      if (id !== 'today') expect(TOURS[id]).toBeGreaterThanOrEqual(2);
      expect(TOURS[id]).toBeLessThanOrEqual(3);
      for (const n of tourLeft(id, [])) expect((ru as Record<string, string>)[`cat.${id}.${n}`], `${id} ${n}`).toBeTruthy();
    }
    expect(tourLeft('collection', [])).toEqual([1, 2, 3]);
    expect(tourLeft('collection', [tourTip('collection', 1)])).toEqual([2, 3]);
    expect(tourLeft('collection', [1, 2, 3].map((n) => tourTip('collection', n)))).toEqual([]);
  });

  it('the first tool is a gift from the moment its price is earned; the next ones cost their price', () => {
    const s = createState(1);
    const brush = toolById('brush'), washer = toolById('washer');
    s.economy.coins = brush.cost - 1;
    expect(toolPrice(s, brush)).toBe(brush.cost);
    expect(buyTool(s, 'brush')).toEqual({ ok: false, reason: 'coins' });
    s.economy.coins = brush.cost;
    expect(toolPrice(s, brush)).toBe(0);
    expect(buyTool(s, 'brush')).toEqual({ ok: true, cost: 0 });
    expect(s.economy.coins).toBe(brush.cost);
    s.economy.coins = washer.cost;
    expect(toolPrice(s, washer)).toBe(washer.cost);
    expect(buyTool(s, 'washer')).toEqual({ ok: true, cost: washer.cost });
  });

  it('the first order is a gift of any kind, only once; it pays like any other', () => {
    const s = withOrders();
    expect(s.orders.slots.filter(Boolean).length).toBe(ORDER_SLOTS);
    const o = s.orders.slots[0]!;
    expect(completeOrder(s, 0).ok).toBe(false);
    expect(giftOrder(s, 0)).toBe(true);
    expect(o.got.length).toBe(o.need);
    const coins = s.economy.coins;
    expect(completeOrder(s, 0).ok).toBe(true);
    expect(s.economy.coins).toBe(coins + o.coins);
    expect(giftOrder(s, 1)).toBe(false);
    // every order on the board of any progress can be a gift
    for (const restored of [25, 60, 150, 400]) {
      const p = createState(restored);
      p.restored = restored;
      p.reputation = 500;
      tickOrders(p, 0);
      p.orders.slots.forEach((x, i) => {
        expect(orderFillable(x!, restored)).toBe(true);
        p.freeOrder = true;
        expect(giftOrder(p, i)).toBe(true);
      });
    }
  });

  it('old saves: no gift for a player who already has a tool or has done an order', () => {
    const { freeTool: _a, freeOrder: _b, ...fresh } = createState(1);
    const a = new SaveService(store(fresh)).load().data.state;
    expect([a.freeTool, a.freeOrder]).toEqual([true, true]);
    const b = new SaveService(store({ ...fresh, toolsOwned: ['sponge', 'brush'], stats: { ...fresh.stats, ordersDone: 2 } })).load().data.state;
    expect([b.freeTool, b.freeOrder]).toEqual([false, false]);
  });
});
