// The antiquarian cat (7.3), drawn in SVG: slate fur, a cream muzzle, a brass monocle and a mint bow tie. It sits at
// the bench in the workshop and on the reputation card in the shop, gives the tips (catTip.ts), blinks, flicks its
// tail and now and then catches a dust mote while the player cleans.
//
// Nothing here runs every frame: each move is a one-shot CSS animation started by a timer (an endless one inside an
// SVG repaints it 60 times a second). With «reduce motion» the cat sits still.
import { reducedMotion } from './motion';

const FUR = '#54707c', DARK = '#3d545f', CREAM = '#f5ecd6', INNER = '#e9a9a0', BRASS = '#f5b942', MINT = '#4fd6a0', INK = '#10231d';

const HEAD = `<g class="cat-headg">
  <path d="M27 38 L24 8 L46 24 Z M93 38 L96 8 L74 24 Z" fill="${FUR}" stroke="${FUR}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M31 30 L30 16 L41 25 Z M89 30 L90 16 L79 25 Z" fill="${INNER}"/>
  <ellipse cx="60" cy="46" rx="37" ry="31" fill="${FUR}"/>
  <path d="M60 16 v12 M50 18 l2 9 M70 18 l-2 9" stroke="${DARK}" stroke-width="4" stroke-linecap="round"/>
  <ellipse cx="60" cy="58" rx="20" ry="14" fill="${CREAM}"/>
  <g class="cat-eyes"><ellipse cx="45" cy="44" rx="8" ry="9" fill="#dff8c8"/><ellipse cx="75" cy="44" rx="8" ry="9" fill="#dff8c8"/>
    <ellipse cx="46" cy="45" rx="3.6" ry="6.6" fill="${INK}"/><ellipse cx="74" cy="45" rx="3.6" ry="6.6" fill="${INK}"/>
    <circle cx="47.6" cy="41.6" r="1.8" fill="#fff"/><circle cx="75.6" cy="41.6" r="1.8" fill="#fff"/></g>
  <circle cx="75" cy="44" r="12.5" fill="rgba(255,255,255,0.14)" stroke="${BRASS}" stroke-width="3.4"/>
  <path d="M87 49 q8 14 0 28" fill="none" stroke="${BRASS}" stroke-width="2"/>
  <path d="M56 53 h8 l-4 5 Z" fill="${INNER}" stroke="${INNER}" stroke-width="2" stroke-linejoin="round"/>
  <path d="M60 58 q0 6 -7 6 M60 58 q0 6 7 6" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M38 57 l-17 -3 M38 62 l-16 4 M82 57 l17 -3 M82 62 l16 4" stroke="${CREAM}" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
</g>`;

const BOW = `<path d="M60 82 L44 74 V92 Z M60 82 L76 74 V92 Z" fill="${MINT}" stroke="${MINT}" stroke-width="3" stroke-linejoin="round"/><circle cx="60" cy="83" r="5" fill="${BRASS}"/>`;

/** The whole cat, sitting. */
export const catSvg = () => `<svg viewBox="0 0 132 140" aria-hidden="true">
  <path class="cat-tail" d="M88 126 q34 2 32 -26 q-1 -14 -12 -14" fill="none" stroke="${DARK}" stroke-width="11" stroke-linecap="round"/>
  <path d="M60 70 q34 4 36 44 q1 20 -14 20 H38 q-15 0 -14 -20 q2 -40 36 -44 Z" fill="${FUR}"/>
  <path d="M60 82 q17 4 17 30 q0 20 -17 20 q-17 0 -17 -20 q0 -26 17 -30 Z" fill="${CREAM}"/>
  <ellipse cx="74" cy="131" rx="13" ry="7.5" fill="${FUR}"/><path d="M70 129 v5 M77 129 v5" stroke="${DARK}" stroke-width="2" stroke-linecap="round"/>
  ${HEAD}${BOW}
  <g class="cat-paw"><path d="M38 98 q-6 16 6 31" fill="none" stroke="${FUR}" stroke-width="16" stroke-linecap="round"/><path d="M41 129 v5 M48 128 v5" stroke="${DARK}" stroke-width="2" stroke-linecap="round"/></g>
</svg>`;

/** The head alone: the tip bubble, the «Новое» card, the shop tour's cards. */
export const catHead = () => `<svg class="cat-face" viewBox="14 0 92 98" aria-hidden="true">${HEAD}${BOW}</svg>`;

/** A sitting cat with the mote it catches. */
export const catBox = (id: string, label: string) => `<div class="cat" id="${id}" role="img" aria-label="${label}">${catSvg()}<i class="cat-mote"></i></div>`;

const MOVES = { blink: 260, tail: 900, catch: 1300 } as const;
/** Seconds of cleaning between two catches. */
const CATCH_EVERY = 14;

/** The small life of every cat on screen. */
export class CatLife {
  private last = 0;
  private blinkT = 2;
  private tailT = 5;
  private cleanT = CATCH_EVERY * 0.6;

  constructor(private root: HTMLElement) {}

  /** `now` — the frame's time, ms (real time: at a low frame rate the cat is as lively); `cleaning` — the finger rubs the item now. */
  frame(now: number, cleaning: boolean) {
    const dt = Math.min((now - this.last) / 1000, 1);
    this.last = now;
    if (reducedMotion()) return;
    if ((this.blinkT -= dt) < 0) {
      this.blinkT = 2.5 + Math.random() * 4;
      this.move('blink');
    }
    if ((this.tailT -= dt) < 0) {
      this.tailT = 5 + Math.random() * 6;
      this.move('tail');
    }
    if (cleaning && (this.cleanT -= dt) < 0) {
      this.cleanT = CATCH_EVERY * (0.75 + Math.random() * 0.5);
      this.move('catch');
    }
  }

  /** Plays one move on every cat. */
  move(kind: keyof typeof MOVES) {
    for (const el of this.root.querySelectorAll<HTMLElement>('.cat')) {
      el.classList.add(kind);
      setTimeout(() => el.classList.remove(kind), MOVES[kind]);
    }
  }
}
