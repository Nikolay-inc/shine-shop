// Game balance data. Pure data, no Three.js / DOM — shared by the game, tests and `npm run sim`.
// `export let` — numbers Remote Config may change before the game starts (`setBalance` at the end of the file, keys and
// limits in remote.ts). Read them when needed; do not copy them into a module constant.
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

/** Album sets (4.2). The order is the order of the album tabs. */
export type CollectionId = 'clocks' | 'tea' | 'workshop' | 'sea' | 'living';
export interface CollectionDef {
  id: CollectionId;
  /** Skin given for the complete set (the coins: collectionCoins in economy.ts). */
  skin: string;
}
export const COLLECTIONS: CollectionDef[] = [
  { id: 'clocks', skin: 'clockwork' },
  { id: 'tea', skin: 'porcelain' },
  { id: 'workshop', skin: 'oak' },
  { id: 'sea', skin: 'marine' },
  { id: 'living', skin: 'velvet' },
];
export const COLLECTION_SIZE = 12;
/** Coins for a complete set: this share of the base prices of its items. */
export const COLLECTION_REWARD_SHARE = 0.5;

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
  /** Album set the item belongs to (4.2): 5 collections of 12. */
  collection: CollectionId;
  /** Base material look for the procedural fallback. */
  look: 'brass' | 'copper' | 'silver' | 'iron' | 'ceramic' | 'clay' | 'porcelain';
}

const TEA = 'tea_set_01_';

