// The antique shop (stage 6.1) — data and pure rules, no state, no three/DOM: halls, furniture with four tiers,
// tier prices (shine, and coins for the last tier) and the small bonus each tier gives. Modelled on «Деревня 2.0»
// in Glowtrail (villageData.ts: BUILDINGS, buildingCost, BONUS, bonusesOf). The actions that spend currencies live
// in state.ts (upgradeFurniture); the economy model buys furniture with the same tables.
import { FURNITURE_COST_MUL } from './config';

export type HallId = 'workshop' | 'sales' | 'attic';

export interface HallDef {
  id: HallId;
  /** Restored items needed to open the hall (the workshop is open from the start). */
  unlockAt: number;
  /** Price multiplier of the hall's furniture (later halls cost more). */
  shineMul: number;
  coinMul: number;
}

/** Halls in swipe order. Names — i18n `hall.<id>`. */
export const HALLS: readonly HallDef[] = [
  { id: 'workshop', unlockAt: 0, shineMul: 1, coinMul: 1 },
  { id: 'sales', unlockAt: 25, shineMul: 1.6, coinMul: 4 },
  { id: 'attic', unlockAt: 60, shineMul: 2.4, coinMul: 12 },
];

/** Tiers: 0 «В пыли» → 1 «Восстановлено» → 2 «Улучшено» → 3 «Работа мастера». Names — i18n `tier.<n>`. */
export const FURNITURE_MAX_TIER = 3;

/**
 * Bonus kinds (summed over all furniture; the value of a piece is the one of its current tier, not a running sum):
 * toolPct — tool strength +%, helperPct — helper income +%, offlineHours — offline cap +hours (stage 5.3),
 * rarePct — rare and epic chances +% (relative), pricePct — sale price +%, displaySlots — showcase places (6.2).
 */
export type BonusKind = 'toolPct' | 'helperPct' | 'offlineHours' | 'rarePct' | 'pricePct' | 'displaySlots';
export const BONUS_KINDS: readonly BonusKind[] = ['toolPct', 'helperPct', 'offlineHours', 'rarePct', 'pricePct', 'displaySlots'];

export interface FurnitureDef {
  id: string;
  hall: HallId;
  /** Order in the hall (left to right in the diorama, cheapest first). */
  index: number;
  bonus: BonusKind;
  /** Bonus value at tiers 1, 2, 3. */
  values: readonly [number, number, number];
}

/** Base shine price of tier 1 by index in the hall; tier 2 = × TIER2_MUL, tier 3 = × TIER3_MUL (+ coins). */
export const TIER1_SHINE: readonly number[] = [6, 8, 10, 12, 15, 18, 21, 25];
export const TIER2_MUL = 2.5;
export const TIER3_MUL = 4;
/** Coins of tier 3 («Работа мастера») by index, × hall coinMul — the coin sink of the late game. */
export const TIER3_COINS: readonly number[] = [20000, 30000, 45000, 65000, 90000, 125000, 170000, 225000];

const F = (hall: HallId, list: readonly [string, BonusKind, readonly [number, number, number]][]): FurnitureDef[] =>
  list.map(([id, bonus, values], index) => ({ id, hall, index, bonus, values }));

/** Names — i18n `furniture.<id>`. Each hall has 8 pieces. */
export const FURNITURE: readonly FurnitureDef[] = [
  ...F('workshop', [
    ['bench', 'toolPct', [2, 3, 5]],
    ['sink', 'helperPct', [3, 6, 10]],
    ['lamp', 'offlineHours', [1, 2, 3]],
    ['pegboard', 'toolPct', [2, 3, 4]],
    ['vise', 'toolPct', [2, 3, 5]],
    ['chemcab', 'helperPct', [3, 6, 10]],
    ['shelf', 'helperPct', [2, 5, 8]],
    ['armchair', 'offlineHours', [1, 2, 3]],
  ]),
  ...F('sales', [
    ['counter', 'pricePct', [3, 5, 8]],
    ['case1', 'displaySlots', [1, 2, 3]],
    ['register', 'pricePct', [2, 4, 6]],
    ['case2', 'displaySlots', [1, 2, 3]],
    ['rug', 'helperPct', [2, 4, 6]],
    ['case3', 'displaySlots', [1, 2, 3]],
    ['chandelier', 'rarePct', [10, 20, 30]],
    ['case4', 'displaySlots', [1, 2, 3]],
  ]),
  ...F('attic', [
    ['boxes', 'pricePct', [2, 3, 5]],
    ['chests', 'rarePct', [10, 15, 25]],
    ['ladder', 'toolPct', [2, 3, 5]],
    ['round_window', 'helperPct', [2, 4, 6]],
    ['globe', 'rarePct', [5, 10, 15]],
    ['gramophone', 'helperPct', [2, 4, 6]],
    ['grandclock', 'toolPct', [2, 3, 5]],
    ['piano', 'pricePct', [3, 5, 8]],
  ]),
];

