// Shop components (stage 6, mockups docs/design/10–14): small classes that only build HTML, so the next restyle
// (stage Р) can reuse them. Colours come from the shop palette in style.css (`.shop-ui` variables, README table);
// fonts and the game's general buttons stay as they are.
import coinUrl from './sprites/coin.webp';
import gemUrl from './sprites/gem.webp';
import { ICONS } from './icons';
import { fmt } from '../i18n';

/** Coin and shine as sprites rendered from the shop scene (docs/design/lavka-scene.js). */
export const SPRITE = { coin: coinUrl, shine: gemUrl } as const;

/** A sprite icon (coin / shine) in a line of text. */
export function spriteIco(kind: keyof typeof SPRITE): string {
  return `<img class="sprite-ico" src="${SPRITE[kind]}" alt="" aria-hidden="true"/>`;
}

/** An amount with its sprite, never split between lines. */
export function amount(kind: keyof typeof SPRITE, n: number, sign = ''): string {
  return `<span class="nobr amount">${spriteIco(kind)}${sign}${fmt(n)}</span>`;
}

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="currentColor"/></svg>';

/** Tier stars ★★☆ (of 3). */
export class TierStars {
  constructor(private tier: number, private max = 3) {}
  html(): string {
    let s = '';
    for (let i = 1; i <= this.max; i++) s += `<i class="${i <= this.tier ? 'on' : ''}">${STAR}</i>`;
    return `<span class="tier-stars" aria-hidden="true">${s}</span>`;
  }
}

/** The pulsing brass «+» over dusty furniture (and later over empty decor slots). */
export class PlusButton {
  constructor(private o: { attrs: string; label: string; pulse: boolean; cls?: string }) {}
  html(): string {
    return `<button class="plus-btn${this.o.pulse ? ' pulse' : ''}${this.o.cls ? ` ${this.o.cls}` : ''}" ${this.o.attrs} aria-label="${this.o.label}"><span class="plus-face">+</span></button>`;
  }
}

/** The chip over a piece of furniture: tier stars, or the «+» while it is dusty. `can` — the next tier is affordable. */
export class TierChip {
  constructor(private o: { id: string; tier: number; max: number; can: boolean; label: string }) {}
  html(): string {
    const { id, tier, max, can, label } = this.o;
    const attrs = `data-furn="${id}"`;
    if (tier === 0) return new PlusButton({ attrs, label, pulse: can, cls: 'furn-tag' }).html();
    return `<button class="furn-tag tier-chip${can ? ' can' : ''}${tier >= max ? ' max' : ''}" ${attrs} aria-label="${label}">${new TierStars(tier, max).html()}</button>`;
  }
}

/** A button of the row under the hall («Витрины N/M»; «Заказы» and «Украсить» come in 6.3 and 6.4). */
export class StoreButton {
  constructor(private o: { id: string; icon: string; label: string; badge?: number; kind?: 'mint' | 'dark' }) {}
  html(): string {
    const { id, icon, label, badge, kind = 'dark' } = this.o;
    return `<button class="store-btn ${kind}" id="${id}"><span class="ico">${icon}</span><span class="lbl">${label}</span>${badge ? `<span class="store-badge">${badge}</span>` : ''}</button>`;
  }
}

export type SlotState = 'taken' | 'free' | 'closed';

/**
 * A showcase place (mockup 12): taken — the item, its income and «Заменить» (or a sell button in the manager);
 * free — «Свободно» and where it is; closed — a lock and what opens it. `selected` — brass frame and a check,
 * a free one also shows the item about to be put there, half transparent.
 */
export class ShowcaseSlot {
  constructor(
    private o: {
      place: number;
      state: SlotState;
      where: string;
      selected?: boolean;
      thumb?: string | null;
      name?: string;
      rate?: string;
      badge?: string;
      ghost?: string | null;
      cond?: string;
      action?: string;
    },
  ) {}
  html(): string {
    const o = this.o;
    const pic = (src: string | null | undefined, cls = '') => (src ? `<img class="slot-pic ${cls}" src="${src}" alt=""/>` : `<span class="slot-pic none ${cls}">${ICONS.album}</span>`);
    let inner: string;
    if (o.state === 'taken') {
      inner = `${o.badge ? `<span class="slot-badge">${o.badge}</span>` : ''}${pic(o.thumb)}<b class="slot-name">${o.name ?? ''}</b><span class="slot-rate">${o.rate ?? ''}</span>${o.action ?? ''}`;
    } else if (o.state === 'free') {
      inner = `${o.ghost !== undefined && o.selected ? pic(o.ghost, 'ghost') : `<span class="slot-ring"></span>`}<b class="slot-free">${o.where}</b>${o.cond ? `<span class="slot-cond">${o.cond}</span>` : ''}`;
    } else {
      inner = `<span class="slot-ring lock">${ICONS.lock}</span><span class="slot-cond">${o.cond ?? ''}</span>`;
    }
    const check = o.selected ? `<span class="slot-check">✓</span>` : '';
    // a slot with its own button inside (the manager) or a closed one is not a button itself
    const tag = o.state === 'closed' || o.action || (o.state === 'free' && o.ghost === undefined) ? 'div' : 'button';
    return `<${tag} class="show-slot ${o.state}${o.selected ? ' selected' : ''}" data-place="${o.place}"${o.state === 'closed' ? ' aria-disabled="true"' : ''}>${check}${inner}</${tag}>`;
  }
}
