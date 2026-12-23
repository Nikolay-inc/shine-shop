// Purchases (10.2), after src/core/shop.ts of Glowtrail: what each product gives and what is already credited. Pure
// rules, no store SDK. They live in the player's profile, not in the progress: «Сбросить прогресс» does not take away
// what was paid for, and two devices are merged by union.
//
// The store may charge the player and the game may be closed before the answer. So the product is written down before
// the store is asked (`buying`), and on the next start its transaction is found in the store's own list and credited.
import { PRODUCTS, type ProductGrant, type ProductKey } from './config';
import type { GameState } from './state';

export const PRODUCT_KEYS = Object.keys(PRODUCTS) as ProductKey[];

/** Bought once and for good; everything else may be bought again and is credited by its transaction. */
export const PERMANENT: readonly ProductKey[] = ['starter', 'noads'];

export interface Purchases {
  /** «Без рекламы»: no interstitials; videos with a reward stay. */
  noAds: boolean;
  starter: boolean;
  /** Transactions already credited (or known from before): none is credited twice. */
  tx: string[];
  /** Asked for in the store without a final answer yet. */
  buying: ProductKey | null;
  /** The starter pack was offered in its own window (once). */
  offered: boolean;
  /** Coins and shine ever credited for money: a merge of two devices must not lose them (paidOnTop). */
  paid: { coins: number; shine: number };
}

/** What the store knows about the player. */
export interface StoreOwned {
  /** Permanent products. */
  keys: ProductKey[];
  /** Oldest first. */
  transactions: { key: ProductKey; txId: string }[];
}

const MAX_TX = 500;

export const emptyPurchases = (): Purchases => ({ noAds: false, starter: false, tx: [], buying: null, offered: false, paid: { coins: 0, shine: 0 } });

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const isKey = (v: unknown): v is ProductKey => PRODUCT_KEYS.includes(v as ProductKey);

export function normalizePurchases(v: unknown): Purchases {
  const p = v as Partial<Purchases> | null;
  if (!p || typeof p !== 'object') return emptyPurchases();
  return {
    noAds: p.noAds === true,
    starter: p.starter === true,
    tx: Array.isArray(p.tx) ? [...new Set(p.tx.filter((x): x is string => typeof x === 'string' && !!x && x.length <= 200))].slice(-MAX_TX) : [],
    buying: isKey(p.buying) ? p.buying : null,
    offered: p.offered === true,
    paid: { coins: count(p.paid?.coins), shine: count(p.paid?.shine) },
  };
}

/** `local` — this device: only it may be waiting for an answer of its store. */
export const mergePurchases = (local: Purchases, a: Purchases, b: Purchases): Purchases => ({
  noAds: a.noAds || b.noAds,
  starter: a.starter || b.starter,
  tx: [...new Set([...a.tx, ...b.tx])].slice(-MAX_TX),
  buying: local.buying,
  offered: a.offered || b.offered,
  paid: { coins: Math.max(a.paid.coins, b.paid.coins), shine: Math.max(a.paid.shine, b.paid.shine) },
});

interface Purse {
  economy: GameState['economy'];
  paid: Purchases['paid'];
}

/**
 * Two devices played apart keep the larger purse of the two. This is what to add to it: what was sold to the poorer one
 * and is not spent yet. Paid coins and shine never disappear in a merge.
 */
export function paidOnTop(a: Purse, b: Purse): GameState['economy'] {
  const one = (k: 'coins' | 'shine') => {
    const [rich, poor] = a.economy[k] >= b.economy[k] ? [a, b] : [b, a];
    return Math.min(poor.economy[k], Math.max(0, poor.paid[k] - rich.paid[k]));
  };
  return { coins: one('coins'), shine: one('shine') };
}

/** The part of a product that stays for good. */
function givePermanent(s: GameState, p: Purchases, key: ProductKey) {
  const g = PRODUCTS[key];
  if (g.noAds) p.noAds = true;
  if (key === 'starter') p.starter = true;
  if (g.skin && !s.skinsOwned.includes(g.skin)) s.skinsOwned.push(g.skin);
}

/** A game started over (reset, another device) gets back the skins that were paid for. */
export function syncPurchased(s: GameState, p: Purchases) {
  if (p.starter) givePermanent(s, p, 'starter');
}

/** Credits a paid transaction; null — it is credited already. */
export function creditPurchase(s: GameState, p: Purchases, key: ProductKey, txId: string): ProductGrant | null {
  if (p.buying === key) p.buying = null;
  if (p.tx.includes(txId)) return null;
  p.tx = [...p.tx, txId].slice(-MAX_TX);
  if (PERMANENT.includes(key) && (key === 'starter' ? p.starter : p.noAds)) return null;
  const g = PRODUCTS[key];
  givePermanent(s, p, key);
  for (const k of ['coins', 'shine'] as const) {
    s.economy[k] += g[k] ?? 0;
    p.paid[k] += g[k] ?? 0;
  }
  return g;
}

/**
 * The store's own list, on start and for «Восстановить покупки»: gives back what is for good and credits the purchase
 * whose answer never came. Coins and shine of older transactions are not given again: they were spent or are in the save.
 */
export function applyOwned(s: GameState, p: Purchases, owned: StoreOwned): { restored: ProductKey[]; credited: ProductKey | null } {
  let credited: ProductKey | null = null;
  if (p.buying) {
    const key = p.buying;
    const last = owned.transactions.filter((x) => x.key === key && !p.tx.includes(x.txId)).pop();
    if (last && creditPurchase(s, p, key, last.txId)) credited = key;
  }
  const restored = PERMANENT.filter((k) => owned.keys.includes(k) && !(k === 'starter' ? p.starter : p.noAds));
  for (const k of restored) givePermanent(s, p, k);
  p.tx = [...new Set([...p.tx, ...owned.transactions.map((x) => x.txId)])].slice(-MAX_TX);
  return { restored, credited };
}

/** The window with the starter pack: once, from its item on, while the pack is not bought. */
export const starterDue = (restored: number, from: number, p: Purchases): boolean => restored >= from && !p.starter && !p.offered;
