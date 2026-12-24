// Game state and pure actions (mutate state, return what happened). No Three.js, no DOM.
import { DISPLAY_PLACES_MAX, FURNITURE_MAX_TIER, displayPlaceOpen, furnitureById, furnitureCost, hallOpen, shopBonuses, tierOf, type FurnitureCost, type ShopBonuses } from './shop';
import { BOOST_MUL, COLLECTIONS, DAILY_FROM, DAY_ITEM_FROM, DAY_ITEM_SHINE_MUL, WEEKLY_EVERY, WEEKLY_FROM, WEEKLY_REPEAT_SHINE, type ItemLayers, DAILY_REWARDS, DAILY_SKIN_SHINE, DISPLAY_COINS_PER_HOUR, DISPLAY_SHINE_PER_HOUR, GOLDEN_EVERY, HELPERS, ITEMS, ORDER_WAIT_SECONDS, POLISH_FROM, SHINE_GOLDEN, SHINE_POLISH_BONUS, SKINS, SPECIAL_TOOLS, TOOLS, type CollectionId, type ItemDef, type RarityId, OFFLINE_WINDOW_SECONDS,
} from './config';
import {
  collectionCoins, collectionItems, collectionShine, itemShine, helperById, helperCost, helperCycle, helperRate, itemById, itemPrice, nextLockedItem,
  canPolish, introItemAt, offlineCapSeconds, offlineItems, totalHelperRate, rarityById, leveledTool, toolLevelCost, offlineEarnings, pickItem, unlockedItems, polishedPrice, rollRarity, specialAvailable, toolById,
} from './economy';
import { nextRandom } from './rng';
import { emptyAds, type AdState } from './ads';
import { dailyStatus, emptyDaily, type DailyState } from './daily';
import { dayItemDue, dayItemLayers, makeDayItem, makeWeeklySet, syncToday, weeklyDue, weeklyLeft, weeklyTheme, weekOf, type DayItem, type WeeklySet } from './today';
import { decorOwnKey, decorPrice, decorSlotKey, decorVariants, emptyDecor, exclusiveVariants, DECOR_SLOTS, type DecorCost, type DecorState } from './decor';
import type { HallId } from './shop';
import { makeOrder, orderCandidates, ORDER_SLOTS, pieceFits, REP_FURNITURE, REP_MAX_TIER, REP_TIER_SHINE, repTier, type Order, type OrderPiece } from './orders';

export interface CurrentItem {
  itemId: string;
  rarity: RarityId;
  golden: boolean;
  /** Sequential number of this item (1-based). */
  n: number;
  done: boolean;
  /** Epoch ms when the item appeared (for wallSeconds). */
  startedAt?: number;
  /** Seconds of actual cleaning: phase clean, no sheet or window open, tab visible. */
  activeSeconds?: number;
  /** Shine from polishing 0..1 (3.4; raises the price up to +30 %). */
  polish?: number;
  /** Restoring it gave a new album card (set by completeItem; doubles its shine). */
  newCard?: boolean;
  /** The item of the day (7.2): the day it belongs to; its shine is ×3. */
  day?: string;
  /** Its own layers instead of the item's (the item of the day is dirtier). */
  layers?: ItemLayers;
}

export interface AlbumEntry {
  count: number;
  best: RarityId;
  golden: number;
}

export interface Stats {
  coinsEarned: number;
  coinsFromItems: number;
  coinsFromHelpers: number;
  coinsOffline: number;
  playSeconds: number;
  sessions: number;
  /** Sum of active cleaning seconds over finished items and how many items it covers (average on the stats screen). */
  activeItemSeconds: number;
  timedItems: number;
  /** Items sold polished (3.4). */
  polished: number;
  /** Coins from collection rewards (4.2). */
  coinsFromCollections: number;
  coinsFromDisplay: number;
  /** Shine (5.1): earned in all and by source, spent. */
  shineEarned: number;
  shineFromItems: number;
  shineFromCollections: number;
  /** Showcases (6.2): coins and shine they earned while items stood there (selling them counts as items). */
  shineFromDisplay: number;
  shineSpent: number;
  /** Orders (6.3): handed over, coins and shine they paid; shine for reputation tiers. */
  ordersDone: number;
  coinsFromOrders: number;
  shineFromOrders: number;
  shineFromReputation: number;
  /** Decor variants bought (6.4). */
  decorBought: number;
  /** Daily reward (7.1): coins and shine it gave. */
  coinsFromDaily: number;
  shineFromDaily: number;
  /** Items of the day, weekly sets and the shine of repeated sets (7.2). */
  dayItems: number;
  weeklyDone: number;
  shineFromWeekly: number;
}

/** Currencies (save v2): coins — for tools, helpers, skins; shine — for the shop (from stage 5). */
export interface Economy {
  coins: number;
  shine: number;
}

