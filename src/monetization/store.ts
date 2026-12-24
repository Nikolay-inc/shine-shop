// Purchases behind one interface (10.2, after src/monetization/store.ts of Glowtrail): RevenueCat in the store app,
// nothing in the browser, a stand-in on the dev server (?store=off — without it). Prices always come from the store.
// What a purchase gives is decided by src/core/purchases.ts.
import { PERMANENT, PRODUCT_KEYS, type ProductKey, type StoreOwned } from '../core';
import { NO_ADS_ENTITLEMENT, productId, revenueCatKey } from './config';
import { appShell } from '../app/shell';

export interface StoreProduct {
  key: ProductKey;
  /** As the store writes it: the player's currency and format. */
  price: string;
  /** For the statistics. */
  amount: number;
  currency: string;
}

/**
 * cancelled — the player closed the payment; pending — waits for an approval (a parent, a bank); owned — bought
 * before; error — anything else, the money may have been taken or not.
 */
export type PurchaseProblem = 'cancelled' | 'pending' | 'owned' | 'error';
export type PurchaseResult = { ok: true; txId: string } | { ok: false; why: PurchaseProblem };

export interface StoreProvider {
  readonly supported: boolean;
  /** Whose purchases: the account's id, null — a guest. Never throws. */
  setUser(id: string | null): Promise<void>;
  /** Empty — no connection or the products are not in the store yet. */
  products(): Promise<StoreProduct[]>;
  purchase(key: ProductKey): Promise<PurchaseResult>;
  /** Asks the store itself (the system may ask for a password); null — it did not answer. */
  restore(): Promise<StoreOwned | null>;
  /** What is known without asking the player anything. */
  owned(): Promise<StoreOwned | null>;
}

export const noStore: StoreProvider = {
  supported: false,
  setUser: async () => undefined,
  products: async () => [],
  purchase: async () => ({ ok: false, why: 'error' }),
  restore: async () => null,
  owned: async () => null,
};

/** Without a network the store may never answer. */
export const STORE_TIMEOUT_MS = 10_000;

const timeout = <T>(p: Promise<T>, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const id = setTimeout(() => resolve(otherwise), STORE_TIMEOUT_MS);
    p.then(resolve, () => resolve(otherwise)).finally(() => clearTimeout(id));
  });

// ---------- the stand-in ----------

export interface FakeStore {
  /** What a confirmed purchase ends with; by default it goes through. */
  result?: PurchaseProblem;
  /** Shown instead of the test price. */
  price?: string;
  /** The store has no products. */
  empty?: boolean;
  /** The store does not answer to «Восстановить покупки». */
  offline?: boolean;
}

const TEST_PRICES: Record<ProductKey, number> = { starter: 4.99, noads: 3.99, shine_s: 1.99, shine_m: 4.99, shine_l: 9.99 };
const TEST_KEY = 'shine-shop/test-store';

