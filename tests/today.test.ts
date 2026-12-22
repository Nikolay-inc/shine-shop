// The item of the day and the weekly set (7.2).
import { describe, expect, it } from 'vitest';
import {
  DAY_ITEM_FROM, DAY_ITEM_SHINE_MUL, ITEMS, LAYERS, SaveService, WEEKLY_FROM, WEEKLY_ITEMS, WEEKLY_REPEAT_SHINE, WEEKLY_THEMES, addDays, completeItem, createState, currentDef,
  currentShine, dayItemLayers, decorVariants, exclusiveVariants, HALL_DECOR, itemById, itemShine, makeDayItem, makeWeeklySet, placeDecor, sellCurrent, startDayItem, startNextItem, syncTodayState, themeItems,
  weekOf, weeklyLeft, type GameState,
} from '../src/core';

const DAY = '2026-12-22'; // a Tuesday
/** A player with `n` restored items who has seen everything open so far. */
const player = (n: number, seed = 1): GameState => {
  const s = createState(seed);
  s.restored = n;
  for (const i of ITEMS) if (i.unlockAt <= n) s.album[i.id] = { count: 1, best: 'common', golden: 0 };
  return s;
};
const finish = (s: GameState) => {
  const r = completeItem(s);
  sellCurrent(s);
  return r;
};

describe('item of the day', () => {
  it('opens after enough items, once a day, only forward in time', () => {
    const s = player(DAY_ITEM_FROM - 1);
    syncTodayState(s, DAY);
    expect(s.dayItem).toBeNull();
    s.restored = DAY_ITEM_FROM;
    syncTodayState(s, DAY);
    const first = s.dayItem!;
    expect(first.day).toBe(DAY);
    syncTodayState(s, addDays(DAY, -1));
    expect(s.dayItem).toBe(first);
    first.done = true;
    syncTodayState(s, DAY);
    expect(s.dayItem!.done).toBe(true);
    syncTodayState(s, addDays(DAY, 1));
    expect(s.dayItem).toMatchObject({ day: addDays(DAY, 1), done: false });
    // a clock set a year ahead and back: a new item tomorrow, not in a year
    syncTodayState(s, addDays(DAY, 365));
    syncTodayState(s, addDays(DAY, 2));
    syncTodayState(s, addDays(DAY, 3));
    expect(s.dayItem!.day).toBe(addDays(DAY, 3));
  });

  it('is a known item with at least the rare rarity; the days differ', () => {
    const known = ITEMS.slice(0, 20).map((i) => i.id);
    const days = Array.from({ length: 60 }, (_, i) => makeDayItem(addDays(DAY, i), known)!);
    for (const d of days) {
      expect(known).toContain(d.itemId);
      expect(['rare', 'epic']).toContain(d.rarity);
    }
    expect(new Set(days.map((d) => d.itemId)).size).toBeGreaterThan(10);
    const epic = days.filter((d) => d.rarity === 'epic').length;
    expect(epic).toBeGreaterThan(8);
    expect(epic).toBeLessThan(30);
  });

  it('has every layer already met and none that is still ahead', () => {
    for (const n of [30, 34, 35, 60]) {
      const l = dayItemLayers(n);
      for (const def of LAYERS) expect(!!l[def.id], `${def.id} at ${n}`).toBe(def.id === 'dust' || def.from <= n);
    }
  });

  it('puts the current item aside and gives it back unchanged', () => {
    const s = player(60);
    const before = { ...startNextItem(s), rarity: 'epic' as const, golden: true };
    s.current = { ...before };
    syncTodayState(s, DAY);
    expect(startDayItem(s)).toBe(true);
    expect(s.current).toMatchObject({ itemId: s.dayItem!.itemId, day: DAY, n: 61 });
    expect(currentDef(s.current!).layers).toEqual(dayItemLayers(60));
    expect(startDayItem(s)).toBe(false);
    completeItem(s);
    expect(currentShine(s)).toBe(itemShine(s.dayItem!.rarity, {}) * DAY_ITEM_SHINE_MUL);
    sellCurrent(s);
    expect(s.dayItem!.done).toBe(true);
    expect(s.stats.dayItems).toBe(1);
    expect(startNextItem(s)).toEqual({ ...before, n: 62 });
    expect(s.aside).toBeNull();
    expect(startDayItem(s)).toBe(false);
  });

  it('never takes the number of an item that introduces a layer', () => {
    const s = player(34); // the next one is № 35, the cracks
    s.dayItem = makeDayItem(DAY, Object.keys(s.album));
    startNextItem(s);
    expect(s.current!.itemId).toBe('metaljug');
    expect(startDayItem(s)).toBe(false);
    finish(s);
    expect(startDayItem(s)).toBe(true);
    // and the item set aside waits for the intro too
    const p = player(48);
    p.dayItem = makeDayItem(DAY, Object.keys(p.album));
    const kept = startNextItem(p).itemId;
    expect(startDayItem(p)).toBe(true);
    finish(p);
    expect(startNextItem(p).itemId).toBe('vase'); // № 50
    finish(p);
    expect(startNextItem(p).itemId).toBe(kept);
  });

  it('midnight during the cleaning: the new day’s item is not spent', () => {
    const s = player(60);
    startNextItem(s);
    syncTodayState(s, DAY);
    startDayItem(s);
    syncTodayState(s, addDays(DAY, 1));
    completeItem(s);
    expect(s.dayItem).toMatchObject({ day: addDays(DAY, 1), done: false });
  });
});

