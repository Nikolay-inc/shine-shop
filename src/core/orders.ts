// Customer orders and reputation (6.3): data and pure rules, no state. The generator only builds orders that can be
// filled from items already open in the album curve, and draws from its own random stream (state.orders.rng) so
// the item sequence of the game does not depend on orders.
import { COLLECTIONS, ITEMS, RARITIES, type CollectionId, type ItemDef, type RarityId } from './config';
import { unlockedItems } from './economy';

export type Look = ItemDef['look'];
export type OrderKind = 'item' | 'set' | 'look' | 'polish';
export type CustomerId = 'collector' | 'tea' | 'captain' | 'carpenter' | 'clockmaker' | 'hostess';

/** A customer: who asks, the item their portrait shows (a render of the game model), what they like to ask for. */
export interface CustomerDef {
  id: CustomerId;
  portrait: string;
  collection?: CollectionId;
}

export const CUSTOMERS: CustomerDef[] = [
  { id: 'collector', portrait: 'magnifier' },
  { id: 'tea', portrait: 'teapot', collection: 'tea' },
  { id: 'captain', portrait: 'compass', collection: 'sea' },
  { id: 'carpenter', portrait: 'pliers', collection: 'workshop' },
  { id: 'clockmaker', portrait: 'watch', collection: 'clocks' },
  { id: 'hostess', portrait: 'brassvase', collection: 'living' },
];

/** An item given to an order: what the album card and the reward need. */
export interface OrderPiece {
  itemId: string;
  rarity: RarityId;
  golden: boolean;
  polish?: number;
}

export interface Order {
  /** Sequence number (unique in a save). */
  id: number;
  customer: CustomerId;
  kind: OrderKind;
  /** kind 'item': this item. */
  item?: string;
  /** kind 'set' and 'polish': any item of this collection. */
  collection?: CollectionId;
  /** kind 'look': an item of this material… */
  look?: Look;
  /** …of this rarity or better. */
  rarity?: RarityId;
  /** kind 'polish': polished at least this much (0..1). */
  polish?: number;
  need: number;
  got: OrderPiece[];
  coins: number;
  shine: number;
  rep: number;
  /** The player has seen it in the orders sheet (the customer bubble in the hall shows new and ready orders). */
  seen?: boolean;
}

/** Orders at a time. */
export const ORDER_SLOTS = 3;
/** A new customer comes this long after an order is handed over, seconds of real time (also while away). */
export const ORDER_WAIT_SECONDS = 15 * 60;
/** Coins: average base price of the matching open items × need × this (× rarity mul, × reputation bonus). */
export const ORDER_COIN_MUL = 2;
/** Shine: this × need × the rarity's shine (× reputation bonus). */
export const ORDER_SHINE = 3;
/** Reputation for an order: this × need, + the rarity's shine − 1. */
export const ORDER_REP = 3;
/** Each reputation tier adds this share to order rewards. */
export const ORDER_TIER_BONUS = 0.25;
/** Polish an order asks for. */
export const ORDER_POLISH = 0.5;
/** Materials orders name (clay, ceramic: wood and glaze look alike there, so none). */
export const ORDER_LOOKS: Look[] = ['brass', 'silver', 'iron', 'copper', 'porcelain'];

/**
 * Reputation (like coziness in Glowtrail): grows from furniture (REP_FURNITURE × the new tier), showcases (the
 * item's rarity shine when it is put up) and orders. Tier n is reached at REP_TIERS[n]; reaching it pays
 * REP_TIER_SHINE[n] and opens order kinds (REP_UNLOCKS).
 */
export const REP_TIERS = [0, 12, 35, 80, 160, 300, 500];
export const REP_TIER_SHINE = [0, 8, 15, 25, 40, 60, 90];
export const REP_FURNITURE = 2;
/** What a tier opens: 1 — materials and polish, 2 — three-piece sets, 3 — expensive (epic) orders. */
export const REP_UNLOCKS: Record<number, 'look' | 'set3' | 'epic'> = { 1: 'look', 2: 'set3', 3: 'epic' };
export const REP_MAX_TIER = REP_TIERS.length - 1;

/** Reputation tier for these points (0…REP_MAX_TIER). */
export function repTier(points: number): number {
  let t = 0;
  while (t < REP_MAX_TIER && points >= REP_TIERS[t + 1]) t++;
  return t;
}

/** Progress inside the current tier, 0..1 (1 at the last tier). */
export function repProgress(points: number): number {
  const t = repTier(points);
  if (t >= REP_MAX_TIER) return 1;
  return (points - REP_TIERS[t]) / (REP_TIERS[t + 1] - REP_TIERS[t]);
}

