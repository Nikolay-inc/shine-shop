// Game balance data. Pure data, no Three.js / DOM — shared by the game, tests and `npm run sim`.
// Display names live in src/i18n (item.<id>, tool.<id>, tool_short.<id>, tool_gen.<id>, skin.<id>, helper.<id>,
// helper_short.<id>, rarity.<id>); npm run i18n-check fails if an id here has no text.

export type ItemShape = 'coin' | 'key' | 'cup' | 'vase' | 'jug' | 'wrench' | 'kettle' | 'lantern' | 'watch' | 'camera';

// ---------- restoration layers ----------

export type LayerId = 'dust' | 'rust' | 'web' | 'sticker' | 'crack';
/** What the player does to remove a layer (the hand hint shows it). */
export type Gesture = 'rub' | 'swipe' | 'peel' | 'trace';
/** Things introduced to the player one by one: the layers and the polishing step. */
/** What an item can introduce: a layer, or polishing (an optional step after the auto-finish, not a layer). */
export type IntroId = LayerId | 'polish';

export interface LayerDef {
  id: LayerId;
  /** Which cleaning mask holds it: 0 = first (R dust, G rust), 1 = second (R web, G sticker, B crack). Alpha unused. */
  mask: 0 | 1;
  channel: 0 | 1 | 2;
  /** Removal speed per tool id (1 = full); a tool missing here does not remove the layer. */
  tools: Record<string, number>;
  gesture: Gesture;
  /**
   * Weight in the progress %. Surface layers (dust, rust) are the base, combined per texel as before.
   * Spot layers (web, stickers, cracks) take `weight` of the whole progress each, so the 97 % auto-finish
   * cannot skip them.
   */
  kind: 'surface' | 'spot';
  weight: number;
  /** Effort for sim: seconds per unit of the layer relative to BASE_CLEAN_SECONDS. */
  effort: number;
  /** Does a stronger tool (radius × strength) make it faster? A long swipe or a peel takes the same time with any tool. */
  usesPower: boolean;
  /** The first item number (1-based, the n-th item the player gets) that may have this layer. */
  from: number;
  /**
   * What is left after the gesture (stickers: a sticky trace) is rubbed off like dust of this thickness.
   * In the mask channel the gesture takes the layer to PEELED, rubbing the trace takes it from there to 1.
   */
  residue?: number;
}

/** Mask value of a peeled sticker: the paper is gone, the sticky trace is left (rubbed off from here to 1). */
export const PEELED = 0.5;

const ALL_TOOLS = (rate: number, except: Record<string, number> = {}) => ({ sponge: rate, brush: rate, washer: rate, laser: rate, ...except });

/** How fast a tool without rust ability scrubs the rust layer (relative). */
export const WEAK_RUST_MUL = 0.12;
/** Rust is a bit more work than dust per area. */
export const RUST_WEIGHT = 1.2;


export const LAYERS: LayerDef[] = [
  // dust and rust are rubbed off like before; the first item's hand hint teaches the gesture
  { id: 'dust', mask: 0, channel: 0, tools: ALL_TOOLS(1), gesture: 'rub', kind: 'surface', weight: 1, effort: 1, usesPower: true, from: 1 },
  { id: 'rust', mask: 0, channel: 1, tools: ALL_TOOLS(1, { sponge: WEAK_RUST_MUL }), gesture: 'rub', kind: 'surface', weight: 1, effort: RUST_WEIGHT, usesPower: true, from: 1 },
  // cobwebs in the nooks: one long sweep with any tool; amount = share of the visible surface (0.1–0.25)
  { id: 'web', mask: 1, channel: 0, tools: ALL_TOOLS(1), gesture: 'swipe', kind: 'spot', weight: 0.1, effort: 2.2, usesPower: false, from: 12 },
  // paper stickers on flat spots: hold and pull; the sticky trace is rubbed off like thick dust; amount = how many (1–3)
  { id: 'sticker', mask: 1, channel: 1, tools: ALL_TOOLS(1), gesture: 'peel', kind: 'spot', weight: 0.12, effort: 0.5, usesPower: false, from: 20, residue: 1.6 },
  // cracks: dark lines; only the putty brush fills them, along the line; amount = how many lines (1–3)
  { id: 'crack', mask: 1, channel: 2, tools: { putty: 1 }, gesture: 'trace', kind: 'spot', weight: 0.12, effort: 0.45, usesPower: false, from: 35 },
];

