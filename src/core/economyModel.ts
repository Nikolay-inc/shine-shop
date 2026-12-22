// Economy model for 14 days (5.1), after Glowtrail's economyModel: three player profiles play a few short sessions a
// day with offline income in between. No formulas of its own — it drives the real game actions (startNextItem,
// completeItem, setPolish, sellCurrent, buyTool / buyHelper, tickHelpers, collectOffline), so whatever changes in
// config.ts shows up here. npm run sim-economy prints it; the 2-hour pacing sim (npm run sim) shares playItem and
// the greedy purchases.
import { HELPERS, ITEM_OVERHEAD_SECONDS, OFFLINE_WINDOW_SECONDS, POLISH_FROM, POLISH_SECONDS, POLISH_SIM_ITEMS, POLISH_SIM_SHARE, SPECIAL_TOOLS, TOOLS, TURN_SECONDS } from './config';
import { FURNITURE, FURNITURE_MAX_TIER, hallOpen } from './shop';
import { dayFromNum } from './calendar';
import { canPolish, cleanSeconds, helperCost, specialAvailable, toolLevelCost } from './economy';
import {
  activeTool, currentDef, startDayItem, syncTodayState, claimDaily, type DailyPrize, buyHelper, buyTool, collectOffline, furnitureTier, furnitureCostFor, helperIncome, upgradeFurniture, newestTool, toolLevel, upgradeTool, completeItem, createState, currentShine, sellCurrent, setPolish, startNextItem, tickHelpers, tickDisplay, tickOrders, matchingOrders, giftOrder, giveToOrder, completeOrder, reputationTier, displayCount, displayIncome, currentDisplayItem, displayOpen, displayShineRate, putOnDisplay, suggestPlace,
  type CollectionReward, type GameState,
} from './state';

// ---------------------------------------------------------------------------
// Players

export type ProfileId = 'weak' | 'average' | 'strong';

export interface PlayStyle {
  /** Cleaning time relative to the average player (1.25 = a quarter slower). */
  speed: number;
  /** From item POLISH_FROM: the share of items polished and the shine they are polished to. */
  polishItems: number;
  polishShare: number;
}

export interface PlayerProfile extends PlayStyle {
  id: ProfileId;
  minutesPerDay: number;
  /** Hour of the day each session starts at (the day's minutes split evenly between them). */
  sessions: readonly number[];
}

/** The average player of the 2-hour pacing sim (npm run sim). */
export const SIM_PLAYER: PlayStyle = { speed: 1, polishItems: POLISH_SIM_ITEMS, polishShare: POLISH_SIM_SHARE };

export const PLAYER_PROFILES: readonly PlayerProfile[] = [
  { id: 'weak', minutesPerDay: 10, sessions: [9, 20], speed: 1.25, polishItems: 0.3, polishShare: 0.7 },
  { id: 'average', minutesPerDay: 25, sessions: [8, 13, 21], ...SIM_PLAYER },
  { id: 'strong', minutesPerDay: 60, sessions: [8, 12, 17, 22], speed: 0.85, polishItems: 0.8, polishShare: 1 },
];

export const ECON_DAYS = 14;
const DAY = 24 * 3600;

/**
 * Targets sim-economy fails on: in the first hour of play the wait for the next purchase or new card is at most
 * `firstHourGap` (weak and average); the average player has `cardsDay14` album cards after 14 days; the weak player
 * never goes longer than `wall` (real time) without a purchase or a new card. `seedShare` of the seeds must pass.
 */
export const ECON_TARGETS = {
  firstHour: 3600,
  firstHourGap: 300,
  cardsDay14: [45, 55] as const,
  wall: DAY,
  seedShare: 0.9,
};

// ---------------------------------------------------------------------------
// One item and the purchases (shared with the 2-hour sim)