export const ITEMS: ItemDef[] = [
  { id: 'watch', collection: 'clocks', price: 6, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 8, shape: 'watch', model: 'watch', look: 'silver' },
  { id: 'compass', collection: 'sea', price: 7, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 15, shape: 'watch', model: 'compass', look: 'brass' },
  { id: 'magnifier', collection: 'clocks', price: 8, layers: { dust: 1.0 }, unlockAt: 0, sizeCm: 27, shape: 'key', model: 'magnifier', look: 'brass' },
  { id: 'elephant', collection: 'living', price: 9, layers: { dust: 1.1 }, unlockAt: 0, sizeCm: 11, shape: 'vase', model: 'elephant', look: 'clay' },
  { id: 'teacup', collection: 'tea', price: 12, layers: { dust: 1.1, rust: 0.1 }, unlockAt: 4, sizeCm: 9, shape: 'cup', model: 'teaset', nodes: [`${TEA}cup_small_01`], look: 'porcelain' },
  { id: 'pliers', collection: 'workshop', price: 16, layers: { dust: 1.0, rust: 0.45 }, unlockAt: 5, sizeCm: 18, shape: 'key', model: 'pliers', look: 'iron' },
  { id: 'sugarbowl', collection: 'tea', price: 19, layers: { dust: 1.2, rust: 0.1 }, unlockAt: 7, sizeCm: 11, shape: 'cup', model: 'teaset', nodes: [`${TEA}sugar_cup_01`, `${TEA}sugar_cup_01_lid`], look: 'porcelain' },
  { id: 'brassvase', collection: 'living', price: 23, layers: { dust: 1.2, rust: 0.35 }, unlockAt: 9, sizeCm: 17, shape: 'vase', model: 'brassvase', look: 'brass' },
  // #12: cobwebs for the first time (light dust only), then light items with webs before mixing
  { id: 'goblet', collection: 'tea', price: 27, layers: { dust: 0.8, web: 0.2 }, intro: 'web', unlockAt: 11, sizeCm: 20, shape: 'vase', model: 'goblets', nodes: ['brass_goblet_01'], look: 'brass' },
  { id: 'hammer', collection: 'workshop', price: 32, layers: { dust: 1.2, rust: 0.5 }, unlockAt: 14, sizeCm: 30, shape: 'wrench', model: 'hammer', look: 'iron' },
  { id: 'jug', collection: 'tea', price: 36, layers: { dust: 1.1, web: 0.15 }, unlockAt: 17, sizeCm: 28, shape: 'jug', model: 'jug', look: 'ceramic' },
  // #20: stickers for the first time
  { id: 'oilcan', collection: 'workshop', price: 41, layers: { dust: 0.8, sticker: 1 }, intro: 'sticker', unlockAt: 19, sizeCm: 27, shape: 'kettle', model: 'oilcan', look: 'iron' },
  { id: 'wrench', collection: 'workshop', price: 42, layers: { dust: 1.3, rust: 0.55 }, unlockAt: 23, sizeCm: 25, shape: 'wrench', model: 'wrench', look: 'iron' },
  { id: 'teapot', collection: 'tea', price: 48, layers: { dust: 1.2, web: 0.15, sticker: 1 }, unlockAt: 26, sizeCm: 20, shape: 'kettle', model: 'teaset', nodes: [`${TEA}teapot_01`, `${TEA}teapot_01_lid`], look: 'porcelain' },
  { id: 'binocular', collection: 'sea', price: 55, layers: { dust: 1.4, rust: 0.4, sticker: 2 }, unlockAt: 30, sizeCm: 20, shape: 'camera', model: 'binocular', look: 'brass' },
  // #35: cracks for the first time (the putty brush shows up in the shop then)
  { id: 'metaljug', collection: 'tea', price: 63, layers: { dust: 0.8, crack: 2 }, intro: 'crack', unlockAt: 34, sizeCm: 29, shape: 'jug', model: 'metaljug', look: 'copper' },
  { id: 'kettle', collection: 'tea', price: 72, layers: { dust: 1.5, rust: 0.45, web: 0.15 }, unlockAt: 38, sizeCm: 37, shape: 'kettle', model: 'kettle', look: 'brass' },
  { id: 'horse', collection: 'living', price: 82, layers: { dust: 1.3, crack: 2 }, unlockAt: 43, sizeCm: 22, shape: 'vase', model: 'horse', look: 'copper' },
  // #50: polishing for the first time (a light item: the glaze shows the shine well)
  { id: 'vase', collection: 'living', price: 94, layers: { dust: 0.8 }, intro: 'polish', unlockAt: 49, sizeCm: 44, shape: 'vase', model: 'vase', look: 'ceramic' },
  { id: 'lantern', collection: 'sea', price: 108, layers: { dust: 1.6, rust: 0.5, web: 0.2 }, unlockAt: 58, sizeCm: 29, shape: 'lantern', model: 'lantern', look: 'brass' },
  { id: 'camera', collection: 'clocks', price: 124, layers: { dust: 1.7, rust: 0.45, sticker: 2, crack: 1 }, unlockAt: 66, sizeCm: 26, shape: 'camera', model: 'camera', look: 'brass' },
  { id: 'drill', collection: 'workshop', price: 142, layers: { dust: 1.7, rust: 0.55, crack: 2 }, unlockAt: 74, sizeCm: 49, shape: 'wrench', model: 'drill', look: 'iron' },
  { id: 'microscope', collection: 'clocks', price: 162, layers: { dust: 1.7, rust: 0.45, web: 0.15 }, unlockAt: 82, sizeCm: 40, shape: 'lantern', model: 'microscope', look: 'brass' },
  { id: 'mantelclock', collection: 'clocks', price: 185, layers: { dust: 1.8, rust: 0.4, web: 0.15, sticker: 3 }, unlockAt: 90, sizeCm: 48, shape: 'camera', model: 'mantelclock', look: 'brass' },
  { id: 'oillamp', collection: 'living', price: 212, layers: { dust: 1.8, rust: 0.5, web: 0.15, crack: 2 }, unlockAt: 97, sizeCm: 80, shape: 'lantern', model: 'oillamp', look: 'brass' },
  { id: 'chest', collection: 'sea', price: 245, layers: { dust: 1.9, rust: 0.5, web: 0.2, sticker: 3, crack: 3 }, unlockAt: 104, sizeCm: 96, shape: 'camera', model: 'chest', look: 'iron' },
  // stage 4.1: 34 more (Poly Haven, docs/models.md); prices and unlockAt are provisional until the 4.3 curve
  { id: 'wallclock', collection: 'clocks', price: 262, layers: { dust: 1.6, web: 0.2, sticker: 1 }, unlockAt: 111, sizeCm: 32, shape: 'watch', model: 'wallclock', look: 'brass' },
  { id: 'woodplate', collection: 'tea', price: 279, layers: { dust: 1.5, crack: 2 }, unlockAt: 118, sizeCm: 27, shape: 'coin', model: 'woodplate', look: 'clay' },
  { id: 'tape', collection: 'workshop', price: 297, layers: { dust: 1.6, rust: 0.5, sticker: 1 }, unlockAt: 125, sizeCm: 17, shape: 'watch', model: 'tape', look: 'iron' },
  { id: 'woodlantern', collection: 'sea', price: 316, layers: { dust: 1.7, rust: 0.45, web: 0.25 }, unlockAt: 132, sizeCm: 53, shape: 'lantern', model: 'woodlantern', look: 'iron' },
  { id: 'candlestick', collection: 'living', price: 337, layers: { dust: 1.6, web: 0.2, crack: 1 }, unlockAt: 139, sizeCm: 22, shape: 'vase', model: 'candlestick', look: 'clay' },
  { id: 'spectacles', collection: 'clocks', price: 359, layers: { dust: 1.5, rust: 0.3 }, unlockAt: 147, sizeCm: 16, shape: 'key', model: 'spectacles', look: 'silver' },
  { id: 'enamelpot', collection: 'tea', price: 382, layers: { dust: 1.7, rust: 0.35, sticker: 2, crack: 1 }, unlockAt: 154, sizeCm: 26, shape: 'kettle', model: 'enamelpot', look: 'ceramic' },
  { id: 'handplane', collection: 'workshop', price: 407, layers: { dust: 1.8, rust: 0.55, web: 0.15 }, unlockAt: 161, sizeCm: 33, shape: 'wrench', model: 'handplane', look: 'iron' },
  { id: 'signallamp', collection: 'sea', price: 434, layers: { dust: 1.7, rust: 0.5, sticker: 1 }, unlockAt: 172, sizeCm: 15, shape: 'lantern', model: 'signallamp', look: 'iron' },
  { id: 'frame', collection: 'living', price: 462, layers: { dust: 1.7, web: 0.2, sticker: 2 }, unlockAt: 182, sizeCm: 25, shape: 'camera', model: 'frame', look: 'brass' },
  { id: 'cassette', collection: 'clocks', price: 492, layers: { dust: 1.8, sticker: 3 }, unlockAt: 192, sizeCm: 24, shape: 'camera', model: 'cassette', look: 'iron' },
  { id: 'woodbowl', collection: 'tea', price: 524, layers: { dust: 1.7, web: 0.2, crack: 2 }, unlockAt: 203, sizeCm: 13, shape: 'cup', model: 'woodbowl', look: 'clay' },
  { id: 'hacksaw', collection: 'workshop', price: 558, layers: { dust: 1.7, rust: 0.6 }, unlockAt: 216, sizeCm: 50, shape: 'wrench', model: 'hacksaw', look: 'iron' },
  { id: 'bucket', collection: 'sea', price: 594, layers: { dust: 1.9, web: 0.25, crack: 2 }, unlockAt: 227, sizeCm: 55, shape: 'jug', model: 'bucket', look: 'clay' },
  { id: 'ceramicvase', collection: 'living', price: 633, layers: { dust: 1.7, sticker: 2, crack: 2 }, unlockAt: 240, sizeCm: 40, shape: 'vase', model: 'ceramicvase', look: 'ceramic' },
  { id: 'multimeter', collection: 'clocks', price: 674, layers: { dust: 1.8, rust: 0.35, sticker: 2 }, unlockAt: 254, sizeCm: 28, shape: 'camera', model: 'multimeter', look: 'iron' },
  { id: 'brasspan', collection: 'tea', price: 718, layers: { dust: 1.8, rust: 0.5 }, unlockAt: 268, sizeCm: 45, shape: 'cup', model: 'brasspan', look: 'brass' },
  { id: 'hatchet', collection: 'workshop', price: 764, layers: { dust: 1.8, rust: 0.6, web: 0.15 }, unlockAt: 282, sizeCm: 29, shape: 'wrench', model: 'hatchet', look: 'iron' },
  { id: 'fishknife', collection: 'sea', price: 814, layers: { dust: 1.7, rust: 0.5, sticker: 1 }, unlockAt: 296, sizeCm: 22, shape: 'key', model: 'fishknife', look: 'silver' },
  { id: 'horsehead', collection: 'living', price: 867, layers: { dust: 1.8, web: 0.2, crack: 2 }, unlockAt: 310, sizeCm: 42, shape: 'vase', model: 'horsehead', look: 'clay' },
  { id: 'videocam', collection: 'clocks', price: 923, layers: { dust: 1.8, rust: 0.3, sticker: 2 }, unlockAt: 324, sizeCm: 14, shape: 'camera', model: 'videocam', look: 'iron' },
  { id: 'elkettle', collection: 'tea', price: 983, layers: { dust: 1.8, rust: 0.4, sticker: 2 }, unlockAt: 380, sizeCm: 32, shape: 'kettle', model: 'elkettle', look: 'silver' },
  { id: 'mousetrap', collection: 'workshop', price: 1047, layers: { dust: 1.8, rust: 0.4, web: 0.3 }, unlockAt: 445, sizeCm: 10, shape: 'key', model: 'mousetrap', look: 'clay' },
  { id: 'dagger', collection: 'sea', price: 1115, layers: { dust: 1.8, rust: 0.55, crack: 1 }, unlockAt: 520, sizeCm: 35, shape: 'key', model: 'dagger', look: 'silver' },
  { id: 'sungka', collection: 'living', price: 1188, layers: { dust: 1.9, web: 0.2, crack: 2 }, unlockAt: 605, sizeCm: 60, shape: 'camera', model: 'sungka', look: 'clay' },
  { id: 'instrument', collection: 'clocks', price: 1265, layers: { dust: 1.9, rust: 0.45, sticker: 3 }, unlockAt: 700, sizeCm: 41, shape: 'camera', model: 'instrument', look: 'iron' },
  { id: 'blowtorch', collection: 'workshop', price: 1347, layers: { dust: 1.9, rust: 0.5, sticker: 1 }, unlockAt: 805, sizeCm: 26, shape: 'kettle', model: 'blowtorch', look: 'brass' },
  { id: 'searchlight', collection: 'sea', price: 1435, layers: { dust: 1.9, rust: 0.5, web: 0.2 }, unlockAt: 920, sizeCm: 25, shape: 'lantern', model: 'searchlight', look: 'iron' },
  { id: 'bust', collection: 'living', price: 1528, layers: { dust: 1.9, web: 0.2, crack: 3 }, unlockAt: 1045, sizeCm: 51, shape: 'vase', model: 'bust', look: 'porcelain' },
  { id: 'phoneclock', collection: 'clocks', price: 1627, layers: { dust: 1.9, rust: 0.4, web: 0.2, sticker: 2 }, unlockAt: 1180, sizeCm: 50, shape: 'camera', model: 'phoneclock', look: 'brass' },
  { id: 'toolbox', collection: 'workshop', price: 1733, layers: { dust: 1.9, rust: 0.6, sticker: 3 }, unlockAt: 1325, sizeCm: 40, shape: 'camera', model: 'toolbox', look: 'iron' },
  { id: 'hat', collection: 'sea', price: 1846, layers: { dust: 2.0, web: 0.3, sticker: 1 }, unlockAt: 1480, sizeCm: 35, shape: 'cup', model: 'hat', look: 'clay' },
  { id: 'ukulele', collection: 'living', price: 1966, layers: { dust: 1.9, web: 0.25, sticker: 2, crack: 2 }, unlockAt: 1645, sizeCm: 53, shape: 'key', model: 'ukulele', look: 'clay' },
  { id: 'megaphone', collection: 'sea', price: 2093, layers: { dust: 2.0, rust: 0.5, sticker: 2, crack: 1 }, unlockAt: 1820, sizeCm: 37, shape: 'lantern', model: 'megaphone', look: 'iron' },
];