export const layerById = (id: LayerId): LayerDef => {
  const l = LAYERS.find((x) => x.id === id);
  if (!l) throw new Error(`unknown layer ${id}`);
  return l;
};

/**
 * Amount of each layer on an item: dust = thickness (1 = baseline, more = more passes), rust and web = share of the
 * surface, sticker and crack = how many stickers / crack lines (1–3).
 */
export type ItemLayers = Partial<Record<LayerId, number>> & { dust: number };

export interface ItemDef {
  id: string;
  /** Base sell price in coins (before rarity). */
  price: number;
  /** Which layers the item has and how much. */
  layers: ItemLayers;
  /** What the player meets for the first time on this item (it is then forced as item number `from`). */
  intro?: IntroId;
  /** Item becomes available after this many restored items. */
  unlockAt: number;
  /** Real-world size (largest dimension, cm): framing, pedestal scale, size label. */
  sizeCm: number;
  /** Procedural fallback shape (used only if the model cannot be loaded). */
  shape: ItemShape;
  /** glTF model key in public/models/manifest.json (CC0, Poly Haven). */
  model?: string;
  /** For sets (tea set, goblets): node names of the piece to show. */
  nodes?: string[];
  /** Base material look for the procedural fallback. */
  look: 'brass' | 'copper' | 'silver' | 'iron' | 'ceramic' | 'clay' | 'porcelain';
}

const TEA = 'tea_set_01_';