export const hallById = (id: HallId): HallDef => HALLS.find((h) => h.id === id)!;
export const furnitureById = (id: string): FurnitureDef | undefined => FURNITURE.find((f) => f.id === id);
export const hallFurniture = (hall: HallId): FurnitureDef[] => FURNITURE.filter((f) => f.hall === hall);

/** Showcase places before any furniture (6.2); the four showcases add up to 12 more. */
export const BASE_DISPLAY_SLOTS = 4;

export interface FurnitureCost {
  shine: number;
  coins: number;
}

/** Price of reaching `tier` (1–3): shine for every tier, coins too for «Работа мастера». */
export function furnitureCost(id: string, tier: number): FurnitureCost {
  const f = furnitureById(id)!;
  const h = hallById(f.hall);
  const t1 = TIER1_SHINE[f.index] * h.shineMul * FURNITURE_COST_MUL;
  if (tier <= 1) return { shine: Math.round(t1), coins: 0 };
  if (tier === 2) return { shine: Math.round(t1 * TIER2_MUL), coins: 0 };
  return { shine: Math.round(t1 * TIER3_MUL), coins: Math.round((TIER3_COINS[f.index] * h.coinMul * FURNITURE_COST_MUL) / 100) * 100 };
}

export const hallOpen = (hall: HallId, restored: number) => restored >= hallById(hall).unlockAt;

/** Tier of a piece in a furniture record (missing = 0, «В пыли»). */
export const tierOf = (furniture: Record<string, number>, id: string) => Math.max(0, Math.min(FURNITURE_MAX_TIER, Math.floor(furniture[id] ?? 0)));

/** Bonus value of a piece at a tier (0 at tier 0). */
export function bonusAt(id: string, tier: number): number {
  const f = furnitureById(id);
  return f && tier > 0 ? f.values[Math.min(FURNITURE_MAX_TIER, tier) - 1] : 0;
}

export type ShopBonuses = Record<BonusKind, number>;

/**
 * Showcase places (6.2) have fixed indices, so an item never moves when a showcase is upgraded: 0..3 — the counter
 * (always open), then three per showcase piece in its order (`DISPLAY_CASES`): place 4 + 3·k + j is open once showcase
 * k gives more than j places. `DISPLAY_PLACES_MAX` = 16.
 */
export const DISPLAY_CASES: readonly string[] = FURNITURE.filter((f) => f.bonus === 'displaySlots').map((f) => f.id);
export const DISPLAY_PER_CASE = 3;
export const DISPLAY_PLACES_MAX = BASE_DISPLAY_SLOTS + DISPLAY_CASES.length * DISPLAY_PER_CASE;

/** Where a place is: the counter, or showcase `index` (0-based in DISPLAY_CASES) and its slot there. */
export function displayPlaceInfo(place: number): { counter: true; slot: number } | { counter: false; caseId: string; index: number; slot: number } {
  if (place < BASE_DISPLAY_SLOTS) return { counter: true, slot: place };
  const k = Math.floor((place - BASE_DISPLAY_SLOTS) / DISPLAY_PER_CASE);
  return { counter: false, caseId: DISPLAY_CASES[k], index: k, slot: (place - BASE_DISPLAY_SLOTS) % DISPLAY_PER_CASE };
}

/** A place is open: the counter always, a showcase slot once its tier gives that many places. */
export function displayPlaceOpen(furniture: Record<string, number>, place: number): boolean {
  if (!(place >= 0 && place < DISPLAY_PLACES_MAX) || !Number.isInteger(place)) return false;
  const info = displayPlaceInfo(place);
  return info.counter || bonusAt(info.caseId, tierOf(furniture, info.caseId)) > info.slot;
}

/** The tier a showcase needs for one of its places (1..3). */
export function displayPlaceTier(place: number): number {
  const info = displayPlaceInfo(place);
  if (info.counter) return 0;
  const vals = furnitureById(info.caseId)!.values;
  return vals.findIndex((v) => v > info.slot) + 1;
}

/** All bonuses of the furniture record (displaySlots includes the base places). */
export function shopBonuses(furniture: Record<string, number>): ShopBonuses {
  const out = { toolPct: 0, helperPct: 0, offlineHours: 0, rarePct: 0, pricePct: 0, displaySlots: BASE_DISPLAY_SLOTS } as ShopBonuses;
  for (const f of FURNITURE) out[f.bonus] += bonusAt(f.id, tierOf(furniture, f.id));
  return out;
}

/** Restored pieces of a hall (tier ≥ 1) and pieces at «Работа мастера». */
export function hallProgress(furniture: Record<string, number>, hall: HallId): { restored: number; master: number; total: number } {
  const list = hallFurniture(hall);
  let restored = 0, master = 0;
  for (const f of list) {
    const t = tierOf(furniture, f.id);
    if (t >= 1) restored++;
    if (t >= FURNITURE_MAX_TIER) master++;
  }
  return { restored, master, total: list.length };
}
