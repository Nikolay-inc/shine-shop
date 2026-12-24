// One window for every dialog (after Modal in Glowtrail): dimmed backdrop, a card centred in the safe area,
// content top to bottom — picture, title, line under it, text, free HTML, a row of buttons. The card grows with
// its text and scrolls inside if it does not fit. A closable window closes with the cross, a tap that starts and
// ends on the backdrop, or Escape; a window without a cross waits for a button.

import { ICONS } from './icons';
import { t } from '../i18n';

export interface ModalButton {
  /** Element id, and what open() resolves with. */
  id: string;
  /** Button text (may hold an icon). */
  html: string;
  kind?: 'primary' | 'danger' | 'plain' | 'dark' | 'mint';
  big?: boolean;
  /** Shown but not pressable (a price the player cannot pay yet). */
  disabled?: boolean;
  /** Pulses to draw the eye (a free first action). */
  pulse?: boolean;
}

export interface ModalOpts {
  /** Extra class on the card (window look). */
  cls?: string;
  /** Picture above the title (HTML: svg or img). */
  image?: string;
  title?: string;
  /** Line under the title (HTML). */
  subtitle?: string;
  /** Main text (HTML). */
  text?: string;
  /** Free content between the text and the buttons (HTML). */
  body?: string;
  /** Buttons left to right; the last one is the main one (on top when they wrap into a column). */
  buttons: ModalButton[];
  /** Cross, backdrop tap and Escape close it (resolves null). Default true. */
  closable?: boolean;
  /** Called with the card once its content is in place (wire controls that do not close the window). */
  after?: (card: HTMLElement) => void;
}

export class Modal {
  readonly root: HTMLElement;
  private card: HTMLElement;
  private resolve: ((v: string | null) => void) | null = null;
  private closable = true;
  private downOnBackdrop = false;

  constructor(host: HTMLElement) {
    host.insertAdjacentHTML(
      'beforeend',
      `<div id="modal" class="hidden"><div class="modal-card" id="modal-card" role="dialog" aria-modal="true"></div></div>`,
    );
    this.root = host.querySelector<HTMLElement>('#modal')!;
    this.card = this.root.querySelector<HTMLElement>('#modal-card')!;
    // only a tap that starts on the backdrop closes: a finger sliding off a button does not
    this.root.addEventListener('pointerdown', (e) => (this.downOnBackdrop = e.target === this.root));
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root && this.downOnBackdrop && this.closable) this.close(null);
      this.downOnBackdrop = false;
    });
    this.card.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-modal]');
      if (!b) return;
      if (b.dataset.modal === 'x') this.close(null);
      else this.close(b.dataset.modal!);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen && this.closable) this.close(null);
    });
  }

  get isOpen() {
    return !this.root.classList.contains('hidden');
  }

  /** Shows the window; resolves with the id of the pressed button, or null if it was closed. */
  open(o: ModalOpts): Promise<string | null> {
    if (this.isOpen) this.close(null);
    this.closable = o.closable !== false;
    this.card.className = `modal-card ${o.cls ?? ''}`;
    const btn = (b: ModalButton) =>
      `<button class="btn ${b.kind === 'plain' || !b.kind ? '' : b.kind} ${b.big ? 'big' : ''}${b.disabled ? ' disabled' : ''}${b.pulse ? ' pulse' : ''}" id="${b.id}" ${b.disabled ? 'disabled aria-disabled="true"' : `data-modal="${b.id}"`}>${b.html}</button>`;
    this.card.innerHTML = `
      ${this.closable ? `<button class="icon-btn modal-x" data-modal="x" aria-label="${t('common.close')}">${ICONS.close}</button>` : ''}
      ${o.image ? `<div class="modal-img">${o.image}</div>` : ''}
      ${o.title ? `<h2 class="modal-title" id="modal-title">${o.title}</h2>` : ''}
      ${o.subtitle ? `<div class="modal-sub">${o.subtitle}</div>` : ''}
      ${o.text ? `<p class="modal-text">${o.text}</p>` : ''}
      ${o.body ?? ''}
      ${o.buttons.length ? `<div class="modal-actions ${o.buttons.length > 1 ? 'multi' : ''}">${o.buttons.map(btn).join('')}</div>` : ''}`;
    if (o.title) this.card.setAttribute('aria-labelledby', 'modal-title');
    else this.card.removeAttribute('aria-labelledby');
    this.root.classList.remove('hidden');
    o.after?.(this.card);
    return new Promise((resolve) => (this.resolve = resolve));
  }

  /** «Back» of Android: the cross, if the window has one. */
  dismiss() {
    if (this.closable) this.close(null);
  }

  close(result: string | null = null) {
    if (!this.isOpen) return;
    this.root.classList.add('hidden');
    const r = this.resolve;
    this.resolve = null;
    r?.(result);
  }
}
