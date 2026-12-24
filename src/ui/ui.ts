// HTML/CSS interface over the canvas: HUD, goals, helper widget, tabs (workshop / store / collection / profile),
// sheets on the workshop (shop, helpers), modals.
import {
  COLLECTIONS, HELPERS, RARITIES, SKINS, itemById, SPECIAL_TOOLS, TOOLS, albumCount, collectionCoins, collectionItems, collectionProgress, specialAvailable, goals, helperCost, helperCycle, helperRate, nextLockedItem, newestTool, strongestHelper, toolLevel, toolLevelCost, leveledTool,
  TOOL_MAX_LEVEL,
  FURNITURE_MAX_TIER, HALLS, bonusAt, furnitureById, hallFurniture, hallOpen, hallProgress, tierOf, helperIncomeNow, BOOST_MUL, TOURS, ITEMS, toolPrice, type TourId, DAILY_REWARDS, dailyPrize, type DailyStatus, DAY_ITEM_SHINE_MUL, WEEKLY_REPEAT_SHINE, exclusiveVariants, weeklyTheme, WEEKLY_THEMES, type WeeklyTick,
  DECOR_KINDS, HALL_DECOR, decorPrice, decorVariants, decorOwned, decorPlaced, furnitureCostFor, type DecorKind, type DecorResult, type HallId,
  ORDER_POLISH, REP_TIERS, repTier, REP_MAX_TIER, REP_TIER_SHINE, REP_UNLOCKS, ordersOpen, repProgress, reputationTier, type Order,
  DISPLAY_PLACES_MAX, displayCoinRate, displayCount, displayIncome, displayOpen, displayPlaceInfo, displayPlaceOpen, displayPlaceTier, displayPlaces, displayShineRate, type DisplayItem,
  AVATARS, NAME_MAX, nameAllowed, sanitizeName, type AvatarId, type Profile,
  layerRate, rarityById, offlineCap, remoteValues, SELL_AD_MUL, type AdPlace, PRODUCTS, type ProductGrant, type ProductKey, type Purchases, OFFLINE_AD_MUL, OFFLINE_CAP_SECONDS, type CollectionId, type GameEvent, type GameState, type RarityId, type Gesture,
} from '../core';
import { ICONS } from './icons';
import { avatarSvg } from './avatars';
import { APP_BUILD, APP_VERSION, DEBUG_MENU } from '../version';
import { spriteImg, toolSprite } from './sprites';
import { CatLife, catBox, catHead } from './cat';
import { CatTip, type TipEnd } from './catTip';
import { Modal, type ModalButton } from './modal';
import { CustomerBubble, DecorSlot, DecorTile, OrderCard, OrderWait, REP_ICON, ReputationBar, ShowcaseSlot, StoreButton, TierChip, TierStars, amount, rewardChip, spriteIco } from './shopParts';
import { LANGS, fmtDec, fmtDuration, fmtShort, getLocale, t, tk, type Lang } from '../i18n';
import { reducedMotion } from './motion';
import { privacyUrl } from '../feedback';
import { cleanCode, emailLooksRight, normalizeEmail, type AppProvider, type AuthProblem } from '../cloud/account';
import type { SyncStatus } from '../cloud/sync';

/** A filled star (restore stars, Р.7). */
const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="currentColor"/></svg>';

export interface AccountInfo {
  /** null — a guest. */
  email: string | null;
  status: SyncStatus;
  /** Sign-in of the store app; empty in the browser. */
  providers: AppProvider[];
}

/** A game in the «which one goes on» window (8.2). */
export interface GameCard {
  avatar: AvatarId;
  name: string;
  restored: number;
  cards: number;
  coins: number;
}

export type AppSetting = 'vibration' | 'reminder';

export interface UiActions {
  /** The gift in the header: the daily reward (7.1). */
  openDaily(): void;
  /** The bubble on the right: the item of the day and the weekly set (7.2). */
  openToday(): void;
  /** A weekly set's decor as a picture. */
  exclusivePicture(kind: DecorKind, variant: string): string | null;
  /** A video with a reward may be offered here (10.1); the boost: how many are left today; the button in the helpers' sheet. */
  adOffered(place: AdPlace): boolean;
  boostsLeft(): number;
  adBoost(): void;
  /** Purchases (10.2). */
  market(): MarketInfo | null;
  marketOpen(): void;
  marketBuy(key: ProductKey): void;
  marketRestore(): void;
  /** Sound off (settings window; player profile, not progress). */
  isMuted(): boolean;
  /** Statistics (9.1); null — a build without them: no switch. */
  analyticsOn(): boolean | null;
  /** Vibration and the reminder (11.1); null — there is no such thing here (the site). */
  appSettings(): Record<AppSetting, boolean | null>;
  setAppSetting(kind: AppSetting, on: boolean): Promise<void>;
  setAnalytics(on: boolean): void;
  /** The player's card (8.1): name, portrait, language, volumes. */
  profile(): Readonly<Profile>;
  setName(name: string): void;
  setAvatar(id: AvatarId): void;
  /** Saves the language and opens the game in it. */
  setLang(lang: Lang): void;
  /** `done` — the finger is off the slider: save it. */
  setVolume(kind: 'sound' | 'music', v: number, done: boolean): void;
  support(): void;
  /** Account and cloud saves (8.2); null — this build has no cloud. */
  account(): AccountInfo | null;
  /** null — the letter is on its way. */
  sendCode(email: string): Promise<AuthProblem | null>;
  verifyCode(email: string, code: string): Promise<AuthProblem | null>;
  signInWith(provider: AppProvider): Promise<AuthProblem | 'closed' | null>;
  signOut(): void;
  /** The account and its cloud save for good; the game on this device goes on. */
  deleteAccount(): void;
  /** Ads (11.2): must the player be able to open Google's consent form again? Only where the law asks. */
  adPrivacy(): boolean;
  openAdPrivacy(): void;
  /** Debug menu (dev and test builds). */
  debugAction(id: DebugAction): void;
  /** The player tapped the place a tip pointed at (Р.4: the goal opens the shop, the bubble the helpers). */
  tipDone(kind: 'goal' | 'helpers'): void;
  selectTool(id: string): void;
  buyTool(id: string): void;
  upgradeTool(id: string): void;
  buySkin(id: string): void;
  selectSkin(id: string): void;
  buyHelper(id: string): void;
  toggleSound(): void;
  statsText(): string;
  statsData(): { rows: [string, string][]; counts: [string, number][]; events: GameEvent[] };
  resetProgress(): void;
  sheetChanged(open: boolean, kind?: SheetKind): void;
  /** Another tab is in front of the workshop (the game pauses rendering and active time; helpers keep working). */
  tabChanged(tab: TabId): void;
  /** Dark silhouette (data URL) of an item for the album's "next" card; null until it is rendered. */
  silhouette(itemId: string): string | null;
  /** The album picture of an item (the "after" snapshot of its best specimen), or null; and its change counter. */
  thumb(itemId: string): string | null;
  /** The snapshot, or a studio sprite of the model (null until rendered, then `itemPicReady`). */
  itemPic(itemId: string): string | null;
  thumbsVersion(): number;
  /** Album card tapped: the restored item in a window, turning (4.2). */
  viewItem(itemId: string): void;
  /** The shop (6.1): swipe to another hall (index), tap on a piece of furniture. */
  shopHall(i: number): void;
  openFurniture(id: string): void;
  /** «Витрины N/M» in the shop: the showcase manager (6.2). */
  openShowcases(): void;
  /** «Заказы» or the customer bubble: the orders sheet (6.3); a customer's portrait (null until rendered). */
  openOrders(): void;
  portrait(customer: string): string | null;
  /** «Украсить» (6.4): the mode turned on or off, a variant tried on in a slot (null — back to what stands there),
   * a variant placed (bought if needed), a tile's sprite (null until rendered). */
  decorMode(on: boolean): void;
  decorPreview(hall: HallId, slot: number, variant: string | null): void;
  decorPlace(hall: HallId, slot: number, variant: string): DecorResult;
  decorPicture(slot: number, variant: string): string | null;
}

type SheetKind = 'shop' | 'helpers' | 'market';

/** The purchases sheet (10.2): null — this build has no store. Prices are written by the store. */
export interface MarketInfo {
  state: 'loading' | 'ready' | 'empty';
  prices: Partial<Record<ProductKey, string>>;
  owned: Purchases;
}
export type TabId = 'workshop' | 'store' | 'collection' | 'profile';
/** Debug menu actions (a developer's tool, in English like ?debug=uv). */
export const DEBUG_ACTIONS = { coins: '+10 000 coins', shine: '+500 shine', hour: '+1 hour', day: '+1 day', now: 'Real time', perf: 'FPS overlay', bench: 'Benchmark', reset: 'Reset progress' } as const;
export type DebugAction = keyof typeof DEBUG_ACTIONS;
export const TABS: readonly TabId[] = ['workshop', 'store', 'collection', 'profile'];
const TAB_ICON: Record<TabId, string> = { workshop: ICONS.workshop, store: ICONS.store, collection: ICONS.album, profile: ICONS.profile };

const CHEVRON_L = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M30 10L16 24l14 14" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON_R = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M18 10l14 14-14 14" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

/** Counters and prices: short form (12,3 тыс. / 12.3K) by the current language. */
export const fmt = fmtShort;

const fmtRate = (r: number) => (r < 10 ? fmtDec(r) : fmt(r));

/** Name of a data entry in the current language: item.<id>, tool.<id>, … */
const nm = (kind: 'item' | 'tool' | 'tool_short' | 'tool_gen' | 'skin' | 'helper' | 'helper_short' | 'rarity', id: string) => tk(`${kind}.${id}`);

/** The cat's corner of the shop screen, in px from the right edge and up from the lowest tag line. */
const CAT_CORNER = { w: 64, h: 42 };

export class Ui {
  private sheet: SheetKind | null = null;
  /** The tab in front; everything but the workshop is an HTML screen over the paused canvas. */
  tab: TabId = 'workshop';
  private screenStamp = '';
  /** Album tab (collection) in front; null until the player picks one — then the one with the next card. */
  private albumCol: CollectionId | null = null;
  private sheetStamp = '';
  /** How many times the open sheet was fully re-rendered (e2e asserts it stays low while coins tick). */
  sheetRenders = 0;
  private helperCanvas!: HTMLCanvasElement;
  private helperCtx!: CanvasRenderingContext2D;
  private helperT = 0;
  private hwBarPct = -1;
  /** Some helper or helper level is affordable (the bubble's dot; the helpers tip). */
  canHelp = false;
  private streakTimer = 0;
  private coinsShown = 0;
  private goalsKey = '';
  private modal!: Modal;
  /** The antiquarian cat (7.3): its small moves and its tips. */
  cat!: CatLife;
  private catTip!: CatTip;
  private el!: Record<'coins' | 'rate' | 'shine' | 'goals' | 'tools' | 'hw' | 'hwSub' | 'hwBar' | 'cursor' | 'sheetBody', HTMLElement>;

  constructor(private root: HTMLElement, private a: UiActions, private getState: () => GameState) {
    this.build();
    document.fonts?.addEventListener('loadingdone', this.refit);
  }