/**
 * Polishing (3.4): an optional step after the auto-finish, from item number POLISH_FROM. The rag raises the shine
 * 0..1 (share of the visible surface polished); the price grows linearly up to +POLISH_MAX_BONUS.
 */
export const POLISH_FROM = 50;

/** Models loaded ahead of time (4.1): at the start only the first 8 items, the rest as they open. */
export const PRELOAD_ITEMS = 8;
export let POLISH_MAX_BONUS = 0.3;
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
  /** Cost of level 2 (5.2); every next level costs TOOL_LEVEL_GROWTH times more. 0 — the tool has no levels. */
  levelCost: number;
}

/**
 * Tool levels (5.2): every tool of the chain goes up to TOOL_MAX_LEVEL; each level adds TOOL_LEVEL_RADIUS of the
 * radius and TOOL_LEVEL_STRENGTH of the strength (of level 1). Buying the next tool stays the big step: it starts at
 * level 1 and already beats the previous one at its top level (a test checks it).
 */
export const TOOL_MAX_LEVEL = 5;
export const TOOL_LEVEL_RADIUS = 0.02;
export const TOOL_LEVEL_STRENGTH = 0.05;
export const TOOL_LEVEL_GROWTH = 1.9;

/** The cleaning tools, bought in order (each one replaces the previous in hand). */
export const TOOLS: ToolDef[] = [
  { id: 'sponge', tier: 1, cost: 0, radius: 0.1, strength: 1.0, levelCost: 60 },
  { id: 'brush', tier: 2, cost: 55, radius: 0.1, strength: 1.5, levelCost: 90 },
  { id: 'washer', tier: 3, cost: 400, radius: 0.15, strength: 1.9, levelCost: 500 },
  { id: 'laser', tier: 4, cost: 1500, radius: 0.13, strength: 2.9, levelCost: 2400 },
];

