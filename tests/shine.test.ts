import { describe, expect, it } from 'vitest';
import {
  COLLECTION_SHINE, RARITIES, SHINE_GOLDEN, SHINE_NEW_CARD, SHINE_POLISH_BONUS, collectionItems, completeItem, createState, currentShine,
  earnShine, itemShine, sellCurrent, setPolish, spendShine, type GameState,
} from '../src/core';

function restore(s: GameState, id: string, o: { rarity?: 'common' | 'rare' | 'epic'; golden?: boolean; n?: number } = {}) {
  s.current = { itemId: id, rarity: o.rarity ?? 'common', golden: o.golden ?? false, done: false, n: o.n ?? s.restored + 1 };
  return completeItem(s);
}

describe('shine (5.1)', () => {
  it('by rarity, ×2 for a new card, ×3 for a golden find, + up to 50 % for polish', () => {
    const base = Object.fromEntries(RARITIES.map((r) => [r.id, r.shine]));
    expect(base.common).toBeLessThan(base.rare);
    expect(base.rare).toBeLessThan(base.epic);
    expect(itemShine('common')).toBe(base.common);
    expect(itemShine('rare', { isNew: true })).toBe(base.rare * SHINE_NEW_CARD);
    expect(itemShine('epic', { golden: true })).toBe(base.epic * SHINE_GOLDEN);
    expect(itemShine('epic', { isNew: true, golden: true })).toBe(base.epic * SHINE_NEW_CARD * SHINE_GOLDEN);
    expect(itemShine('epic', { polish: 1 })).toBe(Math.round(base.epic * (1 + SHINE_POLISH_BONUS)));
    expect(itemShine('epic', { polish: 2 })).toBe(itemShine('epic', { polish: 1 })); // clamped
    expect(itemShine('common', { polish: Number.NaN })).toBe(base.common);
    expect(itemShine('common', { polish: 0.01 })).toBeGreaterThanOrEqual(1);
  });

  it('is credited on sale: a new card counts double, the second specimen does not', () => {
    const s = createState(1);
    restore(s, 'watch', { rarity: 'rare' });
    expect(currentShine(s)).toBe(itemShine('rare', { isNew: true }));
    sellCurrent(s);
    expect(s.economy.shine).toBe(itemShine('rare', { isNew: true }));
    restore(s, 'watch', { rarity: 'rare', golden: true });
    const second = currentShine(s);
    expect(second).toBe(itemShine('rare', { golden: true }));
    sellCurrent(s);
    expect(s.economy.shine).toBe(itemShine('rare', { isNew: true }) + second);
    expect(s.stats.shineEarned).toBe(s.economy.shine);
    expect(s.stats.shineFromItems).toBe(s.economy.shine);
    expect(currentShine(s)).toBe(0); // nothing on the stand
  });

  it('polishing adds to the shine of the sale', () => {
    const s = createState(1);
    s.restored = 60;
    restore(s, 'vase', { rarity: 'epic', n: 61 });
    const plain = currentShine(s);
    setPolish(s, 1);
    expect(currentShine(s)).toBe(itemShine('epic', { isNew: true, polish: 1 }));
    expect(currentShine(s)).toBeGreaterThan(plain);
  });

  it('a complete collection gives its shine once', () => {
    const s = createState(1);
    const items = collectionItems('tea');
    let reward = null;
    for (const it of items) reward = restore(s, it.id).collection ?? reward;
    expect(reward?.shine).toBe(COLLECTION_SHINE);
    expect(s.stats.shineFromCollections).toBe(COLLECTION_SHINE);
    expect(s.economy.shine).toBe(COLLECTION_SHINE); // item shine comes with the sale, not here
  });

  it('spending: only with enough shine, counted in stats', () => {
    const s = createState(1);
    earnShine(s, 10, 'items');
    expect(spendShine(s, 11)).toBe(false);
    expect(s.economy.shine).toBe(10);
    expect(spendShine(s, 0)).toBe(false);
    expect(spendShine(s, 7)).toBe(true);
    expect(s.economy.shine).toBe(3);
    expect(s.stats.shineSpent).toBe(7);
    earnShine(s, -5, 'items');
    expect(s.economy.shine).toBe(3);
  });
});