  private build() {
    this.root.insertAdjacentHTML(
      'beforeend',
      `
      <div id="hud">
        <header class="top">
          <div class="wallet">
            <div class="pill coins" id="coins-pill" aria-label="${t('hud.coins')}"><span class="ico">${ICONS.coin}</span><b id="coins">0</b><small id="rate"></small></div>
            <div class="pill shine" id="shine-pill" aria-label="${t('hud.shine')}"><span class="ico">${ICONS.shine}</span><b id="shine">0</b><button class="pill-plus hidden" id="btn-market" aria-label="${t('market.open')}">+</button></div>
          </div>
          <div class="top-actions">
            <button class="icon-btn gift hidden" id="btn-daily" aria-label="${t('daily.title')}">${spriteImg('gift')}<span class="gift-dot" aria-hidden="true"></span></button>
            <button class="icon-btn" id="btn-settings" aria-label="${t('hud.settings')}">${ICONS.gear}</button>
          </div>
        </header>
        <div id="hud-left" class="ws">
          <div id="goals"></div>
          <div class="hud-row">
          <button id="helper-widget" aria-label="${t('hud.helpers')}">
            <span class="hw-face"><canvas width="128" height="96"></canvas><i class="hw-ring" id="hw-bar"></i></span>
            <span class="hw-boost hidden" id="hw-boost">×${BOOST_MUL}</span>
            <span class="hw-dot" aria-hidden="true"></span>
            <small id="hw-sub"></small>
          </button>
          <button id="today-bubble" class="hidden" aria-label="${t('today.title')}"><span class="tb-face"></span><span class="tb-dot" aria-hidden="true"></span><small id="today-sub"></small></button>
          </div>
        </div>
        <div id="streak" class="ws" aria-live="polite"></div>
        <div id="tip-hand" class="hidden" aria-hidden="true"><div class="hand">${ICONS.hand}</div><p class="tip-text"></p></div>
        <div id="item-info" class="ws">
          ${catBox('cat-ws', t('hud.cat'))}
          <span id="item-badge" class="ribbon"></span>
          <div class="item-line"><span id="item-name"></span></div>
          <div class="progress-row"><div class="progress"><i id="progress-fill"></i><span class="p-star" aria-hidden="true">★</span></div><span id="progress-text">0%</span></div>
        </div>
        <div id="tools" class="ws"></div>
        <div id="polish-bar" class="ws hidden">
          <button id="polish-done" class="btn primary"></button>
        </div>
        <section id="store" class="hidden" aria-labelledby="store-name">
          <div id="store-bar">
            <button class="icon-btn" id="store-prev" aria-label="${t('store.prev')}">${CHEVRON_L}</button>
            <div class="store-head"><h2 id="store-name"></h2><div id="store-dots" aria-hidden="true"></div></div>
            <button class="icon-btn" id="store-next" aria-label="${t('store.next')}">${CHEVRON_R}<span class="arrow-lock hidden">${ICONS.lock}</span></button>
          </div>
          <div id="store-tags"></div>
          <div id="store-lock" class="hidden"><div class="lock-card"><span class="ico">${ICONS.lock}</span><p id="store-lock-text"></p><small id="store-lock-left"></small></div></div>
          <p id="store-hint"></p>
          <div id="store-hand" class="hidden" aria-hidden="true"><div class="hand">${ICONS.hand}</div></div>
          <div id="store-actions"></div>
          <div id="decor-ui" class="hidden">
            <div id="decor-bar"><div class="decor-head"><h2>${t('decor.title')}</h2><p id="decor-sub"></p></div><button class="store-btn mint" id="decor-done"><span class="lbl">${t('decor.done')}</span></button></div>
            <div id="decor-slots"></div>
            <div id="decor-drawer"><div id="decor-tabs" role="tablist"></div><div id="decor-tiles"></div></div>
          </div>
        </section>
        <section id="screen" class="hidden" aria-labelledby="screen-title">
          <div class="screen-panel"><h2 id="screen-title"></h2><div id="screen-body"></div></div>
        </section>
        <nav id="tabs" role="tablist">
          ${TABS.map((id) => `<button role="tab" data-tab="${id}" aria-selected="${id === 'workshop'}">${TAB_ICON[id]}<span>${t(`tab.${id}`)}</span>${id === 'collection' ? '<em id="album-count"></em>' : ''}</button>`).join('')}
        </nav>
      </div>
      <div id="cursor"></div>
      <div id="hint" class="hidden"><div class="hand">${ICONS.hand}</div><div class="trail"></div></div>
      <div id="sheet-backdrop" class="hidden"></div>
      <section id="sheet" class="hidden" role="dialog" aria-modal="true">
        <div class="sheet-head"><h2 id="sheet-title"></h2><span class="sheet-coins"><span class="ico" id="sheet-ico">${ICONS.coin}</span><b id="sheet-coins"></b></span><button class="icon-btn" id="sheet-close" aria-label="${t('common.close')}">${ICONS.close}</button></div>
        <div id="sheet-body"></div>
      </section>
      <div id="toasts"></div>
      <div id="loading" class="hidden"><div class="spinner"></div></div>
    `,
    );
    this.helperCanvas = $<HTMLCanvasElement>('#helper-widget canvas', this.root);
    this.helperCtx = this.helperCanvas.getContext('2d')!;
    this.modal = new Modal(this.root);
    this.cat = new CatLife(this.root);
    this.catTip = new CatTip(this.root);
    this.el = {
      coins: $('#coins', this.root),
      shine: $('#shine', this.root),
      rate: $('#rate', this.root),
      goals: $('#goals', this.root),
      tools: $('#tools', this.root),
      hw: $('#helper-widget', this.root),
      hwSub: $('#hw-sub', this.root),
      hwBar: $('#hw-bar', this.root),
      cursor: $('#cursor', this.root),
      sheetBody: $('#sheet-body', this.root),
    };
    this.el.goals.addEventListener('click', (e) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>('.goal');
      if (!g) return;
      this.a.tipDone('goal');
      if (g.dataset.kind === 'album') this.setTab('collection');
      else this.openSheet(g.dataset.kind === 'helper' ? 'helpers' : 'shop');
    });
    $('#btn-settings', this.root).addEventListener('click', () => void this.showSettings());
    $('#btn-market', this.root).addEventListener('click', () => this.openSheet('market'));
    $('#btn-daily', this.root).addEventListener('click', () => this.a.openDaily());
    $('#today-bubble', this.root).addEventListener('click', () => this.a.openToday());
    $('#polish-done', this.root).addEventListener('click', () => {
      const p = this.polishPick;
      this.polishPick = null;
      this.setPolishMode('');
      p?.('done');
    });
    this.root.querySelectorAll<HTMLButtonElement>('#tabs button').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as TabId)));
    $('#screen-body', this.root).addEventListener('click', (e) => this.onSheetClick(e));
    // volume sliders (8.1): heard while they move, saved when the finger is off
    for (const type of ['input', 'change'] as const)
      $('#screen-body', this.root).addEventListener(type, (e) => {
        const el = (e.target as HTMLElement).closest<HTMLInputElement>('input[data-vol]');
        if (!el) return;
        this.a.setVolume(el.dataset.vol as 'sound' | 'music', Number(el.value) / 100, type === 'change');
        this.syncVolumes();
      });
    $('#helper-widget', this.root).addEventListener('click', () => {
      this.a.tipDone('helpers');
      this.openSheet('helpers');
    });
    $('#store-prev', this.root).addEventListener('click', () => this.a.shopHall(this.storeHall - 1));
    $('#store-next', this.root).addEventListener('click', () => this.a.shopHall(this.storeHall + 1));
    $('#store-actions', this.root).addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('#store-showcases')) this.a.openShowcases();
      if ((e.target as HTMLElement).closest('#store-orders')) this.a.openOrders();
      if ((e.target as HTMLElement).closest('#store-decor')) this.enterDecor();
    });
    $('#decor-done', this.root).addEventListener('click', () => this.exitDecor());
    $('#decor-slots', this.root).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]');
      if (b) this.decorSelect(Number(b.dataset.slot));
    });
    $('#decor-tabs', this.root).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-kind]');
      if (!b || !this.decor) return;
      const slot = HALL_DECOR.indexOf(b.dataset.kind as DecorKind);
      if (slot >= 0) this.decorSelect(slot);
    });
    $('#decor-tiles', this.root).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-variant]');
      if (b) this.decorTile(b.dataset.variant!);
    });
    $('#store-tags', this.root).addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('#store-customer')) return this.a.openOrders();
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-furn]');
      if (b) this.a.openFurniture(b.dataset.furn!);
    });
    $('#sheet-close', this.root).addEventListener('click', () => this.closeSheet());
    $('#sheet-backdrop', this.root).addEventListener('click', () => this.closeSheet());
    $('#tools', this.root).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tool]');
      if (!b) return;
      const s = this.getState();
      if (s.toolsOwned.includes(b.dataset.tool!)) this.a.selectTool(b.dataset.tool!);
      else this.openSheet('shop');
    });
    $('#sheet-body', this.root).addEventListener('click', (e) => this.onSheetClick(e));
  }

  get sheetOpen() {
    return this.sheet !== null;
  }

  get modalOpen() {
    return this.modal.isOpen;
  }

  // ---------- HUD ----------

  /** Full HUD update — after purchases, sales, item changes, selections. */
  refresh() {
    const s = this.getState();
    const ac = albumCount(s);
    $('#album-count', this.root).textContent = `${ac.have}/${ac.total}`;

    // tool palette: owned tools + the next one locked
    const skin = SKINS.find((k) => k.id === s.skin)!;
    const next = TOOLS.find((t) => !s.toolsOwned.includes(t.id));
    this.el.tools.innerHTML = TOOLS.filter((t) => s.toolsOwned.includes(t.id) || t === next)
      .map((t) => {
        const owned = s.toolsOwned.includes(t.id);
        return `<button data-tool="${t.id}" data-cost="${owned ? '' : t.cost}" class="tool ${s.tool === t.id ? 'active' : ''} ${owned ? '' : 'locked'}" aria-label="${nm('tool', t.id)}">
          ${toolSprite(t.id, skin.id, owned ? '' : 'off')}
          ${owned ? '' : `<span class="tool-lock">${ICONS.lock}</span><span class="price">${ICONS.coin}${fmt(t.cost)}</span>`}
          ${s.tool === t.id ? `<span class="tool-lvl" aria-hidden="true">${Array.from({ length: TOOL_MAX_LEVEL }, (_, i) => `<i class="${i < toolLevel(s, t.id) ? 'on' : ''}"></i>`).join('')}</span>` : ''}
        </button>`;
      })
      .join('');

    // the helper bubble (Р.4) shows the strongest helper (5.2) and the income; its sheet lists them all
    const top = strongestHelper(s.helpers);
    this.el.hw.classList.toggle('locked', !top);
    this.el.hw.dataset.helper = top?.id ?? HELPERS[0].id;
    const title = top ? t('hud.helper_level', { name: nm('helper_short', top.id), level: s.helpers[top.id] }) : nm('helper_short', HELPERS[0].id);
    this.el.hw.title = title;
    this.el.hw.setAttribute('aria-label', `${t('hud.helpers')}: ${title}`);
    if (!top) this.el.hwSub.innerHTML = `${ICONS.coin}${fmt(HELPERS[0].unlockCost)}`;
    this.goalsKey = '';
    this.refreshLight();
    if (this.sheet) this.renderSheet(false);
  }

  private fitKey = '';
  /** A font that came later than the first measurement (Unbounded loads with the first sheet): measure again. */
  private refit = () => {
    this.fitKey = '';
    this.fitHeader();
  };
  /**
   * Б20: the sums must not run under the round buttons, nor the coins of a sheet over its title. Measured only when a
   * length changes (a digit more, the gift, the width), not on every payout.
   */
  private fitHeader() {
    const top = $('.top', this.root);
    const len = (e: Element) => e.textContent!.length;
    const sheetCoins = $('#sheet-coins', this.root), title = $('#sheet-title', this.root);
    const key = [len(this.el.coins), len(this.el.shine), len(this.el.rate), $('#btn-daily', this.root).classList.contains('hidden'), this.root.clientWidth, len(sheetCoins), title.textContent].join('|');
    if (key === this.fitKey) return;
    this.fitKey = key;
    const over = (e: HTMLElement) => e.scrollWidth > e.clientWidth;
    const wallet = $('.wallet', this.root);
    for (const step of ['0', '1', '2']) {
      top.dataset.fit = step;
      if (!over(wallet)) break;
    }
    const head = $('.sheet-head', this.root);
    head.classList.remove('tight');
    title.style.fontSize = '';
    if (!over(title)) return;
    head.classList.add('tight');
    for (let px = Math.floor(parseFloat(getComputedStyle(title).fontSize)); over(title) && px > 14; px--) title.style.fontSize = `${px - 1}px`;
  }

  /**
   * Cheap update on coin changes (helper payouts): coins, income, goal progress, "affordable" marks and the
   * open sheet's price buttons — all in place, no DOM is replaced.
   */
  refreshLight() {
    const s = this.getState();
    this.coinsShown = s.economy.coins;
    this.el.coins.textContent = fmt(s.economy.coins);
    this.el.shine.textContent = fmt(s.economy.shine);
    const rate = helperIncomeNow(s);
    $('#hw-boost', this.root).classList.toggle('hidden', !(s.boost > 0 && rate > 0));
    const rateText = rate > 0 ? t('hud.rate', { rate: fmtRate(rate) }) : '';
    this.el.rate.textContent = rateText;
    this.fitHeader();
    if (rate > 0) this.el.hwSub.textContent = rateText;
    this.el.hw.classList.toggle('afford', rate === 0 && s.economy.coins >= HELPERS[0].unlockCost);

    // the goal card (Р.4: one card — the next purchase, else the next album card); rebuilt only when the goal itself
    // changes, progress updated in place
    const gs = goals(s).slice(0, 1);
    const key = gs.map((g) => g.kind + g.id + g.need).join('|');
    if (key !== this.goalsKey) {
      this.goalsKey = key;
      this.el.goals.innerHTML = gs
        .map((g) => {
          const icon = g.kind === 'tool' ? toolSprite(g.id) : g.kind === 'helper' ? ICONS.helper : ICONS.album;
          const title = nm(g.kind === 'album' ? 'item' : g.kind, g.id);
          const short = g.kind === 'album' ? title : nm(g.kind === 'tool' ? 'tool_short' : 'helper_short', g.id);
          return `<div class="goal" data-kind="${g.kind}" data-id="${g.id}" title="${title}"><span class="gi">${icon}</span><div class="gt"><div class="gh"><em class="g-tag">${t('hud.goal')}</em><span>${short}</span></div><div class="gp"><div class="bar"><i></i></div><b></b></div></div></div>`;
        })
        .join('');
    }
    const nodes = this.el.goals.children;
    gs.forEach((g, i) => {
      const n = nodes[i] as HTMLElement;
      const pct = Math.min(100, (g.have / g.need) * 100);
      n.classList.toggle('ready', pct >= 100);
      (n.querySelector('.bar i') as HTMLElement).style.width = `${pct}%`;
      n.querySelector('b')!.textContent = g.kind === 'album' ? `${g.have}/${g.need}` : `${fmt(g.have)}/${fmt(g.need)}`;
    });

    // affordable marks
    this.el.tools.querySelectorAll<HTMLElement>('.tool.locked').forEach((b) => b.classList.toggle('afford', s.economy.coins >= Number(b.dataset.cost)));
    const canHelp = HELPERS.some((h) => s.economy.coins >= helperCost(h, s.helpers[h.id] ?? 0));
    this.el.hw.classList.toggle('dot', canHelp);
    this.canHelp = canHelp;
    if (this.sheet) {
      this.renderSheet(false);
      this.updatePriceButtons(s.economy.coins);
      this.sheetMoney(s);
      this.fitHeader();
    }
  }

  /** Cheap per-frame check for the coin counter only. */
  refreshCoins() {
    const s = this.getState();
    if (Math.floor(s.economy.coins) !== Math.floor(this.coinsShown)) this.refreshLight();
  }

  setItem(id: string, rarity: RarityId, golden: boolean, sizeCm?: number, day = false) {
    $('#item-name', this.root).innerHTML = `${nm('item', id)}${sizeCm ? ` <small class="size">${t('hud.item_size', { cm: sizeCm })}</small>` : ''}`;
    // the rarity ribbon (Р.4: every rarity, the golden find in gold)
    const b = $('#item-badge', this.root);
    const r = rarityById(rarity);
    b.textContent = golden ? t('hud.golden_find') : day ? `${t('today.item')} · ${nm('rarity', r.id)}` : nm('rarity', r.id);
    b.className = `ribbon ${golden ? 'golden' : r.id === 'common' ? '' : r.id}`;
    $('#item-info', this.root).classList.toggle('golden', golden);
  }

  // ---------- daily reward (7.1) ----------

  /** The gift in the header, while today's reward waits. */
  setDaily(ready: boolean) {
    $('#btn-daily', this.root).classList.toggle('hidden', !ready);
    this.fitHeader();
  }

  /** The week: claimed days with a check, today's on brass, the rest ahead. True — «Забрать». */
  async showDaily(st: DailyStatus): Promise<boolean> {
    const s = this.getState();
    const days = DAILY_REWARDS.map((r, i) => {
      const p = dailyPrize(s, i);
      const state = i < st.step ? 'got' : i === st.step ? 'today' : '';
      const last = i === DAILY_REWARDS.length - 1;
      const pic = r.skin ? (p.skin ? toolSprite(s.tool, p.skin) : spriteImg('chest')) : spriteImg(r.boost ? 'boost' : r.shine ? 'gem' : 'coin');
      const lines = [
        p.skin ? `<b>${t('daily.skin', { name: nm('skin', p.skin) })}</b>` : '',
        p.coins ? `<b class="nobr">${last ? ICONS.coin : ''}+${fmt(p.coins)}</b>` : '',
        p.shine ? `<b class="nobr">${last ? ICONS.shine : ''}+${fmt(p.shine)}</b>` : '',
        p.boost ? `<b aria-label="${t('daily.boost_name')}">${t('daily.boost', { mul: BOOST_MUL, time: nobr(fmtDuration(p.boost)) })}</b>` : '',
      ].join('');
      return `<li class="day ${state} ${last ? 'last' : ''}" ${state === 'today' ? 'aria-current="date"' : ''}><em>${t('daily.day', { n: i + 1 })}</em><span class="day-pic">${pic}</span><span class="day-val">${lines}</span>${state === 'got' ? `<i class="day-check">${ICONS.check}</i>` : ''}</li>`;
    }).join('');
    const r = await this.modal.open({
      cls: 'daily',
      title: t('daily.title'),
      subtitle: t(st.back ? 'daily.back' : 'daily.sub'),
      body: `<ol class="days">${days}</ol>`,
      buttons: [{ id: 'daily-claim', kind: 'primary', big: true, html: t('daily.claim') }],
    });
    return r === 'daily-claim';
  }

  /** The 7th day's skin; true — put it on. */
  async showDailySkin(skin: string): Promise<boolean> {
    const r = await this.modal.open({
      cls: 'collection-done daily-skin',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><span class="col-done-ico">${toolSprite(this.getState().tool, skin)}</span>`,
      title: t('daily.skin_title'),
      text: t('daily.skin_text', { name: nm('skin', skin) }),
      buttons: [{ id: 'skin-wear', kind: 'primary', big: true, html: t('daily.wear') }],
    });
    return r === 'skin-wear';
  }

  // ---------- the cat's introductions (7.3) ----------

  private tourTarget(tour: TourId, n: number): string {
    switch (tour) {
      case 'tools':
        return ['#sheet .tool-card.next', '#sheet .tool-card.next [data-action="buy-tool"]', '#sheet .tool-card.hand'][n - 1];
      case 'orders':
        return ['#modal .order-card:not(.wait)', '#modal .order-give.pulse', '#modal .rep-bar'][n - 1];
      case 'collection':
        return ['#screen-body .col-tabs', '#screen-body .col-reward', '#screen-body .acard.owned'][n - 1];
      case 'profile':
        return ['#screen-body .player-card', '#screen-body .volumes'][n - 1];
      case 'today':
        return '#today-bubble';
    }
  }

  get catTalks() {
    return this.catTip.visible;
  }

  /** One step of a tour; null — its element is not on the screen (the step waits for another visit). */
  catStep(tour: TourId, n: number, onShow: () => void): Promise<TipEnd | null> {
    const target = this.tourTarget(tour, n);
    if (tour === 'collection' && n === 3 && !this.catTip.canShow(target)) {
      // the album opened on the next card's set: turn to one that already has an item
      const own = ITEMS.find((x) => this.getState().album[x.id]);
      if (own) {
        this.albumCol = own.collection;
        this.renderScreen(true);
      }
    }
    if (!this.catTip.canShow(target)) return Promise.resolve(null);
    onShow();
    const total = TOURS[tour];
    return this.catTip.show({ target, text: tk(`cat.${tour}.${n}`), count: total > 1 ? t('cat.count', { n, total }) : '', next: t(n < total ? 'cat.next' : 'cat.ok') });
  }

  dismissCat() {
    this.catTip.dismiss();
  }

  private pointing = false;
  /** The cat raises a paw while the hand teaches a new layer. */
  catPoints(on: boolean) {
    if (on === this.pointing) return;
    this.pointing = on;
    $('#cat-ws', this.root).classList.toggle('point', on);
  }

  // ---------- item of the day and weekly set (7.2) ----------

  private todayKey = '';
  /**
   * The bubble on the right, across from the helper's: the item of the day while it waits, then the weekly set's
   * count; gone when both are done. Rebuilt only when something changed.
   */
  updateToday(): boolean {
    const s = this.getState();
    const d = s.dayItem && !s.dayItem.done ? s.dayItem : null;
    const w = s.weekly && !s.weekly.done ? s.weekly : null;
    const on = !!s.current?.day;
    const pic = d ? this.a.itemPic(d.itemId) : w ? this.a.exclusivePicture(weeklyTheme(w.theme).kind, weeklyTheme(w.theme).decor) : null;
    const key = `${d?.itemId}|${w?.theme}|${w?.have.length}|${on}|${pic?.length}`;
    if (key === this.todayKey) return false;
    this.todayKey = key;
    const el = $('#today-bubble', this.root);
    el.classList.toggle('hidden', !d && !w);
    el.classList.toggle('waiting', !!d && !on);
    $('.tb-face', el).innerHTML = pic ? `<img src="${pic}" alt="">` : ICONS.sparkle;
    $('#today-sub', this.root).innerHTML = d ? `×${DAY_ITEM_SHINE_MUL}<span class="ico">${ICONS.shine}</span>` : w ? `${w.have.length}/${w.items.length}` : '';
    el.setAttribute('aria-label', d ? t('today.item') : t('today.weekly'));
    return true;
  }

  /** The window behind the bubble: the item of the day and the weekly set. True — «Почистить». */
  async showToday(next: boolean): Promise<boolean> {
    const s = this.getState();
    const d = s.dayItem, w = s.weekly;
    const pic = (id: string) => {
      const p = this.a.itemPic(id);
      return `<span class="today-img" data-pic="${id}">${p ? `<img src="${p}" alt="">` : ICONS.sparkle}</span>`;
    };
    const now = !!d && !d.done && !!s.current?.day;
    const item = d
      ? `<section class="card today-card${d.done ? ' done' : ''}"><h3>${t('today.item')}</h3><div class="today-row"><span class="today-pic r-${d.rarity}">${pic(d.itemId)}</span>
        <div class="today-main"><span class="ribbon ${d.rarity}">${nm('rarity', d.rarity)}</span><b>${nm('item', d.itemId)}</b>
        <small>${d.done ? t('today.item_done') : now ? t('today.item_now') : next ? t('today.item_next') : t('today.item_text', { mul: DAY_ITEM_SHINE_MUL })}</small></div></div></section>`
      : '';
    let set = '';
    if (w) {
      const theme = weeklyTheme(w.theme);
      const owned = !w.done && s.decor.exclusive.includes(theme.decor);
      const p = this.a.exclusivePicture(theme.kind, theme.decor);
      const pics = w.items.map((id) => `<li class="${w.have.includes(id) ? 'got' : ''}" title="${nm('item', id)}">${pic(id)}${w.have.includes(id) ? `<i class="day-check">${ICONS.check}</i>` : ''}</li>`).join('');
      set = `<section class="card today-card${w.done ? ' done' : ''}"><h3>${t('today.weekly')}: <span>${tk(`weekly.${w.theme}`)}</span></h3><ul class="today-set">${pics}</ul>
        <div class="today-reward">${p ? `<img src="${p}" alt="">` : ''}<span>${w.done ? t('today.weekly_done') : owned ? t('today.reward_shine', { n: WEEKLY_REPEAT_SHINE }) : t('today.reward', { name: tk(`decor.${theme.decor}`) })}</span></div>
        ${w.done ? '' : `<small>${t('today.weekly_text')}</small>`}</section>`;
    }
    const start = !!d && !d.done && !now && !next;
    const r = await this.modal.open({
      cls: 'today',
      title: t('today.title'),
      body: item + set,
      buttons: [start ? { id: 'today-start', kind: 'primary', big: true, html: t('today.start') } : { id: 'today-ok', kind: 'primary', big: true, html: t('common.close') }],
    });
    return r === 'today-start';
  }

  /** A studio sprite is ready: the bubble and the open window show it. */
  itemPicReady(id: string) {
    this.root.querySelectorAll<HTMLElement>(`.today-img[data-pic="${id}"]`).forEach((e) => (e.innerHTML = `<img src="${this.a.itemPic(id)}" alt="">`));
    this.updateToday();
  }

  /** The weekly set is complete. */
  async showWeeklyDone(r: NonNullable<WeeklyTick['reward']>): Promise<void> {
    const pic = this.a.exclusivePicture(weeklyTheme(r.theme).kind, r.decor);
    const theme = tk(`weekly.${r.theme}`);
    await this.modal.open({
      cls: 'collection-done weekly-done',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><span class="col-done-ico">${r.isNew && pic ? `<img src="${pic}" alt="">` : spriteImg('gem')}</span>`,
      title: t('today.set_title'),
      text: r.isNew ? t('today.set_decor', { theme, name: tk(`decor.${r.decor}`) }) : t('today.set_shine', { theme, n: r.shine }),
      buttons: [{ id: 'weekly-ok', kind: 'primary', big: true, html: t('collection_done.ok') }],
    });
  }

  /** Settings (Р.4, the gear in the header): sound on / off. */
  async showSettings() {
    const row = () => `<button class="btn set-row ${this.a.isMuted() ? '' : 'mint'}" id="set-sound"><span class="lbl">${t('hud.sound')}</span><b>${t(this.a.isMuted() ? 'settings.off' : 'settings.on')}</b></button>`;
    const p = this.modal.open({ cls: 'settings', title: t('hud.settings'), body: `<div class="set-list">${row()}</div>`, buttons: [{ id: 'settings-ok', html: t('common.done'), kind: 'primary' }] });
    this.root.querySelector('.set-list')?.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('#set-sound')) return;
      this.a.toggleSound();
      this.syncVolumes(); // the gear is on the profile screen too
      (this.root.querySelector('.set-list') as HTMLElement).innerHTML = row();
    });
    await p;
  }

  /**
   * Cleaning streak splash (Р.4): «Хорошо» → «Отлично» → «Блестяще!» with «серия ×N», near the item's top right.
   * Only a word on the screen: no coins, no economy.
   */
  streak(level: number, x: number, y: number) {
    const el = $('#streak', this.root);
    const word = level >= 3 ? 'streak.brilliant' : level === 2 ? 'streak.great' : 'streak.good';
    el.innerHTML = `<b class="splash">${t(word)}</b>${level >= 2 ? `<span class="series">${t('streak.series', { n: level })}</span>` : ''}`;
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
    clearTimeout(this.streakTimer);
    this.streakTimer = window.setTimeout(() => el.classList.remove('show'), 1500);
  }

  /** The hand that shows a new place (Р.4): the goal card or the helper bubble; null hides it. */
  tipHand(kind: 'goal' | 'helpers' | null) {
    const h = $('#tip-hand', this.root);
    h.classList.toggle('hidden', !kind);
    if (!kind) return;
    const target = $(kind === 'goal' ? '#goals .goal' : '#helper-widget', this.root);
    const r = target.getBoundingClientRect();
    const root = this.root.getBoundingClientRect();
    h.dataset.kind = kind;
    h.style.left = `${Math.round(r.left - root.left + (kind === 'goal' ? 36 : r.width / 2))}px`;
    h.style.top = `${Math.round(r.top - root.top + r.height * 0.6)}px`;
    (h.querySelector('.tip-text') as HTMLElement).textContent = t(kind === 'goal' ? 'tip.goal' : 'tip.helpers');
  }

  setProgress(p: number) {
    const pct = Math.min(100, Math.floor(p * 100));
    $('#progress-fill', this.root).style.width = `${pct}%`;
    $('#progress-text', this.root).textContent = `${pct}%`;
  }

  // ---------- polishing (3.4) ----------

  private polishPick: ((v: 'done') => void) | null = null;
  private polishPct = -1;
  private polishPrice = -1;

  /** HUD mode under the item: the clean palette, the polish choice or the rag. */
  private setPolishMode(mode: '' | 'polish') {
    const hud = $('#hud', this.root);
    if (mode) hud.dataset.mode = mode;
    else delete hud.dataset.mode;
    $('#polish-bar', this.root).classList.toggle('hidden', !mode);
    $('#item-info', this.root).classList.toggle('polishing', mode === 'polish');
  }

  /** The rag: resolves on «Готово» (or when the game ends it at full shine via endPolish). */
  polishing(): Promise<void> {
    this.polishPct = -1;
    this.polishPrice = -1;
    this.setPolishMode('polish');
    return new Promise((res) => (this.polishPick = () => res()));
  }

  /** Shine 0..1 and the price it gives now (progress line and the «Готово» button). */
  setPolish(share: number, price: number) {
    const pct = Math.min(100, Math.floor(share * 100));
    if (pct !== this.polishPct) {
      this.polishPct = pct;
      $('#progress-fill', this.root).style.width = `${pct}%`;
      $('#progress-text', this.root).textContent = t('polish.shine', { pct });
    }
    if (price !== this.polishPrice) {
      this.polishPrice = price;
      $('#polish-done', this.root).innerHTML = `${t('polish.done')} <span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(price)}</span>`;
    }
  }

  /** Ends the choice / the rag (resolves a pending wait as "done"). */
  endPolish() {
    const p = this.polishPick;
    this.polishPick = null;
    this.setPolishMode('');
    p?.('done');
  }

  get polishOpen(): boolean {
    return !!this.polishPick;
  }

  setLoading(on: boolean) {
    $('#loading', this.root).classList.toggle('hidden', !on);
  }

  // ---------- tool cursor & hint ----------

  private cx = NaN;
  private cy = NaN;
  private cVisible = false;
  private cActive = false;

  setCursor(x: number, y: number, visible: boolean, active: boolean) {
    if (x === this.cx && y === this.cy && visible === this.cVisible && active === this.cActive) return;
    this.cx = x;
    this.cy = y;
    if (visible !== this.cVisible) this.el.cursor.classList.toggle('visible', visible);
    this.cVisible = visible;
    this.cActive = active;
    this.el.cursor.style.transform = `translate(${x}px, ${y}px) rotate(${active ? -18 : -8}deg) scale(${active ? 1.08 : 1})`;
  }

  setCursorTool(id: string, skinId: string) {
    const sk = SKINS.find((k) => k.id === skinId)!;
    $('#cursor', this.root).innerHTML = toolSprite(id, sk.id);
  }

  /** The hand: `gesture` picks its motion — rub (to and fro), swipe (one long sweep), peel (press, then pull). */
  showHint(on: boolean, x = 0, y = 0, gesture: Gesture = 'rub') {
    const h = $('#hint', this.root);
    h.classList.toggle('hidden', !on);
    if (h.dataset.g !== gesture) h.dataset.g = gesture;
    if (on) h.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** e2e: is the hand up, with which gesture, and where. */
  hintState() {
    const h = $('#hint', this.root);
    if (h.classList.contains('hidden')) return null;
    const r = h.getBoundingClientRect();
    return { gesture: h.dataset.g ?? 'rub', x: r.left, y: r.top };
  }

  // ---------- helper widget animation ----------

  drawHelper(dt: number) {
    const s = this.getState();
    // «reduce motion»: the helper's scene stands still, its ring still shows the cycle (Р.7)
    if (!reducedMotion()) this.helperT += dt;
    const c = this.helperCanvas;
    const g = this.helperCtx;
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const def = strongestHelper(s.helpers) ?? HELPERS[0];
    const lvl = s.helpers[def.id] ?? 0;
    const cycle = helperCycle(def, Math.max(1, lvl));
    const p = lvl ? (s.helperProgress[def.id] ?? 0) / cycle : 0;
    const pct = Math.min(100, Math.round(p * 100));
    if (pct !== this.hwBarPct) {
      this.hwBarPct = pct;
      this.el.hwBar.style.setProperty('--p', String(pct));
    }
    drawBench(g, W);
    const on = lvl > 0;
    const k = this.helperT * (6 / cycle) * Math.PI;
    if (def.id === 'bath') drawBath(g, W, this.helperT, p, on);
    else if (def.id === 'polisher') drawPolisher(g, W, this.helperT, k, p, on);
    else if (def.id === 'blaster') drawBlaster(g, W, this.helperT, p, on);
    else drawArm(g, W, k, p, on);
  }

  // ---------- floating texts & toasts ----------

  coinPop(x: number, y: number, amount: number, big = false) {
    this.pop('coin', x, y, amount, big);
  }

  /** Shine flies from the item to its counter in the header (5.1). */
  shinePop(x: number, y: number, amount: number) {
    this.pop('shine', x, y, amount, true);
  }

  private pop(kind: 'coin' | 'shine', x: number, y: number, amount: number, big: boolean) {
    const pill = $(kind === 'shine' ? '#shine-pill' : '#coins-pill', this.root);
    this.flyTo(pill, kind === 'shine' ? ICONS.shine : ICONS.coin, `coin-pop ${kind === 'shine' ? 'shine-pop' : ''} ${big ? 'big' : ''}`, `+${fmt(amount)}`, x, y, big ? 6 : 3);
  }

  /**
   * Reputation from an order flies to its medal (Р.7): the one in the orders sheet when it is open again, else the
   * shop's; without either on screen only the amount shows.
   */
  repPop(x: number, y: number, amount: number) {
    const medal = this.root.querySelector<HTMLElement>('#modal:not(.hidden) .rep-medal') ?? this.root.querySelector<HTMLElement>('#store-actions .rep-medal');
    this.flyTo(medal, REP_ICON, 'coin-pop rep-pop big', `+${fmt(amount)}`, x, y, 3);
  }

  /**
   * The amount pops up where it was earned and fades; `n` copies of the icon fly in an arc to `target` (README
   * «Движение и звук»: coins fly in an arc to the counter, the counter jumps). With «reduce motion» only the amount
   * shows and the counter jumps.
   */
  private flyTo(target: HTMLElement | null, icon: string, cls: string, text: string, x: number, y: number, n: number) {
    const still = reducedMotion();
    const label = document.createElement('div');
    label.className = cls;
    label.innerHTML = `${icon}${text}`;
    label.style.left = `${x}px`;
    label.style.top = `${y}px`;
    this.root.appendChild(label);
    label.animate(
      still
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [
            { transform: 'translate(-50%,-50%) scale(0.6)', opacity: 0 },
            { transform: 'translate(-50%,-110%) scale(1.1)', opacity: 1, offset: 0.2 },
            { transform: 'translate(-50%,-150%) scale(1)', opacity: 1, offset: 0.7 },
            { transform: 'translate(-50%,-170%) scale(1)', opacity: 0 },
          ],
      { duration: 1000, easing: 'ease-out' },
    ).onfinish = () => label.remove();
    const bump = () => {
      if (!target) return;
      target.classList.remove('bump');
      void target.offsetWidth;
      target.classList.add('bump');
    };
    const tr = target?.getBoundingClientRect();
    if (still || !tr || !tr.width) {
      setTimeout(bump, 300);
      return;
    }
    const rootR = this.root.getBoundingClientRect();
    const tx = tr.left - rootR.left + Math.min(22, tr.width / 2);
    const ty = tr.top - rootR.top + tr.height / 2;
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'fly-ico';
      el.innerHTML = icon;
      this.root.appendChild(el);
      // a quadratic arc: from a point around the amount, up over the straight line, to the counter
      const sx = x + (Math.random() - 0.5) * 50, sy = y + (Math.random() - 0.5) * 30;
      const cx = (sx + tx) / 2 + (Math.random() - 0.5) * 80, cy = Math.min(sy, ty) - 70 - Math.random() * 60;
      const frames: Keyframe[] = [];
      for (let k = 0; k <= 10; k++) {
        const u = k / 10, t = u * u * (3 - 2 * u), v = 1 - t;
        const px = v * v * sx + 2 * v * t * cx + t * t * tx;
        const py = v * v * sy + 2 * v * t * cy + t * t * ty;
        frames.push({ transform: `translate(${px}px,${py}px) translate(-50%,-50%) scale(${k === 0 ? 0.4 : 1 - 0.35 * t})`, opacity: k === 0 ? 0 : 1 });
      }
      const delay = 180 + i * 70;
      el.animate(frames, { duration: 650, delay, fill: 'both' }).onfinish = () => {
        el.remove();
        if (i === 0 || i === n - 1) bump();
      };
    }
  }

  /**
   * A piece of furniture restored (Р.7): a dust cloud, a flash, then the stars of its new tier. The scene changes
   * the piece under the flash (`onFlash`). With «reduce motion» only the flash, and the piece changes at once.
   */
  restoreFx(x: number, y: number, tier: number, onFlash: () => void) {
    const still = reducedMotion();
    const wrap = document.createElement('div');
    wrap.className = 'restore-fx';
    wrap.style.left = `${x}px`;
    wrap.style.top = `${y}px`;
    const flashAt = still ? 0 : 420;
    let html = '<i class="rf-flash"></i>';
    if (!still) for (let i = 0; i < 10; i++) html += '<i class="rf-dust"></i>';
    for (let i = 0; i < tier; i++) html += `<i class="rf-star">${STAR_SVG}</i>`;
    wrap.innerHTML = html;
    this.root.appendChild(wrap);
    wrap.querySelectorAll<HTMLElement>('.rf-dust').forEach((d, i) => {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4, r = 46 + Math.random() * 30;
      d.animate(
        [
          { transform: 'translate(-50%,-50%) scale(0.5)', opacity: 0.9 },
          { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r * 0.7}px)) scale(1.6)`, opacity: 0 },
        ],
        { duration: 600, easing: 'ease-out', fill: 'both' },
      );
    });
    wrap.querySelector<HTMLElement>('.rf-flash')!.animate(
      [
        { transform: 'translate(-50%,-50%) scale(0.3)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.95, offset: 0.35 },
        { transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 },
      ],
      { duration: 420, delay: flashAt, easing: 'ease-out', fill: 'both' },
    );
    setTimeout(onFlash, flashAt + 120);
    wrap.querySelectorAll<HTMLElement>('.rf-star').forEach((st, i) => {
      const dx = (i - (tier - 1) / 2) * 34;
      st.animate(
        still
          ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
          : [
              { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 },
              { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 54px)) scale(1.25)`, opacity: 1, offset: 0.25 },
              { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 50px)) scale(1)`, opacity: 1, offset: 0.75 },
              { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 70px)) scale(1)`, opacity: 0 },
            ],
        { duration: 1300, delay: flashAt + 160 + i * 120, easing: 'ease-out', fill: 'both' },
      );
    });
    setTimeout(() => wrap.remove(), flashAt + 160 + tier * 120 + 1400);
  }

  toast(html: string) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = html;
    $('#toasts', this.root).appendChild(el);
    setTimeout(() => el.classList.add('out'), 2200);
    setTimeout(() => el.remove(), 2700);
  }

  // ---------- modals (one window component: src/ui/modal.ts) ----------

  closeModal() {
    this.modal.close(null);
  }

  /** "До/после" card with price; resolves when the player taps "Продать" (no cross: the item has to be sold). */
  /** Before/after; from the sales hall on (6.2) also «На витрину». Resolves 'display' for it, else 'sell'. */
  /**
   * «Как новенькие!» (Р.5, 02-before-after): rays and confetti behind, the item after cleaning in the middle, the «До»
   * circle (a tap opens the curtain: drag to compare, «До» / «После» buttons for accessibility), the rarity ribbon, the
   * name, rewards as chips and the buttons: «Продать · N», «На витрину», «В заказ», «Отполировать · до +30 %».
   */
  async showFinish(opts: {
    before: string; after: string; id: string; rarity: RarityId; golden: boolean; price: number; shine: number; isNew: boolean;
    display?: boolean; order?: boolean; day?: boolean; polish?: { pct: number; first: boolean }; note?: string;
  }): Promise<'sell' | 'double' | 'display' | 'order' | 'polish'> {
    const s = this.getState();
    const r = rarityById(opts.rarity);
    const col = itemById(opts.id).collection;
    const prog = collectionProgress(s, col);
    if (opts.isNew) this.markNewCard(opts.id);
    const buttons: ModalButton[] = [];
    if (opts.order) buttons.push({ id: 'order-btn', kind: 'dark', html: t('finish.order') });
    if (opts.display) buttons.push({ id: 'display-btn', kind: 'mint', html: t('finish.display') });
    // a video did not work out: the note says so and the offer goes, the usual sale stays
    if (!opts.note && this.a.adOffered('sell')) buttons.push({ id: 'double-btn', kind: 'dark', html: this.adDouble(SELL_AD_MUL, opts.price) });
    buttons.push({ id: 'sell-btn', kind: 'primary', big: true, html: `<span class="btn-txt">${t('finish.sell')} <span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(opts.price)}</span></span>` });
    const confetti = Array.from({ length: 8 }, (_, i) => `<i class="cf c${i}"></i>`).join('');
    const ribbon = `<span class="ribbon ${opts.golden ? 'golden' : r.id === 'common' ? '' : r.id}">${opts.golden ? t('hud.golden_find') : nm('rarity', r.id)}</span>`;
    const chips = [
      `<span class="chip-r"><span class="ico">${ICONS.coin}</span>+${fmt(opts.price)}</span>`,
      `<span class="chip-r finish-shine"><span class="ico">${ICONS.shine}</span>+${fmt(opts.shine)}</span>`,
      opts.day ? `<span class="chip-r day-chip">${t('today.chip')} · <span class="nobr">×${DAY_ITEM_SHINE_MUL}<span class="ico">${ICONS.shine}</span></span></span>` : '',
      opts.isNew ? `<span class="chip-r new-card">${ICONS.album}${t('finish.new_chip', { n: prog.have, total: prog.total })}</span>` : '',
    ].join('');
    const res = await this.modal.open({
      cls: `finish ${opts.golden ? 'golden' : ''}`,
      closable: false,
      title: opts.golden ? t('finish.golden_title') : t('finish.title'),
      body: `
        <div class="finish-fx" aria-hidden="true"><div class="rays"></div>${confetti}</div>
        <div class="ba" data-mode="after" style="--x:50%">
          <img class="ba-after" src="${opts.after}" alt="${t('finish.after')}"/>
          <div class="ba-before-layer"><img class="ba-before" src="${opts.before}" alt="${t('finish.before')}"/></div>
          <div class="ba-handle" aria-hidden="true"><i></i></div>
          <button class="ba-circle" id="ba-open" aria-label="${t('finish.compare')}"><img src="${opts.before}" alt=""/><span>${t('finish.before')}</span></button>
          <div class="ba-switch"><button class="btn" id="ba-before">${t('finish.before')}</button><button class="btn" id="ba-after">${t('finish.after')}</button></div>
        </div>
        ${ribbon}
        <p class="finish-name">${nm('item', opts.id)}</p>
        <div class="finish-chips">${chips}</div>
        ${this.adNote(opts.note)}
        ${opts.polish ? `<button class="btn dashed ${opts.polish.first ? 'pulse' : ''}" id="polish-btn" data-modal="polish-btn"><span class="ico">${ICONS.shine}</span>${t('finish.polish', { pct: opts.polish.pct })}</button>` : ''}`,
      buttons,
      after: (card) => this.wireCurtain(card),
    });
    return res === 'double-btn' ? 'double' : res === 'display-btn' ? 'display' : res === 'order-btn' ? 'order' : res === 'polish-btn' ? 'polish' : 'sell';
  }

  /** «×2 за ролик», with the sum it makes. */
  private adDouble(mul: number, coins: number) {
    return `<span class="btn-txt"><span class="ico">${ICONS.video}</span> ${t('ad.double', { mul })} <span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(coins * mul)}</span></span>`;
  }

  private adNote(note?: string) {
    return note ? `<p class="ad-note" role="status">${note}</p>` : '';
  }

  /** From the press until the ad is closed: nothing under it can be touched. */
  setAdWait(on: boolean, text = t('ad.loading')) {
    const el = this.root.querySelector('#ad-wait');
    if (on && !el) this.root.insertAdjacentHTML('beforeend', `<div id="ad-wait" role="status"><span class="ad-wait-card">${text}</span></div>`);
    if (!on) el?.remove();
  }

  /** The «до/после» curtain: tap the «До» circle to open it, drag to move it; «До» / «После» buttons set it. */
  private wireCurtain(card: HTMLElement) {
    const ba = card.querySelector<HTMLElement>('.ba');
    if (!ba) return;
    const set = (x: number) => ba.style.setProperty('--x', `${Math.round(Math.min(100, Math.max(0, x)))}%`);
    card.querySelector('#ba-open')?.addEventListener('click', () => {
      ba.dataset.mode = 'curtain';
      set(50);
    });
    card.querySelector('#ba-before')?.addEventListener('click', () => set(100));
    card.querySelector('#ba-after')?.addEventListener('click', () => set(0));
    let drag = false;
    const move = (e: PointerEvent) => {
      const r = ba.getBoundingClientRect();
      set(((e.clientX - r.left) / r.width) * 100);
    };
    ba.addEventListener('pointerdown', (e) => {
      if (ba.dataset.mode !== 'curtain' || (e.target as HTMLElement).closest('button')) return;
      drag = true;
      ba.setPointerCapture?.(e.pointerId);
      move(e);
    });
    ba.addEventListener('pointermove', (e) => drag && move(e));
    ba.addEventListener('pointerup', () => (drag = false));
    ba.addEventListener('pointercancel', () => (drag = false));
  }

  /** The cat's face next to its line: the «Новое» card and the shop tour (7.3). */
  private catSays(text: string) {
    return `<div class="cat-says">${catHead()}<p class="modal-text">${text}</p></div>`;
  }

  /** A card of the shop tour (6.4): a picture, a title, one line, «Понятно». */
  async tourCard(title: string, text: string, pic: string): Promise<void> {
    await this.modal.open({
      cls: 'shop-ui tour',
      title,
      body: `<div class="tour-pic"><img src="${pic}" alt=""/></div>${this.catSays(text)}`,
      buttons: [{ id: 'tour-ok', kind: 'primary', big: true, html: t('intro.ok') }],
    });
  }

  // ---------- decor (6.4, mockup 14) ----------

  /** The «Украсить» mode: the selected slot of the current hall and the variant tried on there (not bought yet). */
  decor: { slot: number; preview: string | null } | null = null;
  private decorSlotEls: HTMLElement[] = [];

  private decorHall(): HallId {
    return HALLS[this.storeHall].id;
  }

  enterDecor() {
    if (this.decor || !hallOpen(this.decorHall(), this.getState().restored)) return;
    this.decor = { slot: 0, preview: null };
    $('#store', this.root).classList.add('decor');
    $('#decor-ui', this.root).classList.remove('hidden');
    this.renderDecor();
    this.a.decorMode(true);
  }

  exitDecor() {
    if (!this.decor) return;
    if (this.decor.preview) this.a.decorPreview(this.decorHall(), this.decor.slot, null);
    this.decor = null;
    $('#store', this.root).classList.remove('decor');
    $('#decor-ui', this.root).classList.add('hidden');
    this.a.decorMode(false);
    this.renderStore(true);
  }

  private decorSelect(slot: number) {
    const d = this.decor;
    if (!d) return;
    if (d.preview) this.a.decorPreview(this.decorHall(), d.slot, null);
    d.slot = slot;
    d.preview = null;
    this.renderDecor();
  }

  /** A tile tapped: bought ones go up at once; one with a price is tried on first, the second tap buys it. */
  private decorTile(variant: string) {
    const d = this.decor;
    if (!d) return;
    const s = this.getState();
    const hall = this.decorHall();
    if (decorPlaced(s, hall, d.slot) === variant) return;
    if (decorOwned(s, hall, d.slot, variant) || d.preview === variant) {
      const res = this.a.decorPlace(hall, d.slot, variant);
      if (res.ok) d.preview = null;
      else if (!res.ok && res.reason === 'locked') this.toast(t('decor.weekly_toast', { name: tk(`decor.${variant}`), theme: tk(`weekly.${WEEKLY_THEMES.find((w) => w.decor === variant)!.id}`) }));
      else if (res.cost) this.toast(t('furn.short', { amount: amount(res.cost.currency === 'shine' ? 'shine' : 'coin', res.cost.amount) }));
    } else {
      d.preview = variant;
      this.a.decorPreview(hall, d.slot, variant);
    }
    this.renderDecor();
  }

  /** The decor bar, the slots of the current hall and the drawer for the selected slot. */
  renderDecor() {
    const d = this.decor;
    if (!d) return;
    const s = this.getState();
    const hall = this.decorHall();
    const kind = HALL_DECOR[d.slot];
    $('#decor-sub', this.root).textContent = t('decor.sub', { hall: tk(`hall.${hall}`) });
    const slots = $('#decor-slots', this.root);
    slots.innerHTML = HALL_DECOR.map((k, i) => new DecorSlot({ slot: i, filled: !!decorPlaced(s, hall, i), selected: i === d.slot, label: tk(`decor.kind.${k}`) }).html()).join('');
    this.decorSlotEls = [...slots.querySelectorAll<HTMLElement>('.decor-slot')];
    $('#decor-tabs', this.root).innerHTML = DECOR_KINDS.map(
      (k) => `<button class="decor-tab${k === kind ? ' on' : ''}" role="tab" aria-selected="${k === kind}" data-kind="${k}">${tk(`decor.kind.${k}`)}</button>`,
    ).join('');
    const placed = decorPlaced(s, hall, d.slot);
    $('#decor-tiles', this.root).innerHTML = decorVariants(d.slot)
      .map((v, i) => {
        const owned = decorOwned(s, hall, d.slot, v);
        const cost = decorPrice(hall, i);
        const afford = cost.currency === 'shine' ? s.economy.shine >= cost.amount : s.economy.coins >= cost.amount;
        const state = placed === v ? 'placed' : owned ? 'owned' : 'price';
        const status = state === 'placed' ? `✓ ${t('decor.placed')}` : state === 'owned' ? `✓ ${t('decor.owned')}` : amount(cost.currency === 'shine' ? 'shine' : 'coin', cost.amount);
        return new DecorTile({ variant: v, pic: this.a.decorPicture(d.slot, v), name: tk(`decor.${v}`), state, status, selected: d.preview === v || (!d.preview && placed === v), afford }).html();
      })
      .concat(
        // decor of the weekly sets (7.2): not sold, can be tried on
        exclusiveVariants(d.slot).map((v) => {
          const owned = decorOwned(s, hall, d.slot, v);
          const state = placed === v ? 'placed' : owned ? 'owned' : 'locked';
          const status = state === 'placed' ? `✓ ${t('decor.placed')}` : state === 'owned' ? `✓ ${t('decor.owned')}` : t('decor.weekly');
          return new DecorTile({ variant: v, pic: this.a.decorPicture(d.slot, v), name: tk(`decor.${v}`), state, status, selected: d.preview === v || (!d.preview && placed === v) }).html();
        }),
      )
      .join('');
  }

  /** Moves the decor slot markers over their places (canvas px), inside the band between the bar and the drawer. */
  placeDecorSlots(anchors: { x: number; y: number }[], moving: boolean, band: { top: number; bottom: number }) {
    $('#decor-slots', this.root).classList.toggle('moving', moving);
    anchors.forEach((a, i) => {
      const el = this.decorSlotEls[i];
      if (!el) return;
      const y = Math.min(Math.max(a.y, band.top), band.bottom);
      el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    });
  }

  // ---------- orders (6.3, mockup 13) ----------

  /** What an order asks for, in words. */
  orderTitle(o: Order): string {
    switch (o.kind) {
      case 'item':
        return t('order.item', { item: nm('item', o.item!) });
      case 'set':
        return t('order.set', { n: o.need, collection: tk(`collection.${o.collection}`) });
      case 'look':
        return t(o.rarity === 'epic' ? 'order.look_epic' : 'order.look_rare', { look: tk(`look.${o.look}`) });
      case 'polish':
        return t('order.polish', { collection: tk(`collection.${o.collection}`), pct: Math.round((o.polish ?? ORDER_POLISH) * 100) });
    }
  }

  private ordersHtml(): string {
    const s = this.getState();
    const tier = reputationTier(s);
    const next = tier + 1;
    const what = tier >= REP_MAX_TIER ? null : REP_UNLOCKS[next] ? t(`rep.${REP_UNLOCKS[next]}`) : t('rep.shine', { n: REP_TIER_SHINE[next] });
    const note = what ? t('orders.rep_next', { n: next + 1, what }) : t('orders.rep_max', { n: tier + 1 });
    const bar = new ReputationBar({ tier: tier + 1, progress: repProgress(s.reputation), label: t('rep.label'), note }).html();
    // the first order ever: the cat has the item (7.3)
    const gift = s.freeOrder ? s.orders.slots.findIndex(Boolean) : -1;
    const cards = s.orders.slots
      .map((o, slot) => {
        if (!o) return new OrderWait({ slot, text: t('orders.wait'), time: t('orders.wait_in', { time: clock(s.orders.wait[slot] ?? 0) }) }).html();
        const pieces = Array.from({ length: o.need }, (_, i) => {
          const p = o.got[i];
          return { thumb: p ? this.a.thumb(p.itemId) : null, done: !!p };
        });
        const one = o.need === 1 && o.got[0];
        const rewards = rewardChip(spriteIco('coin'), o.coins) + rewardChip(spriteIco('shine'), o.shine) + rewardChip(REP_ICON, o.rep);
        return new OrderCard({
          slot,
          portrait: this.a.portrait(o.customer),
          who: tk(`customer.${o.customer}`),
          title: this.orderTitle(o),
          rewards,
          pieces,
          caption: one ? t('orders.piece', { item: nm('item', one.itemId), rarity: nm('rarity', one.rarity) }) : undefined,
          ready: o.got.length >= o.need || slot === gift,
          gift: slot === gift,
          give: t(slot === gift ? 'orders.gift' : 'orders.give'),
          progress: t('orders.progress', { got: o.got.length, need: o.need }),
          ring: `c-${o.customer}`,
        }).html();
      })
      .join('');
    return `${bar}<p class="orders-hint">${t('orders.hint')}</p><div class="orders-list">${cards}</div>`;
  }

  private ordersOpenEl: HTMLElement | null = null;

  /** Re-renders the open orders sheet (portraits became ready). */
  refreshOrders() {
    const body = this.ordersOpenEl;
    if (body?.isConnected) body.innerHTML = this.ordersHtml();
  }

  /**
   * The orders sheet (mockup 13): reputation and what the next tier gives, an order card per slot (portrait, who,
   * what, rewards, pieces, «Отдать» or «got / need»), the timer of an empty slot. Resolves the slot to hand over.
   */
  async showOrders(): Promise<number | null> {
    const done = this.modal.open({ cls: 'shop-ui showcase orders', title: t('orders.title'), body: `<div class="orders-body">${this.ordersHtml()}</div>`, buttons: [] });
    this.ordersOpenEl = this.root.querySelector<HTMLElement>('#modal .orders-body');
    // the empty slots count down while the sheet is open
    const timer = setInterval(() => {
      const s = this.getState();
      this.ordersOpenEl?.querySelectorAll<HTMLElement>('[data-wait]').forEach((el) => {
        const slot = Number(el.dataset.wait);
        if (s.orders.slots[slot]) return this.refreshOrders();
        el.textContent = t('orders.wait_in', { time: clock(s.orders.wait[slot] ?? 0) });
      });
    }, 1000);
    const res = await done;
    clearInterval(timer);
    this.ordersOpenEl = null;
    const m = res?.match(/^give-(\d+)$/);
    return m ? Number(m[1]) : null;
  }

  // ---------- showcases (6.2, mockup 12) ----------

  /** A per-day amount: one decimal while small. */
  /** An income per day with its sprite: «✦ +4,8»; `sign` '' for totals (never strip it from the HTML: the sprite can be a data URL with «+»). */
  private perDay(kind: 'coin' | 'shine', n: number, sign = '+'): string {
    const v = n < 10 ? fmtDec(n) : fmt(Math.round(n));
    return `<span class="nobr amount">${spriteIco(kind)}${sign}${v}</span>`;
  }

  private placeWhere(place: number): string {
    const info = displayPlaceInfo(place);
    return info.counter ? t('display.where_counter') : t('display.where_case', { n: info.index + 1 });
  }

  /** Open places, then the first closed one (what opens it). */
  private showPlaces(s: GameState): { place: number; open: boolean }[] {
    const out: { place: number; open: boolean }[] = [];
    let closed = -1;
    for (let p = 0; p < DISPLAY_PLACES_MAX; p++) {
      if (displayPlaceOpen(s.furniture, p)) out.push({ place: p, open: true });
      else if (closed < 0) closed = p;
    }
    if (closed >= 0) out.push({ place: closed, open: false });
    return out;
  }

  private closedSlot(s: GameState, place: number): string {
    const info = displayPlaceInfo(place);
    if (info.counter) return '';
    const need = displayPlaceTier(place);
    const cond = tierOf(s.furniture, info.caseId) === 0 ? t('display.closed_restore', { n: info.index + 1 }) : t('display.closed_tier', { n: info.index + 1, tier: tk(`tier.${need}`) });
    return new ShowcaseSlot({ place, state: 'closed', where: '', cond }).html();
  }

  private takenSlot(d: DisplayItem, place: number, extra: { badge?: string; action?: string; selected?: boolean }): string {
    return new ShowcaseSlot({ place, state: 'taken', where: this.placeWhere(place), thumb: this.a.thumb(d.itemId), name: nm('item', d.itemId), rate: t('display.slot_rate', { shine: this.perDay('shine', displayShineRate(d) * 24) }), ...extra }).html();
  }

  /**
   * «На витрину»: the item with its rarity and income, the places (taken — «Заменить», free, the next closed one),
   * how the showcases' income changes, «Продать · цена» and «Поставить». Resolves the chosen place, 'sell', or null
   * when closed (back to the before/after window).
   */
  async showShowcase(item: DisplayItem, after: string, suggested: number): Promise<{ put: number } | 'sell' | null> {
    const s = this.getState();
    const r = rarityById(item.rarity);
    let sel = suggested;
    const total = displayIncome(s).shine * 24;
    const grid = () =>
      this.showPlaces(s)
        .map(({ place, open }) => {
          if (!open) return this.closedSlot(s, place);
          const d = s.display[place];
          if (d) return this.takenSlot(d, place, { badge: t('display.replace'), selected: place === sel });
          return new ShowcaseSlot({ place, state: 'free', where: place === sel ? t('display.free') : this.placeWhere(place), selected: place === sel, ghost: after }).html() ;
        })
        .join('');
    const income = () => {
      const old = s.display[sel];
      const to = total - (old ? displayShineRate(old) * 24 : 0) + displayShineRate(item) * 24;
      return t('display.income', { from: this.perDay('shine', total, ''), to: this.perDay('shine', to, '') });
    };
    const ribbon = item.golden ? `<span class="ribbon golden">${t('finish.golden_title').replace(/✦/g, '').trim()}</span>` : `<span class="ribbon r-${r.id}">${nm('rarity', r.id)}</span>`;
    const done = this.modal.open({
      cls: 'shop-ui showcase',
      title: t('display.title'),
      body: `
        <div class="show-head">${after ? `<img class="show-pic r-${item.golden ? 'golden' : r.id}" src="${after}" alt=""/>` : `<span class="show-pic none r-${item.golden ? 'golden' : r.id}">${ICONS.album}</span>`}
          <div class="show-info">${ribbon}<b class="show-name">${nm('item', item.itemId)}</b>
          <span class="show-rate">${t('display.rate', { shine: this.perDay('shine', displayShineRate(item) * 24), coins: this.perDay('coin', displayCoinRate(item) * 24) })}</span></div></div>
        <h3 class="show-choose">${t('display.choose')}</h3>
        <div class="show-grid">${grid()}</div>
        <p class="show-income">${income()}</p>`,
      buttons: [
        { id: 'show-sell', kind: 'dark', html: `<span class="btn-txt">${t('display.sell', { price: amount('coin', item.price) })}</span>` },
        { id: 'show-put', kind: 'primary', big: true, html: t('display.put') },
      ],
    });
    const card = this.root.querySelector<HTMLElement>('#modal .modal-card')!;
    const onClick = (e: Event) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.show-slot[data-place]');
      if (!slot || slot.classList.contains('closed')) return;
      sel = Number(slot.dataset.place);
      card.querySelector('.show-grid')!.innerHTML = grid();
      card.querySelector('.show-income')!.innerHTML = income();
    };
    card.addEventListener('click', onClick);
    const res = await done;
    card.removeEventListener('click', onClick);
    return res === 'show-put' ? { put: sel } : res === 'show-sell' ? 'sell' : null;
  }

  /** The showcase manager from the shop: every place, a sell button on each item. Resolves a place to sell, or null. */
  async showShowcases(): Promise<number | null> {
    const s = this.getState();
    const inc = displayIncome(s);
    const grid = this.showPlaces(s)
      .map(({ place, open }) => {
        if (!open) return this.closedSlot(s, place);
        const d = s.display[place];
        if (d) return this.takenSlot(d, place, { action: `<button class="btn slot-sell" data-modal="sell-${place}"><span class="btn-txt">${t('display.sell', { price: amount('coin', d.price) })}</span></button>` });
        return new ShowcaseSlot({ place, state: 'free', where: this.placeWhere(place), cond: t('display.empty') }).html();
      })
      .join('');
    const res = await this.modal.open({
      cls: 'shop-ui showcase manage',
      title: t('display.manage'),
      subtitle: t('display.button', { n: displayCount(s), m: displayPlaces(s) }),
      body: `<p class="show-income">${t('display.income_now', { shine: this.perDay('shine', inc.shine * 24), coins: this.perDay('coin', inc.coins * 24) })}</p><div class="show-grid">${grid}</div>`,
      buttons: [],
    });
    return res?.startsWith('sell-') ? Number(res.slice(5)) : null;
  }

  /** A collection is complete: its name, the coins and the skin (already credited). */
  async showCollectionDone(r: { id: CollectionId; coins: number; shine: number; skin: string }): Promise<void> {
    const sk = SKINS.find((k) => k.id === r.skin)!;
    await this.modal.open({
      cls: 'collection-done',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><span class="col-done-ico">${toolSprite(this.getState().tool, sk.id)}</span>`,
      title: t('collection_done.title'),
      text: t('collection_done.text', { name: tk(`collection.${r.id}`), n: collectionItems(r.id).length, coins: coinHtml(r.coins), shine: shineHtml(r.shine), skin: nm('skin', r.skin) }),
      buttons: [{ id: 'collection-ok', kind: 'primary', big: true, html: t('collection_done.ok') }],
    });
  }

  /** Album card: the restored item turning in a window; the finger turns it. Resolves when closed. */
  showViewer(id: string, e: { count: number; best: RarityId; golden: number } | undefined, canvas: HTMLCanvasElement): Promise<unknown> {
    const r = rarityById(e?.best ?? 'common');
    const done = this.modal.open({
      cls: 'viewer',
      image: `<div class="viewer-box"></div>`,
      title: nm('item', id),
      subtitle: e ? t('album.count', { count: e.count, rarity: `<span style="color:${r.color}">${nm('rarity', r.id).toLocaleLowerCase()}</span>` }) : '',
      text: t('viewer.hint'),
      buttons: [{ id: 'viewer-ok', kind: 'primary', html: t('common.close') }],
    });
    this.root.querySelector<HTMLElement>('#modal .viewer-box')!.append(canvas);
    return done;
  }

  /**
   * The return window (5.3): what the helpers earned, how many items they restored, how long they worked (and the cap
   * if it was reached); «Забрать» and, where there are ads, «×2 за ролик». Closing it = «Забрать»: never lost.
   * Resolves 'double' for the ×2 button, else 'collect'. `note` — why the video gave nothing.
   */
  /**
   * «С возвращением!» (Р.5, 05-return): a chest on rays over the card, how long the helpers worked (and the cap), the
   * big sum, how many items they restored, a row per helper and one for the showcases, «Забрать».
   */
  async showOffline(p: { coins: number; seconds: number; items?: number; cap?: number; shine?: number; displayCoins?: number }, note?: string): Promise<'collect' | 'double'> {
    const s = this.getState();
    const cap = p.cap ?? OFFLINE_CAP_SECONDS;
    const capped = p.seconds >= cap;
    const items = p.items ?? 0;
    const buttons: ModalButton[] = [];
    if (!note && p.coins > 0 && this.a.adOffered('offline')) buttons.push({ id: 'double-btn', kind: 'mint', html: this.adDouble(OFFLINE_AD_MUL, p.coins) });
    buttons.push({ id: 'collect-btn', kind: 'primary', big: true, html: t('offline.collect') });
    // the helpers' part split by what each earns now (the reward is one sum: this is how it came about)
    const working = HELPERS.filter((h) => (s.helpers[h.id] ?? 0) > 0).map((h) => ({ id: h.id, rate: helperRate(h, s.helpers[h.id]) }));
    const total = working.reduce((a, h) => a + h.rate, 0);
    let left = Math.max(0, Math.floor(p.coins - (p.displayCoins ?? 0)));
    const rows = working.map((h, i) => {
      const n = i === working.length - 1 ? left : Math.round((Math.floor(p.coins - (p.displayCoins ?? 0)) * h.rate) / total);
      left -= n;
      return `<div class="ret-row"><span class="ret-ico helper-ico ${h.id}">${ICONS[`helper_${h.id}` as keyof typeof ICONS] ?? ICONS.helper}</span><span class="ret-name">${nm('helper', h.id)}</span><b class="ret-val">+${fmt(n)}</b></div>`;
    });
    if (p.shine || p.displayCoins) {
      const vals = [p.displayCoins ? `+${fmt(p.displayCoins)}` : '', p.shine ? t('offline.shine_n', { n: p.shine }) : ''].filter(Boolean);
      rows.push(`<div class="ret-row"><span class="ret-ico display">${ICONS.store}</span><span class="ret-name">${t('offline.display')}</span><b class="ret-val shine">${vals.map(nobr).join(' · ')}</b></div>`);
    }
    const r = await this.modal.open({
      cls: 'offline',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><div class="ret-chest">${spriteImg('chest')}</div>`,
      title: t('offline.title'),
      subtitle: capped ? t('offline.worked_cap', { time: nobr(fmtDuration(Math.min(p.seconds, cap))), cap: nobr(fmtDuration(cap)) }) : t('offline.worked', { time: nobr(fmtDuration(p.seconds)) }),
      body: `<div class="offline-sum"><span class="ico">${ICONS.coin}</span><span class="nobr">+${fmt(p.coins)}</span></div>
        ${items > 0 ? `<p class="offline-items">${t('offline.items', { n: items })}</p>` : ''}
        ${rows.length ? `<div class="ret-rows">${rows.join('')}</div>` : ''}
        ${this.adNote(note)}`,
      buttons,
    });
    return r === 'double-btn' ? 'double' : 'collect';
  }

  /**
   * «Новое»: a live preview (canvas) with a hand doing the gesture, one line with one highlighted word.
   * Resolves when closed («Понятно», the cross or a backdrop tap — all mean "got it").
   */
  showIntro(text: string, preview: HTMLCanvasElement): { done: Promise<unknown>; hand: HTMLElement; box: HTMLElement } {
    const done = this.modal.open({
      cls: 'intro',
      image: `<div class="intro-anim"><span class="intro-hand">${ICONS.hand}</span></div>`,
      title: t('intro.title'),
      body: this.catSays(text),
      buttons: [{ id: 'intro-ok', kind: 'primary', big: true, html: t('intro.ok') }],
    });
    const box = this.root.querySelector<HTMLElement>('#modal .intro-anim')!;
    box.prepend(preview);
    return { done, hand: box.querySelector<HTMLElement>('.intro-hand')!, box };
  }

  /** Game-styled confirmation dialog; resolves true for OK, false for cancel, the cross or a backdrop tap. */
  async confirm(o: { title: string; text: string; ok: string; cancel: string }): Promise<boolean> {
    const r = await this.modal.open({
      cls: 'confirm',
      title: o.title,
      text: o.text,
      buttons: [
        { id: 'confirm-cancel', html: o.cancel },
        { id: 'confirm-ok', kind: 'danger', html: o.ok },
      ],
    });
    return r === 'confirm-ok';
  }

  /** "Restoring the picture…" while the WebGL context is lost. */
  setGlLost(on: boolean) {
    const el = this.root.querySelector('#gl-lost');
    if (on && !el) this.root.insertAdjacentHTML('beforeend', `<div id="gl-lost">${t('gl.restoring')}</div>`);
    if (!on) el?.remove();
  }

  // ---------- sheets ----------

  openSheet(kind: SheetKind) {
    this.sheet = kind;
    if (kind === 'shop') this.shopTab = 'tools'; // the goal and a locked tool open the shop on its tools
    this.sheetStamp = '';
    $('#sheet', this.root).classList.remove('hidden');
    $('#sheet-backdrop', this.root).classList.remove('hidden');
    $('#sheet', this.root).dataset.kind = kind;
    if (kind === 'market') this.a.marketOpen(); // prices still unknown are asked for
    this.renderSheet(true);
    this.a.sheetChanged(true, kind);
  }

  closeSheet() {
    this.sheet = null;
    $('#sheet', this.root).classList.add('hidden');
    $('#sheet-backdrop', this.root).classList.add('hidden');
    this.a.sheetChanged(false);
  }

  /** «Back» of Android: one step towards the workshop; false — the player is there already. */
  back(): boolean {
    if (this.modal.isOpen) this.modal.dismiss();
    else if (this.sheet) this.closeSheet();
    else if ($('#store', this.root).classList.contains('decor')) this.exitDecor();
    else if (this.tab !== 'workshop') this.setTab('workshop');
    else return false;
    return true;
  }

  /** Re-renders the collection screen if it is in front (e.g. when a silhouette becomes ready). */
  rerenderCollection() {
    if (this.tab === 'collection') this.renderScreen(true);
  }

  // ---------- tabs ----------

  /** Switches the tab: the workshop HUD hides, a screen shows over the paused canvas; sheets close. */
  setTab(tab: TabId) {
    if (this.sheet) this.closeSheet();
    if (tab !== 'store') this.exitDecor();
    const changed = tab !== this.tab;
    if (changed && this.tab === 'collection') this.newCards.clear();
    this.tab = tab;
    $('#hud', this.root).classList.toggle('away', tab !== 'workshop');
    this.root.querySelectorAll<HTMLButtonElement>('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('#screen', this.root).classList.toggle('hidden', tab === 'workshop' || tab === 'store');
    $('#store', this.root).classList.toggle('hidden', tab !== 'store');
    if (tab === 'store') this.renderStore(true);
    else if (tab !== 'workshop') {
      $('#screen', this.root).dataset.screen = tab;
      this.renderScreen(true);
      if (changed) $('#screen-body', this.root).scrollTop = 0;
    }
    if (changed) this.a.tabChanged(tab);
  }

  private renderScreen(force: boolean) {
    const s = this.getState();
    const tab = this.tab;
    const stamp = JSON.stringify([tab, tab === 'collection' ? [s.album, s.restored, s.collections, this.albumCol, this.a.thumbsVersion()] : 0]);
    if (!force && stamp === this.screenStamp) return;
    this.screenStamp = stamp;
    $('#screen-title', this.root).textContent = t(`tab.${tab}`);
    $('#screen-body', this.root).innerHTML =
      tab === 'collection' ? this.albumHtml(s) : tab === 'profile' ? this.profileHtml() : '';
    // the shown set's tab in view (the row scrolls sideways on phones)
    const on = this.root.querySelector<HTMLElement>('#screen-body .col-tab.on');
    if (on) {
      const row = on.parentElement!;
      row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
    }
  }

  // ---------- the shop (6.1) ----------

  /** Hall shown in the shop (index in HALLS); the game sets it when the camera snaps to a hall. */
  storeHall = 0;
  private storeStamp = '';
  private tagEls = new Map<string, HTMLButtonElement>();

  /** The shop overlay: hall name and progress, arrows, a tag over each piece, the lock of a closed hall. */
  renderStore(force = false) {
    if (this.tab !== 'store') return;
    const s = this.getState();
    const hall = HALLS[this.storeHall];
    const open = hallOpen(hall.id, s.restored);
    const can = hallFurniture(hall.id).map((f) => {
      const tier = tierOf(s.furniture, f.id);
      if (!open || tier >= FURNITURE_MAX_TIER) return 0;
      const c = furnitureCostFor(s, f.id, tier + 1);
      return s.economy.shine >= c.shine && s.economy.coins >= c.coins ? 1 : 0;
    });
    const shows = displayOpen(s) ? [displayCount(s), displayPlaces(s)] : null;
    // orders (6.3): new (unseen) and filled ones put a badge on «Заказы» and the customer bubble over the counter
    const ord = ordersOpen(s);
    const slots = s.orders.slots;
    const ready = slots.filter((o) => o && o.got.length >= o.need).length;
    const fresh = slots.filter((o) => o && !o.seen).length;
    const tier = reputationTier(s);
    const rep = ord ? [tier, Math.round(repProgress(s.reputation) * 100)] : null;
    const stamp = JSON.stringify([this.storeHall, open, s.furniture, can, shows, rep, ready, fresh, this.storeTour]);
    if (!force && stamp === this.storeStamp) return;
    this.storeStamp = stamp;
    const p = hallProgress(s.furniture, hall.id);
    $('#store-name', this.root).textContent = tk(`hall.${hall.id}`);
    $('#store-dots', this.root).innerHTML = HALLS.map((_, i) => `<i class="${i === this.storeHall ? 'on' : ''}"></i>`).join('');
    ($('#store-prev', this.root) as HTMLButtonElement).disabled = this.storeHall === 0;
    const next = $('#store-next', this.root) as HTMLButtonElement;
    next.disabled = this.storeHall === HALLS.length - 1;
    // the next hall is still closed: a lock on its arrow (the hall itself can be looked at)
    const nextHall = HALLS[this.storeHall + 1];
    next.querySelector('.arrow-lock')!.classList.toggle('hidden', !nextHall || hallOpen(nextHall.id, s.restored));
    const btns: string[] = [];
    if (ord) btns.push(new StoreButton({ id: 'store-orders', icon: ICONS.orders, label: t('orders.button'), badge: ready + fresh, kind: ready ? 'mint' : 'dark' }).html());
    if (shows) btns.push(new StoreButton({ id: 'store-showcases', icon: ICONS.showcase, label: t('display.button', { n: shows[0], m: shows[1] }) }).html());
    if (open) btns.push(new StoreButton({ id: 'store-decor', icon: ICONS.decor, label: t('decor.button') }).html());
    $('#store-actions', this.root).innerHTML =
      catBox('cat-store', t('hud.cat')) +
      (rep ? new ReputationBar({ tier: tier + 1, progress: repProgress(s.reputation), label: t('rep.label'), card: { count: repCount(s.reputation) } }).html() : '') +
      (btns.length ? `<div class="store-row">${btns.join('')}</div>` : '');
    $('#store-lock', this.root).classList.toggle('hidden', open);
    if (!open) {
      $('#store-lock-text', this.root).textContent = t('store.locked', { n: hall.unlockAt });
      $('#store-lock-left', this.root).textContent = t('store.locked_left', { n: hall.unlockAt - s.restored });
    }
    $('#store-hint', this.root).innerHTML = this.storeTour ? t('tour.shop_tap') : open && p.restored === 0 ? t('store.hint') : '';
    const box = $('#store-tags', this.root);
    box.classList.toggle('hidden', !open);
    box.innerHTML = hallFurniture(hall.id)
      .map((f, i) => {
        const tier = tierOf(s.furniture, f.id);
        return new TierChip({ id: f.id, tier, max: FURNITURE_MAX_TIER, can: !!can[i], label: `${tk(`furniture.${f.id}`)}: ${tk(`tier.${tier}`)}` }).html();
      })
      .join('');
    // the customer waits at the counter of the sales hall
    if (ord && hall.id === 'sales' && (ready || fresh)) box.insertAdjacentHTML('beforeend', new CustomerBubble({ label: t('store.customer'), ready: !!ready }).html());
    this.tagEls.clear();
    box.querySelectorAll<HTMLButtonElement>('.furn-tag').forEach((b) => this.tagEls.set(b.dataset.furn!, b));
    this.bubbleEl = box.querySelector<HTMLElement>('#store-customer');
    if (!this.storeTour) $('#store-hand', this.root).classList.add('hidden');
  }

  private bubbleEl: HTMLElement | null = null;

  /** The shop tour (6.4): the piece the hand points at while the first restore is free; null — no hand. */
  storeTour: string | null = null;

  /** Moves the tags over their pieces (canvas px), hides them while the camera moves between halls. */
  placeStoreTags(anchors: { id: string; x: number; y: number }[], moving: boolean, band: { top: number; bottom: number }) {
    const box = $('#store-tags', this.root);
    box.classList.toggle('moving', moving);
    for (const a of anchors) {
      const el = this.tagEls.get(a.id);
      let y = Math.min(Math.max(a.y, band.top), band.bottom);
      // the cat sits in the right corner over the reputation card (7.3): a tag there moves up, above its ears
      if (el && a.x + el.offsetWidth / 2 > box.offsetWidth - CAT_CORNER.w && a.x < box.offsetWidth) y = Math.min(y, band.bottom - CAT_CORNER.h);
      if (el) el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
      // the shop tour: the hand taps the piece's tag
      if (a.id === this.storeTour) {
        const hand = $('#store-hand', this.root);
        hand.classList.toggle('hidden', moving);
        hand.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(y)}px)`;
      }
      // the bubble floats over the counter, beside its tag
      if (a.id === 'counter' && this.bubbleEl) this.bubbleEl.style.transform = `translate(${Math.round(a.x + 34)}px, ${Math.round(Math.max(band.top, y - 58))}px) translate(-50%, -50%)`;
    }
  }

  /**
   * The furniture window (after showBuilding in Glowtrail): picture now → next tier, name, the bonus «было → станет»,
   * a button with the price, or «Не хватает N» and where to earn. Resolves 'buy', 'go' (to the workshop) or null.
   */
  async showFurniture(id: string, pics: { now: string; next: string | null }): Promise<'buy' | 'go' | null> {
    const s = this.getState();
    const f = furnitureById(id)!;
    const tier = tierOf(s.furniture, id);
    const max = tier >= FURNITURE_MAX_TIER;
    const val = (tr: number) => (tr > 0 ? t(`bonus_value.${f.bonus}` as 'bonus_value.toolPct', { n: bonusAt(id, tr) }) : '—');
    const pictures = `<div class="furn-pics"><img src="${pics.now}" alt=""/>${pics.next ? `<span class="arrow" aria-hidden="true">→</span><img src="${pics.next}" alt=""/>` : ''}</div>`;
    const stars = new TierStars(max ? tier : tier + 1).html();
    const tiers = max
      ? `<div class="furn-tiers"><span class="chip next">${tk(`tier.${tier}`)}</span>${stars}</div>`
      : `<div class="furn-tiers"><span class="chip">${tk(`tier.${tier}`)}</span><span class="to" aria-hidden="true">→</span><span class="chip next">${tk(`tier.${tier + 1}`)}</span>${stars}</div>`;
    const bonus = `<div class="furn-bonus"><span class="bn">${tk(`bonus_name.${f.bonus}`)}</span><span class="bv">${max ? `<b>${val(tier)}</b>` : `${val(tier)} <span class="to">→</span> <b>${val(tier + 1)}</b>`}</span></div>`;
    const kicker = `<p class="furn-kicker">${t('furn.kicker', { hall: tk(`hall.${f.hall}`) })}</p>`;
    const buttons: ModalButton[] = [];
    let body = kicker + pictures + tiers + bonus;
    let short: { shine: number; coins: number } | null = null;
    if (max) {
      body += `<p class="modal-text">${t('furn.max')}</p>`;
    } else {
      const c = furnitureCostFor(s, id, tier + 1);
      const shineShort = Math.max(0, c.shine - s.economy.shine);
      const coinShort = Math.max(0, c.coins - s.economy.coins);
      // 6.4: the very first restore is free
      const price = c.shine || c.coins ? amount('shine', c.shine) + (c.coins ? ` ${amount('coin', c.coins)}` : '') : t('furn.free');
      if (shineShort || coinShort) {
        // mockup 11: a disabled «Не хватает N» and «Где заработать» next to it
        short = { shine: shineShort, coins: coinShort };
        const lack = [shineShort ? amount('shine', shineShort) : '', coinShort ? amount('coin', coinShort) : ''].filter(Boolean).join(' ');
        body += `<div class="furn-short" role="status">${t(`furn_action.${tier + 1}` as 'furn_action.1')} · ${price}</div>`;
        buttons.push({ id: 'furn-buy', kind: 'dark', html: `<span class="btn-txt">${t('furn.short', { amount: lack })}</span>`, disabled: true });
        buttons.push({ id: 'furn-where', kind: 'dark', html: t('furn.where') });
      } else {
        buttons.push({ id: 'furn-buy', kind: 'primary', big: true, html: `<span class="btn-txt">${t(`furn_action.${tier + 1}` as 'furn_action.1')} · ${price}</span>`, pulse: !c.shine && !c.coins });
      }
    }
    const r = await this.modal.open({
      cls: 'shop-ui furniture',
      title: tk(`furniture.${id}`),
      body,
      buttons: buttons.length ? buttons : [{ id: 'furn-ok', kind: 'primary', big: true, html: t('intro.ok') }],
    });
    if (r === 'furn-where' && short) {
      // where to earn: what brings shine / coins, and the way to the workshop
      const w = await this.modal.open({
        cls: 'shop-ui furniture where',
        title: t('furn.where'),
        body: `<div class="furn-where">${short.shine ? `<p>${t('furn.where_shine')}</p>` : ''}${short.coins ? `<p>${t('furn.where_coins')}</p>` : ''}</div>`,
        buttons: [{ id: 'furn-go', kind: 'primary', big: true, html: t('furn.where_go') }],
      });
      return w === 'furn-go' ? 'go' : null;
    }
    return r === 'furn-buy' ? 'buy' : null;
  }

  /** Profile (8.1): the player's card, volumes, language, support and privacy, statistics, the version. */
  private profileHtml(): string {
    const p = this.a.profile();
    const vol = (kind: 'sound' | 'music') => {
      const pct = this.volumePct(kind);
      return `<label class="vol"><span class="vol-name">${t(kind === 'sound' ? 'hud.sound' : 'profile.music')}</span><b class="vol-val">${this.volumeText(kind)}</b>
        <input type="range" min="0" max="100" step="5" value="${pct}" data-vol="${kind}" style="--p:${pct}%"></label>`;
    };
    const lang = getLocale();
    const langs = LANGS.map((l) => `<button class="pill-tab${l === lang ? ' on' : ''}" role="radio" aria-checked="${l === lang}" data-action="lang" data-id="${l}">${tk(`lang.${l}`)}</button>`).join('');
    return `<div class="card player-card">
        <button class="avatar-btn" data-action="avatar" aria-label="${t('profile.avatar_title')}">${avatarSvg(p.avatar)}<span class="edit-dot">${ICONS.pencil}</span></button>
        <button class="name-btn" data-action="name" aria-label="${t('profile.name_change')}"><b>${esc(p.name) || t('profile.default_name')}</b><span class="edit-ico">${ICONS.pencil}</span></button>
      </div>
      ${this.accountHtml()}
      <h3>${t('profile.volume')}</h3><div class="card volumes">${vol('sound')}${vol('music')}</div>
      <h3>${t('profile.language')}</h3><div class="pill-tabs langs" role="radiogroup" aria-label="${t('profile.language')}">${langs}</div>
      ${this.appSettingsHtml()}
      ${this.analyticsHtml()}
      <div class="profile-links">
        <button class="btn wide" data-action="support"><span class="ico">${ICONS.mail}</span>${t('profile.support')}</button>
        <button class="btn wide" data-action="privacy"><span class="ico">${ICONS.shield}</span>${t('profile.privacy')}</button>
        ${this.a.adPrivacy() ? `<button class="btn wide" data-action="ad-privacy"><span class="ico">${ICONS.shield}</span>${t('profile.ad_privacy')}</button>` : ''}
      </div>
      <h3>${t('sheet.stats')}</h3>${this.statsHtml()}
      <button class="version-line" data-action="version">${t(APP_BUILD ? 'profile.version_build' : 'profile.version', { version: APP_VERSION, build: String(APP_BUILD) })}</button>`;
  }

  /** What only a phone's app has (11.1). */
  private appSettingsHtml(): string {
    const now = this.a.appSettings();
    const row = (kind: AppSetting, text: string) => {
      const on = now[kind];
      if (on === null) return '';
      return `<button class="btn set-row stat-switch${on ? ' mint' : ''}" role="switch" aria-checked="${on}" data-action="app-setting" data-id="${kind}"><span class="lbl">${text}</span><b>${t(on ? 'settings.on' : 'settings.off')}</b></button>`;
    };
    const rows = row('vibration', t('profile.vibration')) + row('reminder', `${t('reminder.switch')}<small>${t('reminder.switch_text')}</small>`);
    return rows && `<div class="app-settings">${rows}</div>`;
  }

  /** «Помогать улучшать игру»: the player's answer about statistics can be changed at any time (9.1). */
  private analyticsHtml(): string {
    const on = this.a.analyticsOn();
    if (on === null) return '';
    return `<button class="btn set-row stat-switch${on ? ' mint' : ''}" role="switch" aria-checked="${on}" data-action="analytics"><span class="lbl">${t('consent.switch')}<small>${t('consent.switch_text')}</small></span><b>${t(on ? 'settings.on' : 'settings.off')}</b></button>`;
  }

  /** The question itself (9.1). Both answers look the same and there is no cross: the player decides; null — another
   *  window took its place (it is asked again at the next start). */
  async askConsent(): Promise<'yes' | 'no' | null> {
    const r = await this.modal.open({
      cls: 'consent',
      title: t('consent.title'),
      text: t('consent.text'),
      body: `<p class="consent-note">${t('consent.note')}</p><a class="btn wide" href="${privacyUrl()}" target="_blank" rel="noopener">${t('profile.privacy')}</a>`,
      buttons: [
        { id: 'consent-no', html: t('consent.no') },
        { id: 'consent-yes', html: t('consent.yes') },
      ],
      closable: false,
    });
    return r === 'consent-yes' ? 'yes' : r === 'consent-no' ? 'no' : null;
  }

  /** Guest: why sign in; signed in: the address and where the save is. Nothing in a build without a cloud. */
  private accountHtml(): string {
    const a = this.a.account();
    if (!a) return '';
    const signedIn = a.email !== null;
    return `<div class="card account-card${signedIn ? ' in' : ''}" data-status="${signedIn ? a.status : 'guest'}">
        <span class="acc-ico">${ICONS.cloud}</span>
        <div class="acc-main"><b>${signedIn ? esc(a.email!) : t('account.title')}</b><small>${signedIn ? tk(`account.status_${a.status}`) : t('account.text')}</small></div>
        <button class="btn${signedIn ? '' : ' mint'}" data-action="${signedIn ? 'sign-out' : 'sign-in'}">${t(signedIn ? 'account.sign_out' : 'account.sign_in')}</button>
        ${signedIn ? `<button class="acc-delete" data-action="delete-account">${t('account.delete')}</button>` : ''}
      </div>`;
  }

  /** The sync state changed: the card in place (a slider under the finger must not be replaced). */
  refreshAccount() {
    const card = this.root.querySelector('#screen-body .account-card');
    if (card) card.outerHTML = this.accountHtml();
  }

  private codeSentAt = 0;
  private codeEmail = '';

  /** Sign-in: the address, then the code from the letter. The window stays open until it works or is closed. */
  async signIn(): Promise<void> {
    // a letter sent less than 10 minutes ago: straight to its code (the player went to the mail app and came back)
    let step: string | null = this.codeEmail && Date.now() - this.codeSentAt < 600_000 ? 'code' : 'email';
    while (step === 'email' || step === 'code') step = step === 'email' ? await this.askEmail() : await this.askCode();
    if (step === 'done') this.codeEmail = '';
  }

  /** One field, one button, the reason under the field; `send` keeps the window until it returns null. */
  private authStep(o: { title: string; text: string; field: string; value: string; label: string; ok: string; next: string; extra?: string; check: (v: string) => AuthProblem | null; send: (v: string) => Promise<AuthProblem | null>; after?: (card: HTMLElement, fail: (p: AuthProblem | null) => void) => void }): Promise<string | null> {
    return this.modal.open({
      cls: 'name-win auth-win',
      title: o.title,
      text: o.text,
      body: `<input id="auth-input" class="text-input" ${o.field} aria-label="${o.label}" placeholder="${o.label}" value="${esc(o.value)}"><p class="input-error" id="auth-error" role="alert"></p>
        <button class="btn primary big" id="auth-ok">${o.ok}</button>${o.extra ?? ''}`,
      buttons: [],
      after: (card) => {
        const input = card.querySelector<HTMLInputElement>('#auth-input')!;
        const err = card.querySelector<HTMLElement>('#auth-error')!;
        const ok = card.querySelector<HTMLButtonElement>('#auth-ok')!;
        const fail = (p: AuthProblem | null) => (err.textContent = p ? tk(`account.err_${p}`) : '');
        const go = async () => {
          if (ok.disabled) return;
          const p = o.check(input.value);
          fail(p);
          if (p) return;
          ok.disabled = true;
          ok.classList.add('disabled');
          const r = await o.send(input.value);
          if (!input.isConnected) return; // closed meanwhile
          ok.disabled = false;
          ok.classList.remove('disabled');
          if (r) fail(r);
          else this.modal.close(o.next);
        };
        ok.addEventListener('click', () => void go());
        input.addEventListener('keydown', (e) => e.key === 'Enter' && void go());
        input.addEventListener('input', () => fail(null));
        o.after?.(card, fail);
        input.focus();
      },
    });
  }

  private askEmail(): Promise<string | null> {
    const providers = this.a.account()?.providers ?? [];
    return this.authStep({
      title: t('account.email_title'),
      text: t('account.email_text'),
      field: 'type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" enterkeyhint="send"',
      value: this.codeEmail,
      label: t('account.email_label'),
      ok: t('account.send'),
      next: 'code',
      extra: providers.map((p) => `<button class="btn wide" data-provider="${p}">${t(p === 'apple' ? 'account.apple' : 'account.google')}</button>`).join(''),
      check: (v) => (emailLooksRight(v) ? null : 'email'),
      send: async (v) => {
        const p = await this.a.sendCode(v);
        if (!p) {
          this.codeEmail = normalizeEmail(v);
          this.codeSentAt = Date.now();
        }
        return p;
      },
      after: (card, fail) =>
        card.querySelectorAll<HTMLButtonElement>('[data-provider]').forEach((b) =>
          b.addEventListener('click', async () => {
            const r = await this.a.signInWith(b.dataset.provider as AppProvider);
            if (!b.isConnected) return;
            if (r === null) this.modal.close('done');
            else if (r !== 'closed') fail(r);
          }),
        ),
    });
  }

  private async askCode(): Promise<string | null> {
    let timer = 0;
    const r = await this.authStep({
      title: t('account.code_title'),
      text: t('account.code_text', { email: esc(this.codeEmail) }),
      field: 'type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="14" enterkeyhint="done"',
      value: '',
      label: t('account.code_label'),
      ok: t('account.confirm'),
      next: 'done',
      extra: `<button class="btn wide" id="auth-again"></button>`,
      check: (v) => (cleanCode(v).length >= 6 ? null : 'code'),
      send: (v) => this.a.verifyCode(this.codeEmail, v),
      after: (card, fail) => {
        const again = card.querySelector<HTMLButtonElement>('#auth-again')!;
        const tick = () => {
          const left = Math.ceil((this.codeSentAt + RESEND_MS - Date.now()) / 1000);
          again.disabled = left > 0;
          again.classList.toggle('disabled', left > 0);
          again.textContent = left > 0 ? t('account.resend_wait', { n: left }) : t('account.resend');
        };
        tick();
        timer = window.setInterval(tick, 1000);
        again.addEventListener('click', async () => {
          this.codeSentAt = Date.now();
          tick();
          fail(await this.a.sendCode(this.codeEmail));
        });
      },
    });
    clearInterval(timer);
    return r;
  }

  private async askSignOut(): Promise<void> {
    if (await this.confirm({ title: t('account.out_title'), text: t('account.out_text'), ok: t('account.sign_out'), cancel: t('reset.cancel') })) this.a.signOut();
  }

  private async askDeleteAccount(): Promise<void> {
    if (await this.confirm({ title: t('account.delete_title'), text: t('account.delete_text'), ok: t('account.delete_ok'), cancel: t('reset.cancel') })) this.a.deleteAccount();
  }

  /** Two different games of one player: which one goes on (nothing is lost either way). No cross: it must be decided;
   *  null — another window took its place. */
  async askGame(local: GameCard, cloud: GameCard): Promise<'local' | 'cloud' | null> {
    const card = (id: 'local' | 'cloud', g: GameCard) => `<button class="card game-pick" data-modal="${id}">
        <span class="gp-where">${t(id === 'local' ? 'account.choose_local' : 'account.choose_cloud')}</span>
        ${avatarSvg(g.avatar)}<b>${esc(g.name) || t('profile.default_name')}</b>
        <small>${t('account.choose_items', { n: g.restored })}</small><small>${t('account.choose_cards', { n: g.cards, m: ITEMS.length })}</small>
        <span class="gp-coins">${spriteIco('coin')}${fmtShort(g.coins)}</span></button>`;
    const r = await this.modal.open({
      cls: 'game-win',
      title: t('account.choose_title'),
      text: t('account.choose_text'),
      body: `<div class="game-picks">${card('local', local)}${card('cloud', cloud)}</div>`,
      buttons: [],
      closable: false,
    });
    return r as 'local' | 'cloud' | null;
  }

  /** What the slider shows: with the sound off in the settings both stand at 0. */
  private volumePct(kind: 'sound' | 'music'): number {
    const p = this.a.profile();
    return p.muted ? 0 : Math.round(p[kind] * 20) * 5;
  }

  private volumeText(kind: 'sound' | 'music'): string {
    const v = this.volumePct(kind);
    return v ? t('profile.percent', { n: v }) : t('settings.off');
  }

  /** Both sliders after a change, in place: the one under the finger is not replaced. */
  private syncVolumes() {
    this.root.querySelectorAll<HTMLInputElement>('#screen-body input[data-vol]').forEach((el) => {
      const kind = el.dataset.vol as 'sound' | 'music';
      const v = this.volumePct(kind);
      if (Number(el.value) !== v) el.value = String(v);
      el.style.setProperty('--p', `${v}%`);
      el.closest('.vol')!.querySelector('.vol-val')!.textContent = this.volumeText(kind);
    });
  }

  /** «Как тебя зовут?»: an empty name is the default one; a name the filter stops keeps the window open. */
  async askName(): Promise<void> {
    let value = this.a.profile().name;
    const r = await this.modal.open({
      cls: 'name-win',
      title: t('profile.name_title'),
      body: `<input id="name-input" class="text-input" type="text" maxlength="${NAME_MAX * 2}" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="${t('profile.default_name')}" aria-label="${t('profile.name_title')}" value="${esc(value)}"><p class="input-error" id="name-error" role="alert"></p>`,
      buttons: [{ id: 'name-ok', html: t('common.done'), kind: 'primary', big: true }],
      after: (card) => {
        const input = card.querySelector<HTMLInputElement>('#name-input')!;
        const err = card.querySelector<HTMLElement>('#name-error')!;
        const ok = card.querySelector<HTMLButtonElement>('#name-ok')!;
        input.addEventListener('input', () => {
          value = input.value;
          err.textContent = '';
        });
        input.addEventListener('keydown', (e) => e.key === 'Enter' && ok.click());
        // stopped before the window sees the tap: it stays open with the reason
        ok.addEventListener('click', (e) => {
          if (nameAllowed(sanitizeName(value))) return;
          e.stopPropagation();
          err.textContent = t('profile.name_bad');
        });
        input.focus();
      },
    });
    if (r !== 'name-ok') return;
    this.a.setName(value);
    this.renderScreen(true);
  }

  async askAvatar(): Promise<void> {
    const cur = this.a.profile().avatar;
    const r = await this.modal.open({
      cls: 'avatar-win',
      title: t('profile.avatar_title'),
      body: `<div class="avatars" role="radiogroup">${AVATARS.map((id) => `<button class="avatar-pick${id === cur ? ' on' : ''}" role="radio" aria-checked="${id === cur}" aria-label="${tk(`avatar.${id}`)}" data-modal="${id}">${avatarSvg(id)}</button>`).join('')}</div>`,
      buttons: [],
    });
    if (!r) return;
    this.a.setAvatar(r as AvatarId);
    this.renderScreen(true);
  }

  private versionTaps: number[] = [];
  /** 5 taps on the version within 3 s: the debug menu, in dev and test builds. */
  private versionTap() {
    if (!DEBUG_MENU) return;
    const now = performance.now();
    this.versionTaps = [...this.versionTaps.filter((x) => now - x < 3000), now];
    if (this.versionTaps.length < 5) return;
    this.versionTaps = [];
    void this.debugMenu();
  }

  /** Coins, shine and time travel for checks; every action keeps the menu open until the game reloads. */
  async debugMenu(): Promise<void> {
    for (;;) {
      const r = await this.modal.open({
        cls: 'debug-menu',
        title: 'Debug',
        body: `<div class="debug-list">${Object.entries(DEBUG_ACTIONS).map(([id, name]) => `<button class="btn${id === 'reset' ? ' danger' : ''}" data-modal="${id}">${name}</button>`).join('')}</div>`,
        buttons: [],
      });
      if (!r) return;
      this.a.debugAction(r as DebugAction);
      if (r !== 'coins' && r !== 'shine') return;
    }
  }

  /** The performance overlay (9.3): plain text over everything, touches go through it; null — off. */
  perfText(text: string | null) {
    let el = this.root.querySelector<HTMLElement>('#perf-overlay');
    if (text === null) return void el?.remove();
    if (!el) {
      el = document.createElement('pre');
      el.id = 'perf-overlay';
      this.root.append(el);
    }
    el.textContent = text;
  }

  /** The benchmark's table: to be copied and sent. */
  async benchResult(text: string): Promise<void> {
    for (;;) {
      const r = await this.modal.open({
        cls: 'bench-win',
        title: 'Benchmark',
        body: `<pre class="bench-table">${esc(text)}</pre>`,
        buttons: [
          { id: 'close', html: 'Close' },
          { id: 'copy', html: 'Copy' },
        ],
      });
      if (r !== 'copy') return;
      this.toast((await copyText(text)) ? 'Copied' : 'Copy failed');
    }
  }

  /** The purse of the open sheet: shine where shine is sold, coins elsewhere. */
  private sheetMoney(s: GameState) {
    $('#sheet-coins', this.root).textContent = fmt(this.sheet === 'market' ? s.economy.shine : s.economy.coins);
  }

  private renderSheet(force: boolean) {
    const s = this.getState();
    const kind = this.sheet!;
    // re-render only when something relevant changed (avoids flicker while helpers earn)
    // the set of actions: owned / selected / levels (affordability changes are applied in place, see updatePriceButtons)
    const stamp = JSON.stringify([kind, this.shopTab, s.toolsOwned, s.tool, s.toolLevels, TOOLS.map((x) => toolPrice(s, x) === 0), s.skin, s.skinsOwned, s.helpers, SPECIAL_TOOLS.map((x) => specialAvailable(x, s.restored)), kind === 'helpers' ? [Math.ceil(s.boost / 60), this.a.adOffered('boost'), this.a.boostsLeft()] : kind === 'market' ? this.a.market() : 0]);
    if (!force && stamp === this.sheetStamp) return;
    this.sheetStamp = stamp;
    this.sheetRenders++;
    $('#sheet-title', this.root).textContent = t(`sheet.${kind}`);
    $('#sheet-ico', this.root).innerHTML = kind === 'market' ? ICONS.shine : ICONS.coin;
    this.sheetMoney(s);
    this.fitHeader();
    const body = $('#sheet-body', this.root);
    const scroll = body.scrollTop;
    body.innerHTML = kind === 'shop' ? this.shopHtml(s) : kind === 'market' ? this.marketHtml() : this.helpersHtml(s);
    body.scrollTop = scroll;
  }

  private priceBtn(cost: number, coins: number, action: string, id: string, label = '') {
    const ok = coins >= cost;
    return `<button class="btn buy ${ok ? 'primary' : 'disabled'}" data-action="${action}" data-id="${id}" data-cost="${cost}" ${ok ? '' : 'aria-disabled="true"'}>${label}<span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(cost)}</span></button>`;
  }

  /** A price that cannot be bought yet (locked behind the previous tool): always disabled, never enabled in place. */
  private lockedPriceBtn(cost: number) {
    return `<button class="btn buy disabled locked" aria-disabled="true">${ICONS.lock}<span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(cost)}</span></button>`;
  }

  /** Price buttons switch primary/disabled in place — the element under the finger is never replaced. */
  private updatePriceButtons(coins: number) {
    this.el.sheetBody.querySelectorAll<HTMLElement>('.tile-bar[data-cost]').forEach((b) => {
      b.style.setProperty('--p', `${Math.min(100, (coins / Number(b.dataset.cost)) * 100).toFixed(1)}%`);
    });
    this.el.sheetBody.querySelectorAll<HTMLButtonElement>('button.buy[data-cost]').forEach((b) => {
      const ok = coins >= Number(b.dataset.cost);
      if (b.classList.contains('primary') === ok) return;
      b.classList.toggle('primary', ok);
      b.classList.toggle('disabled', !ok);
      if (ok) b.removeAttribute('aria-disabled');
      else b.setAttribute('aria-disabled', 'true');
    });
  }

  /** The shop sheet's tab (Р.5, 03-shop): tools or skins. */
  shopTab: 'tools' | 'skins' = 'tools';

  /** A bar towards a price, updated in place on payouts (updatePriceButtons). */
  private costBar(cost: number, coins: number): string {
    return `<span class="tile-bar" data-cost="${cost}" style="--p:${Math.min(100, (coins / cost) * 100).toFixed(1)}%"><i></i></span>`;
  }

  /** A shop / helpers tile: badge, medallion, name and lines, then the action. */
  private tile(o: { cls?: string; badge?: string; medal: string; medalCls?: string; main: string; act: string; attrs?: string }): string {
    return `<div class="card tile ${o.cls ?? ''}" ${o.attrs ?? ''}>
      ${o.badge ?? ''}<div class="card-ico tile-medal ${o.medalCls ?? ''}">${o.medal}</div>
      <div class="card-main">${o.main}</div>
      <div class="card-act">${o.act}</div>
    </div>`;
  }

  private shopHtml(s: GameState): string {
    const tabs = (['tools', 'skins'] as const)
      .map((id) => `<button class="pill-tab${this.shopTab === id ? ' on' : ''}" role="tab" aria-selected="${this.shopTab === id}" data-action="shop-tab" data-id="${id}">${t(`shop.${id}`)}</button>`)
      .join('');
    const head = `<div class="pill-tabs" role="tablist">${tabs}</div>`;
    return head + (this.shopTab === 'tools' ? this.toolsHtml(s) : this.skinsHtml(s));
  }

  private toolsHtml(s: GameState): string {
    const skin = SKINS.find((k) => k.id === s.skin)!;
    const newest = newestTool(s).id;
    const coins = s.economy.coins;
    const tools = TOOLS.map((tool, i) => {
      const owned = s.toolsOwned.includes(tool.id);
      const level = Math.max(1, toolLevel(s, tool.id));
      const prevOwned = i === 0 || s.toolsOwned.includes(TOOLS[i - 1].id);
      const inHand = owned && s.tool === tool.id;
      const next = !owned && prevOwned;
      const lt = leveledTool(tool, level);
      const layers = layerRate('rust', tool) >= 1 ? t('shop.layers_rust') : t('shop.layers_dust');
      const stars = owned ? `<span class="lvl-stars" role="img" aria-label="${t('shop.level', { level, max: TOOL_MAX_LEVEL })}">${new TierStars(level, TOOL_MAX_LEVEL).html()}</span>` : '';
      const lockLine = !owned && !prevOwned ? `<small class="lock-line">${ICONS.lock}${t('shop.locked_after', { tool: nm('tool_gen', TOOLS[i - 1].id) })}</small>` : '';
      const main = `<b>${nm('tool', tool.id)}</b>${stars}<small>${t('shop.tool_power', { radius: Math.round(lt.radius * 100), strength: fmtDec(lt.strength) })}</small><small>${layers}</small>${lockLine}`;
      let act: string;
      if (owned) {
        // levels (5.2): only the newest tool goes up; the next tool stays the big step
        const cost = tool.id === newest ? toolLevelCost(tool, toolLevel(s, tool.id)) : Infinity;
        const up = tool.id !== newest ? '' : isFinite(cost) ? this.priceBtn(cost, coins, 'upgrade-tool', tool.id, `${t('shop.upgrade')} `) : `<small class="tool-max">${t('shop.tool_max')}</small>`;
        act = (inHand ? '' : `<button class="btn" data-action="select-tool" data-id="${tool.id}">${t('shop.take')}</button>`) + up;
      } else if (next && toolPrice(s, tool) === 0) act = `<button class="btn primary pulse" data-action="buy-tool" data-id="${tool.id}">${t('furn.free')}</button>`;
      else act = next ? this.costBar(tool.cost, coins) + this.priceBtn(tool.cost, coins, 'buy-tool', tool.id) : this.lockedPriceBtn(tool.cost);
      return this.tile({
        cls: `tool-card ${owned ? 'owned' : ''}${next ? ' next' : ''}${inHand ? ' hand' : ''}${!owned && !prevOwned ? ' locked' : ''}`,
        badge: inHand ? `<span class="tile-badge mint">${t('shop.in_hand')}</span>` : next ? `<span class="tile-badge signal">${t('shop.soon')}</span>` : '',
        medal: toolSprite(tool.id, skin.id, owned || next ? '' : 'off'),
        medalCls: inHand ? 'brass' : next ? 'blue' : owned ? '' : 'dashed',
        main,
        act,
      });
    }).join('');
    // special tools (the putty brush): in the shop once their item number is reached, never "in hand"
    const special = SPECIAL_TOOLS.filter((tool) => s.toolsOwned.includes(tool.id) || specialAvailable(tool, s.restored)).map((tool) => {
      const owned = s.toolsOwned.includes(tool.id);
      return this.tile({
        cls: owned ? 'owned' : 'next',
        badge: owned ? '' : `<span class="tile-badge signal">${t('shop.special')}</span>`,
        medal: toolSprite(tool.id, skin.id),
        medalCls: owned ? '' : 'blue',
        main: `<b>${nm('tool', tool.id)}</b><small>${t('shop.layers_crack')}</small>`,
        act: owned ? `<span class="tag">${ICONS.check}${t('shop.owned')}</span>` : this.costBar(tool.cost, coins) + this.priceBtn(tool.cost, coins, 'buy-tool', tool.id),
      });
    }).join('');
    return `<div class="tiles">${tools}${special}</div>`;
  }

  private skinsHtml(s: GameState): string {
    const skins = SKINS.filter((k) => !k.pack || s.skinsOwned.includes(k.id) || this.a.market()).map((k) => {
      const owned = s.skinsOwned.includes(k.id);
      const on = s.skin === k.id;
      const act = owned
        ? on
          ? `<span class="tag">${ICONS.check}${t('shop.selected')}</span>`
          : `<button class="btn" data-action="select-skin" data-id="${k.id}">${t('shop.select')}</button>`
        : k.collection
          ? `<small class="skin-reward">${t('shop.skin_reward', { name: tk(`collection.${k.collection}`) })}</small>`
          : k.daily
            ? `<small class="skin-reward">${t('shop.skin_daily')}</small>`
            : k.pack
            ? `<small class="skin-reward">${t('shop.skin_pack')}</small>`
            : this.priceBtn(k.cost, s.economy.coins, 'buy-skin', k.id);
      return this.tile({
        cls: `skin ${on ? 'owned hand' : ''}`,
        medal: toolSprite(s.tool, k.id),
        medalCls: on ? 'brass' : owned ? '' : 'dashed',
        main: `<b>${nm('skin', k.id)}</b>`,
        act,
      });
    }).join('');
    return `<div class="tiles">${skins}</div>`;
  }

  // ---------- purchases (10.2) ----------

  /** What a product gives, as chips. */
  private grantChips(g: ProductGrant): string {
    return [
      g.coins ? `<span class="chip-r"><span class="ico">${ICONS.coin}</span>+${fmt(g.coins)}</span>` : '',
      g.shine ? `<span class="chip-r"><span class="ico">${ICONS.shine}</span>+${fmt(g.shine)}</span>` : '',
      g.skin ? `<span class="chip-r"><span class="ico">${toolSprite(this.getState().tool, g.skin)}</span>${nm('skin', g.skin)}</span>` : '',
    ].join('');
  }

  private marketHtml(): string {
    const m = this.a.market();
    if (!m || m.state !== 'ready')
      return `<div class="market-note" role="status"><p>${t(m?.state === 'loading' ? 'market.loading' : 'market.empty')}</p>${m?.state === 'loading' ? '<div class="spinner"></div>' : `<button class="btn primary" data-action="market-retry">${t('market.retry')}</button>`}</div>`;
    const buy = (key: ProductKey) => `<button class="btn primary market-buy" data-action="market-buy" data-id="${key}">${m.prices[key]}</button>`;
    const tag = `<span class="tag">${ICONS.check}${t('market.owned')}</span>`;
    const row = (cls: string, pic: string, title: string, text: string, act: string) =>
      `<div class="card market-row ${cls}"><span class="market-pic">${pic}</span><span class="market-main"><b>${title}</b><small>${text}</small></span><span class="market-act">${act}</span></div>`;
    const starter = m.prices.starter && !m.owned.starter
      ? `<div class="card market-starter"><span class="ribbon golden">${t('market.starter_once')}</span><div class="market-hero">${spriteImg('chest')}<div><h3>${t('market.starter')}</h3><p>${t('market.starter_text')}</p></div></div><div class="market-chips">${this.grantChips(PRODUCTS.starter)}</div>${buy('starter')}</div>`
      : '';
    const packs = (['shine_s', 'shine_m', 'shine_l'] as const).filter((k) => m.prices[k]).map((k, i) => row(`pack p${i + 1}`, spriteImg('gem').repeat(i + 1), t('market.shine', { n: fmt(PRODUCTS[k].shine!) }), t('market.shine_text'), buy(k))).join('');
    const noads = m.prices.noads || m.owned.noAds ? row('noads', ICONS.no_ads, t('market.noads'), t('market.noads_text'), m.owned.noAds ? tag : buy('noads')) : '';
    return `<div class="market">${starter}${packs}${noads}<button class="btn market-restore" data-action="market-restore">${t('market.restore')}</button></div>`;
  }

  /** Prices came, something was bought: the open sheet and the «+» in the header. */
  marketChanged() {
    $('#btn-market', this.root).classList.toggle('hidden', !this.a.market());
    this.fitKey = '';
    if (this.sheet === 'market' || this.sheet === 'shop') this.renderSheet(false);
    this.fitHeader();
  }

  /** The starter pack in a window of its own, once (10.2); true — the player wants it. */
  async offerStarter(price: string): Promise<boolean> {
    const r = await this.modal.open({
      cls: 'collection-done starter-offer',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><span class="col-done-ico">${spriteImg('chest')}</span>`,
      title: t('market.starter'),
      text: t('market.starter_text'),
      body: `<div class="market-chips">${this.grantChips(PRODUCTS.starter)}</div>`,
      buttons: [{ id: 'starter-buy', kind: 'primary', big: true, html: price }],
    });
    return r === 'starter-buy';
  }

  /** Paid and credited; true — the player puts the new skin on. */
  async showPurchased(g: ProductGrant): Promise<boolean> {
    const buttons: ModalButton[] = [{ id: 'bought-ok', kind: g.skin ? undefined : 'primary', big: true, html: t('collection_done.ok') }];
    if (g.skin) buttons.push({ id: 'skin-wear', kind: 'primary', big: true, html: t('daily.wear') });
    const r = await this.modal.open({
      cls: 'collection-done purchased',
      image: `<div class="finish-fx" aria-hidden="true"><div class="rays"></div></div><span class="col-done-ico">${g.noAds ? ICONS.no_ads : spriteImg(g.skin ? 'chest' : 'gem')}</span>`,
      title: t('market.thanks'),
      text: g.noAds ? t('market.thanks_noads') : '',
      body: g.noAds ? '' : `<div class="market-chips">${this.grantChips(g)}</div>`,
      buttons,
    });
    return r === 'skin-wear';
  }

  private helpersHtml(s: GameState): string {
    const coins = s.economy.coins;
    const tiles = HELPERS.map((h) => {
      const lvl = s.helpers[h.id] ?? 0;
      const cost = helperCost(h, lvl);
      const rate = helperRate(h, lvl);
      const nextRate = helperRate(h, lvl + 1);
      const act = !isFinite(cost)
        ? `<span class="tag">${t('helpers.max')}</span>`
        : (lvl ? '' : this.costBar(cost, coins)) + this.priceBtn(cost, coins, 'buy-helper', h.id, `${t(lvl ? 'helpers.faster' : 'helpers.buy')} `);
      const main = `<b>${nm('helper', h.id)}</b>
        ${lvl ? `<span class="lvl-pill">${t('helpers.lvl', { level: lvl, max: h.maxLevel })}</span>` : ''}
        <small>${lvl ? t('helpers.now', { rate: fmtRate(rate), cycle: fmtDec(helperCycle(h, lvl)) }) : t('helpers.desc')}</small>
        ${isFinite(cost) ? `<small>${t('helpers.next', { rate: fmtRate(nextRate) })}</small>` : ''}`;
      return this.tile({
        cls: lvl ? 'owned' : coins >= cost ? 'next' : '',
        medal: ICONS[`helper_${h.id}` as keyof typeof ICONS] ?? ICONS.helper,
        medalCls: `helper-ico ${h.id} ${lvl ? 'brass' : 'dashed'}`,
        main,
        act,
      });
    }).join('');
    const boost = s.boost > 0 ? `<p class="boost-line">${spriteImg('boost')}<span>${t('helpers.boost_left', { mul: BOOST_MUL, time: nobr(fmtDuration(Math.ceil(s.boost / 60) * 60)) })}</span></p>` : '';
    return `${boost}${this.boostOffer(s)}<div class="tiles">${tiles}</div><p class="muted center">${t('helpers.note', { time: fmtDuration(offlineCap(s)) })}</p>`;
  }

  /** «Ускорить помощников» for a video (10.1): only when there is someone to speed up. */
  private boostOffer(s: GameState) {
    const works = Object.values(s.helpers).some((l) => l > 0), left = this.a.boostsLeft();
    const offered = this.a.adOffered('boost');
    if (!works || (!offered && left > 0)) return '';
    const time = nobr(fmtDuration(remoteValues().ads.rewarded_boost_minutes * 60));
    return `<div class="boost-offer card"><span class="boost-pic">${spriteImg('boost')}</span>
      <span class="boost-main"><b>${t('ad.boost')}</b><small>${offered ? t('ad.boost_left', { mul: BOOST_MUL, time, n: left }) : t('ad.boost_done')}</small></span>
      ${offered ? `<button class="btn mint" id="boost-btn" data-action="ad-boost"><span class="ico">${ICONS.video}</span>${t('ad.boost_watch')}</button>` : ''}</div>`;
  }

  /** The album tab shown: the player's pick, else the collection of the next card, else the first not complete. */
  private shownCollection(s: GameState): CollectionId {
    if (this.albumCol) return this.albumCol;
    const next = nextLockedItem(s.restored);
    return next?.collection ?? COLLECTIONS.find((c) => !collectionProgress(s, c.id).done)?.id ?? COLLECTIONS[0].id;
  }

  /** Cards restored for the first time this session and not yet seen in the album (the «NEW» badge). */
  private newCards = new Set<string>();

  private albumHtml(s: GameState): string {
    const ac = albumCount(s);
    const col = this.shownCollection(s);
    const tabs = COLLECTIONS.map((c) => {
      const p = collectionProgress(s, c.id);
      return `<button class="col-tab${c.id === col ? ' on' : ''}${p.done ? ' done' : ''}" role="tab" aria-selected="${c.id === col}" data-action="album-col" data-id="${c.id}">
        <span>${tk(`collection.${c.id}`)}</span><b>${p.done ? ICONS.check : `${p.have}/${p.total}`}</b></button>`;
    }).join('');
    const p = collectionProgress(s, col);
    const skin = tk(`skin.${COLLECTIONS.find((c) => c.id === col)!.skin}`);
    // the set's chest (04-collection): the reward, a bar and N/12
    const reward = `<div class="col-reward card${p.done ? ' done' : ''}">
      <div class="col-chest">${spriteImg('chest')}</div>
      <div class="col-reward-main"><span>${p.done ? t('album.collected', { skin }) : t('album.reward', { coins: coinHtml(collectionCoins(col)), skin })}</span>
        <div class="progress"><i style="width:${((p.have / p.total) * 100).toFixed(1)}%"></i></div></div>
      <b class="col-count">${p.done ? ICONS.check : `${p.have}/${p.total}`}</b></div>`;
    // the next item in line is the same one the goal names (nextLockedItem); it shows its name and silhouette
    const next = nextLockedItem(s.restored);
    const cards = collectionItems(col).map((it) => {
      const e = s.album[it.id];
      if (!e && next && it.id === next.id) {
        const sil = this.a.silhouette(it.id);
        const left = Math.max(0, it.unlockAt - s.restored);
        return `<div class="acard next" data-id="${it.id}"><div class="acard-pic acard-sil">${sil ? `<img src="${sil}" alt="">` : ICONS.lock}</div><b>${nm('item', it.id)}</b><small class="acard-strip">${t('album.next_in', { n: left })}</small></div>`;
      }
      if (!e) {
        const unlocked = it.unlockAt <= s.restored;
        return `<div class="acard locked"><div class="acard-pic acard-ico">${ICONS.lock}</div><b>${t('album.unknown')}</b><small class="acard-strip">${t(unlocked ? 'album.already' : 'album.later')}</small></div>`;
      }
      const r = rarityById(e.best);
      const golden = e.golden > 0;
      const pic = this.a.thumb(it.id);
      return `<button class="acard owned${golden ? ' golden' : ` r-${r.id}`}" data-action="view-item" data-id="${it.id}">
        ${this.newCards.has(it.id) ? `<span class="new-badge">${t('album.new')}</span>` : ''}
        ${e.count > 1 ? `<span class="acard-count">${t('album.times', { count: e.count })}</span>` : ''}
        <div class="acard-pic">${pic ? `<img src="${pic}" alt="">` : `<span class="acard-ico">${ICONS.sparkle}</span>`}</div><b>${nm('item', it.id)}</b>
        <small class="acard-strip">${golden ? t('album.golden_strip') : nm('rarity', r.id)}</small></button>`;
    }).join('');
    const legend =
      RARITIES.map((r) => `<span><i style="background:${r.color}"></i>${t('album.rarity_mul', { name: nm('rarity', r.id), mul: r.mul })}</span>`).join('') +
      `<span><i style="background:var(--r-gold)"></i>${t('album.legend_golden')}</span>`;
    return `<div class="col-tabs" role="tablist">${tabs}</div>${reward}<div class="album" data-col="${col}">${cards}</div>
      <div class="album-head">${t('album.head', { have: ac.have, total: ac.total, restored: s.restored })}</div><div class="legend">${legend}</div>`;
  }

  /** A card announced in the before/after window gets the «NEW» badge until the player leaves the album. */
  markNewCard(id: string) {
    this.newCards.add(id);
  }

  private statsHtml(): string {
    const d = this.a.statsData();
    const rows = d.rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
    const counts = d.counts.map(([k, v]) => `<span class="chip">${k}: <b>${v}</b></span>`).join('');
    const ev = d.events
      .slice(-25)
      .reverse()
      .map((e) => {
        const d = new Date(e.t);
        const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
        const data = e.data ? Object.entries(e.data).map(([k, v]) => `${k}=${v}`).join(' ') : '';
        return `<li><code>${hh}</code> <b>${e.type}</b> <span>${data}</span></li>`;
      })
      .join('');
    return `<div class="card stats-card"><table class="stats">${rows}</table></div><div class="chips">${counts}</div>
      <button class="btn primary wide" data-action="copy-stats">${t('stats.copy')}</button>
      <h3>${t('stats.events')}</h3><ul class="events">${ev}</ul>
      <button class="btn danger wide" data-action="reset">${t('stats.reset')}</button>`;
  }

  private onSheetClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const id = b.dataset.id!;
    switch (b.dataset.action) {
      case 'buy-tool':
        this.a.buyTool(id);
        break;
      case 'select-tool':
        this.a.selectTool(id);
        break;
      case 'buy-skin':
        this.a.buySkin(id);
        break;
      case 'select-skin':
        this.a.selectSkin(id);
        break;
      case 'shop-tab':
        this.shopTab = id as 'tools' | 'skins';
        this.renderSheet(false);
        break;
      case 'album-col':
        this.albumCol = id as CollectionId;
        this.renderScreen(false);
        break;
      case 'view-item':
        this.a.viewItem(id);
        break;
      case 'upgrade-tool':
        this.a.upgradeTool(id);
        break;
      case 'buy-helper':
        this.a.buyHelper(id);
        break;
      case 'market-buy':
        this.a.marketBuy(id as ProductKey);
        break;
      case 'market-restore':
        this.a.marketRestore();
        break;
      case 'market-retry':
        this.a.marketOpen();
        break;
      case 'ad-boost':
        this.a.adBoost();
        break;
      case 'copy-stats':
        void copyText(this.a.statsText()).then((ok) => {
          b.textContent = t(ok ? 'stats.copied' : 'stats.copy_failed');
          setTimeout(() => (b.textContent = t('stats.copy')), 1600);
        });
        break;
      case 'avatar':
        void this.askAvatar();
        break;
      case 'name':
        void this.askName();
        break;
      case 'lang':
        if (id !== getLocale()) this.a.setLang(id as Lang);
        break;
      case 'sign-in':
        void this.signIn();
        break;
      case 'sign-out':
        void this.askSignOut();
        break;
      case 'support':
        this.a.support();
        break;
      case 'app-setting': {
        const kind = b.dataset.id as AppSetting;
        const box = b.parentElement!;
        void this.a.setAppSetting(kind, !this.a.appSettings()[kind]).then(() => box.isConnected && (box.outerHTML = this.appSettingsHtml()));
        break;
      }
      case 'analytics':
        this.a.setAnalytics(!this.a.analyticsOn());
        b.outerHTML = this.analyticsHtml();
        break;
      case 'privacy':
        window.open(privacyUrl(), '_blank', 'noopener');
        break;
      case 'ad-privacy':
        this.a.openAdPrivacy();
        break;
      case 'delete-account':
        void this.askDeleteAccount();
        break;
      case 'version':
        this.versionTap();
        break;
      case 'reset':
        // own dialog: window.confirm() does not work in in-app browsers (Telegram, Instagram) and some WebViews
        void this.confirm({ title: t('reset.title'), text: t('reset.text') + (this.a.account()?.email ? ` ${t('reset.cloud')}` : ''), ok: t('reset.ok'), cancel: t('reset.cancel') }).then((ok) => ok && this.a.resetProgress());
        break;
    }
  }
}