export function fakeStore(opts: FakeStore = {}): StoreProvider {
  // the store's memory outlives the game's save: «Восстановить покупки» after a reset can be tried out
  const read = (): StoreOwned['transactions'] => {
    try {
      return JSON.parse(localStorage.getItem(TEST_KEY) ?? '[]');
    } catch {
      return [];
    }
  };
  const owned = (): StoreOwned => {
    const transactions = read();
    return { keys: PERMANENT.filter((k) => transactions.some((x) => x.key === k)), transactions };
  };
  const price = (key: ProductKey) => opts.price ?? `$${TEST_PRICES[key]}`;
  const ask = (key: ProductKey) =>
    new Promise<boolean>((resolve) => {
      const el = document.createElement('div');
      el.id = 'test-store';
      el.innerHTML = `<p>Test store · ${key} · ${price(key)}</p><button class="btn primary" data-id="buy">Buy</button><button class="btn" data-id="cancel">Cancel</button>`;
      el.addEventListener('click', (e) => {
        const id = (e.target as HTMLElement).closest('button')?.dataset.id;
        if (!id) return;
        el.remove();
        resolve(id === 'buy');
      });
      document.body.appendChild(el);
    });
  return {
    supported: true,
    setUser: async () => undefined,
    products: async () => (opts.empty ? [] : PRODUCT_KEYS.map((key) => ({ key, price: price(key), amount: TEST_PRICES[key], currency: 'USD' }))),
    async purchase(key) {
      if (PERMANENT.includes(key) && owned().keys.includes(key)) return { ok: false, why: 'owned' };
      if (!(await ask(key))) return { ok: false, why: 'cancelled' };
      if (opts.result) return { ok: false, why: opts.result };
      const txId = `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(TEST_KEY, JSON.stringify([...read(), { key, txId }]));
      return { ok: true, txId };
    },
    restore: async () => (opts.offline ? null : owned()),
    owned: async () => (opts.offline ? null : owned()),
  };
}

// ---------- RevenueCat ----------

type StoreItem = { identifier: string; priceString: string; price: number; currencyCode: string };
type CustomerInfo = {
  entitlements: { active: Record<string, unknown> };
  allPurchasedProductIdentifiers: string[];
  nonSubscriptionTransactions: { transactionIdentifier: string; productIdentifier: string; purchaseDate: string }[];
};
/** The part of @revenuecat/purchases-capacitor (11.x) the game uses; the shell passes the plugin itself. */
export interface PurchasesPlugin {
  configure(o: { apiKey: string }): Promise<void>;
  getProducts(o: { productIdentifiers: string[]; type: 'NON_SUBSCRIPTION' }): Promise<{ products: StoreItem[] }>;
  purchaseStoreProduct(o: { product: StoreItem }): Promise<{ transaction: { transactionIdentifier: string } }>;
  restorePurchases(): Promise<{ customerInfo: CustomerInfo }>;
  getCustomerInfo(): Promise<{ customerInfo: CustomerInfo }>;
  logIn(o: { appUserID: string }): Promise<unknown>;
  logOut(): Promise<unknown>;
  isAnonymous(): Promise<{ isAnonymous: boolean }>;
}

/** Codes of PURCHASES_ERROR_CODE. */
const PROBLEMS: Record<string, PurchaseProblem> = { '1': 'cancelled', '6': 'owned', '20': 'pending' };

/** Google Play may add a variant to the id («…noads:base»). */
export const keyOfProduct = (id: string): ProductKey | null => PRODUCT_KEYS.find((k) => productId(k) === id.split(':')[0]) ?? null;

export function ownedOf(info: CustomerInfo): StoreOwned {
  const bought = info.allPurchasedProductIdentifiers.map(keyOfProduct);
  const has = (k: ProductKey) => bought.includes(k) || (k === 'noads' && !!info.entitlements.active[NO_ADS_ENTITLEMENT]);
  const transactions = [...info.nonSubscriptionTransactions]
    .sort((a, b) => Date.parse(a.purchaseDate) - Date.parse(b.purchaseDate))
    .flatMap((x) => {
      const key = keyOfProduct(x.productIdentifier);
      return key && x.transactionIdentifier ? [{ key, txId: x.transactionIdentifier }] : [];
    });
  return { keys: PERMANENT.filter(has), transactions };
}

export function revenueCatStore(plugin: PurchasesPlugin, apiKey: string): StoreProvider {
  let ready: Promise<boolean> | null = null;
  let user: string | null | undefined;
  let items: StoreItem[] = [];
  const start = () =>
    (ready ??= plugin.configure({ apiKey }).then(
      () => true,
      () => {
        ready = null; // the next call tries again
        return false;
      },
    ));
  const load = async (): Promise<StoreItem[]> => {
    if (!(await start())) return [];
    const r = await timeout(plugin.getProducts({ productIdentifiers: PRODUCT_KEYS.map(productId), type: 'NON_SUBSCRIPTION' }), null);
    if (r?.products.length) items = r.products;
    return items;
  };
  const info = async (ask: () => Promise<{ customerInfo: CustomerInfo }>): Promise<StoreOwned | null> => {
    if (!(await start())) return null;
    try {
      return ownedOf((await ask()).customerInfo);
    } catch {
      return null;
    }
  };
  return {
    supported: true,
    async setUser(id) {
      if (id === user || !(await start())) return;
      const change = async () => {
        if (id) await plugin.logIn({ appUserID: id }); // a guest's purchases move to the account
        else if (!(await plugin.isAnonymous()).isAnonymous) await plugin.logOut();
        return true;
      };
      if (await timeout(change(), false)) user = id; // no connection: asked again before the next purchase
    },
    async products() {
      const list = await load();
      return PRODUCT_KEYS.flatMap((key) => {
        const p = list.find((x) => keyOfProduct(x.identifier) === key);
        return p ? [{ key, price: p.priceString, amount: p.price, currency: p.currencyCode }] : [];
      });
    },
    async purchase(key) {
      const product = (items.length ? items : await load()).find((x) => keyOfProduct(x.identifier) === key);
      if (!product) return { ok: false, why: 'error' };
      try {
        const txId = (await plugin.purchaseStoreProduct({ product })).transaction?.transactionIdentifier;
        return txId ? { ok: true, txId } : { ok: false, why: 'error' };
      } catch (e) {
        const err = e as { code?: unknown; userCancelled?: boolean | null };
        return { ok: false, why: err?.userCancelled ? 'cancelled' : (PROBLEMS[String(err?.code)] ?? 'error') };
      }
    },
    restore: () => info(() => plugin.restorePurchases()),
    owned: () => timeout(info(() => plugin.getCustomerInfo()), null),
  };
}

/** `__shineStore` is the e2e substitute, like `__shineAds`: 'off' or a stand-in with its own answers. */
export function createStore(): StoreProvider {
  const test = (globalThis as { __shineStore?: 'off' | FakeStore }).__shineStore;
  if (test) return test === 'off' ? noStore : fakeStore(test);
  const { platform, purchases } = appShell;
  if (platform) {
    const key = revenueCatKey(platform);
    return purchases && key ? revenueCatStore(purchases, key) : noStore;
  }
  if (!import.meta.env.DEV) return noStore;
  return new URLSearchParams(location.search).get('store') === 'off' ? noStore : fakeStore();
}