export interface GameState {
  economy: Economy;
  restored: number;
  toolsOwned: string[];
  tool: string;
  /** Levels of owned tools above 1 (5.2); a missing entry is level 1. */
  toolLevels: Record<string, number>;
  skinsOwned: string[];
  skin: string;
  helpers: Record<string, number>;
  helperProgress: Record<string, number>;
  album: Record<string, AlbumEntry>;
  /** Collections already rewarded (4.2), in the order they were completed. */
  collections: CollectionId[];
  /** Position in the current golden bag and the slot holding the golden find. */
  bag: { pos: number; golden: number };
  rng: number;
  current: CurrentItem | null;
  /** Recently shown items (newest last) — not repeated. */
  recent: string[];
  stats: Stats;
  /** Session still open when the game was last saved (closed on the next start if the tab died). */
  session: OpenSession | null;
  /** Offline income waiting for the player to press «Забрать» (kept across reloads, credited exactly once). */
  pendingOffline: PendingOffline | null;
  /**
   * Hours the shop furniture adds to the offline cap (5.3; = shopBonuses().offlineHours, kept in step by
   * upgradeFurniture and the save normalizer): 2 h + this, up to 8 h.
   */
  workshopFurniture: number;
  /** Shop furniture tiers by id (6.1): missing = 0 «В пыли», up to 3 «Работа мастера». */
  furniture: Record<string, number>;
  /** Items on the showcases (6.2), by place index; null — a free place. */
  display: (DisplayItem | null)[];
  /** Showcase income not paid out yet (fractions of a coin and of shine). */
  displayAcc: { coins: number; shine: number };
  /** Customer orders (6.3): the board, seconds until a new customer per empty slot, the generator's own stream. */
  orders: OrderBoard;
  /** Reputation points (6.3) and the highest tier already paid for. */
  reputation: number;
  repTierPaid: number;
  /** Shop decor (6.4): bought variants per slot and what each slot shows. */
  decor: DecorState;
  /** The first furniture restore is free (6.4, the shop onboarding); false once used. */
  freeRestore: boolean;
  /** The cat's gifts (7.3): the first tool once it is affordable, the first order; false once used. */
  freeTool: boolean;
  freeOrder: boolean;
  /** Daily reward (7.1): the step of the week and the day of the last claim. */
  daily: DailyState;
  /** Seconds of the helper boost left (7.1): helpers work BOOST_MUL times faster while the game is open. */
  boost: number;
  /** Ads watched (10.1): the daily limit of the boost, when and after which item the last one was. */
  ads: AdState;
  /** Item of the day and weekly set (7.2); null — not open yet. */
  dayItem: DayItem | null;
  weekly: WeeklySet | null;
  /** The item put aside for the item of the day; it comes back right after it. */
  aside: CurrentItem | null;
}

export interface OrderBoard {
  slots: (Order | null)[];
  wait: number[];
  seq: number;
  rng: number;
}

/** An item standing on a showcase (6.2). */
export interface DisplayItem {
  itemId: string;
  rarity: RarityId;
  golden: boolean;
  polish?: number;
  /** Sale price when it was put there (selling later pays this). */
  price: number;
}

export interface PendingOffline {
  coins: number;
  /** Credited away time (each gap capped by offlineCap). */
  seconds: number;
  /** Items the helpers restored in that time (5.3; missing in older saves). */
  items?: number;
  /** The cap that applied, seconds (for «максимум N ч» in the window). */
  cap?: number;
  /** Showcases (6.2): shine they earned, and the part of `coins` they brought. */
  shine?: number;
  displayCoins?: number;
}

export interface OpenSession {
  /** Epoch ms of session_start. */
  startedAt: number;
  /** Epoch ms of the last moment the player was there (hide time, or the last save while visible). */
  lastActive: number;
}

export function createState(seed: number): GameState {
  const s: GameState = {
    economy: { coins: 0, shine: 0 },
    restored: 0,
    toolsOwned: [TOOLS[0].id],
    tool: TOOLS[0].id,
    toolLevels: {},
    skinsOwned: [SKINS[0].id],
    skin: SKINS[0].id,
    helpers: Object.fromEntries(HELPERS.map((h) => [h.id, 0])),
    helperProgress: Object.fromEntries(HELPERS.map((h) => [h.id, 0])),
    album: {},
    collections: [],
    bag: { pos: 0, golden: 0 },
    rng: seed >>> 0,
    current: null,
    recent: [],
    stats: { coinsEarned: 0, coinsFromItems: 0, coinsFromHelpers: 0, coinsOffline: 0, playSeconds: 0, sessions: 0, activeItemSeconds: 0, timedItems: 0, polished: 0, coinsFromCollections: 0, coinsFromDisplay: 0, shineEarned: 0, shineFromItems: 0, shineFromCollections: 0, shineFromDisplay: 0, shineSpent: 0, ordersDone: 0, coinsFromOrders: 0, shineFromOrders: 0, shineFromReputation: 0, decorBought: 0, coinsFromDaily: 0, shineFromDaily: 0, dayItems: 0, weeklyDone: 0, shineFromWeekly: 0, },
    session: null,
    pendingOffline: null,
    workshopFurniture: 0,
    furniture: {},
    display: [],
    displayAcc: { coins: 0, shine: 0 },
    orders: { slots: [], wait: [], seq: 0, rng: (seed ^ 0x5bd1e995) >>> 0 },
    reputation: 0,
    repTierPaid: 0,
    decor: emptyDecor(),
    freeRestore: true,
    freeTool: true,
    freeOrder: true,
    daily: emptyDaily(),
    boost: 0,
    ads: emptyAds(),
    dayItem: null,
    weekly: null,
    aside: null,
  };
  s.bag.golden = newGoldenSlot(s, true);
  return s;
}

/** Golden slot within a bag of GOLDEN_EVERY. The very first bag never makes item #1 golden. */
function newGoldenSlot(s: GameState, first = false): number {
  const lo = first ? 3 : 0;
  return lo + Math.floor(nextRandom(s) * (GOLDEN_EVERY - lo));
}

/** Draws the next value from the golden bag (exactly 1 golden per GOLDEN_EVERY items). */
export function drawGolden(s: GameState): boolean {
  const golden = s.bag.pos === s.bag.golden;
  s.bag.pos++;
  if (s.bag.pos >= GOLDEN_EVERY) {
    s.bag.pos = 0;
    s.bag.golden = newGoldenSlot(s);
  }
  return golden;
}

export function startNextItem(s: GameState): CurrentItem {
  // the item set aside for the item of the day comes back as it was drawn (its rarity and gold are not lost)
  if (s.aside && !introItemAt(s.restored + 1)) {
    s.current = { ...s.aside, n: s.restored + 1 };
    s.aside = null;
    return s.current;
  }
  // the draw happens anyway, so the random sequence does not depend on intros
  const r = nextRandom(s);
  const item = introItemAt(s.restored + 1) ?? newCardItem(s, r) ?? weeklyItem(s, r) ?? pickItem(s.restored, r, s.recent);
  const first = s.restored === 0;
  const rarity = first ? 'common' : rollRarity(nextRandom(s), bonuses(s).rarePct);
  const golden = drawGolden(s);
  s.current = { itemId: item.id, rarity, golden, n: s.restored + 1, done: false };
  s.recent = [...s.recent, item.id].slice(-6);
  return s.current;
}