/** Supabase sends one letter a minute to an address. */
const RESEND_MS = 60_000;

/** Player's own text inside HTML. */
const esc = (s: string) => s.replace(/[&<>\u0022\u0027]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A coin amount that does not break between the coin and the number. */
function coinHtml(n: number): string {
  return `<span class="nobr"><span class="ico">${ICONS.coin}</span>${fmt(n)}</span>`;
}

function shineHtml(n: number): string {
  return `<span class="nobr shine-amt"><span class="ico">${ICONS.shine}</span>${fmt(n)}</span>`;
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 ? r * 0.3 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.fill();
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

// ---------- helper widget scenes (5.2): one per helper, drawn on a 128×96 canvas, no allocations ----------

const TAU = Math.PI * 2;

function drawBench(g: CanvasRenderingContext2D, W: number) {
  g.fillStyle = '#6b4329';
  g.fillRect(8, 74, W - 16, 10);
  g.fillRect(16, 84, 8, 12);
  g.fillRect(W - 24, 84, 8, 12);
}

/** A round item on the bench that gets cleaner as the cycle goes; a sparkle at the end. */
function drawItem(g: CanvasRenderingContext2D, x: number, y: number, r: number, p: number, on: boolean) {
  g.fillStyle = on ? '#e0b45a' : '#7d6a55';
  g.beginPath();
  g.ellipse(x, y, r, r, 0, 0, TAU);
  g.fill();
  g.fillStyle = `rgba(90,70,50,${on ? 0.85 * (1 - p) : 0.6})`;
  g.beginPath();
  g.ellipse(x, y, r, r, 0, 0, TAU);
  g.fill();
  if (on && p > 0.85) {
    g.fillStyle = '#fff6dc';
    star(g, x + r * 0.6, y - r * 0.7, 6 * Math.sin(((p - 0.85) / 0.15) * Math.PI));
  }
}

/** Bench: a robotic arm sweeps a pad over the item. */
function drawArm(g: CanvasRenderingContext2D, W: number, k: number, p: number, on: boolean) {
  drawItem(g, W / 2 + 8, 56, 18, p, on);
  const swing = on ? Math.sin(k) * 0.6 : 0.2;
  const bx = 22, by = 72;
  const a1 = -1.1 + swing * 0.25;
  const jx = bx + Math.cos(a1) * 34, jy = by + Math.sin(a1) * 34;
  const a2 = 0.35 + swing;
  const ex = jx + Math.cos(a2) * 30, ey = jy + Math.sin(a2) * 30;
  g.strokeStyle = on ? '#f0a640' : '#8f7c66';
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(bx, by);
  g.lineTo(jx, jy);
  g.lineTo(ex, ey);
  g.stroke();
  g.fillStyle = '#3b2616';
  g.beginPath();
  g.arc(jx, jy, 4, 0, TAU);
  g.arc(bx, by, 5, 0, TAU);
  g.fill();
  g.fillStyle = on ? '#fff' : '#b9a68f';
  g.fillRect(ex - 6, ey - 2, 12, 6);
}

/** Ultrasonic bath: the item bobs in a tank, bubbles rise, the water trembles. */
function drawBath(g: CanvasRenderingContext2D, W: number, time: number, p: number, on: boolean) {
  const x0 = 20, x1 = W - 20, top = 34, bottom = 74;
  g.fillStyle = on ? '#9fc9de' : '#8a9aa3';
  g.globalAlpha = 0.55;
  const wave = on ? Math.sin(time * 18) * 1.2 : 0;
  g.fillRect(x0, top + 6 + wave, x1 - x0, bottom - top - 6 - wave);
  g.globalAlpha = 1;
  drawItem(g, W / 2, 56 + (on ? Math.sin(time * 3) * 2 : 0), 14, p, on);
  if (on) {
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 7; i++) {
      const f = (time * (0.6 + (i % 3) * 0.25) + i * 0.37) % 1;
      const bx = x0 + 8 + ((i * 37) % (x1 - x0 - 16)) + Math.sin(time * 4 + i) * 2;
      g.beginPath();
      g.arc(bx, bottom - 4 - f * (bottom - top - 10), 1.5 + (i % 2), 0, TAU);
      g.fill();
    }
  }
  // the tank: glass walls and a steel base with a lamp
  g.strokeStyle = '#d8e6ee';
  g.lineWidth = 3;
  g.strokeRect(x0, top, x1 - x0, bottom - top);
  g.fillStyle = '#7c8a93';
  g.fillRect(x0 - 3, bottom - 2, x1 - x0 + 6, 6);
  g.fillStyle = on ? (Math.sin(time * 6) > 0 ? '#8fe08a' : '#4f9a4b') : '#5b5b5b';
  g.fillRect(x1 - 12, bottom, 6, 3);
}

/** Robot polisher: a little robot on wheels with a spinning pad; the item shines up. */
function drawPolisher(g: CanvasRenderingContext2D, W: number, time: number, k: number, p: number, on: boolean) {
  const ix = W / 2 + 14;
  drawItem(g, ix, 58, 15, p, on);
  const rx = 26 + (on ? Math.sin(k * 0.5) * 3 : 0), ry = 50;
  g.fillStyle = on ? '#7fb3d5' : '#8f7c66';
  g.fillRect(rx - 13, ry - 4, 26, 22);
  g.fillRect(rx - 9, ry - 20, 18, 14);
  g.fillStyle = '#2b3d4a';
  g.fillRect(rx - 5, ry - 16, 4, 4);
  g.fillRect(rx + 2, ry - 16, 4, 4);
  g.fillStyle = '#3b2616';
  g.beginPath();
  g.arc(rx - 7, ry + 20, 4, 0, TAU);
  g.arc(rx + 7, ry + 20, 4, 0, TAU);
  g.fill();
  // the arm and the pad over the item
  const px = ix - 2 + (on ? Math.sin(k) * 6 : 0), py = 40;
  g.strokeStyle = on ? '#7fb3d5' : '#8f7c66';
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(rx + 10, ry);
  g.lineTo(px, py - 4);
  g.stroke();
  g.fillStyle = '#f4ead7';
  g.beginPath();
  g.ellipse(px, py, 11, 3.5, 0, 0, TAU);
  g.fill();
  if (on) {
    g.strokeStyle = '#c9b48f';
    g.lineWidth = 1.5;
    const a = time * 14;
    g.beginPath();
    g.moveTo(px + Math.cos(a) * 9, py + Math.sin(a) * 2.5);
    g.lineTo(px - Math.cos(a) * 9, py - Math.sin(a) * 2.5);
    g.stroke();
  }
}

/** Sandblast cabinet: a box with a window, a nozzle sprays sand at the item. */
function drawBlaster(g: CanvasRenderingContext2D, W: number, time: number, p: number, on: boolean) {
  const x0 = 14, x1 = W - 14, top = 22, bottom = 74;
  g.fillStyle = on ? '#c9733f' : '#8f7c66';
  g.fillRect(x0, top, x1 - x0, bottom - top);
  g.fillStyle = '#2d2520';
  g.fillRect(x0 + 8, top + 8, x1 - x0 - 16, bottom - top - 16);
  drawItem(g, W / 2 + 14, 52, 12, p, on);
  const nx = x0 + 18, ny = top + 16;
  g.strokeStyle = '#cfcfcf';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(nx - 6, ny - 6);
  g.lineTo(nx, ny);
  g.stroke();
  if (on) {
    g.fillStyle = '#e8d3a2';
    for (let i = 0; i < 12; i++) {
      const f = (time * 2.2 + i * 0.083) % 1;
      const spread = ((i * 7) % 5) - 2;
      g.fillRect(nx + f * (W / 2 + 14 - 12 - nx), ny + f * (52 - ny) + spread * f * 4, 2, 2);
    }
  }
  // the glass over the window
  g.fillStyle = 'rgba(255,255,255,0.08)';
  g.fillRect(x0 + 8, top + 8, x1 - x0 - 16, (bottom - top - 16) / 2);
  g.fillStyle = on ? (Math.sin(time * 5) > 0 ? '#ffcf6b' : '#a06a2c') : '#5b5b5b';
  g.fillRect(x1 - 12, top + 3, 5, 3);
}

/** A value that never breaks inside («8 ч», «13 мин 10 с»): the number stays with its unit. */
function nobr(text: string): string {
  return `<span class="nobr">${text}</span>`;
}

/** Reputation points inside the current tier «58 / 100» (the last tier — just the points). */
function repCount(points: number): string {
  const t = repTier(points);
  if (t >= REP_MAX_TIER) return fmt(points);
  return `${fmt(points - REP_TIERS[t])} / ${fmt(REP_TIERS[t + 1] - REP_TIERS[t])}`;
}

/** Minutes and seconds «12:40» (hours as «1:05:00»). */
function clock(sec: number): string {
  const v = Math.max(0, Math.ceil(sec));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), x = v % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`;
}
