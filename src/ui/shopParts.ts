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

/** The customer bubble «!» over the counter (mockup 10): a customer waits with a new or a ready order. */
export class CustomerBubble {
  constructor(private o: { label: string; ready: boolean }) {}
  html(): string {
    return `<button class="customer-bubble${this.o.ready ? ' ready' : ''}" id="store-customer" aria-label="${this.o.label}"><span class="bubble-face">!</span></button>`;
  }
}

/**
 * Reputation: a medallion with a star and the tier, a purple bar. `card` — the hall's version (mockup 10): a card with
 * «Репутация» and «58 / 100» over the bar; otherwise a slim row with `note` (what the next tier gives, mockup 13).
 */
export class ReputationBar {
  constructor(private o: { tier: number; progress: number; label: string; note?: string; card?: { count: string } }) {}
  html(): string {
    const { tier, progress, label, note, card } = this.o;
    const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
    const meter = `role="meter" aria-label="${label}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"`;
    const track = `<span class="rep-track"><span class="rep-fill" style="transform: scaleX(${pct / 100})"></span></span>`;
    if (card)
      return `<div class="rep-bar card" ${meter}><span class="rep-medal big"><i>${STAR}</i><b>${tier}</b></span>
        <span class="rep-main"><span class="rep-head"><b>${label}</b><span class="rep-count">${card.count}</span></span>${track}</span></div>`;
    return `<div class="rep-bar" ${meter}><span class="rep-medal"><i>${STAR}</i><b>${tier}</b></span>${track}${note ? `<span class="rep-note">${note}</span>` : ''}</div>`;
  }
}

/** A reward chip of an order: coins, shine or reputation with its icon. */
export function rewardChip(icon: string, n: number): string {
  return `<span class="reward-chip">${icon}<b>${fmt(n)}</b></span>`;
}

/** The reputation star for reward chips. */
export const REP_ICON = `<span class="rep-ico" aria-hidden="true">${STAR}</span>`;

/**
 * An order card (mockup 13): the customer's portrait, who it is, what they need, the rewards, the pieces (given —
 * with a mint check, missing — a dashed «?»), «Отдать» when filled or a disabled «got / need».
 */
export class OrderCard {
  constructor(
    private o: {
      slot: number;
      portrait: string | null;
      who: string;
      title: string;
      rewards: string;
      pieces: { thumb: string | null; done: boolean }[];
      caption?: string;
      ready: boolean;
      /** The first order, closed by the cat (7.3): the button pulses. */
      gift?: boolean;
      give: string;
      progress: string;
      ring?: string;
    },
  ) {}
  html(): string {
    const o = this.o;
    const pic = o.portrait ? `<img src="${o.portrait}" alt=""/>` : `<span class="none">${ICONS.album}</span>`;
    const pieces = o.pieces
      .map((p) =>
        p.done
          ? `<span class="piece done">${p.thumb ? `<img src="${p.thumb}" alt=""/>` : ICONS.album}<i class="piece-check">✓</i></span>`
          : `<span class="piece missing" aria-hidden="true">?</span>`,
      )
      .join('');
    const act = o.ready
      ? `<button class="btn mint order-give${o.gift ? ' pulse' : ''}" data-modal="give-${o.slot}"><span class="btn-txt">${o.give}</span></button>`
      : `<span class="order-progress">${o.progress}</span>`;
    return `<div class="order-card${o.ready ? ' ready' : ''}" data-slot="${o.slot}">
      <div class="order-top"><span class="order-portrait ${o.ring ?? ''}">${pic}</span>
        <div class="order-info"><p class="order-who">${o.who}</p><p class="order-title">${o.title}</p><div class="order-rewards">${o.rewards}</div></div></div>
      <div class="order-bottom"><div class="order-pieces">${pieces}</div>${o.caption ? `<p class="order-caption">${o.caption}</p>` : ''}${act}</div></div>`;
  }
}

/** An empty order slot: the hourglass and when the next customer comes. */
export class OrderWait {
  constructor(private o: { slot: number; text: string; time: string }) {}
  html(): string {
    return `<div class="order-card wait" data-slot="${this.o.slot}"><span class="order-hourglass" aria-hidden="true">${ICONS.hourglass}</span><p class="order-wait">${this.o.text}<b class="order-time" data-wait="${this.o.slot}">${this.o.time}</b></p></div>`;
  }
}

/**
 * A decor slot in the «Украсить» mode (mockup 14): a dashed brass circle with «+» when empty, a faint dashed ring
 * over what stands there; the selected one pulses.
 */
export class DecorSlot {
  constructor(private o: { slot: number; filled: boolean; selected: boolean; label: string }) {}
  html(): string {
    const { slot, filled, selected, label } = this.o;
    return `<button class="decor-slot${filled ? ' filled' : ''}${selected ? ' selected' : ''}" data-slot="${slot}" aria-label="${label}" aria-pressed="${selected}"><span class="slot-face">${filled ? '' : '+'}</span></button>`;
  }
}

export type DecorTileState = 'placed' | 'owned' | 'price' | 'locked';

/**
 * A decor tile in the drawer: the sprite, the name, and «Есть» (bought for this slot) / the price in shine or coins /
 * a lock with its condition. `selected` — brass frame (being tried on in the hall); a selected tile with a price
 * shows the price as the buy button (`afford` — mint, else dim).
 */
export class DecorTile {
  constructor(
    private o: { variant: string; pic: string | null; name: string; state: DecorTileState; status: string; selected: boolean; afford?: boolean },
  ) {}
  html(): string {
    const { variant, pic, name, state, status, selected, afford } = this.o;
    const img = pic ? `<img src="${pic}" alt=""/>` : `<span class="tile-pic-none"></span>`;
    const buy = selected && state === 'price';
    return `<button class="decor-tile ${state}${selected ? ' selected' : ''}${buy ? (afford ? ' buy' : ' short') : ''}" data-variant="${variant}" aria-pressed="${selected}">
      <span class="tile-pic">${img}</span><span class="tile-name">${name}</span><span class="tile-status">${status}</span></button>`;
  }
}