/** Which item comes after the restored one: the same draw on a copy (9.3 — it is prepared in advance). */
export function peekNextItem(s: GameState): CurrentItem {
  return startNextItem(structuredClone(s));
}

/**
 * An unlocked item without an album card comes first (4.3): a new card arrives as soon as its item opens, so the
 * unlock curve sets the pace of new cards. Of several, the earliest unlocked; ties are drawn with `r`.
 */
export function newCardItem(s: GameState, r: number): ItemDef | null {
  const fresh = unlockedItems(s.restored).filter((i) => !s.album[i.id]);
  if (!fresh.length) return null;
  const first = Math.min(...fresh.map((i) => i.unlockAt));
  const pool = fresh.filter((i) => i.unlockAt === first);
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))];
}

/**
 * Marks the current item restored and adds it to the album. `isNew` — a new album card; `collection` — the card
 * completed its collection: the reward (coins and the collection's skin) is already credited.
 */
export function completeItem(s: GameState): { isNew: boolean; collection: CollectionReward | null; weekly: WeeklyTick | null } {
  const c = s.current;
  if (!c || c.done) return { isNew: false, collection: null, weekly: null };
  c.done = true;
  s.restored++;
  const order: RarityId[] = ['common', 'rare', 'epic'];
  const e = s.album[c.itemId];
  const isNew = !e;
  c.newCard = isNew;
  if (!e) s.album[c.itemId] = { count: 1, best: c.rarity, golden: c.golden ? 1 : 0 };
  else {
    e.count++;
    if (order.indexOf(c.rarity) > order.indexOf(e.best)) e.best = c.rarity;
    if (c.golden) e.golden++;
  }
  if (c.day && s.dayItem?.day === c.day) s.dayItem.done = true;
  if (c.day) s.stats.dayItems++;
  return { isNew, collection: isNew ? rewardCollection(s, itemById(c.itemId).collection) : null, weekly: tickWeekly(s, c.itemId) };
}

// ---------- item of the day and weekly set (7.2) ----------

/** Brings today's item and set when they are due (`today` — the player's local day). */
export function syncTodayState(s: GameState, today: string): void {
  syncToday(s.dayItem, s.weekly, today);
  if (s.restored >= DAY_ITEM_FROM && dayItemDue(s.dayItem, today)) s.dayItem = makeDayItem(today, Object.keys(s.album)) ?? s.dayItem;
  if (s.restored >= WEEKLY_FROM && weeklyDue(s.weekly, today)) s.weekly = makeWeeklySet(weekOf(today), s.restored, s.decor.exclusive) ?? s.weekly;
}

/**
 * Puts the item of the day on the stand; the current item is set aside and comes back after it. Not in the place of
 * an item that introduces a layer: its number is fixed (`false` — after this one).
 */
export function startDayItem(s: GameState): boolean {
  const d = s.dayItem;
  if (!d || d.done || s.current?.done || s.current?.day || introItemAt(s.restored + 1)) return false;
  if (s.current) s.aside = s.current;
  s.current = { itemId: d.itemId, rarity: d.rarity, golden: false, n: s.restored + 1, done: false, day: d.day, layers: dayItemLayers(s.restored) };
  return true;
}

/** The current item's definition with its own layers. */
export const currentDef = (c: CurrentItem): ItemDef => (c.layers ? { ...itemById(c.itemId), layers: c.layers } : itemById(c.itemId));

/** Every WEEKLY_EVERY-th item comes from the weekly set. */
function weeklyItem(s: GameState, r: number): ItemDef | null {
  const left = weeklyLeft(s.weekly);
  if (!left.length || (s.restored + 1) % WEEKLY_EVERY !== 0) return null;
  return itemById(left[Math.min(left.length - 1, Math.floor(r * left.length))]);
}

/** An item of the weekly set was restored; `reward` — it was the last one, the reward is credited. */
export interface WeeklyTick {
  have: number;
  total: number;
  reward: { theme: string; decor: string; isNew: boolean; shine: number } | null;
}

function tickWeekly(s: GameState, itemId: string): WeeklyTick | null {
  const w = s.weekly;
  if (!w || !weeklyLeft(w).includes(itemId)) return null;
  w.have.push(itemId);
  const tick: WeeklyTick = { have: w.have.length, total: w.items.length, reward: null };
  if (w.have.length < w.items.length) return tick;
  w.done = true;
  s.stats.weeklyDone++;
  const { decor } = weeklyTheme(w.theme);
  const isNew = !s.decor.exclusive.includes(decor);
  if (isNew) s.decor.exclusive.push(decor);
  else earnShine(s, WEEKLY_REPEAT_SHINE, 'weekly');
  tick.reward = { theme: w.theme, decor, isNew, shine: isNew ? 0 : WEEKLY_REPEAT_SHINE };
  return tick;
}

export interface CollectionReward {
  id: CollectionId;
  coins: number;
  shine: number;
  skin: string;
}

/** Album cards of a collection the player has, of how many. */
export function collectionProgress(s: GameState, id: CollectionId): { have: number; total: number; done: boolean } {
  const items = collectionItems(id);
  const have = items.filter((i) => s.album[i.id]).length;
  return { have, total: items.length, done: s.collections.includes(id) };
}

/** Credits the reward once, when every card of the collection is in the album. */
export function rewardCollection(s: GameState, id: CollectionId): CollectionReward | null {
  const p = collectionProgress(s, id);
  if (p.done || p.have < p.total) return null;
  const def = COLLECTIONS.find((x) => x.id === id)!;
  const coins = collectionCoins(id);
  const shine = collectionShine(id);
  s.collections.push(id);
  earn(s, coins, 'collections');
  earnShine(s, shine, 'collections');
  if (!s.skinsOwned.includes(def.skin)) s.skinsOwned.push(def.skin);
  return { id, coins, shine, skin: def.skin };
}