/**
 * «Кисть с замазкой»: not a cleaning tool and not in the chain above. Once bought, a stroke that starts on a crack
 * becomes a narrow putty stroke that fills the crack along the finger (nothing else); it is never "in hand".
 * In the shop from item number PUTTY_FROM (the crack layer's `from`).
 */
export const PUTTY: ToolDef = { id: 'putty', tier: 0, cost: 150, radius: 0.08, strength: 1, levelCost: 0 };
export const PUTTY_FROM = 35;
/** Tools outside the chain. */
export const SPECIAL_TOOLS: ToolDef[] = [PUTTY];

export interface SkinDef {
  id: string;
  cost: number;
  /** Tint for the tool cursor and stroke particles. */
  color: string;
  accent: string;
  /** Not sold: the reward for this complete collection (4.2). */
  collection?: CollectionId;
  /** Not sold: the 7th day of the daily reward (7.1), in the order of this list. */
  daily?: boolean;
  /** Not sold for coins: part of the starter pack (10.2). */
  pack?: boolean;
}

export const SKINS: SkinDef[] = [
  { id: 'classic', cost: 0, color: '#f4c27a', accent: '#8a5a2b' },
  { id: 'mint', cost: 300, color: '#8fe3c8', accent: '#2f7f6a' },
  { id: 'gold', cost: 2000, color: '#ffd84d', accent: '#a8740f' },
  // collection rewards (4.2)
  { id: 'clockwork', cost: 0, color: '#d9b25c', accent: '#5e4210', collection: 'clocks' },
  { id: 'porcelain', cost: 0, color: '#eef2f8', accent: '#3d63a8', collection: 'tea' },
  { id: 'oak', cost: 0, color: '#c08a55', accent: '#5a3416', collection: 'workshop' },
  { id: 'marine', cost: 0, color: '#6cb3dc', accent: '#1d4e6e', collection: 'sea' },
  { id: 'velvet', cost: 0, color: '#d06a8c', accent: '#5e1a35', collection: 'living' },
  // the daily reward, day 7 (7.1)
  { id: 'moonlight', cost: 0, color: '#b9c8ff', accent: '#3f4f9c', daily: true },
  { id: 'amber', cost: 0, color: '#ff9a3c', accent: '#8a3a08', daily: true },
  { id: 'emerald', cost: 0, color: '#2fc07f', accent: '#0b4f33', daily: true },
  // the starter pack (10.2)
  { id: 'royal', cost: 0, color: '#ffc72e', accent: '#7d1836', pack: true },
];

