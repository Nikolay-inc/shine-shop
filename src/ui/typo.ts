// Text and spacing sizes, after src/ui/typo.ts in Glowtrail. Values are CSS px on the narrowest target screen
// (360 px wide): caption ≥ 13, body ≥ 16, key number ≥ 22, window title ≥ 26; window padding ≥ 24, between
// blocks ≥ 12, inside cards ≥ 16. On wider screens they grow with the play area width, up to MAX_SCALE.
// style.css holds the same values as CSS variables (--fs-*, --sp-*); tests/typo.test.ts keeps them in sync.

/** Width the thresholds are given for. */
export const BASE_WIDTH = 360;
/** Sizes grow with the width up to this factor (430 px phones: ×1.125, not ×1.19). */
export const MAX_SCALE = 1.125;

export const TYPE = {
  /** Small caption. */
  caption: 13,
  /** Body text, buttons. */
  body: 16,
  /** Key number: price, reward, coins. */
  number: 22,
  /** Window title. */
  title: 26,
} as const;

export const SPACE = {
  /** Window padding. */
  pad: 24,
  /** Between blocks. */
  gap: 12,
  /** Inside cards. */
  card: 16,
} as const;

/** Size at a given play-area width (what the CSS clamp() gives). */
export function sizeAt(px: number, width: number) {
  return Math.min(Math.max(px, (px * width) / BASE_WIDTH), px * MAX_SCALE);
}

/** CSS value for a size: grows with the play area (#app is a size container), never below the threshold. */
export function cssSize(px: number) {
  const k = +((px / BASE_WIDTH) * 100).toFixed(3);
  return `clamp(${px}px, ${k}cqw, ${+(px * MAX_SCALE).toFixed(2)}px)`;
}

/** The CSS variable block style.css must contain. */
export function cssVars(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(TYPE)) out[`--fs-${k}`] = cssSize(v);
  for (const [k, v] of Object.entries(SPACE)) out[`--sp-${k}`] = cssSize(v);
  return out;
}