export function currentPrice(s: GameState): number {
  const c = s.current;
  if (!c) return 0;
  const base = basePrice(s);
  return c.polish ? polishedPrice(base, c.polish) : base;
}

/** Price before polishing (the «Продать сразу» button), with the shop's sale bonus (6.1). */
export function basePrice(s: GameState): number {
  const c = s.current;
  if (!c) return 0;
  const p = itemPrice(itemById(c.itemId), c.rarity, c.golden);
  const pct = bonuses(s).pricePct;
  return pct > 0 ? Math.round(p * (1 + pct / 100)) : p;
}

/** Polishing result for the finished current item (0..1); only from item POLISH_FROM. Counts it once in stats. */
export function setPolish(s: GameState, share: number): void {
  const c = s.current;
  if (!c || !c.done || !canPolish(c.n)) return;
  const k = Math.min(1, Math.max(0, share));
  if (!(k > 0)) return;
  if (!c.polish) s.stats.polished++;
  c.polish = k;
}

/** Shine the finished current item gives when sold (with its polish); 0 before it is restored. */
export function currentShine(s: GameState): number {
  const c = s.current;
  if (!c || !c.done) return 0;
  return itemShine(c.rarity, { isNew: c.newCard, golden: c.golden, polish: c.polish }) * (c.day ? DAY_ITEM_SHINE_MUL : 1);
}

/** Sells the finished current item: its price in coins and its shine (currentShine). Returns the coins. */
/** Sells the finished item; `mul` — coins ×2 for a video (10.1), the shine stays as it is. */
export function sellCurrent(s: GameState, mul = 1): number {
  const c = s.current;
  if (!c || !c.done) return 0;
  const price = currentPrice(s) * mul;
  earn(s, price, 'items');
  earnShine(s, currentShine(s), 'items');
  s.current = null;
  return price;
}

export type ShineSource = 'items' | 'collections' | 'display' | 'orders' | 'reputation' | 'daily' | 'weekly';

export function earnShine(s: GameState, amount: number, src: ShineSource) {
  if (!(amount > 0)) return;
  s.economy.shine += amount;
  s.stats.shineEarned += amount;
  if (src === 'items') s.stats.shineFromItems += amount;
  if (src === 'collections') s.stats.shineFromCollections += amount;
  if (src === 'display') s.stats.shineFromDisplay += amount;
  if (src === 'orders') s.stats.shineFromOrders += amount;
  if (src === 'reputation') s.stats.shineFromReputation += amount;
  if (src === 'daily') s.stats.shineFromDaily += amount;
  if (src === 'weekly') s.stats.shineFromWeekly += amount;
}

/** Pays `amount` of shine (the shop, stage 6). False if there is not enough — nothing changes then. */
export function spendShine(s: GameState, amount: number): boolean {
  if (!(amount > 0) || s.economy.shine < amount) return false;
  s.economy.shine -= amount;
  s.stats.shineSpent += amount;
  return true;
}

function earn(s: GameState, amount: number, src: 'items' | 'helpers' | 'offline' | 'collections' | 'display' | 'orders' | 'daily') {
  s.economy.coins += amount;
  s.stats.coinsEarned += amount;
  if (src === 'items') s.stats.coinsFromItems += amount;
  if (src === 'helpers') s.stats.coinsFromHelpers += amount;
  if (src === 'offline') s.stats.coinsOffline += amount;
  if (src === 'collections') s.stats.coinsFromCollections += amount;
  if (src === 'display') s.stats.coinsFromDisplay += amount;
  if (src === 'orders') s.stats.coinsFromOrders += amount;
  if (src === 'daily') s.stats.coinsFromDaily += amount;
}

// ---------- daily reward (7.1) ----------

/** The calendar is there: a few items are restored. */
export const dailyOpen = (s: GameState) => s.restored >= DAILY_FROM;
/** Today's reward waits for the player. */
export const dailyReady = (s: GameState, today: string) => dailyOpen(s) && dailyStatus(s.daily, today).ready;

/** The daily skin the player gets next, or null when all are owned. */
export const nextDailySkin = (s: GameState): string | null => SKINS.find((k) => k.daily && !s.skinsOwned.includes(k.id))?.id ?? null;

/** What a step of the week gives this player now. */
export interface DailyPrize {
  coins: number;
  shine: number;
  /** Seconds of the helper boost. */
  boost: number;
  skin: string | null;
}

export function dailyPrize(s: GameState, step: number): DailyPrize {
  const r = DAILY_REWARDS[step];
  let coins = 0;
  if (r.coins) {
    const open = unlockedItems(s.restored);
    const mean = open.reduce((a, i) => a + i.price, 0) / open.length;
    coins = Math.round(Math.max(r.coins.items * mean * (1 + bonuses(s).pricePct / 100), r.coins.minutes * 60 * helperIncome(s)));
  }
  const skin = r.skin ? nextDailySkin(s) : null;
  return { coins, shine: (r.shine ?? 0) + (r.skin && !skin ? DAILY_SKIN_SHINE : 0), boost: (r.boost ?? 0) * 60, skin };
}

/** Credits today's reward once; null if it is not there (claimed, the clock went back, the calendar is closed). */
export function claimDaily(s: GameState, today: string): (DailyPrize & { step: number }) | null {
  if (!dailyReady(s, today)) return null;
  const { step } = dailyStatus(s.daily, today);
  const prize = dailyPrize(s, step);
  if (prize.coins > 0) earn(s, prize.coins, 'daily');
  earnShine(s, prize.shine, 'daily');
  s.boost += prize.boost;
  if (prize.skin) s.skinsOwned.push(prize.skin);
  s.daily = { step: (step + 1) % DAILY_REWARDS.length, last: today, claims: s.daily.claims + 1 };
  return { step, ...prize };
}

/** Helper income now with the boost, coins per second (the header and the bubble). */
export const helperIncomeNow = (s: GameState) => helperIncome(s) * (s.boost > 0 ? BOOST_MUL : 1);

