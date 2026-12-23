import { describe, expect, it, vi } from 'vitest';
import {
  applyOwned, buySkin, createState, creditPurchase, defaultProfile, emptyPurchases, hasProgress, mergePurchases, mergeSaves, normalizePurchases, PRODUCT_KEYS, PRODUCTS, SaveService, SKINS,
  starterDue, STARTER_FROM, type SaveData, uuid,
} from '../src/core';
import { firebaseEvent } from '../src/analytics/events';
import { productId, revenueCatKey } from '../src/monetization/config';
import { createStore, keyOfProduct, noStore, ownedOf, revenueCatStore, STORE_TIMEOUT_MS, type PurchasesPlugin } from '../src/monetization/store';

const fresh = () => ({ s: createState(1), p: emptyPurchases() });

describe('what a purchase gives', () => {
  it('a transaction is credited once', () => {
    const { s, p } = fresh();
    expect(creditPurchase(s, p, 'shine_m', 'a')).toEqual(PRODUCTS.shine_m);
    expect(creditPurchase(s, p, 'shine_m', 'a')).toBeNull();
    expect(s.economy.shine).toBe(PRODUCTS.shine_m.shine);
    creditPurchase(s, p, 'shine_m', 'b');
    expect(s.economy.shine).toBe(PRODUCTS.shine_m.shine! * 2);
  });

  it('the starter pack: coins, shine and its skin, once, without «Без рекламы»', () => {
    const { s, p } = fresh();
    creditPurchase(s, p, 'starter', 'a');
    expect([s.economy.coins, s.economy.shine]).toEqual([PRODUCTS.starter.coins, PRODUCTS.starter.shine]);
    expect(s.skinsOwned).toContain(PRODUCTS.starter.skin);
    expect([p.starter, p.noAds]).toEqual([true, false]);
    expect(creditPurchase(s, p, 'starter', 'b')).toBeNull();
    expect(s.economy.coins).toBe(PRODUCTS.starter.coins);
  });

  it('its skin is not sold for coins', () => {
    const { s } = fresh();
    s.economy.coins = 1e9;
    expect(buySkin(s, PRODUCTS.starter.skin!)).toEqual({ ok: false, reason: 'locked' });
    expect(SKINS.filter((k) => k.pack).map((k) => k.id)).toEqual([PRODUCTS.starter.skin]);
  });

  it('bigger packs give more shine', () => {
    const shine = (['shine_s', 'shine_m', 'shine_l'] as const).map((k) => PRODUCTS[k].shine!);
    expect(shine).toEqual([...shine].sort((a, b) => a - b));
  });

  it('the starter window: from its item on, once, not after the purchase', () => {
    const p = emptyPurchases();
    expect(starterDue(STARTER_FROM - 1, STARTER_FROM, p)).toBe(false);
    expect(starterDue(STARTER_FROM, STARTER_FROM, p)).toBe(true);
    expect(starterDue(STARTER_FROM, STARTER_FROM, { ...p, offered: true })).toBe(false);
    expect(starterDue(STARTER_FROM, STARTER_FROM, { ...p, starter: true })).toBe(false);
  });
});

describe('the list of the store', () => {
  it('restoring gives back what is for good, not the shine of old purchases', () => {
    const { s, p } = fresh();
    const owned = { keys: ['starter', 'noads'] as const, transactions: [{ key: 'starter' as const, txId: 'a' }, { key: 'shine_l' as const, txId: 'b' }] };
    expect(applyOwned(s, p, { ...owned, keys: [...owned.keys] }).restored).toEqual(['starter', 'noads']);
    expect([p.starter, p.noAds, s.economy.shine, s.economy.coins]).toEqual([true, true, 0, 0]);
    expect(s.skinsOwned).toContain('royal');
    expect(applyOwned(s, p, { ...owned, keys: [...owned.keys] })).toEqual({ restored: [], credited: null });
  });

  it('a purchase whose answer never came is credited on the next start, only it and only once', () => {
    const { s, p } = fresh();
    p.buying = 'shine_s';
    const transactions = [{ key: 'shine_s' as const, txId: 'old' }, { key: 'shine_l' as const, txId: 'other' }, { key: 'shine_s' as const, txId: 'new' }];
    expect(applyOwned(s, p, { keys: [], transactions }).credited).toBe('shine_s');
    expect(s.economy.shine).toBe(PRODUCTS.shine_s.shine);
    expect(p.buying).toBeNull();
    p.buying = 'shine_s';
    expect(applyOwned(s, p, { keys: [], transactions }).credited).toBeNull();
    expect(p.buying).toBe('shine_s'); // a parent may approve it days later
  });

  it('an unfinished starter pack is given whole', () => {
    const { s, p } = fresh();
    p.buying = 'starter';
    expect(applyOwned(s, p, { keys: ['starter'], transactions: [{ key: 'starter', txId: 'a' }] })).toEqual({ restored: [], credited: 'starter' });
    expect(s.economy.coins).toBe(PRODUCTS.starter.coins);
  });
});

