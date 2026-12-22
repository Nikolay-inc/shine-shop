// The item of the day and the weekly set (7.2). Pure rules; the state's actions are in state.ts.
//
// Item of the day: once a local day a very dirty item the player already knows comes with every layer they have met
// and at least the «rare» rarity; its shine is ×3. A day without it costs nothing: tomorrow brings another one.
//
// Weekly set: 6 items of one theme; restoring any copy of them while the set is out ticks it off, and every
// WEEKLY_EVERY-th item is drawn from the set. The set has no deadline — an unfinished one stays as long as needed, a
// new one comes with the first Monday after it is done. The reward is a shop decor that is not sold; the themes
// rotate, so a missed one comes round again.
//
// The clock: only a later day (week) than the last one brings something new, a date from a clock that was set far
// ahead is pulled back to today — the same rules as the daily reward.
import { addDays, dayNum, isValidDay } from './calendar';
import { DAY_ITEM_EPIC, DAY_ITEM_LAYERS, ITEMS, LAYERS, WEEKLY_ITEMS, WEEKLY_THEMES, type ItemDef, type ItemLayers, type RarityId, type WeeklyTheme } from './config';

/** 0…1 from a text (FNV-1a + a final mix): the same day gives the same item. */
export function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The week's number (weeks start on Monday; 1970-01-01 was a Thursday). */
export const weekOf = (day: string) => Math.floor((dayNum(day) + 3) / 7);

// ---------------------------------------------------------------------------
// Item of the day

export interface DayItem {
  day: string;
  itemId: string;
  rarity: RarityId;
  done: boolean;
}

/** Every layer the player has already met (its intro item is behind), as heavy as it gets. */
export function dayItemLayers(restored: number): ItemLayers {
  const out: ItemLayers = { dust: DAY_ITEM_LAYERS.dust };
  for (const l of LAYERS) if (l.id !== 'dust' && restored >= l.from) out[l.id] = DAY_ITEM_LAYERS[l.id];
  return out;
}

/** The day's item, from the items the player has already restored (`known`): it never takes a new card's place. */
export function makeDayItem(day: string, known: readonly string[]): DayItem | null {
  const pool = ITEMS.filter((i) => known.includes(i.id));
  if (!pool.length) return null;
  const item = pool[Math.floor(hash01(`item:${day}`) * pool.length)];
  return { day, itemId: item.id, rarity: hash01(`rarity:${day}`) < DAY_ITEM_EPIC ? 'epic' : 'rare', done: false };
}

/** Whether `today` brings a new item of the day after `cur`. */
export const dayItemDue = (cur: DayItem | null, today: string) => !cur || today > cur.day;

// ---------------------------------------------------------------------------
// Weekly set

export interface WeeklySet {
  week: number;
  theme: string;
  items: string[];
  /** Restored ones. */
  have: string[];
  /** The reward is credited. */
  done: boolean;
}

export const weeklyTheme = (id: string): WeeklyTheme => WEEKLY_THEMES.find((t) => t.id === id)!;

/** The theme's items that are open. */
export const themeItems = (t: WeeklyTheme, restored: number): ItemDef[] =>
  ITEMS.filter((i) => i.unlockAt <= restored && (t.look ? i.look === t.look : i.collection === t.collection));

/**
 * The week's set: themes with enough open items, in rotation from the week's number; one whose decor the player does
 * not have yet goes first. null — no theme has enough items yet.
 */
export function makeWeeklySet(week: number, restored: number, owned: readonly string[]): WeeklySet | null {
  const n = WEEKLY_THEMES.length;
  const order = WEEKLY_THEMES.map((_, i) => WEEKLY_THEMES[(((week + i) % n) + n) % n]).filter((t) => themeItems(t, restored).length >= WEEKLY_ITEMS);
  const theme = order.find((t) => !owned.includes(t.decor)) ?? order[0];
  if (!theme) return null;
  const items = themeItems(theme, restored)
    .map((i) => ({ i, r: hash01(`week:${week}:${i.id}`) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, WEEKLY_ITEMS)
    .map(({ i }) => i)
    .sort((a, b) => a.unlockAt - b.unlockAt);
  return { week, theme: theme.id, items: items.map((i) => i.id), have: [], done: false };
}

/** A new set comes when there is none, or the last one is done and a new week has started. */
export const weeklyDue = (cur: WeeklySet | null, today: string) => !cur || (cur.done && weekOf(today) > cur.week);

/** The set's items still to restore. */
export const weeklyLeft = (w: WeeklySet | null): string[] => (w && !w.done ? w.items.filter((id) => !w.have.includes(id)) : []);

/** Dates from a clock that was set forward become today's. */
export function syncToday(day: DayItem | null, week: WeeklySet | null, today: string): void {
  if (day && day.day > addDays(today, 1)) day.day = today;
  if (week && week.week > weekOf(today) + 1) week.week = weekOf(today);
}

// ---------------------------------------------------------------------------
// Saves

export function normalizeDayItem(v: unknown): DayItem | null {
  const d = v as Partial<DayItem> | null | undefined;
  if (!d || typeof d !== 'object' || !isValidDay(d.day) || !ITEMS.some((i) => i.id === d.itemId)) return null;
  return { day: d.day, itemId: d.itemId!, rarity: d.rarity === 'epic' ? 'epic' : 'rare', done: !!d.done };
}

export function normalizeWeekly(v: unknown): WeeklySet | null {
  const w = v as Partial<WeeklySet> | null | undefined;
  if (!w || typeof w !== 'object' || !Number.isInteger(w.week) || !WEEKLY_THEMES.some((t) => t.id === w.theme) || !Array.isArray(w.items)) return null;
  const items = [...new Set(w.items)].filter((id) => ITEMS.some((i) => i.id === id));
  if (items.length !== WEEKLY_ITEMS) return null;
  const have = Array.isArray(w.have) ? items.filter((id) => w.have!.includes(id)) : [];
  return { week: w.week!, theme: w.theme!, items, have, done: !!w.done };
}