export type BuyResult = { ok: true; cost: number } | { ok: false; reason: 'owned' | 'coins' | 'locked' | 'max' };

/**
 * Tools are bought in order (губка → щётка → мойка → лазер). Buying selects it.
 * A special tool (the putty brush) is bought once it is in the shop and is never put in hand.
 */
/**
 * What a tool costs now: the first one of the chain is the cat's gift (7.3) — from the moment the player has earned
 * its price, so the first minutes keep their pace and the coins stay for the next purchase.
 */
export function toolPrice(s: GameState, t: (typeof TOOLS)[number]): number {
  return s.freeTool && t.tier > 1 && TOOLS.includes(t) && s.economy.coins >= t.cost ? 0 : t.cost;
}

export function buyTool(s: GameState, id: string): BuyResult {
  const t = toolById(id);
  if (s.toolsOwned.includes(id)) return { ok: false, reason: 'owned' };
  const special = SPECIAL_TOOLS.includes(t);
  if (special && !specialAvailable(t, s.restored)) return { ok: false, reason: 'locked' };
  const prev = special ? undefined : TOOLS.find((x) => x.tier === t.tier - 1);
  if (prev && !s.toolsOwned.includes(prev.id)) return { ok: false, reason: 'locked' };
  if (s.economy.coins < t.cost) return { ok: false, reason: 'coins' };
  const cost = toolPrice(s, t);
  s.economy.coins -= cost;
  s.toolsOwned.push(id);
  if (!special) {
    s.tool = id;
    s.freeTool = false;
  }
  return { ok: true, cost };
}

/** Level of a tool: 0 if not owned, else 1…TOOL_MAX_LEVEL. */
export function toolLevel(s: GameState, id: string): number {
  return s.toolsOwned.includes(id) ? Math.max(1, s.toolLevels[id] ?? 1) : 0;
}

/** The tool in hand with its level (radius and strength) — what the brush and the sim use. */
export function activeTool(s: GameState) {
  const t = leveledTool(toolById(s.tool), toolLevel(s, s.tool));
  const pct = bonuses(s).toolPct;
  return pct > 0 ? { ...t, strength: t.strength * (1 + pct / 100) } : t;
}

// ---------- the shop (6.1) ----------

/** Bonuses of the shop furniture (tool strength, helper income, offline hours, rarity, price, showcase places). */
export function bonuses(s: GameState): ShopBonuses {
  return shopBonuses(s.furniture);
}

/** Helper income multiplier from the furniture. */
export function helperMul(s: GameState): number {
  return 1 + bonuses(s).helperPct / 100;
}

/** Helper income now, coins per second, with the furniture bonus. */
export function helperIncome(s: GameState): number {
  return totalHelperRate(s.helpers) * helperMul(s);
}

export const furnitureTier = (s: GameState, id: string) => tierOf(s.furniture, id);

export type FurnitureResult = { ok: true; tier: number; cost: FurnitureCost } | { ok: false; reason: 'unknown' | 'locked' | 'max' | 'shine' | 'coins'; cost?: FurnitureCost };

/** Next tier of a piece of furniture: spends shine (and coins for «Работа мастера»); its bonus applies at once. */
export function upgradeFurniture(s: GameState, id: string): FurnitureResult {
  const f = furnitureById(id);
  if (!f) return { ok: false, reason: 'unknown' };
  if (!hallOpen(f.hall, s.restored)) return { ok: false, reason: 'locked' };
  const tier = furnitureTier(s, id);
  if (tier >= FURNITURE_MAX_TIER) return { ok: false, reason: 'max' };
  const cost = furnitureCostFor(s, id, tier + 1);
  if (s.economy.shine < cost.shine) return { ok: false, reason: 'shine', cost };
  if (s.economy.coins < cost.coins) return { ok: false, reason: 'coins', cost };
  spendShine(s, cost.shine);
  s.economy.coins -= cost.coins;
  s.furniture[id] = tier + 1;
  if (tier === 0) s.freeRestore = false;
  s.workshopFurniture = bonuses(s).offlineHours;
  addReputation(s, REP_FURNITURE * (tier + 1));
  return { ok: true, tier: tier + 1, cost };
}

/** What the next tier costs this player: the very first restore (tier 0 → 1) is free (6.4). */
export function furnitureCostFor(s: GameState, id: string, tier: number): FurnitureCost {
  if (tier === 1 && s.freeRestore) return { shine: 0, coins: 0 };
  return furnitureCost(id, tier);
}

// ---------- decor (6.4) ----------

export const decorPlaced = (s: GameState, hall: HallId, slot: number): string | null => s.decor.placed[decorSlotKey(hall, slot)] ?? null;
export const decorOwned = (s: GameState, hall: HallId, slot: number, variant: string) => s.decor.owned.includes(decorOwnKey(hall, slot, variant)) || (s.decor.exclusive.includes(variant) && exclusiveVariants(slot).includes(variant));

export type DecorResult =
  | { ok: true; bought: DecorCost | null }
  | { ok: false; reason: 'unknown' | 'locked' | 'shine' | 'coins'; cost?: DecorCost };

/**
 * Shows a variant in a slot: free if it was bought for that slot before, otherwise it is bought (shine or coins).
 * `variant` null clears the slot (free).
 */
export function placeDecor(s: GameState, hall: HallId, slot: number, variant: string | null): DecorResult {
  if (!Number.isInteger(slot) || slot < 0 || slot >= DECOR_SLOTS) return { ok: false, reason: 'unknown' };
  if (!hallOpen(hall, s.restored)) return { ok: false, reason: 'locked' };
  const key = decorSlotKey(hall, slot);
  if (variant === null) {
    delete s.decor.placed[key];
    return { ok: true, bought: null };
  }
  const index = decorVariants(slot).indexOf(variant);
  if (index < 0 && !exclusiveVariants(slot).includes(variant)) return { ok: false, reason: 'unknown' };
  if (decorOwned(s, hall, slot, variant)) {
    s.decor.placed[key] = variant;
    return { ok: true, bought: null };
  }
  if (index < 0) return { ok: false, reason: 'locked' }; // a weekly set gives it, it is not sold
  const cost = decorPrice(hall, index);
  if (cost.currency === 'shine') {
    if (!spendShine(s, cost.amount)) return { ok: false, reason: 'shine', cost };
  } else {
    if (s.economy.coins < cost.amount) return { ok: false, reason: 'coins', cost };
    s.economy.coins -= cost.amount;
  }
  s.decor.owned.push(decorOwnKey(hall, slot, variant));
  s.decor.placed[key] = variant;
  s.stats.decorBought++;
  return { ok: true, bought: cost };
}