/** Helpers work while the player cleans: whole-second ticks, like the game's frames add up to. */
export function workHelpers(s: GameState, seconds: number) {
  for (let left = seconds; left > 0; left -= 1) {
    const dt = Math.min(1, left);
    tickHelpers(s, dt);
    tickDisplay(s, dt);
    tickOrders(s, dt);
  }
}

/**
 * Whether the model puts the finished item on a showcase (6.2) and where (-1 — sell it): the first rare
 * find, then epic and golden ones, and only once their
 * coins barely matter for the next purchase; a free place takes one,
 * a full set of showcases swaps its weakest item (by shine per hour, then price) for a clearly better one.
 */
export function displayChoice(s: GameState): number {
  const item = currentDisplayItem(s);
  // the first find shows how showcases work; after that only epic and golden ones (rare ones are sold for coins)
  if (!item || !displayOpen(s)) return -1;
  const first = s.display.every((d) => !d) && s.stats.shineFromDisplay === 0;
  if (!first && item.rarity !== 'epic' && !item.golden) return -1;
  if (first && item.rarity === 'common' && !item.golden) return -1;
  // while its coins still matter for the next purchase, the item is sold
  const next = upgradeOptions(s)[0];
  if (next && item.price > next.cost * DISPLAY_PRICE_SHARE) return -1;
  const place = suggestPlace(s);
  const old = s.display[place];
  if (!old) return place;
  let weak = place;
  for (let i = 0; i < s.display.length; i++) {
    const d = s.display[i];
    if (!d) continue;
    const w = s.display[weak]!;
    if (displayShineRate(d) < displayShineRate(w) || (displayShineRate(d) === displayShineRate(w) && d.price < w.price)) weak = i;
  }
  const w = s.display[weak]!;
  const better = displayShineRate(item) > displayShineRate(w) || (displayShineRate(item) === displayShineRate(w) && item.price > w.price * DISPLAY_SWAP_PRICE);
  return better ? weak : -1;
}
/** The model shelves an item only if its price is at most this share of the cheapest purchase it is saving for. */
const DISPLAY_PRICE_SHARE = 0.1;
/** A same-shine item replaces a showcase item only if it is this much pricier. */
const DISPLAY_SWAP_PRICE = 1.5;

export interface ItemPlay {
  itemId: string;
  n: number;
  /** Seconds of play: cleaning (with the item's own overhead and turning) and polishing. */
  seconds: number;
  isNew: boolean;
  golden: boolean;
  polished: boolean;
  coins: number;
  shine: number;
  collection: CollectionReward | null;
  /** Put on a showcase instead of sold (6.2). */
  displayed?: boolean;
  /** Given to an order (6.3); `orderDone` — the order filled and handed over. */
  ordered?: boolean;
  orderDone?: boolean;
}

/** Puts the next item on the stand, cleans it, polishes it (from item 50, as the style says) and sells it. */
export function playItem(s: GameState, style: PlayStyle): ItemPlay {
  const cur = s.current?.day && !s.current.done ? s.current : startNextItem(s);
  // cracks take time only once the putty brush is bought (before that they do not count)
  const clean = (cleanSeconds(currentDef(cur), activeTool(s), s.toolsOwned) + ITEM_OVERHEAD_SECONDS + TURN_SECONDS) * style.speed;
  workHelpers(s, clean);
  const { isNew, collection } = completeItem(s);
  let polishT = 0;
  if (canPolish(cur.n) && s.stats.polished < (cur.n - (POLISH_FROM - 1)) * style.polishItems) {
    setPolish(s, style.polishShare);
    polishT = POLISH_SECONDS * style.polishShare * style.speed;
    workHelpers(s, polishT);
  }
  const polished = !!cur.polish;
  const shine = currentShine(s);
  // an order it fits takes it first (6.3); a filled order is handed over at once
  giftFirstOrder(s);
  const slot = matchingOrders(s)[0];
  if (slot !== undefined) {
    const g = giveToOrder(s, slot);
    let done = false, coins = 0;
    if (g.ok && g.full) {
      const r = completeOrder(s, slot);
      if (r.ok) {
        done = true;
        coins = r.order.coins;
      }
    }
    return { itemId: cur.itemId, n: cur.n, seconds: clean + polishT, isNew, golden: cur.golden, polished, coins, shine, collection, ordered: true, orderDone: done };
  }
  const place = displayChoice(s);
  let coins: number;
  if (place >= 0) {
    const r = putOnDisplay(s, place);
    coins = r.ok && r.sold ? r.sold.coins : 0;
  } else coins = sellCurrent(s);
  return { itemId: cur.itemId, n: cur.n, seconds: clean + polishT, isNew, golden: cur.golden, polished, coins, shine, collection, displayed: place >= 0 };
}

