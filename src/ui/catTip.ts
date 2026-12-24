// The cat's tip (7.3, after LumoTip in Glowtrail): a bubble with its face, a line of text and an arrow to an element,
// a brass ring around it. One at a time; a tap on the bubble or on the element goes on. It never blocks the screen.
import { catHead } from './cat';

export type TipEnd = 'tap' | 'target' | 'gone';

export interface TipOpts {
  text: string;
  /** Selector of the element: it may be re-rendered while the tip is up. */
  target: string;
  /** «1/3» of a tour; the button's word. */
  count?: string;
  next: string;
}

const GAP = 14;
const EDGE = 8;

export class CatTip {
  private box: HTMLElement;
  private ring: HTMLElement;
  private end: ((r: TipEnd) => void) | null = null;

  constructor(private root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div id="cat-ring" class="hidden" aria-hidden="true"></div>
      <button id="cat-tip" class="hidden"><span class="tip-face">${catHead()}</span><span class="tip-main"><span class="tip-line" role="status"></span><span class="tip-foot"><small></small><b></b></span></span><i class="tip-arrow" aria-hidden="true"></i></button>`,
    );
    this.ring = root.querySelector('#cat-ring')!;
    this.box = root.querySelector('#cat-tip')!;
    this.box.addEventListener('click', () => this.end?.('tap'));
  }

  get visible() {
    return this.end !== null;
  }

  /** Resolves when the player taps the bubble or the element, or the element leaves the screen. */
  show(o: TipOpts): Promise<TipEnd> {
    this.end?.('gone');
    const first = this.find(o.target);
    if (!first) return Promise.resolve('gone');
    this.reveal(first);
    this.box.querySelector('.tip-line')!.innerHTML = o.text;
    this.box.querySelector('.tip-foot small')!.textContent = o.count ?? '';
    this.box.querySelector('.tip-foot b')!.textContent = o.next;
    return new Promise((resolve) => {
      // the bubble appears once the element stands still: a sheet slides in, a list scrolls
      let was = '';
      const tick = () => {
        const el = this.find(o.target);
        if (!el) return done('gone');
        const r = el.getBoundingClientRect();
        const at = `${Math.round(r.left)},${Math.round(r.top)}`;
        // on a busy phone a sheet stands below the screen for a moment before it starts to slide in
        const app = this.root.getBoundingClientRect();
        // scrolled away by the player: the ring does not stay behind over the header; it is back with the element
        if (!this.inView(el, r)) {
          this.box.classList.add('hidden');
          this.ring.classList.add('hidden');
        } else if (at === was && r.top < app.bottom && r.bottom > app.top) {
          this.box.classList.remove('hidden');
          this.ring.classList.remove('hidden');
        }
        was = at;
        if (!this.box.classList.contains('hidden')) this.place(el);
      };
      const timer = setInterval(tick, 120);
      const onTap = (e: Event) => {
        if ((e.target as Element).closest?.(o.target)) done('target');
      };
      // before the element's own handler, which may re-render it
      this.root.addEventListener('click', onTap, true);
      const done = (r: TipEnd) => {
        clearInterval(timer);
        this.root.removeEventListener('click', onTap, true);
        this.end = null;
        this.box.classList.add('hidden');
        this.ring.classList.add('hidden');
        resolve(r);
      };
      this.end = done;
    });
  }

  canShow(sel: string) {
    return !!this.find(sel);
  }

  dismiss() {
    this.end?.('gone');
  }

  /**
   * Scrolls the lists around the element until it is seen. Not `scrollIntoView`: that one also scrolls #app while a
   * sheet is still below the screen, and the whole game stays shifted.
   */
  private reveal(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    const by = (from: number, to: number, lo: number, hi: number) => (from < lo ? from - lo : to > hi ? Math.min(to - hi, from - lo) : 0);
    for (let a = el.parentElement; a && a !== this.root; a = a.parentElement) {
      const st = getComputedStyle(a), b = a.getBoundingClientRect();
      if (/auto|scroll/.test(st.overflowY)) a.scrollTop += by(r.top, r.bottom, b.top, b.bottom);
      if (/auto|scroll/.test(st.overflowX)) a.scrollLeft += by(r.left, r.right, b.left, b.right);
    }
  }

  /** At least a strip of the element shows in every list it scrolls in. */
  private inView(el: HTMLElement, r: DOMRect) {
    for (let a = el.parentElement; a && a !== this.root; a = a.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(a).overflowY)) continue;
      const b = a.getBoundingClientRect();
      if (Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) < Math.min(12, r.height / 2)) return false;
    }
    return true;
  }

  /** The element if the player can see it: shown, and not under a window or a sheet. */
  private find(sel: string): HTMLElement | null {
    const el = this.root.querySelector<HTMLElement>(sel);
    if (!el || !el.getClientRects().length) return null;
    const open = (id: string) => !this.root.querySelector(id)?.classList.contains('hidden');
    if (open('#modal') && !el.closest('#modal')) return null;
    if (open('#sheet') && !el.closest('#sheet, #modal')) return null;
    return el;
  }

  private place(el: HTMLElement) {
    const app = this.root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // the header and the tab bar stand inside the safe area: the bubble stays between their outer edges
    const top = this.root.querySelector('.top')!.getBoundingClientRect().top - app.top;
    const tabs = this.root.querySelector('#tabs')!.getBoundingClientRect();
    // a tab's screen scrolls behind the tab bar: its things end above the bar
    const bottom = (el.closest('#screen-body') ? tabs.top - 8 : tabs.bottom) - app.top;
    const t = { l: r.left - app.left, t: Math.max(top, r.top - app.top), r: r.right - app.left, b: Math.min(bottom, r.bottom - app.top) };
    const w = this.box.offsetWidth, h = this.box.offsetHeight;
    const cx = (t.l + t.r) / 2;
    const x = Math.min(Math.max(cx - w / 2, EDGE), app.width - w - EDGE);
    // above if it fits, else below; an element as tall as the screen gets it over its lower part
    const side = t.t - GAP - h >= top ? 'above' : t.b + GAP + h <= bottom ? 'below' : 'over';
    const y = side === 'above' ? t.t - GAP - h : side === 'below' ? t.b + GAP : Math.min(t.b, bottom) - h - GAP;
    this.box.dataset.side = side;
    this.box.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.box.style.setProperty('--ax', `${Math.round(Math.min(Math.max(cx - x, 26), w - 26))}px`);
    this.ring.style.transform = `translate(${Math.round(t.l - 5)}px, ${Math.round(t.t - 5)}px)`;
    this.ring.style.width = `${Math.round(t.r - t.l + 10)}px`;
    this.ring.style.height = `${Math.round(t.b - t.t + 10)}px`;
  }
}