/** The newest tool of the chain the player owns — the only one that can go up a level. */
export function newestTool(s: GameState) {
  return [...TOOLS].reverse().find((t) => s.toolsOwned.includes(t.id))!;
}

/**
 * Next level of the newest owned tool (5.2): the levels fill the time until the next tool, which stays the big step;
 * older tools keep the level they had. Does not change the tool in hand.
 */
export function upgradeTool(s: GameState, id: string): BuyResult & { level?: number } {
  const lvl = toolLevel(s, id);
  if (!lvl || newestTool(s).id !== id) return { ok: false, reason: 'locked' };
  const cost = toolLevelCost(toolById(id), lvl);
  if (!isFinite(cost)) return { ok: false, reason: 'max' };
  if (s.economy.coins < cost) return { ok: false, reason: 'coins' };
  s.economy.coins -= cost;
  s.toolLevels[id] = lvl + 1;
  return { ok: true, cost, level: lvl + 1 };
}

export function buySkin(s: GameState, id: string): BuyResult {
  const sk = SKINS.find((x) => x.id === id);
  if (!sk) throw new Error(`unknown skin ${id}`);
  if (s.skinsOwned.includes(id)) return { ok: false, reason: 'owned' };
  if (sk.collection || sk.daily || sk.pack) return { ok: false, reason: 'locked' }; // a reward or a part of the starter pack
  if (s.economy.coins < sk.cost) return { ok: false, reason: 'coins' };
  s.economy.coins -= sk.cost;
  s.skinsOwned.push(id);
  s.skin = id;
  return { ok: true, cost: sk.cost };
}

/** Buys a helper (level 0 → 1) or upgrades its speed. */
export function buyHelper(s: GameState, id: string): BuyResult {
  const def = helperById(id);
  const lvl = s.helpers[id] ?? 0;
  const cost = helperCost(def, lvl);
  if (!isFinite(cost)) return { ok: false, reason: 'max' };
  if (s.economy.coins < cost) return { ok: false, reason: 'coins' };
  s.economy.coins -= cost;
  s.helpers[id] = lvl + 1;
  return { ok: true, cost };
}

const NO_PAYOUTS: readonly { id: string; coins: number }[] = Object.freeze([]);

/** Advances helper work cycles; returns payouts (one per finished cycle). No payouts → a shared empty array (no allocation). */
export function tickHelpers(s: GameState, dt: number): readonly { id: string; coins: number }[] {
  let out: { id: string; coins: number }[] | null = null;
  let mul = 0;
  let t = dt;
  for (const def of HELPERS) {
    if (!(s.helpers[def.id] > 0)) continue;
    if (!mul) {
      mul = helperMul(s);
      // the boost (7.1) adds working time, so frames of any length give the same; it is spent only while someone works
      if (s.boost > 0) {
        const b = Math.min(dt, s.boost);
        s.boost -= b;
        t += b * (BOOST_MUL - 1);
      }
    }
    const lvl = s.helpers[def.id] ?? 0;
    if (lvl <= 0) continue;
    const cycle = helperCycle(def, lvl);
    let p = (s.helperProgress[def.id] ?? 0) + t;
    while (p >= cycle) {
      p -= cycle;
      const coins = Math.max(1, Math.round(helperRate(def, lvl) * mul * cycle));
      earn(s, coins, 'helpers');
      (out ??= []).push({ id: def.id, coins });
    }
    s.helperProgress[def.id] = p;
  }
  return out ?? NO_PAYOUTS;
}

/**
 * Adds the helpers' income for an away period to the pending offline reward (not to the coins yet).
 * Several gaps before the player collects add up. Returns the pending reward, or null if there is nothing.
 */
/**
 * The game is opened again: a break shorter than OFFLINE_WINDOW_SECONDS (a reload, a new language) is paid quietly, as
 * a hidden tab is; a longer one waits in the return window.
 */
export function creditReturn(s: GameState, secondsAway: number): void {
  if (secondsAway >= OFFLINE_WINDOW_SECONDS) return void addPendingOffline(s, secondsAway);
  tickHelpers(s, secondsAway);
  tickDisplay(s, secondsAway);
}

export function addPendingOffline(s: GameState, secondsAway: number): PendingOffline | null {
  const cap = offlineCap(s);
  const t = Math.max(0, Math.min(secondsAway, cap));
  // showcases (6.2) earn while away too, under the same cap
  const inc = displayIncome(s);
  const dCoins = Math.floor((inc.coins * t) / 3600);
  const dShine = Math.floor((inc.shine * t) / 3600);
  const coins = offlineEarnings(s.helpers, secondsAway, cap, helperMul(s)) + dCoins;
  if (coins <= 0 && dShine <= 0) return s.pendingOffline;
  const prev = s.pendingOffline;
  s.pendingOffline = {
    shine: (prev?.shine ?? 0) + dShine,
    displayCoins: (prev?.displayCoins ?? 0) + dCoins,
    coins: (prev?.coins ?? 0) + coins,
    seconds: (prev?.seconds ?? 0) + Math.max(0, Math.min(secondsAway, cap)),
    items: (prev?.items ?? 0) + offlineItems(s.helpers, secondsAway, cap),
    cap,
  };
  return s.pendingOffline;
}

/** The offline cap now, seconds: 2 h plus the workshop furniture (5.3). */
export function offlineCap(s: GameState): number {
  return offlineCapSeconds(s.workshopFurniture);
}