/** The cat closes the first order (7.3) as soon as the board opens. */
function giftFirstOrder(s: GameState): void {
  const slot = s.freeOrder ? s.orders.slots.findIndex(Boolean) : -1;
  if (slot >= 0 && giftOrder(s, slot)) completeOrder(s, slot);
}

export interface Upgrade {
  /** A new tool, a level of an owned tool (5.2) or a helper level (1 = buying it). */
  kind: 'tool' | 'level' | 'helper';
  id: string;
  /** Level after buying (new tools: 1). */
  level: number;
  cost: number;
}

/** Everything the player could buy now, cheapest first: the next tool, special tools in the shop, helper levels. */
export function upgradeOptions(s: GameState): Upgrade[] {
  const out: Upgrade[] = [];
  const nextTool = TOOLS.find((t) => !s.toolsOwned.includes(t.id));
  if (nextTool) out.push({ kind: 'tool', id: nextTool.id, level: 1, cost: nextTool.cost });
  for (const sp of SPECIAL_TOOLS) {
    if (s.toolsOwned.includes(sp.id) || !specialAvailable(sp, s.restored)) continue;
    out.push({ kind: 'tool', id: sp.id, level: 1, cost: sp.cost });
  }
  const top = newestTool(s);
  const lvl = toolLevel(s, top.id);
  const levelCost = toolLevelCost(top, lvl);
  if (isFinite(levelCost)) out.push({ kind: 'level', id: top.id, level: lvl + 1, cost: levelCost });
  for (const h of HELPERS) {
    const lvl = s.helpers[h.id] ?? 0;
    const cost = helperCost(h, lvl);
    if (isFinite(cost)) out.push({ kind: 'helper', id: h.id, level: lvl + 1, cost });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** Greedy player: buys the cheapest upgrade while it is affordable. Returns what was bought, in order. */
export function buyCheapest(s: GameState): Upgrade[] {
  const out: Upgrade[] = [];
  for (;;) {
    const u = upgradeOptions(s)[0];
    if (!u || u.cost > s.economy.coins) break;
    const r = u.kind === 'tool' ? buyTool(s, u.id) : u.kind === 'level' ? upgradeTool(s, u.id) : buyHelper(s, u.id);
    if (!r.ok) break;
    out.push(u);
  }
  return out;
}

export interface FurnitureBuy {
  id: string;
  tier: number;
  shine: number;
  coins: number;
}

/**
 * Shop furniture (6.1): the cheapest next tier (by shine) in the open halls, while shine and coins allow; the model
 * player restores the shop as soon as it can. Shared with scripts/sim.ts.
 */
export function buyFurniture(s: GameState): FurnitureBuy[] {
  const out: FurnitureBuy[] = [];
  for (;;) {
    let best: { id: string; tier: number; shine: number; coins: number } | null = null;
    for (const f of FURNITURE) {
      if (!hallOpen(f.hall, s.restored)) continue;
      const tier = furnitureTier(s, f.id);
      if (tier >= FURNITURE_MAX_TIER) continue;
      const c = furnitureCostFor(s, f.id, tier + 1);
      if (c.shine > s.economy.shine || c.coins > s.economy.coins) continue;
      if (!best || c.shine < best.shine) best = { id: f.id, tier: tier + 1, ...c };
    }
    if (!best || !upgradeFurniture(s, best.id).ok) break;
    out.push(best);
  }
  return out;
}

/** The daily reward (7.1) as soon as it is there; `day` — days since the start of the run. */
export const claimModelDaily = (s: GameState, day: number): (DailyPrize & { step: number }) | null => claimDaily(s, dayFromNum(MODEL_DAY0 + day));
const MODEL_DAY0 = 20_000;
/** The item of the day as soon as it comes, the weekly set along the way (7.2). */
export function modelToday(s: GameState, day: number): void {
  syncTodayState(s, dayFromNum(MODEL_DAY0 + day));
  startDayItem(s);
}

// ---------------------------------------------------------------------------
// 14 days

const BOUGHT = new Set<EconEvent['kind']>(['tool', 'level', 'helper', 'furniture']);

export interface EconEvent {
  /** Seconds of play so far and real time since day 1, 00:00. */
  play: number;
  at: number;
  /** When the session it happened in started (real time, like `at`). */
  session: number;
  /** Day, 1-based. */
  day: number;
  kind: 'tool' | 'level' | 'helper' | 'furniture' | 'card' | 'collection' | 'display' | 'order' | 'rep' | 'daily';
  id: string;
  level?: number;
  cost?: number;
}

export interface DaySummary {
  day: number;
  /** Totals at the end of the day. */
  playMinutes: number;
  items: number;
  cards: number;
  coins: number;
  coinsEarned: number;
  coinsOffline: number;
  shine: number;
  helperRate: number;
  /** Furniture tiers bought so far (6.1), of 72. */
  furniture: number;
  /** Items on showcases at the end of the day and their shine per hour (6.2). */
  displayed: number;
  displayShine: number;
  /** Orders handed over so far and the reputation tier (6.3). */
  orders: number;
  repTier: number;
  purchases: number;
}

export interface EconRun {
  profile: ProfileId;
  events: EconEvent[];
  days: DaySummary[];
  /** The longest wait (play seconds) for a purchase or a new card in the first hour of play. */
  firstHourGap: number;
  cards: number;
  /**
   * The longest real-time stretch without a purchase or a new card, between the starts of the sessions they came in
   * (one session with nothing new between two good ones = a day; two in a row = longer). And when it started.
   */
  wall: { seconds: number; from: number };
  state: GameState;
}

/** Plays `days` days of `p`'s sessions from a new game. */
export function simulateEconomy(p: PlayerProfile, seed = 42, days = ECON_DAYS): EconRun {
  const s = createState(seed);
  const events: EconEvent[] = [];
  const summaries: DaySummary[] = [];
  const len = (p.minutesPerDay * 60) / p.sessions.length;
  let play = 0;
  let lastEnd: number | null = null;
  let session = 0;
  let repSeen = 0;
  const push = (e: Omit<EconEvent, 'day' | 'session'>) => events.push({ ...e, session, day: Math.floor(e.at / DAY) + 1 });
  const buy = (at: number) => {
    for (const u of buyCheapest(s)) push({ play, at, kind: u.kind, id: u.id, level: u.level, cost: u.cost });
    for (const f of buyFurniture(s)) push({ play, at, kind: 'furniture', id: f.id, level: f.tier, cost: f.shine });
  };
  const daily = (d: number, at: number) => {
    const r = claimModelDaily(s, d);
    if (!r) return;
    push({ play, at, kind: 'daily', id: String(r.step + 1), cost: r.coins });
    buy(at);
  };
  for (let d = 0; d < days; d++) {
    for (const hour of p.sessions) {
      const start = Math.max(d * DAY + hour * 3600, lastEnd ?? 0);
      session = start;
      if (lastEnd !== null && start - lastEnd >= OFFLINE_WINDOW_SECONDS) {
        collectOffline(s, start - lastEnd);
        tickOrders(s, start - lastEnd);
        buy(start);
      }
      daily(d, start);
      let t = 0;
      while (t < len) {
        modelToday(s, d);
        const r = playItem(s, p);
        t += r.seconds;
        play += r.seconds;
        const at = start + t;
        if (r.isNew) push({ play, at, kind: 'card', id: r.itemId });
        if (r.displayed) push({ play, at, kind: 'display', id: r.itemId });
        if (r.orderDone) push({ play, at, kind: 'order', id: r.itemId });
        if (r.collection) push({ play, at, kind: 'collection', id: r.collection.id });
        daily(d, at);
        buy(at);
        for (let t = reputationTier(s); repSeen < t; ) push({ play, at, kind: 'rep', id: String(++repSeen) });
      }
      lastEnd = start + t;
    }
    summaries.push({
      day: d + 1,
      playMinutes: play / 60,
      items: s.restored,
      cards: Object.keys(s.album).length,
      coins: s.economy.coins,
      coinsEarned: s.stats.coinsEarned,
      coinsOffline: s.stats.coinsOffline,
      shine: s.stats.shineEarned,
      helperRate: helperIncome(s),
      furniture: FURNITURE.reduce((a, f) => a + furnitureTier(s, f.id), 0),
      displayed: displayCount(s),
      displayShine: displayIncome(s).shine,
      orders: s.stats.ordersDone,
      repTier: reputationTier(s),
      purchases: events.filter((e) => BOUGHT.has(e.kind)).length,
    });
  }
  // the first hour counts purchases and new cards only; the wall — anything new (an order, a reputation tier too)
  const progress = events.filter((e) => e.kind !== 'collection' && e.kind !== 'daily');
  const bought = events.filter((e) => BOUGHT.has(e.kind) || e.kind === 'card');
  return {
    profile: p.id,
    events,
    days: summaries,
    firstHourGap: maxGap(bought.filter((e) => e.play <= ECON_TARGETS.firstHour).map((e) => e.play), 0, ECON_TARGETS.firstHour),
    cards: Object.keys(s.album).length,
    wall: longestWall(progress.map((e) => e.session), days * DAY),
    state: s,
  };
}

/** The longest gap between sorted times, counting from `from` and up to `to`. */
export function maxGap(times: number[], from: number, to: number): number {
  const all = [from, ...times, to];
  let m = 0;
  for (let i = 1; i < all.length; i++) m = Math.max(m, all[i] - all[i - 1]);
  return m;
}

function longestWall(times: number[], end: number): { seconds: number; from: number } {
  const all = [0, ...times, end];
  let best = { seconds: 0, from: 0 };
  for (let i = 1; i < all.length; i++) if (all[i] - all[i - 1] > best.seconds) best = { seconds: all[i] - all[i - 1], from: all[i - 1] };
  return best;
}

export interface TargetCheck {
  profile: ProfileId;
  what: 'firstHourGap' | 'cardsDay14' | 'wall';
  ok: boolean;
  value: number;
}

/** The targets that apply to a run (see ECON_TARGETS). */
export function checkTargets(r: EconRun): TargetCheck[] {
  const out: TargetCheck[] = [];
  if (r.profile !== 'strong') out.push({ profile: r.profile, what: 'firstHourGap', ok: r.firstHourGap <= ECON_TARGETS.firstHourGap, value: r.firstHourGap });
  if (r.profile === 'average') {
    const [lo, hi] = ECON_TARGETS.cardsDay14;
    out.push({ profile: r.profile, what: 'cardsDay14', ok: r.cards >= lo && r.cards <= hi, value: r.cards });
  }
  if (r.profile === 'weak') out.push({ profile: r.profile, what: 'wall', ok: r.wall.seconds <= ECON_TARGETS.wall, value: r.wall.seconds });
  return out;
}
