// 6.3: customer orders — the generator (always fillable), pieces, reputation tiers, the board in the game state.
import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/core/config';
import {
  addReputation, completeItem, completeOrder, createState, currentShine, giveToOrder, matchingOrders, ordersOpen,
  putOnDisplay, reputationTier, startNextItem, tickOrders, upgradeFurniture, type GameState,
} from '../src/core/state';
import { SaveService } from '../src/core/save';

import { unlockedItems } from '../src/core/economy';
import {
  makeOrder,
  ORDER_SLOTS,
  orderFillable,
  pieceFits,
  ORDER_WAIT_SECONDS,
  REP_FURNITURE,
  REP_MAX_TIER,
  REP_TIER_SHINE,
  REP_TIERS,
  repProgress,
  repTier,
  type Order,
} from '../src/core/orders';

/** A seeded 0..1 stream for the generator. */
function stream(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe('order generator (6.3)', () => {
  it('every order is fillable from open items, for every progress and tier', () => {
    for (const restored of [25, 30, 49, 60, 120, 400]) {
      for (let tier = 0; tier <= REP_MAX_TIER; tier++) {
        const rand = stream(restored * 31 + tier);
        const board: (Order | null)[] = [];
        for (let k = 0; k < 200; k++) {
          const o = makeOrder({ restored, tier, polishOpen: restored >= 49, id: k, others: board.slice(-ORDER_SLOTS + 1) }, rand);
          board.push(o);
          expect(orderFillable(o, restored), JSON.stringify(o)).toBe(true);
          const open = unlockedItems(restored);
          if (o.kind === 'item') expect(open.some((i) => i.id === o.item)).toBe(true);
          expect(o.need).toBeGreaterThanOrEqual(1);
          expect(o.coins).toBeGreaterThan(0);
          expect(o.shine).toBeGreaterThan(0);
          expect(o.rep).toBeGreaterThan(0);
        }
      }
    }
  });

  it('opens kinds with reputation: materials and polish from tier 1, three-piece sets from 2, epic from 3', () => {
    const kinds = (tier: number, polishOpen = true) => {
      const rand = stream(7 + tier);
      const seen = new Set<string>();
      for (let k = 0; k < 400; k++) {
        const o = makeOrder({ restored: 120, tier, polishOpen, id: k, others: [] }, rand);
        seen.add(o.kind);
        if (o.kind === 'set') seen.add(`set${o.need}`);
        if (o.rarity) seen.add(o.rarity);
      }
      return seen;
    };
    const t0 = kinds(0);
    expect(t0.has('look') || t0.has('polish') || t0.has('set3') || t0.has('epic')).toBe(false);
    expect(t0.has('item') && t0.has('set')).toBe(true);
    const t1 = kinds(1);
    expect(t1.has('look') && t1.has('polish')).toBe(true);
    expect(t1.has('set3') || t1.has('epic')).toBe(false);
    expect(kinds(1, false).has('polish')).toBe(false);
    expect(kinds(2).has('set3')).toBe(true);
    expect(kinds(3).has('epic')).toBe(true);
  });

  it('does not repeat a request already on the board', () => {
    const rand = stream(5);
    for (let k = 0; k < 300; k++) {
      const a = makeOrder({ restored: 40, tier: 2, polishOpen: false, id: 1, others: [] }, rand);
      const b = makeOrder({ restored: 40, tier: 2, polishOpen: false, id: 2, others: [a] }, rand);
      expect(b.kind === a.kind && (b.item ?? b.collection ?? b.look) === (a.item ?? a.collection ?? a.look)).toBe(false);
    }
  });

  it('is deterministic for the same stream', () => {
    const a = makeOrder({ restored: 70, tier: 3, polishOpen: true, id: 4, others: [] }, stream(99));
    const b = makeOrder({ restored: 70, tier: 3, polishOpen: true, id: 4, others: [] }, stream(99));
    expect(a).toEqual(b);
  });

  it('rewards grow with reputation', () => {
    const at = (tier: number) => makeOrder({ restored: 60, tier, polishOpen: false, id: 1, others: [] }, () => 0.01);
    expect(at(0).kind).toBe(at(2).kind);
    expect(at(2).coins).toBeGreaterThan(at(0).coins);
  });
});

describe('order pieces', () => {
  const brass = ITEMS.find((i) => i.look === 'brass')!;
  const iron = ITEMS.find((i) => i.look === 'iron')!;
  it('material orders need the material and at least the rarity', () => {
    const o = { id: 1, customer: 'collector', kind: 'look', look: 'brass', rarity: 'rare', need: 1, got: [], coins: 1, shine: 1, rep: 1 } as Order;
    expect(pieceFits(o, { itemId: brass.id, rarity: 'rare', golden: false })).toBe(true);
    expect(pieceFits(o, { itemId: brass.id, rarity: 'epic', golden: false })).toBe(true);
    expect(pieceFits(o, { itemId: brass.id, rarity: 'common', golden: true })).toBe(false);
    expect(pieceFits(o, { itemId: iron.id, rarity: 'epic', golden: false })).toBe(false);
  });
  it('set and polish orders need the collection, polish needs the shine', () => {
    const set = { id: 1, customer: 'tea', kind: 'set', collection: 'tea', need: 2, got: [], coins: 1, shine: 1, rep: 1 } as Order;
    expect(pieceFits(set, { itemId: 'teacup', rarity: 'common', golden: false })).toBe(true);
    expect(pieceFits(set, { itemId: 'compass', rarity: 'common', golden: false })).toBe(false);
    const pol = { ...set, kind: 'polish', polish: 0.5 } as Order;
    expect(pieceFits(pol, { itemId: 'teacup', rarity: 'common', golden: false, polish: 0.49 })).toBe(false);
    expect(pieceFits(pol, { itemId: 'teacup', rarity: 'common', golden: false, polish: 0.5 })).toBe(true);
  });
});

describe('reputation tiers', () => {
  it('tiers by points and progress inside a tier', () => {
    expect(repTier(0)).toBe(0);
    expect(repTier(REP_TIERS[1] - 1)).toBe(0);
    expect(repTier(REP_TIERS[1])).toBe(1);
    expect(repTier(1e9)).toBe(REP_MAX_TIER);
    expect(repProgress(REP_TIERS[1])).toBe(0);
    expect(repProgress((REP_TIERS[1] + REP_TIERS[2]) / 2)).toBeCloseTo(0.5);
    expect(repProgress(1e9)).toBe(1);
  });
});

// ---------- orders in the game state ----------

/** The sales hall open, the board filled, and a finished item that fits order `slot` (forced to fit). */
function withOrders(restored = 30): GameState {
  const s = createState(11);
  s.restored = restored;
  tickOrders(s, 0);
  return s;
}
function finishFitting(s: GameState, slot: number) {
  startNextItem(s);
  completeItem(s);
  const o = s.orders.slots[slot]!;
  // make the finished item fit: a set/polish order — its collection, an item order — that item, a material — rare
  const c = s.current!;
  const def = ITEMS.find((i) => (o.item ? i.id === o.item : o.look ? i.look === o.look : i.collection === o.collection))!;
  c.itemId = def.id;
  if (o.rarity) c.rarity = o.rarity;
  if (o.kind === 'polish') c.polish = 1;
}

describe('orders in the game (6.3)', () => {
  it('the board opens with the sales hall and always has 3 orders', () => {
    const s = createState(1);
    s.restored = 20;
    expect(ordersOpen(s)).toBe(false);
    expect(tickOrders(s, 100)).toEqual([]);
    s.restored = 25;
    expect(tickOrders(s, 0)).toEqual([0, 1, 2]);
    expect(s.orders.slots.filter(Boolean).length).toBe(ORDER_SLOTS);
    expect(tickOrders(s, 1e6)).toEqual([]);
  });

  it('a fitting item goes to the order, its shine now; the filled order pays coins, shine and reputation', () => {
    const s = withOrders();
    const slot = s.orders.slots.findIndex((o) => o!.need === 1);
    const target = slot >= 0 ? slot : 0;
    const o = s.orders.slots[target]!;
    o.need = 1;
    finishFitting(s, target);
    expect(matchingOrders(s)).toContain(target);
    const shine0 = s.economy.shine;
    const itemShine = currentShine(s);
    const g = giveToOrder(s, target);
    expect(g.ok && g.full).toBe(true);
    expect(s.current).toBeNull();
    expect(s.economy.shine).toBe(shine0 + itemShine);
    const coins0 = s.economy.coins;
    const rep0 = s.reputation;
    const done = completeOrder(s, target);
    expect(done.ok).toBe(true);
    expect(s.economy.coins).toBe(coins0 + o.coins);
    expect(s.reputation).toBe(rep0 + o.rep);
    expect(s.stats.ordersDone).toBe(1);
    expect(s.stats.coinsFromOrders).toBe(o.coins);
    expect(s.orders.slots[target]).toBeNull();
    // a new customer after the wait
    expect(tickOrders(s, ORDER_WAIT_SECONDS - 1)).toEqual([]);
    expect(tickOrders(s, 1)).toEqual([target]);
  });

  it('an unfilled order is not handed over; an item that does not fit is refused', () => {
    const s = withOrders();
    s.orders.slots[0]!.need = 2;
    expect(completeOrder(s, 0).ok).toBe(false);
    startNextItem(s);
    completeItem(s);
    s.orders.slots[0] = { ...s.orders.slots[0]!, kind: 'item', item: 'nonexistent' };
    expect(giveToOrder(s, 0)).toEqual({ ok: false, reason: 'fit' });
    expect(s.current).not.toBeNull();
  });

  it('reputation grows from furniture and showcases; each tier pays its shine once', () => {
    const s = withOrders();
    s.economy.shine = 1e6;
    s.economy.coins = 1e9;
    upgradeFurniture(s, 'bench');
    expect(s.reputation).toBe(REP_FURNITURE);
    upgradeFurniture(s, 'bench');
    expect(s.reputation).toBe(REP_FURNITURE * 3);
    startNextItem(s);
    completeItem(s);
    s.current!.rarity = 'epic';
    putOnDisplay(s, 0);
    expect(s.reputation).toBe(REP_FURNITURE * 3 + 4);
    const shine = s.economy.shine;
    const got = addReputation(s, REP_TIERS[2] - s.reputation);
    expect(got.map((g) => g.tier)).toEqual([1, 2]);
    expect(s.economy.shine).toBe(shine + REP_TIER_SHINE[1] + REP_TIER_SHINE[2]);
    expect(s.stats.shineFromReputation).toBe(REP_TIER_SHINE[1] + REP_TIER_SHINE[2]);
    expect(addReputation(s, 0)).toEqual([]);
    expect(reputationTier(s)).toBe(2);
  });

  it('orders survive a save; broken ones are dropped and their slot refills', () => {
    const s = withOrders();
    const good = s.orders.slots[0]!;
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    const saved = { ...s, reputation: 40, orders: { ...s.orders, slots: [good, { ...s.orders.slots[1]!, kind: 'item', item: 'gone' }, s.orders.slots[2]] } };
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: saved }));
    const back = new SaveService(store).load().data.state;
    expect(back.orders.slots[0]).toEqual(good);
    expect(back.orders.slots[1]).toBeNull();
    expect(back.reputation).toBe(40);
    expect(tickOrders(back, 0)).toEqual([1]);
    // older saves: an empty board fills when the sales hall is open
    kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: { restored: 30 } }));
    const old = new SaveService(store).load().data.state;
    expect(old.reputation).toBe(0);
    expect(tickOrders(old, 0)).toEqual([0, 1, 2]);
  });
});