describe('purchases in the save', () => {
  const kv = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };

  it('a reset of the progress keeps what was paid for', () => {
    const saves = new SaveService(kv());
    const { data } = saves.load();
    creditPurchase(data.state, data.profile.purchases, 'starter', 'a');
    creditPurchase(data.state, data.profile.purchases, 'noads', 'b');
    saves.save(data);
    saves.reset(data.profile);
    const again = saves.load().data;
    expect(again.profile.purchases).toMatchObject({ starter: true, noAds: true, tx: ['a', 'b'] });
    expect(again.state.skinsOwned).toContain('royal');
    expect(again.state.economy).toEqual({ coins: 0, shine: 0 });
  });

  it('garbage and old saves become an empty list', () => {
    for (const v of [undefined, null, 5, 'x', []]) expect(normalizePurchases(v)).toEqual(emptyPurchases());
    expect(normalizePurchases({ noAds: 1, tx: ['a', 'a', 3, ''], buying: 'gold', offered: true })).toEqual({ ...emptyPurchases(), tx: ['a'], offered: true });
  });

  it('two devices: the union, and only this device waits for its store', () => {
    const save = (): SaveData => ({ version: 2, playerId: 'p', lastSeen: 1, createdAt: 1, profile: defaultProfile(), state: createState(1), events: [] });
    const here = save(), there = save();
    creditPurchase(here.state, here.profile.purchases, 'noads', 'a');
    creditPurchase(there.state, there.profile.purchases, 'starter', 'b');
    there.profile.purchases.buying = 'shine_l';
    const m = mergeSaves(here, there, 'local');
    expect(m.profile.purchases).toEqual({ noAds: true, starter: true, tx: ['a', 'b'], buying: null, offered: false, paid: { coins: PRODUCTS.starter.coins, shine: PRODUCTS.starter.shine } });
    expect(m.state.skinsOwned).toContain('royal');
    expect(mergePurchases({ ...emptyPurchases(), buying: 'noads' }, emptyPurchases(), emptyPurchases()).buying).toBe('noads');
  });

  it('two devices played apart: a pack bought on the poorer one is not lost, a spent one is not given again', () => {
    const save = (shine: number): SaveData => {
      const d = { version: 2, playerId: 'p', lastSeen: 1, createdAt: 1, profile: defaultProfile(), state: createState(1), events: [] };
      d.state.economy.shine = shine;
      return d;
    };
    const rich = save(5000), poor = save(40);
    creditPurchase(poor.state, poor.profile.purchases, 'shine_m', 'a');
    for (const [l, c] of [[rich, poor], [poor, rich]]) expect(mergeSaves(l, c, 'local').state.economy.shine).toBe(5650);
    const merged = mergeSaves(rich, poor, 'local');
    expect(mergeSaves(merged, poor, 'local').state.economy.shine).toBe(5650); // merged again: not added twice
    poor.state.economy.shine = 100; // most of it is furniture now
    expect(mergeSaves(rich, poor, 'local').state.economy.shine).toBe(5100);
  });

  it('shine bought before the first item is worth keeping when signing in', () => {
    const d = { state: createState(1), profile: defaultProfile() };
    expect(hasProgress(d)).toBe(false);
    creditPurchase(d.state, d.profile.purchases, 'shine_s', 'a');
    expect(hasProgress(d)).toBe(true);
  });

  it('the event goes to the statistics with the product and the price, nothing about the player', () => {
    expect(firebaseEvent({ t: 1, type: 'purchase', data: { product: 'shine_s', price: 1.99, currency: 'USD' } })).toEqual({ name: 'purchase', params: { product: 'shine_s', value: 1.99, currency: 'USD' } });
  });
});

