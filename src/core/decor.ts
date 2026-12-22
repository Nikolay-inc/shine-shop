// Shop decor (stage 6.4) — data and pure rules, no state, no three/DOM. Modelled on the village decorations of
// Glowtrail (villageData.ts: DECOR_SLOTS, decorVariants, decorPrice; village.ts: placeDecor): every hall has 12 slots
// of five kinds; a slot shows one variant; a variant is bought once for its slot, switching between the bought ones
// is free. Decor is only for looks — no bonus. The action that spends currencies lives in state.ts (placeDecor).

import { WEEKLY_THEMES } from './config';
import { HALLS, type HallId } from './shop';

export type DecorKind = 'flower' | 'painting' | 'sign' | 'rug' | 'garland';
/** Order of the tabs in the «Украсить» drawer. Names — i18n `decor.kind.<id>`. */
export const DECOR_KINDS: readonly DecorKind[] = ['flower', 'painting', 'sign', 'rug', 'garland'];

/** Variants of each kind (cheapest first). Names — i18n `decor.<id>`. */
export const DECOR_VARIANTS: Record<DecorKind, readonly string[]> = {
  flower: ['ficus', 'palm', 'orchid', 'lemon'],
  painting: ['landscape', 'still', 'sea', 'portrait'],
  sign: ['board', 'brass', 'enamel'],
  rug: ['kilim', 'round', 'persian', 'runner'],
  garland: ['bulbs', 'flags', 'ivy', 'stars'],
};

/** Slots per hall. */
export const DECOR_SLOTS = 12;

/** The kinds of a hall's 12 slots (the same in every hall; where they stand — `shopScene.ts`). */
export const HALL_DECOR: readonly DecorKind[] = [
  'flower', 'flower', 'flower', 'flower',
  'painting', 'painting', 'painting',
  'sign',
  'rug', 'rug',
  'garland', 'garland',
];

export type DecorCurrency = 'coins' | 'shine';
export interface DecorCost {
  currency: DecorCurrency;
  amount: number;
}

/**
 * Price of a variant by its index: even — coins (× the hall's coin multiplier), odd — shine (× its shine multiplier),
 * like Glowtrail's coins / light. The first one is cheap: a small joy between goals.
 */
export const DECOR_PRICES: readonly DecorCost[] = [
  { currency: 'coins', amount: 150 },
  { currency: 'shine', amount: 12 },
  { currency: 'coins', amount: 1500 },
  { currency: 'shine', amount: 30 },
];

export const decorKind = (slot: number): DecorKind => HALL_DECOR[slot];
export const decorVariants = (slot: number): readonly string[] => DECOR_VARIANTS[HALL_DECOR[slot]] ?? [];

/** Variants that are not sold (7.2): a weekly set gives one, then it can stand in any slot of its kind, in any hall. */
export const exclusiveVariants = (slot: number): readonly string[] => WEEKLY_THEMES.filter((t) => t.kind === HALL_DECOR[slot]).map((t) => t.decor);

export function decorPrice(hall: HallId, variant: number): DecorCost {
  const h = HALLS.find((x) => x.id === hall)!;
  const p = DECOR_PRICES[variant] ?? DECOR_PRICES[DECOR_PRICES.length - 1];
  if (p.currency === 'shine') return { currency: 'shine', amount: Math.round(p.amount * h.shineMul) };
  return { currency: 'coins', amount: Math.round((p.amount * h.coinMul) / 10) * 10 };
}

/** Keys in the state: a slot, and a variant bought for a slot. */
export const decorSlotKey = (hall: HallId, slot: number) => `${hall}:${slot}`;
export const decorOwnKey = (hall: HallId, slot: number, variant: string) => `${hall}:${slot}:${variant}`;

/** The decor state: bought variants (`decorOwnKey`) and what each slot shows (`decorSlotKey` → variant id). */
export interface DecorState {
  owned: string[];
  placed: Record<string, string>;
  /** Decor from weekly sets (7.2). */
  exclusive: string[];
}

export const emptyDecor = (): DecorState => ({ owned: [], placed: {}, exclusive: [] });

/** A cleaned-up decor record from a save: only known halls, slots and variants. */
export function normalizeDecor(v: unknown): DecorState {
  const out = emptyDecor();
  if (!v || typeof v !== 'object') return out;
  const d = v as Partial<DecorState>;
  const okSlot = (hall: string, slot: string) => HALLS.some((h) => h.id === hall) && /^\d+$/.test(slot) && Number(slot) < DECOR_SLOTS;
  if (Array.isArray(d.owned)) {
    for (const k of d.owned) {
      if (typeof k !== 'string') continue;
      const [hall, slot, variant] = k.split(':');
      if (okSlot(hall, slot) && decorVariants(Number(slot)).includes(variant) && !out.owned.includes(k)) out.owned.push(k);
    }
  }
  if (Array.isArray(d.exclusive)) out.exclusive = WEEKLY_THEMES.map((t) => t.decor).filter((x) => d.exclusive!.includes(x));
  if (d.placed && typeof d.placed === 'object') {
    for (const [k, variant] of Object.entries(d.placed)) {
      const [hall, slot] = k.split(':');
      if (okSlot(hall, slot) && typeof variant === 'string' && (out.owned.includes(`${k}:${variant}`) || (out.exclusive.includes(variant) && exclusiveVariants(Number(slot)).includes(variant)))) out.placed[k] = variant;
    }
  }
  return out;
}