export const ITEMS: ItemDef[] = [
  { id: 'watch', price: 6, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 8, shape: 'watch', model: 'watch', look: 'silver' },
  { id: 'compass', price: 7, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 15, shape: 'watch', model: 'compass', look: 'brass' },
  { id: 'magnifier', price: 8, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 27, shape: 'key', model: 'magnifier', look: 'brass' },
  { id: 'elephant', price: 9, layers: { dust: 1.1 }, unlockAt: 0, sizeCm: 11, shape: 'vase', model: 'elephant', look: 'clay' },
  { id: 'teacup', price: 12, layers: { dust: 1.1, rust: 0.1 }, unlockAt: 3, sizeCm: 9, shape: 'cup', model: 'teaset', nodes: [`${TEA}cup_small_01`], look: 'porcelain' },
  { id: 'pliers', price: 16, layers: { dust: 1.0, rust: 0.45 }, unlockAt: 5, sizeCm: 18, shape: 'key', model: 'pliers', look: 'iron' },
  { id: 'sugarbowl', price: 19, layers: { dust: 1.2, rust: 0.1 }, unlockAt: 7, sizeCm: 11, shape: 'cup', model: 'teaset', nodes: [`${TEA}sugar_cup_01`, `${TEA}sugar_cup_01_lid`], look: 'porcelain' },
  { id: 'brassvase', price: 23, layers: { dust: 1.2, rust: 0.35 }, unlockAt: 9, sizeCm: 17, shape: 'vase', model: 'brassvase', look: 'brass' },
  // #12: cobwebs for the first time (light dust only), then light items with webs before mixing
  { id: 'goblet', price: 27, layers: { dust: 0.8, web: 0.2 }, intro: 'web', unlockAt: 11, sizeCm: 20, shape: 'vase', model: 'goblets', nodes: ['brass_goblet_01'], look: 'brass' },
  { id: 'hammer', price: 32, layers: { dust: 1.2, rust: 0.5 }, unlockAt: 14, sizeCm: 30, shape: 'wrench', model: 'hammer', look: 'iron' },
  { id: 'jug', price: 36, layers: { dust: 1.1, web: 0.15 }, unlockAt: 17, sizeCm: 28, shape: 'jug', model: 'jug', look: 'ceramic' },
  // #20: stickers for the first time
  { id: 'oilcan', price: 41, layers: { dust: 0.8, sticker: 1 }, intro: 'sticker', unlockAt: 19, sizeCm: 27, shape: 'kettle', model: 'oilcan', look: 'iron' },
  { id: 'wrench', price: 42, layers: { dust: 1.3, rust: 0.55 }, unlockAt: 23, sizeCm: 25, shape: 'wrench', model: 'wrench', look: 'iron' },
  { id: 'teapot', price: 48, layers: { dust: 1.2, web: 0.15, sticker: 1 }, unlockAt: 26, sizeCm: 20, shape: 'kettle', model: 'teaset', nodes: [`${TEA}teapot_01`, `${TEA}teapot_01_lid`], look: 'porcelain' },
  { id: 'binocular', price: 55, layers: { dust: 1.4, rust: 0.4, sticker: 2 }, unlockAt: 30, sizeCm: 20, shape: 'camera', model: 'binocular', look: 'brass' },
  // #35: cracks for the first time (the putty brush shows up in the shop then)
  { id: 'metaljug', price: 63, layers: { dust: 0.8, crack: 2 }, intro: 'crack', unlockAt: 34, sizeCm: 29, shape: 'jug', model: 'metaljug', look: 'copper' },
  { id: 'kettle', price: 72, layers: { dust: 1.5, rust: 0.45, web: 0.15 }, unlockAt: 38, sizeCm: 37, shape: 'kettle', model: 'kettle', look: 'brass' },
  { id: 'horse', price: 82, layers: { dust: 1.3, crack: 2 }, unlockAt: 43, sizeCm: 22, shape: 'vase', model: 'horse', look: 'copper' },
  // #50: polishing for the first time (a light item: the glaze shows the shine well)
  { id: 'vase', price: 94, layers: { dust: 0.8 }, intro: 'polish', unlockAt: 49, sizeCm: 44, shape: 'vase', model: 'vase', look: 'ceramic' },
  { id: 'lantern', price: 108, layers: { dust: 1.6, rust: 0.5, web: 0.2 }, unlockAt: 54, sizeCm: 29, shape: 'lantern', model: 'lantern', look: 'brass' },
  { id: 'camera', price: 124, layers: { dust: 1.7, rust: 0.45, sticker: 2, crack: 1 }, unlockAt: 60, sizeCm: 26, shape: 'camera', model: 'camera', look: 'brass' },
  { id: 'drill', price: 142, layers: { dust: 1.7, rust: 0.55, crack: 2 }, unlockAt: 67, sizeCm: 49, shape: 'wrench', model: 'drill', look: 'iron' },
  { id: 'microscope', price: 162, layers: { dust: 1.7, rust: 0.45, web: 0.15 }, unlockAt: 74, sizeCm: 40, shape: 'lantern', model: 'microscope', look: 'brass' },
  { id: 'mantelclock', price: 185, layers: { dust: 1.8, rust: 0.4, web: 0.15, sticker: 3 }, unlockAt: 82, sizeCm: 48, shape: 'camera', model: 'mantelclock', look: 'brass' },
  { id: 'oillamp', price: 212, layers: { dust: 1.8, rust: 0.5, web: 0.15, crack: 2 }, unlockAt: 90, sizeCm: 80, shape: 'lantern', model: 'oillamp', look: 'brass' },
  { id: 'chest', price: 245, layers: { dust: 1.9, rust: 0.5, web: 0.2, sticker: 3, crack: 3 }, unlockAt: 100, sizeCm: 96, shape: 'camera', model: 'chest', look: 'iron' },
];

/**
 * Polishing (3.4): an optional step after the auto-finish, from item number POLISH_FROM. The rag raises the shine
 * 0..1 (share of the visible surface polished); the price grows linearly up to +POLISH_MAX_BONUS.
 */
export const POLISH_FROM = 50;
export const POLISH_MAX_BONUS = 0.3;
/** Seconds of rubbing for a full shine (the sim; the game measures the real surface). */
export const POLISH_SECONDS = 8;
/** In the sim the average player polishes this share of the items (from POLISH_FROM), to POLISH_SIM_SHARE. */
export const POLISH_SIM_ITEMS = 0.5;
export const POLISH_SIM_SHARE = 0.9;

/** How many recent items are not repeated when choosing the next one. */
export const NO_REPEAT = 3;

export interface ToolDef {
  id: string;
  tier: number;
  cost: number;
  /** Brush radius relative to an item normalized to radius 1. */
  radius: number;
  /** Cleaning strength per pass. */
  strength: number;
}

