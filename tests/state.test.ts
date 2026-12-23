import { describe, expect, it } from 'vitest';
import {
  GOLDEN_EVERY, PUTTY, addPendingOffline, collectPendingOffline, itemById, nextLockedItem, buyHelper, buySkin, buyTool, collectOffline, completeItem, createState, currentPrice, drawGolden,
  goals, helperById, helperCycle, peekNextItem, sellCurrent, startNextItem, tickHelpers, toolById,
} from '../src/core';

describe('golden bag', () => {
  it('gives exactly one golden find per 20 items', () => {
    const s = createState(7);
    for (let block = 0; block < 50; block++) {
      let n = 0;
      for (let i = 0; i < GOLDEN_EVERY; i++) if (drawGolden(s)) n++;
      expect(n).toBe(1);
    }
  });
  it('first item is never golden, common and a starter item', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = createState(seed);
      const c = startNextItem(s);
      expect(c.golden).toBe(false);
      expect(itemById(c.itemId).unlockAt).toBe(0);
      expect(c.rarity).toBe('common');
    }
  });
  it('does not show the same item again within 3 items', () => {
    const s = createState(5);
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      seen.push(startNextItem(s).itemId);
      completeItem(s);
      sellCurrent(s);
    }
    for (let i = 3; i < seen.length; i++) expect(seen.slice(i - 3, i)).not.toContain(seen[i]);
  });
});

describe('item loop', () => {
  it('complete → album → sell → coins', () => {
    const s = createState(1);
    startNextItem(s);
    expect(sellCurrent(s)).toBe(0); // not restored yet
    expect(completeItem(s).isNew).toBe(true);
    const price = currentPrice(s);
    expect(sellCurrent(s)).toBe(price);
    expect(s.economy.coins).toBe(price);
    expect(s.restored).toBe(1);
    expect(s.album[s.recent[0]].count).toBe(1);
    expect(s.current).toBeNull();
  });
});

describe('album', () => {
  it('keeps the best rarity and counts golden finds', () => {
    const s = createState(3);
    for (const [rarity, golden] of [['common', false], ['epic', true], ['rare', false]] as const) {
      s.current = { itemId: 'watch', rarity, golden, n: 1, done: false };
      completeItem(s);
      sellCurrent(s);
    }
    expect(s.album.watch).toEqual({ count: 3, best: 'epic', golden: 1 });
  });
});

describe('shop', () => {
  it('tools are bought in order and need coins', () => {
    const s = createState(1);
    s.freeTool = false; // the cat's gift (7.3): tests/tips.test.ts
    expect(buyTool(s, 'washer')).toEqual({ ok: false, reason: 'locked' });
    expect(buyTool(s, 'brush')).toEqual({ ok: false, reason: 'coins' });
    s.economy.coins = 1000;
    expect(buyTool(s, 'brush').ok).toBe(true);
    expect(s.tool).toBe('brush');
    expect(buyTool(s, 'brush')).toEqual({ ok: false, reason: 'owned' });
    expect(buyTool(s, 'washer').ok).toBe(true);
    expect(s.economy.coins).toBe(1000 - toolById('brush').cost - toolById('washer').cost);
  });
  it('the putty brush is in the shop from item #35, any tool in hand, and is never put in hand', () => {
    const s = createState(1);
    s.economy.coins = 1000;
    s.restored = 33;
    expect(buyTool(s, 'putty')).toEqual({ ok: false, reason: 'locked' });
    s.restored = 34; // the next item is #35
    expect(buyTool(s, 'putty')).toEqual({ ok: true, cost: PUTTY.cost });
    expect(s.tool).toBe('sponge');
    expect(s.toolsOwned).toContain('putty');
    expect(buyTool(s, 'putty')).toEqual({ ok: false, reason: 'owned' });
    // the chain is not affected: the brush is still the next one
    expect(buyTool(s, 'brush').ok).toBe(true);
  });
  it('skins cost coins', () => {
    const s = createState(1);
    s.economy.coins = 300;
    expect(buySkin(s, 'mint').ok).toBe(true);
    expect(s.skin).toBe('mint');
    expect(buySkin(s, 'gold')).toEqual({ ok: false, reason: 'coins' });
  });
  it('helpers: buy, upgrade, pay per cycle', () => {
    const s = createState(1);
    s.economy.coins = 10000;
    expect(buyHelper(s, 'bench').ok).toBe(true);
    expect(s.helpers.bench).toBe(1);
    const cycle = helperCycle(helperById('bench'), 1);
    expect(tickHelpers(s, cycle * 0.5)).toHaveLength(0);
    const before = s.economy.coins;
    const pay = tickHelpers(s, cycle * 0.5 + 0.001);
    expect(pay).toHaveLength(1);
    expect(s.economy.coins).toBe(before + pay[0].coins);
    expect(buyHelper(s, 'bench').ok).toBe(true);
    expect(s.helpers.bench).toBe(2);
  });
  it('tickHelpers without payouts returns the same empty array (no allocation per frame)', () => {
    const s = createState(1);
    s.helpers.bench = 1;
    expect(tickHelpers(s, 0.01)).toBe(tickHelpers(s, 0.01));
    expect(tickHelpers(s, 0.01)).toHaveLength(0);
  });
  it('offline collect adds coins and stats', () => {
    const s = createState(1);
    s.helpers.bench = 2;
    const got = collectOffline(s, 3 * 3600);
    expect(got).toBeGreaterThan(0);
    expect(s.economy.coins).toBe(got);
    expect(s.stats.coinsOffline).toBe(got);
  });
});