/**
 * «Забрать»: credits the pending offline reward once, × `mul` («×2 за ролик» — OFFLINE_AD_MUL, after the ad).
 * Returns the coins credited (0 if nothing was pending).
 */
export function collectPendingOffline(s: GameState, mul = 1): number {
  const p = s.pendingOffline;
  if (!p) return 0;
  s.pendingOffline = null;
  const coins = Math.floor(p.coins * Math.max(1, mul));
  earn(s, coins, 'offline');
  earnShine(s, Math.floor((p.shine ?? 0) * Math.max(1, mul)), 'display');
  return coins;
}

// ---------- showcases (6.2) ----------

/** Showcases stand in the sales hall: they open with it. */
export const displayOpen = (s: GameState) => hallOpen('sales', s.restored);

/** Places on the showcases now: 4 + the showcase furniture, up to 16. */
export const displayPlaces = (s: GameState) => bonuses(s).displaySlots;

/** Items standing on the showcases. */
export const displayCount = (s: GameState) => s.display.filter(Boolean).length;

/** Shine per hour of one item on a showcase. */
export function displayShineRate(d: Pick<DisplayItem, 'rarity' | 'golden' | 'polish'>): number {
  const k = Math.min(1, Math.max(0, d.polish ?? 0));
  return DISPLAY_SHINE_PER_HOUR * rarityById(d.rarity).shine * (d.golden ? SHINE_GOLDEN : 1) * (1 + SHINE_POLISH_BONUS * k);
}

/** Coins per hour of one item on a showcase. */
export const displayCoinRate = (d: Pick<DisplayItem, 'price'>) => d.price * DISPLAY_COINS_PER_HOUR;

/** All showcases together, per hour. */
export function displayIncome(s: GameState): { coins: number; shine: number } {
  let coins = 0, shine = 0;
  for (const d of s.display) {
    if (!d) continue;
    coins += displayCoinRate(d);
    shine += displayShineRate(d);
  }
  return { coins, shine };
}

/** The finished current item as it would stand on a showcase. */
export function currentDisplayItem(s: GameState): DisplayItem | null {
  const c = s.current;
  if (!c || !c.done) return null;
  return { itemId: c.itemId, rarity: c.rarity, golden: c.golden, polish: c.polish, price: currentPrice(s) };
}

export type DisplayResult = { ok: true; place: number; sold?: { item: DisplayItem; coins: number } } | { ok: false; reason: 'none' | 'closed' | 'place' };

/**
 * Puts the finished current item on a showcase place instead of selling it: it gives its shine now (as when sold),
 * the coins later — when it is sold from the showcase. A taken place is a replacement: the item there is sold.
 */
export function putOnDisplay(s: GameState, place: number): DisplayResult {
  const item = currentDisplayItem(s);
  if (!item) return { ok: false, reason: 'none' };
  if (!displayOpen(s)) return { ok: false, reason: 'closed' };
  if (!displayPlaceOpen(s.furniture, place)) return { ok: false, reason: 'place' };
  let sold: { item: DisplayItem; coins: number } | undefined;
  const old = s.display[place];
  if (old) sold = { item: old, coins: sellDisplay(s, place) };
  earnShine(s, currentShine(s), 'items');
  while (s.display.length <= place) s.display.push(null);
  s.display[place] = item;
  s.current = null;
  addReputation(s, rarityById(item.rarity).shine);
  return { ok: true, place, sold };
}

/** Sells the item on a showcase place at the price it had when put there. Returns the coins (0 — empty place). */
export function sellDisplay(s: GameState, place: number): number {
  const d = s.display[place];
  if (!d) return 0;
  s.display[place] = null;
  earn(s, d.price, 'items');
  return d.price;
}

/** The first free place, or the place of the cheapest item if all are taken (-1 — showcases closed). */
export function suggestPlace(s: GameState): number {
  if (!displayOpen(s)) return -1;
  let cheap = -1;
  for (let i = 0; i < DISPLAY_PLACES_MAX; i++) {
    if (!displayPlaceOpen(s.furniture, i)) continue;
    const d = s.display[i];
    if (!d) return i;
    if (cheap < 0 || d.price < s.display[cheap]!.price) cheap = i;
  }
  return cheap;
}

/** Showcase income for `dt` seconds: whole coins and shine are paid, fractions wait. Returns what was paid. */
export function tickDisplay(s: GameState, dt: number): { coins: number; shine: number } {
  if (!(dt > 0) || !s.display.length) return NO_DISPLAY_PAY;
  const inc = displayIncome(s);
  if (!inc.coins && !inc.shine) return NO_DISPLAY_PAY;
  const a = s.displayAcc;
  a.coins += (inc.coins * dt) / 3600;
  a.shine += (inc.shine * dt) / 3600;
  // a hair of slack: many small steps must add up to the same whole units as one long step
  const coins = Math.floor(a.coins + 1e-6), shine = Math.floor(a.shine + 1e-6);
  if (!coins && !shine) return NO_DISPLAY_PAY;
  a.coins = Math.max(0, a.coins - coins);
  a.shine = Math.max(0, a.shine - shine);
  earn(s, coins, 'display');
  earnShine(s, shine, 'display');
  return { coins, shine };
}
const NO_DISPLAY_PAY = Object.freeze({ coins: 0, shine: 0 });

/** Adds and collects at once (sim / tests). */
export function collectOffline(s: GameState, secondsAway: number): number {
  addPendingOffline(s, secondsAway);
  return collectPendingOffline(s);
}

export interface Goal {
  kind: 'tool' | 'helper' | 'album';
  /** Id of the tool / helper / item the goal is about (the UI names it: tool_short.<id>, helper_short.<id>, item.<id>). */
  id: string;
  have: number;
  need: number;
}

