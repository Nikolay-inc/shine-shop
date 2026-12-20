// Pure economy formulas. No Three.js, no DOM.
import {
  BASE_CLEAN_SECONDS, COLLECTION_SHINE, TOOL_LEVEL_GROWTH, TOOL_LEVEL_RADIUS, TOOL_LEVEL_STRENGTH, TOOL_MAX_LEVEL, GOLDEN_MUL, SHINE_GOLDEN, SHINE_NEW_CARD, SHINE_POLISH_BONUS, HELPERS, ITEMS, LAYERS, COLLECTION_REWARD_SHARE, NO_REPEAT, OFFLINE_CAP_MAX_SECONDS, OFFLINE_CAP_PER_FURNITURE, OFFLINE_CAP_SECONDS, POLISH_FROM, PRELOAD_ITEMS, POLISH_MAX_BONUS, PUTTY, PUTTY_FROM, RARITIES, SPECIAL_TOOLS, TOOLS, layerById,
  type CollectionId, type HelperDef, type IntroId, type ItemDef, type LayerDef, type LayerId, type RarityId, type ToolDef,
} from './config';

export const itemById = (id: string): ItemDef => {
  const it = ITEMS.find((i) => i.id === id);
  if (!it) throw new Error(`unknown item ${id}`);
  return it;
};
export const toolById = (id: string): ToolDef => {
  const t = TOOLS.find((x) => x.id === id) ?? SPECIAL_TOOLS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown tool ${id}`);
  return t;
};
export const helperById = (id: string): HelperDef => {
  const h = HELPERS.find((x) => x.id === id);
  if (!h) throw new Error(`unknown helper ${id}`);
  return h;
};
export const rarityById = (id: RarityId) => RARITIES.find((r) => r.id === id)!;

/** Sell price of a restored item. */
export function itemPrice(item: ItemDef, rarity: RarityId, golden: boolean): number {
  return Math.round(item.price * rarityById(rarity).mul * (golden ? GOLDEN_MUL : 1));
}

/** Shine for a restored item (5.1): by rarity, ×2 for a new card, ×3 for a golden find, + up to 50 % for polish. */
export function itemShine(rarity: RarityId, o: { isNew?: boolean; golden?: boolean; polish?: number } = {}): number {
  const k = Math.min(1, Math.max(0, Number.isFinite(o.polish) ? o.polish! : 0));
  const raw = rarityById(rarity).shine * (o.isNew ? SHINE_NEW_CARD : 1) * (o.golden ? SHINE_GOLDEN : 1) * (1 + SHINE_POLISH_BONUS * k);
  return Math.max(1, Math.round(raw));
}

/** Shine for a complete collection. */
export const collectionShine = (_id: CollectionId): number => COLLECTION_SHINE;

/** Rarity from a uniform random number in [0,1). */
/** Rarity for a random number 0..1; `rarePct` (shop furniture, 6.1) raises the chances of the rarer ones (relative). */
export function rollRarity(r: number, rarePct = 0): RarityId {
  const k = 1 + Math.max(0, rarePct) / 100;
  // the first rarity (common) gives up what the rarer ones gain; with no bonus — the same draws as before
  let rarer = 0;
  for (let i = 1; i < RARITIES.length; i++) rarer += RARITIES[i].chance;
  let acc = Math.max(0, 1 - rarer * k);
  if (r < acc) return RARITIES[0].id;
  for (let i = 1; i < RARITIES.length; i++) {
    acc += RARITIES[i].chance * k;
    if (r < acc) return RARITIES[i].id;
  }
  return RARITIES[RARITIES.length - 1].id;
}

/** The tool at a level (5.2): radius and strength grow with each level; level 1 is the tool as defined. */
export function leveledTool(tool: ToolDef, level: number): ToolDef {
  const k = Math.max(0, Math.min(TOOL_MAX_LEVEL, Math.floor(level)) - 1);
  if (!k || !tool.levelCost) return tool;
  return { ...tool, radius: tool.radius * (1 + TOOL_LEVEL_RADIUS * k), strength: tool.strength * (1 + TOOL_LEVEL_STRENGTH * k) };
}

/** Cost to go from `level` to `level + 1`; Infinity at the top level or for a tool without levels. */
export function toolLevelCost(tool: ToolDef, level: number): number {
  if (!tool.levelCost || level >= TOOL_MAX_LEVEL || level < 1) return Infinity;
  return Math.round(tool.levelCost * Math.pow(TOOL_LEVEL_GROWTH, level - 1));
}

/** Overall cleaning power of a tool (bigger radius and strength = faster). */
export function toolPower(tool: ToolDef): number {
  return (tool.strength * tool.radius) / 0.1;
}

/** How fast `tool` removes `layer` (1 = full speed, 0 = it does not). */
export function layerRate(layer: LayerDef | LayerId, tool: ToolDef): number {
  const l = typeof layer === 'string' ? layerById(layer) : layer;
  return l.tools[tool.id] ?? 0;
}

/** Layers present on an item (amount > 0), in LAYERS order. */
export function itemLayers(item: ItemDef): LayerDef[] {
  return LAYERS.filter((l) => (item.layers[l.id] ?? 0) > 0);
}

/** Estimated seconds of active scrubbing for a player (used by sim and balancing): the sum over the item's layers. */
export function cleanSeconds(item: ItemDef, tool: ToolDef, owned: readonly string[] = ALL_SPECIAL): number {
  const p = toolPower(tool);
  let sec = 0;
  for (const l of itemLayers(item)) {
    // a layer the tool in hand does not take is done with an owned special tool (cracks: the putty brush);
    // without one it does not count (it never blocks the item)
    let rate = layerRate(l, tool);
    let power = p;
    if (!rate) {
      const sp = SPECIAL_TOOLS.find((t) => owned.includes(t.id) && layerRate(l, t) > 0);
      if (!sp) continue;
      rate = layerRate(l, sp);
      power = toolPower(sp);
    }
    sec += (BASE_CLEAN_SECONDS * item.layers[l.id]! * l.effort) / ((l.usesPower ? power : 1) * rate);
  }
  return sec;
}

const ALL_SPECIAL = SPECIAL_TOOLS.map((t) => t.id);

/** Is the special tool `t` in the shop already (item number = restored + 1)? */
export function specialAvailable(t: ToolDef, restored: number): boolean {
  return t.id === PUTTY.id ? restored + 1 >= PUTTY_FROM : true;
}

/** Item number (1-based) on which an intro happens. */
export function introFrom(id: IntroId): number {
  return id === 'polish' ? POLISH_FROM : layerById(id).from;
}

/** Price with polishing: `share` 0..1 of the shine adds up to POLISH_MAX_BONUS (rounded to whole coins). */
export function polishedPrice(price: number, share: number): number {
  const k = Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0));
  return Math.round(price * (1 + POLISH_MAX_BONUS * k));
}

/**
 * Items whose models are worth having loaded (4.1): the newest unlocked and the next to unlock, `n` in all, in
 * unlock order. At the start that is the first PRELOAD_ITEMS items; the rest load as they open.
 */
export function preloadItems(restored: number, n = PRELOAD_ITEMS): ItemDef[] {
  const byUnlock = [...ITEMS].sort((a, b) => a.unlockAt - b.unlockAt);
  const next = byUnlock.findIndex((i) => i.unlockAt > restored);
  const end = next < 0 ? byUnlock.length : next;
  const from = Math.max(0, Math.min(end - Math.ceil(n / 2), byUnlock.length - n));
  return byUnlock.slice(from, from + n);
}

/** Items of a collection, in unlock order. */
export function collectionItems(id: CollectionId): ItemDef[] {
  return ITEMS.filter((i) => i.collection === id).sort((a, b) => a.unlockAt - b.unlockAt);
}

/** Coins for a complete collection: COLLECTION_REWARD_SHARE of its items' base prices. */
export function collectionCoins(id: CollectionId): number {
  return Math.round(collectionItems(id).reduce((n, i) => n + i.price, 0) * COLLECTION_REWARD_SHARE);
}

/** Is polishing offered on item number `n`? */
export const canPolish = (n: number) => n >= POLISH_FROM;

/** The item that introduces something new as item number `n` (it is shown then, whatever the random pick). */
export function introItemAt(n: number): ItemDef | null {
  return ITEMS.find((i) => i.intro && introFrom(i.intro) === n) ?? null;
}

/** Helper income per second at a level (0 = not owned). */
export function helperRate(def: HelperDef, level: number): number {
  if (level <= 0) return 0;
  return def.baseRate * Math.pow(def.rateGrowth, level - 1);
}

/** Seconds per visual cycle — speed upgrades shorten it down to 1.5 s. */
export function helperCycle(def: HelperDef, level: number): number {
  return Math.max(1.5, def.cycle / Math.pow(1.25, Math.max(0, level - 1)));
}

/** Cost to go from `level` to `level + 1` (level 0 = buy the helper). Infinity at max. */
export function helperCost(def: HelperDef, level: number): number {
  if (level >= def.maxLevel) return Infinity;
  if (level === 0) return def.unlockCost;
  return Math.round(def.upgradeBase * Math.pow(def.upgradeGrowth, level - 1));
}

/** The helper that earns the most now (5.2: the widget shows it); null if none is bought. Ties go to the later one. */
export function strongestHelper(levels: Record<string, number>): HelperDef | null {
  let best: HelperDef | null = null;
  let bestRate = 0;
  for (const h of HELPERS) {
    const r = helperRate(h, levels[h.id] ?? 0);
    if (r > 0 && r >= bestRate) {
      best = h;
      bestRate = r;
    }
  }
  return best;
}

export function totalHelperRate(levels: Record<string, number>): number {
  return HELPERS.reduce((s, h) => s + helperRate(h, levels[h.id] ?? 0), 0);
}

/** Offline cap in seconds: 2 h, +1 h per tier of workshop furniture, at most 8 h (5.3). */
export function offlineCapSeconds(workshopFurniture: number): number {
  const n = Math.max(0, Math.floor(workshopFurniture || 0));
  return Math.min(OFFLINE_CAP_MAX_SECONDS, OFFLINE_CAP_SECONDS + n * OFFLINE_CAP_PER_FURNITURE);
}

/**
 * Coins earned while away: helper rate × time, time capped (2 h unless the workshop raises it). Only the time
 * counts — not frames or fps (step 1.2): the same as tickHelpers pays over that time.
 */
export function offlineEarnings(levels: Record<string, number>, secondsAway: number, cap = OFFLINE_CAP_SECONDS, mul = 1): number {
  const t = Math.max(0, Math.min(secondsAway, cap));
  return Math.floor(totalHelperRate(levels) * mul * t);
}

/** Items the helpers restored while away: one per finished work cycle of each helper, over the capped time. */
export function offlineItems(levels: Record<string, number>, secondsAway: number, cap = OFFLINE_CAP_SECONDS): number {
  const t = Math.max(0, Math.min(secondsAway, cap));
  let n = 0;
  for (const h of HELPERS) {
    const lvl = levels[h.id] ?? 0;
    if (lvl > 0) n += Math.floor(t / helperCycle(h, lvl));
  }
  return n;
}

export function unlockedItems(restored: number): ItemDef[] {
  return ITEMS.filter((i) => i.unlockAt <= restored);
}

/** Next item that will appear in the album, or null when all are unlocked. */
export function nextLockedItem(restored: number): ItemDef | null {
  return ITEMS.find((i) => i.unlockAt > restored) ?? null;
}

/** Weighted pick of the next item: newer items are more likely; the last NO_REPEAT items are skipped. */
export function pickItem(restored: number, r: number, recent: string[] = []): ItemDef {
  const all = unlockedItems(restored);
  const avoid = recent.slice(-Math.min(NO_REPEAT, all.length - 1));
  const pool = all.filter((i) => !avoid.includes(i.id));
  const weights = pool.map((_, i) => Math.pow(i + 1, 1.6));
  const sum = weights.reduce((a, b) => a + b, 0);
  let x = r * sum;
  for (let i = 0; i < pool.length; i++) {
    x -= weights[i];
    if (x < 0) return pool[i];
  }
  return pool[pool.length - 1];
}