// ---------- purchases (10.2), the rules are in purchases.ts; prices come from the store ----------

export type ProductKey = 'starter' | 'noads' | 'shine_s' | 'shine_m' | 'shine_l';

export interface ProductGrant {
  coins?: number;
  shine?: number;
  skin?: string;
  noAds?: boolean;
}

/** An average player earns ~300 shine a day (sim-economy), so the smallest pack is less than a day of play. */
export const PRODUCTS: Record<ProductKey, ProductGrant> = {
  starter: { coins: 3000, shine: 300, skin: 'royal' },
  noads: { noAds: true },
  shine_s: { shine: 200 },
  shine_m: { shine: 650 },
  shine_l: { shine: 1500 },
};

/** The starter pack is offered in its own window once, after this item. */
export const STARTER_FROM = 15;

/**
 * Daily reward (7.1): one step a local day, 7 in a week (daily.ts). Coins grow with the player: the larger of
 * `items` average prices of the open items and `minutes` of helper income. Boost: the helpers work BOOST_MUL times
 * faster for `minutes` of play (it waits while the game is closed or no helper works). Day 7 gives the next daily
 * skin; once all are owned — DAILY_SKIN_SHINE instead. Checked by sim-economy in every profile.
 */
export interface DailyReward {
  coins?: { items: number; minutes: number };
  shine?: number;
  boost?: number;
  skin?: boolean;
}
export const DAILY_REWARDS: readonly DailyReward[] = [
  { coins: { items: 6, minutes: 10 } },
  { shine: 6 },
  { boost: 15 },
  { coins: { items: 9, minutes: 20 } },
  { shine: 12 },
  { boost: 30 },
  { coins: { items: 14, minutes: 40 }, skin: true },
];
export const DAILY_SKIN_SHINE = 30;
/** The calendar opens after this many restored items: the first minutes belong to cleaning. */
export const DAILY_FROM = 5;
export const BOOST_MUL = 2;