/** The nearest goals shown at the top: next tool (coins) and next album item (restored count). */
export function goals(s: GameState): Goal[] {
  const out: Goal[] = [];
  // the putty brush once it is in the shop (cheap, and cracks wait for it), else the next tool in the chain
  const nextTool = SPECIAL_TOOLS.find((t) => !s.toolsOwned.includes(t.id) && specialAvailable(t, s.restored)) ?? TOOLS.find((t) => !s.toolsOwned.includes(t.id));
  if (nextTool) out.push({ kind: 'tool', id: nextTool.id, have: Math.min(s.economy.coins, nextTool.cost), need: nextTool.cost });
  else {
    const h = HELPERS.map((d) => ({ d, c: helperCost(d, s.helpers[d.id] ?? 0) })).filter((x) => isFinite(x.c)).sort((a, b) => a.c - b.c)[0];
    if (h) out.push({ kind: 'helper', id: h.d.id, have: Math.min(s.economy.coins, h.c), need: h.c });
  }
  const next = nextLockedItem(s.restored);
  if (next) out.push({ kind: 'album', id: next.id, have: s.restored, need: next.unlockAt });
  return out;
}

export function albumCount(s: GameState): { have: number; total: number } {
  return { have: Object.keys(s.album).length, total: ITEMS.length };
}

// ---------- customer orders and reputation (6.3) ----------

/** Reputation tier now (0…REP_MAX_TIER). */
export function reputationTier(s: GameState): number {
  return repTier(s.reputation);
}

/**
 * Adds reputation; every tier reached for the first time pays its shine (REP_TIER_SHINE). Returns the tiers reached
 * with what they paid (for the toast and earn_shine).
 */
export function addReputation(s: GameState, points: number): { tier: number; shine: number }[] {
  if (!(points > 0)) return [];
  s.reputation += points;
  const out: { tier: number; shine: number }[] = [];
  const t = Math.min(repTier(s.reputation), REP_MAX_TIER);
  while (s.repTierPaid < t) {
    s.repTierPaid++;
    const shine = REP_TIER_SHINE[s.repTierPaid] ?? 0;
    earnShine(s, shine, 'reputation');
    out.push({ tier: s.repTierPaid, shine });
  }
  return out;
}

/** Orders come with the sales hall (a customer at the counter). */
export function ordersOpen(s: GameState): boolean {
  return hallOpen('sales', s.restored);
}

function newOrder(s: GameState): Order {
  const b = s.orders;
  return makeOrder(
    { restored: s.restored, tier: reputationTier(s), polishOpen: s.restored >= POLISH_FROM - 1, id: ++b.seq, others: b.slots },
    () => nextRandom(b),
  );
}

/**
 * Time for the order board: once the sales hall is open the board has ORDER_SLOTS orders; a handed-over order
 * leaves an empty slot that gets a new customer after ORDER_WAIT_SECONDS (counted while away too). Returns the
 * slots that got a new order.
 */
export function tickOrders(s: GameState, dt: number): number[] {
  if (!ordersOpen(s)) return [];
  const b = s.orders;
  const fresh: number[] = [];
  for (let i = 0; i < ORDER_SLOTS; i++) {
    if (b.slots.length <= i) b.slots.push(null);
    if (b.wait.length <= i) b.wait.push(0);
    if (b.slots[i]) continue;
    b.wait[i] = Math.max(0, b.wait[i] - Math.max(0, dt));
    if (b.wait[i] > 0) continue;
    b.slots[i] = newOrder(s);
    fresh.push(i);
  }
  return fresh;
}

/** The finished current item as an order piece. */
export function currentPiece(s: GameState): OrderPiece | null {
  const c = s.current;
  if (!c || !c.done) return null;
  return { itemId: c.itemId, rarity: c.rarity, golden: c.golden, polish: c.polish };
}

/** Orders on the board the finished current item fits and that still need it (slot indices). */
export function matchingOrders(s: GameState): number[] {
  const p = currentPiece(s);
  if (!p || !ordersOpen(s)) return [];
  const out: number[] = [];
  s.orders.slots.forEach((o, i) => {
    if (o && o.got.length < o.need && pieceFits(o, p)) out.push(i);
  });
  return out;
}

export type GiveResult = { ok: true; slot: number; order: Order; full: boolean } | { ok: false; reason: 'none' | 'fit' };

/**
 * Gives the finished current item to an order instead of selling it: its shine now (as when sold), the coins come
 * with the order's reward when it is handed over.
 */
export function giveToOrder(s: GameState, slot: number): GiveResult {
  const p = currentPiece(s);
  const o = s.orders.slots[slot];
  if (!p) return { ok: false, reason: 'none' };
  if (!o || o.got.length >= o.need || !pieceFits(o, p)) return { ok: false, reason: 'fit' };
  earnShine(s, currentShine(s), 'items');
  o.got.push(p);
  s.current = null;
  return { ok: true, slot, order: o, full: o.got.length >= o.need };
}

export type OrderDone = { ok: true; order: Order; tiers: { tier: number; shine: number }[] } | { ok: false };

/** The cat's gift (7.3): the first order is filled from its own shelf — hand it over with `completeOrder`. */
export function giftOrder(s: GameState, slot: number): boolean {
  const o = s.orders.slots[slot];
  if (!s.freeOrder || !o) return false;
  const item = orderCandidates(o, s.restored)[0];
  if (!item) return false;
  while (o.got.length < o.need) o.got.push({ itemId: item.id, rarity: o.rarity ?? 'common', golden: false, ...(o.kind === 'polish' && { polish: 1 }) });
  s.freeOrder = false;
  return true;
}

/** Hands a filled order over: coins, shine, reputation; the slot waits for a new customer. */
export function completeOrder(s: GameState, slot: number): OrderDone {
  const o = s.orders.slots[slot];
  if (!o || o.got.length < o.need) return { ok: false };
  s.orders.slots[slot] = null;
  s.orders.wait[slot] = ORDER_WAIT_SECONDS;
  s.freeOrder = false;
  earn(s, o.coins, 'orders');
  earnShine(s, o.shine, 'orders');
  s.stats.ordersDone++;
  const tiers = addReputation(s, o.rep);
  return { ok: true, order: o, tiers };
}