describe('weekly set', () => {
  it('weeks start on Monday', () => {
    expect(weekOf('2026-12-20')).toBe(weekOf('2026-12-14'));
    expect(weekOf('2026-12-21')).toBe(weekOf('2026-12-20') + 1);
    expect(weekOf('2027-01-03')).toBe(weekOf('2026-12-28'));
  });

  it('is always doable: 6 open items of one theme', () => {
    for (let n = WEEKLY_FROM; n < 2000; n += 37) {
      for (let w = 0; w < WEEKLY_THEMES.length; w++) {
        const set = makeWeeklySet(3000 + w, n, [])!;
        const theme = WEEKLY_THEMES.find((t) => t.id === set.theme)!;
        expect(new Set(set.items).size).toBe(WEEKLY_ITEMS);
        const open = themeItems(theme, n).map((i) => i.id);
        for (const id of set.items) expect(open).toContain(id);
      }
    }
  });

  it('the items come by themselves; the last one gives decor that can stand in any hall', () => {
    const s = player(300);
    syncTodayState(s, DAY);
    const set = s.weekly!;
    let reward = null, items = 0;
    while (!reward && items < 200) {
      startNextItem(s);
      reward = finish(s).weekly?.reward ?? null;
      items++;
    }
    expect(items).toBeLessThanOrEqual(8 * WEEKLY_ITEMS);
    expect(reward).toMatchObject({ theme: set.theme, isNew: true });
    expect(s.weekly!.done).toBe(true);
    const slot = HALL_DECOR.findIndex((_, i) => exclusiveVariants(i).includes(reward!.decor));
    const coins = s.economy.coins;
    for (const hall of ['workshop', 'sales', 'attic'] as const) expect(placeDecor(s, hall, slot, reward!.decor)).toEqual({ ok: true, bought: null });
    expect(s.economy.coins).toBe(coins);
    // decor of other sets is not sold
    const other = HALL_DECOR.map((_, i) => ({ i, v: exclusiveVariants(i).find((v) => v !== reward!.decor) })).find((x) => x.v)!;
    expect(placeDecor(s, 'workshop', other.i, other.v!)).toEqual({ ok: false, reason: 'locked' });
    for (let i = 0; i < 12; i++) for (const v of exclusiveVariants(i)) expect(decorVariants(i)).not.toContain(v);
  });

  it('an unfinished set stays for weeks; a done one is replaced from the next Monday', () => {
    const s = player(300);
    syncTodayState(s, DAY);
    const set = s.weekly!;
    syncTodayState(s, addDays(DAY, 40));
    expect(s.weekly).toBe(set);
    set.done = true;
    syncTodayState(s, DAY);
    expect(s.weekly).toBe(set);
    syncTodayState(s, '2026-12-27');
    expect(s.weekly).toBe(set);
    syncTodayState(s, '2026-12-28');
    expect(s.weekly!.week).toBe(set.week + 1);
  });

  it('every theme comes in six done weeks, then they come round again for shine', () => {
    const s = player(2000);
    const themes: string[] = [];
    for (let w = 0; w < 7; w++) {
      syncTodayState(s, addDays(DAY, w * 7));
      themes.push(s.weekly!.theme);
      for (const id of weeklyLeft(s.weekly)) {
        s.current = { itemId: id, rarity: 'common', golden: false, n: s.restored + 1, done: false };
        completeItem(s);
        sellCurrent(s);
      }
    }
    expect(new Set(themes.slice(0, 6)).size).toBe(6);
    expect(s.decor.exclusive.length).toBe(6);
    expect(s.stats.weeklyDone).toBe(7);
    expect(s.stats.shineFromWeekly).toBe(WEEKLY_REPEAT_SHINE);
  });

  it('survives a save; a broken record is dropped', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    const s = player(300);
    startNextItem(s);
    syncTodayState(s, DAY);
    startDayItem(s);
    s.weekly!.have.push(s.weekly!.items[0]);
    s.decor.exclusive.push('keys');
    const load = (state: unknown) => {
      kv.set('shine-shop/save', JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state }));
      return new SaveService(store).load().data.state;
    };
    const got = load(s);
    expect(got.dayItem).toEqual(s.dayItem);
    expect(got.weekly).toEqual(s.weekly);
    expect(got.aside).toEqual(s.aside);
    expect(got.current).toEqual(s.current);
    expect(got.decor.exclusive).toEqual(['keys']);
    const bad = load({ ...s, dayItem: { day: 'x' }, weekly: { week: 1, theme: 'nope', items: [] }, aside: { itemId: 'gone' } });
    expect([bad.dayItem, bad.weekly, bad.aside]).toEqual([null, null, null]);
  });

  it('every theme item exists and every reward is a decor of a real kind', () => {
    for (const t of WEEKLY_THEMES) {
      expect(themeItems(t, 1e6).length).toBeGreaterThanOrEqual(WEEKLY_ITEMS);
      expect(HALL_DECOR).toContain(t.kind);
    }
    expect(itemById('watch')).toBeTruthy();
  });
});