// ---------------------------------------------------------------------------
// Item of the day and the weekly set (7.2)

/** Items restored before the item of the day opens. */
export const DAY_ITEM_FROM = 50;
export const DAY_ITEM_SHINE_MUL = 3;
/** Its rarity is «rare» at least; this share of days it is «epic». */
export const DAY_ITEM_EPIC = 0.3;
/** How dirty it is: every layer the player has met, as heavy as any item has it. */
export const DAY_ITEM_LAYERS: Required<ItemLayers> = { dust: 2, rust: 0.6, web: 0.25, sticker: 3, crack: 3 };

/** Items restored before the first weekly set (then two themes have enough open items). */
export const WEEKLY_FROM = 40;
export const WEEKLY_ITEMS = 6;
/** Every N-th item comes from the set (the rest only by chance): a set takes the weak player about 3 days. */
export const WEEKLY_EVERY = 8;
/** The reward of a set whose decor the player already has. */
export const WEEKLY_REPEAT_SHINE = 40;

/** A weekly theme: its items (by look or collection) and the shop decor that only it gives. Names — i18n `weekly.<id>`. */
export interface WeeklyTheme {
  id: string;
  look?: ItemDef['look'];
  collection?: CollectionId;
  decor: string;
  kind: 'flower' | 'painting' | 'sign' | 'rug' | 'garland';
}
export const WEEKLY_THEMES: readonly WeeklyTheme[] = [
  { id: 'tea', collection: 'tea', decor: 'tearoom', kind: 'painting' },
  { id: 'brass', look: 'brass', decor: 'gilded', kind: 'sign' },
  { id: 'iron', look: 'iron', decor: 'keys', kind: 'garland' },
  { id: 'sea', collection: 'sea', decor: 'windrose', kind: 'rug' },
  { id: 'clocks', collection: 'clocks', decor: 'moon', kind: 'painting' },
  { id: 'home', collection: 'living', decor: 'sakura', kind: 'flower' },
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

/**
 * Helpers (5.2), cheapest first: each works in its own cycle and pays its rate × cycle. Prices and rates come from
 * npm run sim-economy: early levels pay back in minutes of play, the top ones in hours of helper time (offline
 * included), so something is worth buying every day of the first two weeks.
 */
export const HELPERS: HelperDef[] = [
  { id: 'bench', unlockCost: 130, baseRate: 0.5, rateGrowth: 1.25, upgradeBase: 180, upgradeGrowth: 2.3, maxLevel: 12, cycle: 8 },
  { id: 'bath', unlockCost: 650, baseRate: 1.2, rateGrowth: 1.25, upgradeBase: 800, upgradeGrowth: 2.3, maxLevel: 12, cycle: 7 },
  { id: 'polisher', unlockCost: 3000, baseRate: 3.5, rateGrowth: 1.25, upgradeBase: 3200, upgradeGrowth: 2.3, maxLevel: 12, cycle: 6 },
  { id: 'blaster', unlockCost: 12000, baseRate: 9, rateGrowth: 1.25, upgradeBase: 12000, upgradeGrowth: 2.3, maxLevel: 12, cycle: 5 },
];

export type RarityId = 'common' | 'rare' | 'epic';

export interface RarityDef {
  id: RarityId;
  chance: number;
  mul: number;
  color: string;
  /** Shine for restoring an item of this rarity (5.1), before the multipliers below. */
  shine: number;
}

export const RARITIES: RarityDef[] = [
  { id: 'common', chance: 0.72, mul: 1, color: '#d9cdb8', shine: 1 },
  { id: 'rare', chance: 0.2, mul: 1.5, color: '#8fc6ff', shine: 2 },
  { id: 'epic', chance: 0.08, mul: 2.5, color: '#d9b8ff', shine: 4 },
];

/**
 * Shine (5.1) — the second currency, spent on the shop (stage 6). Every restored item gives its rarity's `shine`,
 * ×SHINE_NEW_CARD for a new album card, ×SHINE_GOLDEN for a golden find and + up to SHINE_POLISH_BONUS for a full
 * polish (linear in the shine 0..1); rounded, at least 1. A complete collection gives COLLECTION_SHINE.
 * Orders and showcases add more from stage 6.
 */
export const SHINE_NEW_CARD = 2;
export const SHINE_GOLDEN = 3;
export const SHINE_POLISH_BONUS = 0.5;
export const COLLECTION_SHINE = 25;

/**
 * Showcases (6.2): an item on a showcase earns while it stands — shine per hour (`DISPLAY_SHINE_PER_HOUR` × the
 * rarity's shine, ×`SHINE_GOLDEN` for a golden find, + polish as for selling) and coins per hour (its price ×
 * `DISPLAY_COINS_PER_HOUR`). It can be sold later at the price it had when put there. Showcases are in the sales hall,
 * so they open with it; places — `BASE_DISPLAY_SLOTS` + the showcase furniture (shop.ts).
 */
export let DISPLAY_SHINE_PER_HOUR = 0.05;
export let DISPLAY_COINS_PER_HOUR = 0.5;

/** One in GOLDEN_EVERY items is a golden find (shuffled bag: exactly 1 per block). */
export let GOLDEN_EVERY = 20;
export let GOLDEN_MUL = 5;

/** Offline income is capped at this many seconds (with no workshop furniture). */
export let OFFLINE_CAP_SECONDS = 2 * 60 * 60;
/**
 * The cap grows with workshop furniture (5.3; the furniture itself comes in stage 6): each tier of it adds
 * OFFLINE_CAP_PER_FURNITURE, up to OFFLINE_CAP_MAX_SECONDS — 6 tiers give the full 8 hours.
 */
export let OFFLINE_CAP_PER_FURNITURE = 60 * 60;
export let OFFLINE_CAP_MAX_SECONDS = 8 * 60 * 60;
/** «×2 за ролик» in the return window multiplies the offline reward by this. */
export const OFFLINE_AD_MUL = 2;

/** Feature flags — changed at run time, so they live in one mutable object. */
export const FLAGS = {
  /** The privacy policy page (step 11.2); until it exists the button in the profile says so. */
  privacyPage: false,
};

// ---------- customer orders (6.3), the rules are in orders.ts ----------

/** A new customer comes this long after an order is handed over, seconds of real time (also while away). */
export let ORDER_WAIT_SECONDS = 15 * 60;
/** Coins: average base price of the matching open items × need × this (× rarity mul, × reputation bonus). */
export let ORDER_COIN_MUL = 2;
/** Shine: this × need × the rarity's shine (× reputation bonus). */
export let ORDER_SHINE = 3;

/** The price of every furniture tier, coins and shine (shop.ts), × this. */
export let FURNITURE_COST_MUL = 1;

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
/**
 * Extra seconds per item for turning it: since Б18 the brush does not clean through a wall, so the bottom and the
 * far side have to be shown. An estimate for sim (4.3); the playtest measures it (item_done.seconds).
 */
export const TURN_SECONDS = 4;

/** What Remote Config may change (9.1): prices by id, the rest — the numbers above. */
export interface Balance {
  itemPriceMul: number;
  toolCost: Record<string, number>;
  toolLevelCostMul: number;
  helperCost: Record<string, number>;
  helperLevelCostMul: number;
  helperIncomeMul: number;
  furnitureCostMul: number;
  goldenEvery: number;
  goldenMul: number;
  polishBonus: number;
  offlineCapHours: number;
  offlineCapFurnitureHours: number;
  offlineCapMaxHours: number;
  orderCoinMul: number;
  orderShine: number;
  orderWaitMinutes: number;
  displayCoinsPerHour: number;
  displayShinePerHour: number;
}

const EVERY_TOOL = [...TOOLS, ...SPECIAL_TOOLS];
/** The numbers of this file as written: multipliers count from them, however often the balance is set. */
const WRITTEN = {
  price: ITEMS.map((i) => i.price),
  levelCost: EVERY_TOOL.map((t) => t.levelCost),
  upgradeBase: HELPERS.map((h) => h.upgradeBase),
  baseRate: HELPERS.map((h) => h.baseRate),
};

export const DEFAULT_BALANCE: Balance = {
  itemPriceMul: 1,
  toolCost: Object.fromEntries(EVERY_TOOL.map((t) => [t.id, t.cost])),
  toolLevelCostMul: 1,
  helperCost: Object.fromEntries(HELPERS.map((h) => [h.id, h.unlockCost])),
  helperLevelCostMul: 1,
  helperIncomeMul: 1,
  furnitureCostMul: FURNITURE_COST_MUL,
  goldenEvery: GOLDEN_EVERY,
  goldenMul: GOLDEN_MUL,
  polishBonus: POLISH_MAX_BONUS,
  offlineCapHours: OFFLINE_CAP_SECONDS / 3600,
  offlineCapFurnitureHours: OFFLINE_CAP_PER_FURNITURE / 3600,
  offlineCapMaxHours: OFFLINE_CAP_MAX_SECONDS / 3600,
  orderCoinMul: ORDER_COIN_MUL,
  orderShine: ORDER_SHINE,
  orderWaitMinutes: ORDER_WAIT_SECONDS / 60,
  displayCoinsPerHour: DISPLAY_COINS_PER_HOUR,
  displayShinePerHour: DISPLAY_SHINE_PER_HOUR,
};

/** Sets the balance: once, before the game is created — prices must not move under the player's hand. */
export function setBalance(b: Balance) {
  ITEMS.forEach((i, n) => (i.price = Math.max(1, Math.round(WRITTEN.price[n] * b.itemPriceMul))));
  EVERY_TOOL.forEach((t, n) => {
    t.cost = Math.round(b.toolCost[t.id]);
    t.levelCost = Math.round(WRITTEN.levelCost[n] * b.toolLevelCostMul);
  });
  HELPERS.forEach((h, n) => {
    h.unlockCost = Math.round(b.helperCost[h.id]);
    h.upgradeBase = Math.round(WRITTEN.upgradeBase[n] * b.helperLevelCostMul);
    h.baseRate = WRITTEN.baseRate[n] * b.helperIncomeMul;
  });
  FURNITURE_COST_MUL = b.furnitureCostMul;
  GOLDEN_EVERY = Math.round(b.goldenEvery);
  GOLDEN_MUL = b.goldenMul;
  POLISH_MAX_BONUS = b.polishBonus;
  OFFLINE_CAP_SECONDS = b.offlineCapHours * 3600;
  OFFLINE_CAP_PER_FURNITURE = b.offlineCapFurnitureHours * 3600;
  OFFLINE_CAP_MAX_SECONDS = Math.max(b.offlineCapMaxHours, b.offlineCapHours) * 3600;
  ORDER_COIN_MUL = b.orderCoinMul;
  ORDER_SHINE = b.orderShine;
  ORDER_WAIT_SECONDS = b.orderWaitMinutes * 60;
  DISPLAY_COINS_PER_HOUR = b.displayCoinsPerHour;
  DISPLAY_SHINE_PER_HOUR = b.displayShinePerHour;
}
