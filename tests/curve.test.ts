import { describe, expect, it } from 'vitest';
import { COLLECTIONS, ITEMS, LAYERS, POLISH_FROM, collectionItems, completeItem, createState, newCardItem, sellCurrent, startNextItem } from '../src/core';
import { cardGaps, simulate } from '../scripts/sim';

describe('unlock curve (4.3)', () => {
  it('60 items: 4 to start with, then one new item at a time', () => {
    expect(ITEMS).toHaveLength(60);
    const at = ITEMS.map((i) => i.unlockAt).sort((a, b) => a - b);
    expect(at.filter((u) => u === 0)).toHaveLength(4);
    expect(new Set(at).size).toBe(57); // no two later items open together
  });

  it('layers follow the plan table: rust from #5, cobweb #12, stickers #20, cracks #35, polish #50', () => {
    const first = (id: string) => Math.min(...ITEMS.filter((i) => (i.layers as Record<string, number>)[id]).map((i) => i.unlockAt + 1));
    expect(first('rust')).toBe(5);
    expect(first('web')).toBe(12);
    expect(first('sticker')).toBe(20);
    expect(first('crack')).toBe(35);
    expect(POLISH_FROM).toBe(50);
    for (const l of LAYERS) if (l.from > 1) expect(first(l.id)).toBe(l.from);
  });

  it('every collection opens through the whole curve, not in one block', () => {
    for (const c of COLLECTIONS) {
      const at = collectionItems(c.id).map((i) => i.unlockAt);
      expect(Math.min(...at)).toBeLessThan(15);
      expect(Math.max(...at)).toBeGreaterThan(300);
    }
  });

  it('an unlocked item without a card comes next', () => {
    const s = createState(3);
    for (let i = 0; i < 4; i++) {
      startNextItem(s);
      completeItem(s);
      sellCurrent(s);
    }
    expect(Object.keys(s.album).sort()).toEqual(ITEMS.filter((i) => i.unlockAt === 0).map((i) => i.id).sort());
    // the teacup opens on item #5 and comes right away, whatever the draw
    expect(newCardItem(s, 0.99)?.id).toBe('teacup');
    expect(startNextItem(s).itemId).toBe('teacup');
    completeItem(s);
    sellCurrent(s);
    expect(startNextItem(s).itemId).toBe('pliers'); // opens on #6
    completeItem(s);
    expect(newCardItem(s, 0.5)).toBeNull(); // the sugar bowl opens on #8
  });

  it('sim: a new album card at least every 4 minutes in the first hour', () => {
    for (let seed = 0; seed < 20; seed++) expect(cardGaps(simulate(seed, 3600).cards).max).toBeLessThanOrEqual(240);
  });
});
