import { describe, expect, it } from 'vitest';
import {
  ITEMS, POLISH_FROM, POLISH_MAX_BONUS, basePrice, canPolish, completeItem, createState, currentPrice, introErrors,
  introSequenceErrors, polishedPrice, sellCurrent, setPolish, startNextItem,
} from '../src/core';

describe('polishing price (3.4)', () => {
  it('grows linearly with the shine up to +30 %', () => {
    expect(POLISH_MAX_BONUS).toBe(0.3);
    expect(polishedPrice(100, 0)).toBe(100);
    expect(polishedPrice(100, 0.5)).toBe(115);
    expect(polishedPrice(100, 1)).toBe(130);
    expect(polishedPrice(94, 0.9)).toBe(Math.round(94 * 1.27));
  });
  it('clamps the shine and ignores garbage', () => {
    expect(polishedPrice(100, 2)).toBe(130);
    expect(polishedPrice(100, -1)).toBe(100);
    expect(polishedPrice(100, Number.NaN)).toBe(100);
  });
  it('is offered from item POLISH_FROM', () => {
    expect(POLISH_FROM).toBe(50);
    expect(canPolish(49)).toBe(false);
    expect(canPolish(50)).toBe(true);
  });
});

describe('polishing in the state', () => {
  const finished = (n: number) => {
    const s = createState(7);
    s.restored = n - 1;
    startNextItem(s);
    completeItem(s);
    return s;
  };
  it('raises the sale price and counts the item once', () => {
    const s = finished(50);
    const base = basePrice(s);
    setPolish(s, 1);
    setPolish(s, 0.8); // a second result replaces the first, not counted again
    expect(s.stats.polished).toBe(1);
    expect(currentPrice(s)).toBe(polishedPrice(base, 0.8));
    const coins = s.economy.coins;
    sellCurrent(s);
    expect(s.economy.coins - coins).toBe(polishedPrice(base, 0.8));
  });
  it('does nothing before item 50, on an unfinished item, or with no shine', () => {
    const early = finished(49);
    setPolish(early, 1);
    expect(early.current?.polish).toBeUndefined();
    const s = createState(3);
    s.restored = 60;
    startNextItem(s);
    setPolish(s, 1);
    expect(s.current?.polish).toBeUndefined();
    const z = finished(55);
    setPolish(z, 0);
    expect(z.stats.polished).toBe(0);
    expect(currentPrice(z)).toBe(basePrice(z));
  });
});

describe('polishing intro', () => {
  it('has exactly one light intro item at #50 with its card', () => {
    const errors = introErrors(ITEMS, undefined, (k) => k === 'intro.polish' || k.startsWith('intro.'));
    expect(errors.filter((e) => e.startsWith('polish'))).toEqual([]);
    const it50 = ITEMS.filter((i) => i.intro === 'polish');
    expect(it50.map((i) => i.unlockAt)).toEqual([POLISH_FROM - 1]);
  });
  it('flags a sequence where #50 is not the polish intro item', () => {
    const seq = Array.from({ length: 50 }, () => 'cup');
    expect(introSequenceErrors(seq).some((e) => e.includes('polishing first offered'))).toBe(true);
  });
});