describe('RevenueCat', () => {
  const item = (k: string, price = 1.99) => ({ identifier: productId(k), priceString: `${price} €`, price, currencyCode: 'EUR' });
  const info = (ids: string[] = [], tx: [string, string, string][] = [], active: Record<string, unknown> = {}) => ({
    customerInfo: { entitlements: { active }, allPurchasedProductIdentifiers: ids, nonSubscriptionTransactions: tx.map(([transactionIdentifier, productIdentifier, purchaseDate]) => ({ transactionIdentifier, productIdentifier, purchaseDate })) },
  });
  const plugin = (over: Partial<PurchasesPlugin> = {}): PurchasesPlugin => ({
    configure: vi.fn(async () => undefined),
    getProducts: vi.fn(async () => ({ products: PRODUCT_KEYS.map((k) => item(k)) })),
    purchaseStoreProduct: vi.fn(async () => ({ transaction: { transactionIdentifier: 't1' } })),
    restorePurchases: vi.fn(async () => info()),
    getCustomerInfo: vi.fn(async () => info()),
    logIn: vi.fn(async () => undefined),
    logOut: vi.fn(async () => undefined),
    isAnonymous: vi.fn(async () => ({ isAnonymous: true })),
    ...over,
  });

  it('shows the prices of the store and buys', async () => {
    const pl = plugin(), store = revenueCatStore(pl, 'key');
    expect(await store.products()).toEqual(PRODUCT_KEYS.map((key) => ({ key, price: '1.99 €', amount: 1.99, currency: 'EUR' })));
    expect(await store.purchase('noads')).toEqual({ ok: true, txId: 't1' });
    expect(pl.configure).toHaveBeenCalledTimes(1);
    expect(pl.purchaseStoreProduct).toHaveBeenCalledWith({ product: item('noads') });
  });

  it('tells a cancel, a pending payment, an owned product and an error apart', async () => {
    const why = async (e: unknown) => revenueCatStore(plugin({ purchaseStoreProduct: async () => Promise.reject(e) }), 'key').purchase('shine_s');
    expect(await why({ code: '1' })).toEqual({ ok: false, why: 'cancelled' });
    expect(await why({ code: '2', userCancelled: true })).toEqual({ ok: false, why: 'cancelled' });
    expect(await why({ code: '20' })).toEqual({ ok: false, why: 'pending' });
    expect(await why({ code: '6' })).toEqual({ ok: false, why: 'owned' });
    expect(await why({ code: '10' })).toEqual({ ok: false, why: 'error' });
    expect(await why(new Error('x'))).toEqual({ ok: false, why: 'error' });
  });

  it('a store that does not start or does not answer has no products and nothing breaks', async () => {
    vi.useFakeTimers();
    try {
      const hung = revenueCatStore(plugin({ getProducts: () => new Promise(() => undefined) }), 'key').products();
      await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS);
      expect(await hung).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
    let fail = true;
    const store = revenueCatStore(plugin({ configure: async () => (fail ? Promise.reject(new Error('no')) : undefined) }), 'key');
    expect(await store.products()).toEqual([]);
    expect(await store.owned()).toBeNull();
    expect(await store.purchase('noads')).toEqual({ ok: false, why: 'error' });
    fail = false;
    expect(await store.products()).toHaveLength(PRODUCT_KEYS.length);
    expect(await revenueCatStore(plugin({ restorePurchases: async () => Promise.reject(new Error('no')) }), 'key').restore()).toBeNull();
  });

  it('reads what is owned: variants of ids, the entitlement, the order of transactions', () => {
    const r = ownedOf(info([`${productId('starter')}:base`, 'com.other.app.noads'], [['b', productId('shine_s'), '2026-12-02T00:00:00Z'], ['a', productId('shine_s'), '2026-12-01T00:00:00Z'], ['c', 'unknown', '2026-12-03T00:00:00Z']], { no_ads: {} }).customerInfo);
    expect(r).toEqual({ keys: ['starter', 'noads'], transactions: [{ key: 'shine_s', txId: 'a' }, { key: 'shine_s', txId: 'b' }] });
    expect(keyOfProduct('com.severgames.shineshop.shine_l')).toBe('shine_l');
  });

  it('follows the account: only its id, a guest again after signing out', async () => {
    let anon = true;
    const pl = plugin({ logIn: vi.fn(async () => void (anon = false)), logOut: vi.fn(async () => void (anon = true)), isAnonymous: async () => ({ isAnonymous: anon }) });
    const store = revenueCatStore(pl, 'key'), id = uuid();
    await store.setUser(null);
    expect(pl.logOut).not.toHaveBeenCalled();
    await store.setUser(id);
    await store.setUser(id);
    expect(pl.logIn).toHaveBeenCalledTimes(1);
    expect(pl.logIn).toHaveBeenCalledWith({ appUserID: id });
    await store.setUser(null);
    expect(pl.logOut).toHaveBeenCalledTimes(1);
  });

  it('keys come from the build; the site has no store', () => {
    expect(revenueCatKey('ios', { VITE_REVENUECAT_IOS_KEY: ' appl_x ' })).toBe('appl_x');
    expect(revenueCatKey('android', {})).toBe('');
    vi.stubEnv('DEV', false);
    expect(createStore()).toBe(noStore);
    vi.unstubAllEnvs();
  });
});
