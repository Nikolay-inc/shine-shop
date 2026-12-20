import { describe, expect, it } from 'vitest';
import {
  COLLECTIONS, COLLECTION_SHINE, COLLECTION_SIZE, ITEMS, SKINS, buySkin, collectionCoins, collectionItems, collectionProgress, completeItem, createState,
  itemById, type GameState,
} from '../src/core';
import { ThumbStore } from '../src/game/thumbs';

/** Puts an item on the stand (as startNextItem would) and restores it. */
function restore(s: GameState, id: string, rarity: 'common' | 'rare' | 'epic' = 'common') {
  s.current = { itemId: id, rarity, golden: false, progress: 1, done: false, n: s.restored + 1 } as GameState['current'];
  return completeItem(s);
}

describe('collections (4.2)', () => {
  it('5 sets of 12, every item in exactly one, every set with its own reward skin', () => {
    expect(COLLECTIONS).toHaveLength(5);
    for (const c of COLLECTIONS) {
      expect(collectionItems(c.id)).toHaveLength(COLLECTION_SIZE);
      const sk = SKINS.find((k) => k.id === c.skin);
      expect(sk?.collection).toBe(c.id);
      expect(collectionCoins(c.id)).toBeGreaterThan(0);
    }
    expect(new Set(COLLECTIONS.map((c) => c.skin)).size).toBe(5);
    expect(ITEMS.every((i) => COLLECTIONS.some((c) => c.id === i.collection))).toBe(true);
  });

  it('the reward comes once, with the last new card: coins and the skin', () => {
    const s = createState(1);
    const items = collectionItems('tea');
    for (const it of items.slice(0, -1)) expect(restore(s, it.id).collection).toBeNull();
    expect(collectionProgress(s, 'tea')).toEqual({ have: 11, total: 12, done: false });
    const coins = s.economy.coins;
    const last = items[items.length - 1];
    const r = restore(s, last.id);
    expect(r.isNew).toBe(true);
    expect(r.collection).toEqual({ id: 'tea', coins: collectionCoins('tea'), shine: COLLECTION_SHINE, skin: 'porcelain' });
    expect(s.economy.coins).toBe(coins + collectionCoins('tea'));
    expect(s.stats.coinsFromCollections).toBe(collectionCoins('tea'));
    expect(s.skinsOwned).toContain('porcelain');
    expect(s.collections).toEqual(['tea']);
    // another specimen of any card of the set: nothing more
    expect(restore(s, last.id, 'epic').collection).toBeNull();
    expect(restore(s, items[0].id).collection).toBeNull();
    expect(s.economy.coins).toBe(coins + collectionCoins('tea'));
  });

  it('a reward skin is not sold', () => {
    const s = createState(1);
    s.economy.coins = 1e9;
    expect(buySkin(s, 'porcelain')).toEqual({ ok: false, reason: 'locked' });
    expect(s.skinsOwned).not.toContain('porcelain');
  });

  it('the collection reward is half the base prices of the set', () => {
    for (const c of COLLECTIONS) {
      const sum = collectionItems(c.id).reduce((n, i) => n + itemById(i.id).price, 0);
      expect(collectionCoins(c.id)).toBe(Math.round(sum / 2));
    }
  });
});

describe('album pictures (4.2)', () => {
  const blob = (s: string) => new Blob([s], { type: 'image/webp' });

  it('keeps the first picture and replaces it only with a better specimen', async () => {
    const t = new ThumbStore(undefined);
    await t.init();
    expect(t.get('teacup')).toBeNull();
    await t.put('teacup', 0, blob('a'));
    const first = t.get('teacup');
    expect(first).toBeTruthy();
    expect(t.wants('teacup', 0)).toBe(false);
    await t.put('teacup', 0, blob('b'));
    expect(t.get('teacup')).toBe(first);
    expect(t.wants('teacup', 2)).toBe(true);
    const v = t.version;
    await t.put('teacup', 2, blob('c'));
    expect(t.get('teacup')).not.toBe(first);
    expect(t.version).toBe(v + 1);
    await t.clear();
    expect(t.get('teacup')).toBeNull();
  });
});