/** The cleaning tools, bought in order (each one replaces the previous in hand). */
export const TOOLS: ToolDef[] = [
  { id: 'sponge', tier: 1, cost: 0, radius: 0.1, strength: 1.0 },
  { id: 'brush', tier: 2, cost: 55, radius: 0.1, strength: 1.5 },
  { id: 'washer', tier: 3, cost: 600, radius: 0.15, strength: 1.9 },
  { id: 'laser', tier: 4, cost: 3200, radius: 0.13, strength: 2.9 },
];

/**
 * «Кисть с замазкой»: not a cleaning tool and not in the chain above. Once bought, a stroke that starts on a crack
 * becomes a narrow putty stroke that fills the crack along the finger (nothing else); it is never "in hand".
 * In the shop from item number PUTTY_FROM (the crack layer's `from`).
 */
export const PUTTY: ToolDef = { id: 'putty', tier: 0, cost: 150, radius: 0.08, strength: 1 };
export const PUTTY_FROM = 35;
/** Tools outside the chain. */
export const SPECIAL_TOOLS: ToolDef[] = [PUTTY];

export interface SkinDef {
  id: string;
  cost: number;
  /** Tint for the tool cursor and stroke particles. */
  color: string;
  accent: string;
}

export const SKINS: SkinDef[] = [
  { id: 'classic', cost: 0, color: '#f4c27a', accent: '#8a5a2b' },
  { id: 'mint', cost: 300, color: '#8fe3c8', accent: '#2f7f6a' },
  { id: 'gold', cost: 2000, color: '#ffd84d', accent: '#a8740f' },
];

export interface HelperDef {
  id: string;
  unlockCost: number;
  /** Coins per second at level 1. */
  baseRate: number;
  /** Rate multiplier per upgrade level. */
  rateGrowth: number;
  /** Cost of the first upgrade (level 1 -> 2). */
  upgradeBase: number;
  upgradeGrowth: number;
  maxLevel: number;
  /** Seconds per visual cleaning cycle at level 1 (payout = rate * cycle). */
  cycle: number;
}

export const HELPERS: HelperDef[] = [
  { id: 'bench', unlockCost: 130, baseRate: 0.5, rateGrowth: 1.5, upgradeBase: 210, upgradeGrowth: 1.5, maxLevel: 12, cycle: 8 },
  { id: 'polisher', unlockCost: 1000, baseRate: 3, rateGrowth: 1.45, upgradeBase: 1400, upgradeGrowth: 1.6, maxLevel: 12, cycle: 6 },
];

export type RarityId = 'common' | 'rare' | 'epic';

export interface RarityDef {
  id: RarityId;
  chance: number;
  mul: number;
  color: string;
}

export const RARITIES: RarityDef[] = [
  { id: 'common', chance: 0.72, mul: 1, color: '#c9b8a0' },
  { id: 'rare', chance: 0.2, mul: 1.5, color: '#6fb6ff' },
  { id: 'epic', chance: 0.08, mul: 2.5, color: '#c58cff' },
];

/** One in GOLDEN_EVERY items is a golden find (shuffled bag: exactly 1 per block). */
export const GOLDEN_EVERY = 20;
export const GOLDEN_MUL = 5;

/** Offline income is capped at this many seconds. */
export const OFFLINE_CAP_SECONDS = 2 * 60 * 60;

/** A pause without frames shorter than this is credited quietly as helper work; longer goes through the offline window. */
export const OFFLINE_WINDOW_SECONDS = 60;

/** A session is continuous play with breaks shorter than this (seconds). */
export const SESSION_GAP_SECONDS = 30;

/** Animation step cap (seconds): a long frame must not make animations jump. Time accounting uses real time. */
export const MAX_ANIM_DT = 0.05;

/** Progress at which the item auto-finishes. */
export const AUTO_FINISH = 0.97;

/** Seconds a typical player needs to clean a baseline item (dust 1) with the sponge. Used by sim. */
export const BASE_CLEAN_SECONDS = 9;
/** Extra seconds per item: finish animation, before/after, sell tap. Used by sim. */
export const ITEM_OVERHEAD_SECONDS = 5;