const RANK: Record<RarityId, number> = { common: 0, rare: 1, epic: 2 };
const rarityDef = (id: RarityId) => RARITIES.find((r) => r.id === id)!;
const itemDef = (id: string) => ITEMS.find((i) => i.id === id);

/** Does this item fit the order (rarity, material, collection, polish)? */
export function pieceFits(o: Order, p: OrderPiece): boolean {
  const def = itemDef(p.itemId);
  if (!def) return false;
  switch (o.kind) {
    case 'item':
      return p.itemId === o.item;
    case 'set':
      return def.collection === o.collection;
    case 'look':
      return def.look === o.look && RANK[p.rarity] >= RANK[o.rarity ?? 'common'];
    case 'polish':
      return def.collection === o.collection && (p.polish ?? 0) >= (o.polish ?? ORDER_POLISH) - 1e-6;
  }
}

/** Open items that could fill the order (ignoring the luck of rarity and the player's polishing). */
export function orderCandidates(o: Pick<Order, 'kind' | 'item' | 'collection' | 'look'>, restored: number): ItemDef[] {
  return unlockedItems(restored).filter((i) =>
    o.kind === 'item' ? i.id === o.item : o.kind === 'look' ? i.look === o.look : i.collection === o.collection,
  );
}

export function customerFor(kind: OrderKind, collection?: CollectionId): CustomerId {
  if (kind === 'look') return 'collector';
  return CUSTOMERS.find((c) => c.collection === collection)?.id ?? 'collector';
}

/**
 * A new order for this progress (restored items, reputation tier, whether polishing is open): always fillable from
 * open items, not the same request as an order already on the board. `rand` gives 0..1.
 */
export function makeOrder(ctx: { restored: number; tier: number; polishOpen: boolean; id: number; others: readonly (Order | null)[] }, rand: () => number): Order {
  const open = unlockedItems(ctx.restored);
  const same = (k: OrderKind, target: string | undefined) => ctx.others.some((o) => o && o.kind === k && (o.item ?? o.collection ?? o.look) === target);
  type Choice = { kind: OrderKind; target: string; w: number };
  const picks: Choice[] = [];
  for (const i of open) if (!same('item', i.id)) picks.push({ kind: 'item', target: i.id, w: 1 / Math.max(1, open.length) * 3 });
  for (const c of COLLECTIONS) {
    const n = open.filter((i) => i.collection === c.id).length;
    if (!n) continue;
    if (!same('set', c.id)) picks.push({ kind: 'set', target: c.id, w: 3 * Math.min(1, n / 3) });
    if (ctx.tier >= 1 && ctx.polishOpen && !same('polish', c.id)) picks.push({ kind: 'polish', target: c.id, w: 1.5 * Math.min(1, n / 3) });
  }
  if (ctx.tier >= 1) for (const l of ORDER_LOOKS) if (open.some((i) => i.look === l) && !same('look', l)) picks.push({ kind: 'look', target: l, w: 2 });
  let r = rand() * picks.reduce((a, p) => a + p.w, 0);
  let pick = picks[picks.length - 1];
  for (const p of picks) if ((r -= p.w) < 0) { pick = p; break; }
  const roll = rand();
  const kind = pick.kind;
  const o: Order = { id: ctx.id, customer: 'collector', kind, need: 1, got: [], coins: 0, shine: 0, rep: 0 };
  if (kind === 'item') o.item = pick.target;
  if (kind === 'set' || kind === 'polish') o.collection = pick.target as CollectionId;
  if (kind === 'look') {
    o.look = pick.target as Look;
    o.rarity = ctx.tier >= 3 && roll < 0.4 ? 'epic' : 'rare';
  }
  if (kind === 'polish') o.polish = ORDER_POLISH;
  if (kind === 'set') o.need = ctx.tier >= 2 && roll < 0.5 ? 3 : 2;
  o.customer = customerFor(kind, o.collection ?? (o.item ? itemDef(o.item)?.collection : undefined));
  const cands = orderCandidates(o, ctx.restored);
  const avg = cands.reduce((a, i) => a + i.price, 0) / Math.max(1, cands.length);
  const rar = rarityDef(o.rarity ?? 'common');
  const bonus = 1 + ORDER_TIER_BONUS * ctx.tier;
  o.coins = Math.round(avg * o.need * ORDER_COIN_MUL * rar.mul * bonus * (kind === 'polish' ? 1.3 : 1));
  o.shine = Math.max(1, Math.round(ORDER_SHINE * o.need * rar.shine * bonus));
  o.rep = ORDER_REP * o.need + rar.shine - 1 + (kind === 'polish' ? 1 : 0);
  return o;
}

/** Orders on the board that are fillable (for tests and sim checks). */
export function orderFillable(o: Order, restored: number): boolean {
  return orderCandidates(o, restored).length > 0;
}
