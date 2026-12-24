// Remote Config (9.1): the keys, their defaults (the numbers of config.ts) and limits. Pure: values come in as strings
// or numbers from src/analytics/firebase.ts, a wrong or unknown one is dropped and the default stays — a typo in the
// console must not break the economy. The list with explanations is in docs/ANALYTICS.md.
import { DEFAULT_BALANCE, HELPERS, setBalance, SPECIAL_TOOLS, TOOLS, type Balance } from './config';

interface Num {
  def: number;
  min: number;
  max: number;
}

const num = (def: number, min: number, max: number): Num => ({ def, min, max });
const mul = num(1, 0.2, 5);
const B = DEFAULT_BALANCE;

/** The sponge is given, not sold. */
const SOLD_TOOLS = [...TOOLS, ...SPECIAL_TOOLS].filter((t) => t.cost > 0).map((t) => t.id);
const HELPER_IDS = HELPERS.map((h) => h.id);
const costs = (prefix: string, ids: string[], all: Record<string, number>) => Object.fromEntries(ids.map((id) => [`${prefix}_${id}`, num(all[id], 1, all[id] * 20)]));

/** Balance: every number has limits, outside of them the value is not taken. */
export const REMOTE_NUMBERS: Record<string, Num> = {
  item_price_mul: mul,
  ...costs('tool_cost', SOLD_TOOLS, B.toolCost),
  tool_level_cost_mul: mul,
  ...costs('helper_cost', HELPER_IDS, B.helperCost),
  helper_level_cost_mul: mul,
  helper_income_mul: mul,
  furniture_cost_mul: mul,
  golden_every: num(B.goldenEvery, 5, 200),
  golden_mul: num(B.goldenMul, 1, 20),
  polish_bonus: num(B.polishBonus, 0, 2),
  offline_cap_hours: num(B.offlineCapHours, 0.5, 24),
  offline_cap_furniture_hours: num(B.offlineCapFurnitureHours, 0, 6),
  offline_cap_max_hours: num(B.offlineCapMaxHours, 1, 24),
  order_coin_mul: num(B.orderCoinMul, 0.5, 10),
  order_shine: num(B.orderShine, 1, 30),
  order_wait_min: num(B.orderWaitMinutes, 1, 240),
  display_coins_per_hour: num(B.displayCoinsPerHour, 0, 5),
  display_shine_per_hour: num(B.displayShinePerHour, 0, 1),
};

/** Ads (10.1, the rules are in ads.ts): switches and frequencies. */
export const REMOTE_ADS = {
  ads_enabled: true,
  rewarded_sell_enabled: true,
  rewarded_offline_enabled: true,
  rewarded_boost_enabled: true,
  rewarded_boost_daily: 4,
  rewarded_boost_minutes: 30,
  interstitial_enabled: true,
  interstitial_from_item: 20,
  interstitial_every_items: 6,
  interstitial_gap_sec: 180,
  interstitial_after_buy_sec: 60,
};
export type AdsConfig = typeof REMOTE_ADS;

export interface RemoteValues {
  balance: Record<string, number>;
  ads: AdsConfig;
  /** Keys that came from the console and were taken. */
  taken: string[];
}

function asNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function asBool(v: unknown): boolean | null {
  if (v === true || v === 'true' || v === '1') return true;
  if (v === false || v === 'false' || v === '0') return false;
  return null;
}

export function parseRemote(raw: Record<string, unknown>): RemoteValues {
  const balance: Record<string, number> = {}, taken: string[] = [];
  for (const [key, d] of Object.entries(REMOTE_NUMBERS)) {
    const n = asNumber(raw[key]);
    const ok = n !== null && n >= d.min && n <= d.max;
    balance[key] = ok ? n : d.def;
    if (ok) taken.push(key);
  }
  const ads: Record<string, number | boolean> = { ...REMOTE_ADS };
  for (const [key, def] of Object.entries(REMOTE_ADS)) {
    const v = typeof def === 'boolean' ? asBool(raw[key]) : asNumber(raw[key]);
    if (v === null || (typeof v === 'number' && v < 0)) continue;
    ads[key] = v;
    taken.push(key);
  }
  return { balance, ads: ads as AdsConfig, taken };
}

export function toBalance(v: Record<string, number>): Balance {
  const cost = (prefix: string, ids: string[], all: Record<string, number>) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, v[`${prefix}_${id}`]])) });
  return {
    itemPriceMul: v.item_price_mul,
    toolCost: cost('tool_cost', SOLD_TOOLS, B.toolCost),
    toolLevelCostMul: v.tool_level_cost_mul,
    helperCost: cost('helper_cost', HELPER_IDS, B.helperCost),
    helperLevelCostMul: v.helper_level_cost_mul,
    helperIncomeMul: v.helper_income_mul,
    furnitureCostMul: v.furniture_cost_mul,
    goldenEvery: v.golden_every,
    goldenMul: v.golden_mul,
    polishBonus: v.polish_bonus,
    offlineCapHours: v.offline_cap_hours,
    offlineCapFurnitureHours: v.offline_cap_furniture_hours,
    offlineCapMaxHours: v.offline_cap_max_hours,
    orderCoinMul: v.order_coin_mul,
    orderShine: v.order_shine,
    orderWaitMinutes: v.order_wait_min,
    displayCoinsPerHour: v.display_coins_per_hour,
    displayShinePerHour: v.display_shine_per_hour,
  };
}

let current: RemoteValues = parseRemote({});

/** Before the game is created: takes the values from the console into the balance. `{}` — back to the defaults. */
export function applyRemote(raw: Record<string, unknown>): RemoteValues {
  current = parseRemote(raw);
  setBalance(toBalance(current.balance));
  return current;
}

/** Everything that can be set in the console. */
export const REMOTE_KEYS = [...Object.keys(REMOTE_NUMBERS), ...Object.keys(REMOTE_ADS)];

export const remoteValues = (): RemoteValues => current;