describe('pending offline reward (Б14)', () => {
  it('is not credited until collected, then exactly once', () => {
    const s = createState(1);
    s.helpers.bench = 2;
    s.economy.coins = 10;
    const p = addPendingOffline(s, 3600)!;
    expect(p.coins).toBeGreaterThan(0);
    expect(s.economy.coins).toBe(10);
    expect(collectPendingOffline(s)).toBe(p.coins);
    expect(s.economy.coins).toBe(10 + p.coins);
    expect(s.stats.coinsOffline).toBe(p.coins);
    expect(collectPendingOffline(s)).toBe(0);
    expect(s.economy.coins).toBe(10 + p.coins);
  });
  it('several gaps before collecting add up (each capped at 2 h)', () => {
    const s = createState(1);
    s.helpers.bench = 1;
    const a = addPendingOffline(s, 10 * 3600)!.coins;
    const b = addPendingOffline(s, 600)!.coins;
    expect(b).toBeGreaterThan(a);
    expect(s.pendingOffline!.seconds).toBe(7200 + 600);
  });
  it('nothing pending without helpers', () => {
    const s = createState(1);
    expect(addPendingOffline(s, 9999)).toBeNull();
    expect(s.pendingOffline).toBeNull();
  });
});

describe('goals', () => {
  // short names (Б10) are tool_short.<id> / helper_short.<id> in src/i18n — length checked in tests/i18n.test.ts
  it('name the next tool / helper by id and the same next item as the album (Б11)', () => {
    const s = createState(1);
    s.toolsOwned = ['sponge', 'brush'];
    expect(goals(s)[0]).toMatchObject({ kind: 'tool', id: 'washer' });
    s.toolsOwned = ['sponge', 'brush', 'washer', 'laser'];
    s.helpers.bench = 12;
    expect(goals(s)[0]).toMatchObject({ kind: 'helper', id: 'bath' });
    s.restored = 5;
    expect(goals(s)[1]).toMatchObject({ kind: 'album', id: nextLockedItem(5)!.id, need: nextLockedItem(5)!.unlockAt });
  });
  it('always show the next tool and the next album item', () => {
    const s = createState(1);
    const g = goals(s);
    expect(g.map((x) => x.kind)).toEqual(['tool', 'album']);
    expect(g[0].id).toBe('brush');
    expect(g[1].id).toBe('teacup');
    s.toolsOwned = ['sponge', 'brush', 'washer', 'laser'];
    s.restored = 33;
    expect(goals(s)[0].kind).toBe('helper');
    // from item #35 the putty brush is the tool goal until bought
    s.restored = 34;
    expect(goals(s)[0]).toMatchObject({ kind: 'tool', id: 'putty' });
    s.toolsOwned.push('putty');
    s.restored = 999;
    expect(goals(s)[0].kind).toBe('helper');
  });
});

describe('peekNextItem (9.3)', () => {
  it('tells the item that really comes and changes nothing', () => {
    const s = createState(77);
    startNextItem(s);
    for (let i = 0; i < 150; i++) {
      completeItem(s);
      const before = JSON.stringify(s);
      const next = peekNextItem(s);
      expect(JSON.stringify(s)).toBe(before);
      sellCurrent(s);
      expect(startNextItem(s)).toEqual(next);
    }
  });
});
