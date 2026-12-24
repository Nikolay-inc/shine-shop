// Game orchestrator: wires core state, 3D stage, cleaning, input, audio, UI, saves and the event log.
import * as THREE from 'three';
import {
  AUTO_FINISH, EventLog, ITEMS, LAYERS, PlayClock, SKINS, SaveService, SessionTracker, buyHelper, buySkin, buyTool,
  addPendingOffline, creditReturn, collectPendingOffline, OFFLINE_AD_MUL, SELL_AD_MUL, interstitialDecision, recordInterstitial, recordRewarded, remoteValues, rewardedOffered, boostsLeft, type AdPlace, PRODUCTS, STARTER_FROM, applyOwned, creditPurchase, starterDue, type ProductKey, type StoreOwned, completeItem, collectionItems, type CollectionId, type CollectionReward, currentPrice, currentShine, spendShine, isCleaningActive, itemById, itemLayers, layerRate, sellCurrent,
  sanitizeName, nameAllowed, defaultProfile, goals, TOUR_IDS, TOOLS, toolPrice, giftOrder, tourLeft, tourTip, type TourId, themeItems, weekOf, weeklyTheme, WEEKLY_ITEMS, WEEKLY_THEMES, type RarityId, currentDef, startDayItem, syncTodayState, type DecorKind, type WeeklyTick, claimDaily, dailyOpen, dailyReady, dailyStatus, syncDaily, dayOf, BOOST_MUL, peekNextItem, startNextItem, tickHelpers, tickDisplay, tickOrders, matchingOrders, giveToOrder, completeOrder, reputationTier, CUSTOMERS, REP_TIER_SHINE, placeDecor, HALL_DECOR, type HallId, putOnDisplay, sellDisplay, currentDisplayItem, displayOpen, suggestPlace, activeTool, upgradeTool, helperIncome, upgradeFurniture, furnitureById, tierOf, hallOpen, FURNITURE, FURNITURE_MAX_TIER, adaptPixelRatio, newQualityState, resetQuality, type Credit,
  type EventType, type GameEvent, type GameState, type ItemDef, type KV, type SaveData, type SessionEvent, type ToolDef, TIP_GOAL, TIP_HAND, TIP_HELPERS, TIP_SHOP, TIP_SHOP_START,
  introKey, introTip, layerById, needsIntro, preloadItems, PUTTY, POLISH_MAX_BONUS, basePrice, canPolish, polishedPrice, setPolish, type Gesture, type IntroId, type LayerId,
  reminderAt,
} from '../core';
import { appShell, type Haptic } from '../app/shell';
import { Reminder } from '../app/reminder';
import { Sound } from '../audio/sound';
import { supportUrl } from '../feedback';
import { createAds, type FakeAds, type RewardedResult } from '../monetization/ads';
import { createStore, type FakeStore, type StoreProduct } from '../monetization/store';
import { APP_BUILD, APP_VERSION, DEBUG_MENU } from '../version';
import { Account, appSignIn, type AppProvider } from '../cloud/account';
import type { SyncHost } from '../cloud/sync';
import { gameNow, moveTime, timeShift } from './gameTime';
import { Ui, type DebugAction, type GameCard, type TabId, type UiActions } from '../ui/ui';
import { fmtDec, fmtDuration, fmtNum, getLocale, hasKey, t, tk } from '../i18n';
import { benchTable, FrameLog, overlayText, type BenchRow, type SceneInfo } from './perfMeter';
import { prepTimes, prepTotal, resetPrepTimes, timed } from './prepTimes';
import { playerProperties, type Telemetry } from '../analytics';
import { describeDevice, describePlayer, deviceModel, graphicsInfo, reportCrumb, reportGl } from '../monitoring';
import { showWebglScreen } from '../ui/fatal';
import { BRUSH_SCALE, DAB } from './brush';
import { Cleaner } from './cleaner';
import { Fx } from './fx';
import { Input } from './input';
import { curvatureOf, makeDirt, shaderNoiseScale, type PreparedItem } from './itemPrep';
import { setStickerUniforms, stickerAtlas } from './stickerArt';
import { IntroPreview } from './introCard';
import { ItemFactory } from './items';
import { ThumbStore, thumbFrom } from './thumbs';
import { ItemViewer } from './viewer';
import { ShopScene, decorShot, studioShot, type ShopAnchor } from './shopScene';
import { setSignText } from './decorArt';
import { Stage, startViewDir } from './stage';

type Phase = 'loading' | 'clean' | 'finishing' | 'choose' | 'polish' | 'sold';


export function safeStorage(): KV | null {
  if (appShell.kv) return appShell.kv;
  try {
    const k = '__shine_probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    return null;
  }
}

/** Tab to open after the game reloads itself (another language). */
const REOPEN_KEY = 'shine-shop/reopen';
/** The reload was for a save from the cloud: say so once the game is open. */
const CLOUD_NOTE_KEY = 'shine-shop/cloud-note';
const OVERLAY_KEY = 'shine-shop/perf-overlay';
/** The heavy ones: many triangles or materials, all the layers (docs/PLAN.md, 9.3). */
const BENCH_ITEMS = ['oillamp', 'chest', 'microscope', 'camera', 'horse'];
/** Playing this long without any event is still worth a cloud save when the game is put away. */
const CLOUD_PLAY_S = 30;
const RARITY_ORDER = ['common', 'rare', 'epic'];
/** Cleaning streak (Р.4): a new word every STREAK_STEP s of cleaning; a pause of STREAK_GAP s ends it; up to ×3. */
/** Size of the before/after pictures: the window shows them ~300 px wide on phones with 2× screens. */
const FINISH_SHOT = 600;
/** After any of these no interstitial for a while (10.1). */
const BUY_EVENTS: ReadonlySet<EventType> = new Set<EventType>(['buy_tool', 'upgrade_tool', 'buy_skin', 'buy_helper', 'furniture_up', 'decor_place', 'purchase']);
const STREAK_STEP = 2.5;
const STREAK_GAP = 0.8;
const STREAK_MAX = 3;

export class Game {
  private saves = new SaveService(safeStorage(), gameNow);
  private data!: SaveData;
  state!: GameState;
  private log!: EventLog;
  private stage!: Stage;
  private cleaner = new Cleaner();
  private fx!: Fx;
  private sound = new Sound();
  private reminder = new Reminder(appShell.notifications, appShell.platform === 'android');
  private peelTicks = 0;
  private ui!: Ui;
  private input!: Input;
  private factory = new ItemFactory();
  /** Album pictures (4.2): the "after" snapshot of each item's best specimen, in IndexedDB. */
  private thumbs = new ThumbStore();
  /** The album's 3D view while its window is open (e2e turns it). */
  viewer: ItemViewer | null = null;
  private item: PreparedItem | null = null;
  private dirtTex: THREE.Texture[] = [];
  private phase: Phase = 'loading';
  /** Real-time accounting (helpers, play time, offline) — see src/core/session.ts. */
  private clock = new PlayClock();
  private sessions!: SessionTracker;
  private progressTimer = 0;
  private painted = false;
  private saveTimer = 0;
  private beforeShot = '';
  private beforeAngles = { yaw: 0, pitch: 0 };
  private lastHit: THREE.Vector3 | null = null;
  private moveDist = 0;
  private speed = 0;
  private resetting = false;
  private finishT = 0;
  private sheetOpen = false;
  /** Another tab (store / collection / profile) is in front: no rendering, no cleaning, no active time. */
  private away = false;
  /** Rolling FPS for the stats screen / tests. */
  fps = 60;
  private frames = 0;
  private fpsT = 0;
  private coinStreak = 0;
  private idleT = 0;
  private fpsLast = 0;
  /** Adaptive pixel ratio: streak counters + the current 2 s measurement window. */
  private quality = newQualityState();
  private qWin = { maxFrameMs: 0, loading: false, hidden: false };
  /** Item centre/radius on screen, computed once per frame. */
  private itemPx = { x: 0, y: 0, r: 100 };
  /** Length (px) of the current stroke: a long sweep takes the cobweb in one go. */
  private strokeLen = 0;
  /** Throttles for the cobweb rustle and the peel crackle. */
  private rustleT = 0;
  /** This stroke started on a crack (putty brush owned): it fills the crack along the finger and rubs nothing. */
  private puttyStroke = false;
  private puttyOwned = false;
  private puttyT = 0;
  private puttyToldThisSession = false;
  private puttyLast = new THREE.Vector3();
  private ragLast = new THREE.Vector3();
  private ragHas = false;
  /** Polishing: the hand shows the rag until the first touch (intro item), again after 8 s without shine. */
  private polishHand = false;
  private polishIdle = 0;
  private polishTeach = false;
  private polishShare = 0;
  private polishEndT = -1;
  private polishHandPt: { x: number; y: number } | null = null;
  private puttyHas = false;
  /** The intro hand's trace along a crack: screen points, re-projected twice a second. */
  private tracePx: { x: number; y: number }[] = [];
  private peelT = 0;
  /**
   * Teaching the layer that is new on this item (docs/PLAN.md): the hand shows the gesture until the player starts,
   * the layer pulses for 2 s, and after 8 s without progress on it the hand comes back and the item turns that way.
   */
  private teach: { id: LayerId; gesture: Gesture; t: number; stuckT: number; done: number; hand: boolean; spotT: number; spot: { x: number; y: number; z: number } } | null = null;
  private teachPx = { x: 0, y: 0 };
  private flap = { x: 0, y: 0, angle: 0, share: 0 };
  private finePointer = false;
  private beam = { x: 0, y: 0, tool: '', color: '#ff6b6b' };
  /** Current tool / item / skin colour, cached for the per-dab path. */
  private curTool!: ToolDef;
  private curDef!: ItemDef;
  private skinColor = '#f4c27a';

  constructor(private root: HTMLElement, private telemetry: Telemetry) {}

  async start() {
    const { data, isNew } = this.saves.load();
    this.data = data;
    this.state = data.state;
    if (this.tipsOff) this.state.freeTool = this.state.freeOrder = false;
    this.log = new EventLog(data.events, gameNow);
    describePlayer(data.playerId, () => ({ item: this.state.current?.itemId ?? '', tool: this.state.tool, tab: this.ui?.tab ?? '', language: getLocale() }));
    this.log.onLog = (e) => {
      reportCrumb(e);
      this.telemetry.event(e, playerProperties(this.state, getLocale(), `${APP_VERSION} (${APP_BUILD})`));
    };
    this.sessions = new SessionTracker(() => this.state.session, (v) => (this.state.session = v));
    this.logSessions(this.sessions.start(gameNow()), isNew);

    const gl = this.root.querySelector<HTMLCanvasElement>('#gl')!;
    const fxc = this.root.querySelector<HTMLCanvasElement>('#fx')!;
    this.stage = new Stage(gl);
    this.stage.onContextChange = (lost) => this.onContextChange(lost);
    this.factory.setRenderer(this.stage.renderer);
    void describeDevice(this.stage.renderer.getContext());
    this.fx = new Fx(fxc);
    this.ui = new Ui(this.root, this.uiActions(), () => this.state);
    void this.thumbs.init().then(() => this.ui.rerenderCollection());
    this.input = new Input(gl, {
      enabled: () => (this.phase === 'clean' || this.phase === 'polish') && !this.sheetOpen && !this.away && !this.ui.modalOpen,
      hitsItem: (x, y) => !!this.stage.pick(x, y),
      cleanStart: (x, y) => this.cleanStart(x, y),
      cleanMove: (x0, y0, x1, y1) => this.cleanMove(x0, y0, x1, y1),
      cleanEnd: () => this.cleanEnd(),
      rotate: (dx, dy) => {
        this.sound.unlock();
        this.stage.rotate(dx, dy);
      },
      rotateEnd: () => this.stage.release(),
      pinchStart: () => this.stage.stopInertia(),
      zoomBy: (f) => this.stage.setZoom(this.stage.zoom * f),
    });
    // unlock audio on the very first touch anywhere (autoplay policy)
    // Safari counts only the end of a touch as the player's own action
    for (const type of ['pointerdown', 'pointerup']) this.root.addEventListener(type, () => this.sound.unlock(), { capture: true });
    this.sound.setMuted(this.data.profile.muted);
    this.sound.setVolume(this.data.profile.sound);
    this.sound.setMusicVolume(this.data.profile.music);
    this.sound.setTool(this.state.tool);
    this.ui.setCursorTool(this.state.tool, this.state.skin);
    this.syncCaches();
    const mq = matchMedia('(pointer: fine)');
    this.finePointer = mq.matches;
    mq.addEventListener?.('change', (e) => (this.finePointer = e.matches));

    const resize = () => {
      const r = this.root.getBoundingClientRect();
      this.stage.resize(r.width, r.height);
      this.fx.resize(r.width, r.height);
      this.resizeShop();
      this.updateHudZones();
    };
    new ResizeObserver(resize).observe(this.root);
    resize();

    document.addEventListener('visibilitychange', () => (document.hidden ? this.onHide() : this.onShow()));
    window.addEventListener('pagehide', () => this.onPageHide());
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) this.onShow(); // restored from bfcache after pagehide
    });
    // the app: a system window over the game (a call, the notification centre) does not hide the page
    appShell.onActive?.((active) => (active ? !document.hidden && this.onShow() : this.onHide()));
    appShell.onBack?.(() => this.back());
    if (data.profile.reminder) void this.reminder.clear();

    this.ui.refresh();
    await this.factory.init();

    // offline income since the last session (added to the pending reward; credited on «Забрать»)
    if (!isNew) {
      const away = this.saves.secondsAway(data);
      creditReturn(this.state, away);
      tickOrders(this.state, away);
    }
    tickOrders(this.state, 0);

    // an item restored but not sold before closing → sell it now
    if (this.state.current?.done) this.sell(true);
    if (!this.state.current) this.newItem();
    await this.loadCurrent();
    this.clock.start(performance.now());
    requestAnimationFrame(this.frame);
    requestAnimationFrame(() => requestAnimationFrame(() => appShell.ready?.())); // the first frame is on the screen
    (window as unknown as { __shine: Game }).__shine = this; // debug / e2e hook (before any waiting window)
    if (new URLSearchParams(location.search).get('debug') === 'uv') void this.showUvReport();
    if (DEBUG_MENU && safeStorage()?.getItem(OVERLAY_KEY)) this.overlay = true;
    this.reopenTab();
    this.save(); // the pending reward is saved before the window shows: a reload cannot lose or double it
    this.account.onChange = () => this.ui.refreshAccount();
    void this.account.resume().catch(() => undefined); // no network for the client itself: a guest until the next start
    await this.askConsent();
    await appShell.whenActive?.();
    void this.ads.start();
    void this.startStore();
    await this.offerOffline();
    await this.offerDaily();
  }

  // ---------- ads (10.1): the rules are in core/ads.ts ----------

  private ads = createAds();
  /** An ad was asked for and is not closed yet. */
  private adOn = false;
  /** Epoch ms of the last purchase of any kind: no interstitial right after it. */
  private lastBuyAt = 0;

  private adOffered(place: AdPlace) {
    return rewardedOffered(place, { ads: this.state.ads, today: dayOf(gameNow()), supported: this.ads.supported, config: remoteValues().ads });
  }

  /** Plays the ad: the game is silent and cannot be touched until it is closed. */
  private async playAd<T>(show: () => Promise<T>, failed: T): Promise<T> {
    this.adOn = true;
    this.ui.setAdWait(true);
    this.sound.holdForAd(true);
    try {
      return await show();
    } catch {
      return failed;
    } finally {
      this.adOn = false;
      this.ui.setAdWait(false);
      this.sound.holdForAd(false);
    }
  }

  /** The video of this place; the caller gives the reward, and only for 'rewarded'. */
  private async watchVideo(place: AdPlace): Promise<RewardedResult> {
    if (this.adOn) return 'failed';
    const r = await this.playAd(() => this.ads.rewarded(), 'failed');
    if (r === 'rewarded') {
      recordRewarded(this.state.ads, place, dayOf(gameNow()), gameNow(), remoteValues().ads);
      this.logEvent('ad_reward', { place });
    } else if (r === 'failed') this.logEvent('ad_failed', { place });
    return r;
  }

  /** «Ускорить помощников» in their sheet. */
  private async adBoost() {
    if (!this.adOffered('boost')) return;
    const r = await this.watchVideo('boost');
    if (r === 'rewarded') {
      this.state.boost += remoteValues().ads.rewarded_boost_minutes * 60;
      this.save();
      this.ui.toast(t('toast.boost', { mul: BOOST_MUL, time: fmtDuration(this.state.boost) }));
    } else this.ui.toast(t(r === 'failed' ? 'ad.failed_boost' : 'ad.closed_boost'));
    this.ui.refresh();
  }

  /** Between two items. `quiet` — nothing else was on the screen after the sale: an ad does not follow a window. */
  private async maybeInterstitial(quiet: boolean) {
    const due = () =>
      interstitialDecision({
        ads: this.state.ads, config: remoteValues().ads, supported: this.ads.supported, noAds: this.data.profile.purchases.noAds, restored: this.state.restored, now: gameNow(), lastBuyAt: this.lastBuyAt,
        between: quiet && !this.state.current && !this.away && !this.sheetOpen && !this.ui.modalOpen && !document.hidden,
      }) === 'ok';
    if (!due()) return;
    await wait(1100); // the coins of the sale land first
    if (!due() || !(await this.playAd(() => this.ads.interstitial(), false))) return;
    recordInterstitial(this.state.ads, this.state.restored, gameNow());
    this.logEvent('ad_interstitial', { item_number: this.state.restored });
    this.save();
  }

  /** e2e and i18n-check: a stand-in with a given result, or 'off'. */
  debugAds(v: 'off' | FakeAds) {
    (globalThis as { __shineAds?: unknown }).__shineAds = v;
    this.ads = createAds();
    this.ui.refresh();
  }

  // ---------- purchases (10.2): the rules are in core/purchases.ts ----------

  private shopStore = createStore();
  private products: StoreProduct[] = [];
  private marketState: 'loading' | 'ready' | 'empty' = 'loading';
  /** The store was asked and has not answered yet. */
  private paying = false;

  /** Whose purchases these are: the account's id and nothing else about the player. */
  private storeUser = () => this.shopStore.setUser(this.account.user?.id ?? null);

  /** In the background after the start: purchases made elsewhere or cut short, then the prices. */
  private async startStore() {
    if (!this.shopStore.supported) return;
    this.ui.marketChanged();
    await this.storeUser();
    await this.loadPrices(); // first: the statistics of a purchase need its price
    const owned = await this.shopStore.owned();
    if (owned) await this.takeOwned(owned);
  }

  private async loadPrices() {
    this.marketState = 'loading';
    this.ui.marketChanged();
    this.products = await this.shopStore.products();
    this.marketState = this.products.length ? 'ready' : 'empty';
    this.ui.marketChanged();
  }

  /** Nothing covers the screen: a window about a purchase may open. */
  private async whenFree() {
    while (this.ui.modalOpen || this.adOn || this.touring || document.hidden) await wait(400);
  }

  /** The store's own list; says what came back. */
  private async takeOwned(owned: StoreOwned): Promise<boolean> {
    const r = applyOwned(this.state, this.data.profile.purchases, owned);
    this.save();
    if (r.credited) this.logPurchase(r.credited);
    if (r.credited || r.restored.length) this.ui.refresh();
    this.ui.marketChanged();
    if (r.credited) {
      await this.whenFree();
      await this.thank(r.credited);
    }
    return !!r.credited || r.restored.length > 0;
  }

  private logPurchase(product: ProductKey) {
    const p = this.products.find((x) => x.key === product);
    this.logEvent('purchase', { product, ...(p && { price: p.amount, currency: p.currency }) });
  }

  private async thank(key: ProductKey) {
    const g = PRODUCTS[key];
    this.sound.chime(true);
    const wear = await this.ui.showPurchased(g);
    const box = this.root.getBoundingClientRect();
    if (g.coins) this.ui.coinPop(box.width / 2, box.height * 0.45, g.coins, true);
    if (g.shine) this.ui.shinePop(box.width / 2, box.height * 0.5, g.shine);
    if (wear && g.skin) this.selectSkin(g.skin);
  }

  /** The payment itself is a window of the store over the game. */
  private async withStore<T>(ask: () => Promise<T>): Promise<T> {
    this.paying = true;
    this.ui.setAdWait(true, t('market.busy'));
    try {
      await this.storeUser();
      return await ask();
    } finally {
      this.paying = false;
      this.ui.setAdWait(false);
    }
  }

  private async buyProduct(key: ProductKey) {
    if (this.paying || this.adOn) return;
    const own = this.data.profile.purchases;
    own.buying = key;
    this.save(); // the game may be closed before the answer: the next start finds the purchase (applyOwned)
    const r = await this.withStore(() => this.shopStore.purchase(key));
    if (r.ok) {
      const given = creditPurchase(this.state, own, key, r.txId);
      this.save();
      if (!given) return;
      this.logPurchase(key);
      this.ui.refresh();
      this.ui.marketChanged();
      await this.whenFree();
      return this.thank(key);
    }
    this.logEvent('purchase_fail', { product: key, why: r.why });
    if (r.why === 'cancelled') own.buying = null;
    this.save();
    if (r.why === 'owned') return this.restorePurchases();
    this.ui.toast(t(`market.${r.why}`));
  }

  /** «Восстановить покупки». */
  private async restorePurchases() {
    if (this.paying || this.adOn) return;
    const owned = await this.withStore(() => this.shopStore.restore());
    if (!owned) return this.ui.toast(t('market.restore_failed'));
    this.ui.toast(t((await this.takeOwned(owned)) ? 'market.restored' : 'market.restore_none'));
  }

  /** Between two items, once; true — the window was shown. */
  private async maybeStarter(quiet: boolean): Promise<boolean> {
    const own = this.data.profile.purchases;
    const price = this.products.find((p) => p.key === 'starter')?.price;
    const due = () => !!price && starterDue(this.state.restored, STARTER_FROM, own) && quiet && !this.away && !this.sheetOpen && !this.ui.modalOpen && !document.hidden;
    if (!due()) return false;
    await wait(1100); // the coins of the sale land first
    if (!due()) return false;
    own.offered = true;
    this.save();
    if (await this.ui.offerStarter(price!)) await this.buyProduct('starter');
    return true;
  }

  /** e2e and i18n-check: a stand-in with given answers, or 'off'. */
  debugStore(v: 'off' | FakeStore) {
    (globalThis as { __shineStore?: unknown }).__shineStore = v;
    this.shopStore = createStore();
    this.products = [];
    this.ui.marketChanged();
    return this.startStore();
  }

  /** Statistics (9.1): asked once, only where the law needs a «yes» first; the switch in the profile changes it. */
  private async askConsent() {
    if (!this.telemetry.askConsent) return;
    const answer = await this.ui.askConsent();
    if (answer) this.setAnalytics(answer);
  }

  /** The switches of the app in the profile; null — not in the app. */
  private appSettings() {
    const p = this.data.profile;
    return { vibration: appShell.haptic ? p.vibration : null, reminder: this.reminder.available ? p.reminder : null };
  }

  private async setAppSetting(kind: 'vibration' | 'reminder', on: boolean) {
    const p = this.data.profile;
    if (kind === 'vibration') {
      p.vibration = on;
      if (on) this.haptic('off');
    } else {
      // the system asks only now, when the player has chosen it
      p.reminder = on && (await this.reminder.allow());
      if (on && !p.reminder) this.ui.toast(t('reminder.denied'));
      if (!on) void this.reminder.clear();
    }
    this.save();
  }

  private setAnalytics(choice: 'yes' | 'no') {
    this.data.profile.analytics = choice;
    this.telemetry.choose(choice);
    this.save();
  }

  private reopenTab() {
    let tab: string | null = null, note: string | null = null;
    try {
      note = sessionStorage.getItem(CLOUD_NOTE_KEY);
      sessionStorage.removeItem(CLOUD_NOTE_KEY);
      tab = sessionStorage.getItem(REOPEN_KEY);
      sessionStorage.removeItem(REOPEN_KEY);
    } catch {
      /* storage blocked */
    }
    if (tab === 'profile') this.ui.setTab(tab);
    if (note) this.ui.toast(t('account.updated'));
  }

  // ---------- account and cloud saves (8.2) ----------

  private readonly syncHost: SyncHost = {
    snapshot: () => {
      if (this.benching) return this.benching; // the benchmark plays with the state: the account must not see it
      this.data.state = this.state;
      this.data.events = this.log.events;
      this.data.lastSeen = gameNow();
      return this.data;
    },
    // the workshop or the profile, no window or sheet, the item not started: nothing of the player's is interrupted
    calm: () =>
      new Promise((resolve) => {
        const look = () => {
          const free = !this.ui.modalOpen && !this.adOn && !this.paying && !this.sheetOpen && !this.touring && (this.tab === 'profile' || (this.tab === 'workshop' && this.phase === 'clean' && this.cleaner.progress < 0.05));
          if (free) resolve();
          else setTimeout(look, 250);
        };
        look();
      }),
    choose: async (local, cloud) => {
      const card = (d: SaveData): GameCard => ({ avatar: d.profile.avatar, name: d.profile.name, restored: d.state.restored, cards: Object.keys(d.state.album).length, coins: d.state.economy.coins });
      for (;;) {
        const r = await this.ui.askGame(card(local), card(cloud));
        if (r) return r;
        await this.syncHost.calm(); // another window came over it: ask again after it
      }
    },
    replace: (data) => {
      this.resetting = true; // the unload must not write the old game over the new one
      this.saves.replace(data);
      try {
        sessionStorage.setItem(CLOUD_NOTE_KEY, '1');
      } catch {
        /* no storage: just no note */
      }
      setTimeout(() => this.reopen(this.tab === 'profile' ? 'profile' : 'workshop'));
    },
  };
  private account = new Account(this.syncHost, safeStorage());
  private cloudPlayed = 0;

  private async signOut() {
    if (!(await this.account.signOut())) {
      this.ui.toast(t(this.account.status === 'newer' ? 'account.status_newer' : 'account.out_offline'));
      return;
    }
    // the account's game stays in the cloud; here a new one starts, with the device's settings
    const { lang, sound, music, muted, tipsSeen, analytics } = this.data.profile;
    this.resetting = true;
    this.saves.reset({ ...defaultProfile(), lang, sound, music, muted, tipsSeen, analytics });
    void this.thumbs.clear().finally(() => this.reopen('profile'));
  }

  /** The game goes on here as a guest's: only the account and the cloud save are gone. */
  private async deleteAccount() {
    const why = await this.account.remove();
    this.ui.toast(t(why === null ? 'account.deleted' : why === 'network' ? 'account.err_network' : 'account.err_other'));
  }

  // ---------- the cat's introductions (7.3) ----------

  /** ?tips=off — no introductions and no gifts of the cat (e2e checks of other things; checkCat opens the game without it). */
  private readonly tipsOff = new URLSearchParams(location.search).get('tips') === 'off';
  private touring = false;
  /** The item that already had a window of its own accord: the cat keeps quiet until the next one. */
  private windowOn = 0;

  private noteWindow() {
    const c = this.state.current;
    this.windowOn = c && !c.done ? c.n : this.state.restored + 1;
  }

  /**
   * The cat shows a screen: a bubble per step with an arrow to the thing, each step once in the game. A tap on the
   * bubble or on the thing goes on; leaving the screen stops the tour, the rest comes on the next visit.
   */
  private async runTour(tour: TourId) {
    if (this.tipsOff) return;
    // straight from one screen to another: the old tip leaves, the new screen gets its own tour
    this.ui.dismissCat();
    while (this.touring) await wait(50);
    this.touring = true;
    try {
      for (const n of tourLeft(tour, this.data.profile.tipsSeen)) {
        await wait(300); // the sheet has slid in, the tapped thing has re-rendered
        const end = await this.ui.catStep(tour, n, () => {
          this.markTip(tourTip(tour, n));
          this.sound.click();
        });
        // «Дальше» without taking the gift: «already in your hand» waits until the tool is bought
        if (end === 'gone' || (tour === 'tools' && n === 2 && this.state.freeTool)) break;
      }
    } finally {
      this.touring = false;
    }
  }

  // ---------- daily reward (7.1) ----------

  /** The day the window opened by itself (once a day; ?daily=off — never, for e2e). */
  private dailyShown = new URLSearchParams(location.search).get('daily') === 'off' ? 'off' : '';
  private dailyT = 0;

  /** The calendar opens by itself once a local day: at the start or between two items. */
  private async offerDaily() {
    if (!this.dailyDue() || this.ui.modalOpen) return;
    await this.openDaily();
    this.noteWindow();
  }

  private dailyDue(): boolean {
    const today = dayOf(gameNow());
    if (this.dailyShown === 'off' || this.dailyShown === today) return false;
    syncDaily(this.state.daily, today);
    return dailyReady(this.state, today);
  }

  /** The week's window; «Забрать» credits today's reward, closing leaves it for later (the gift in the header). */
  async openDaily() {
    const today = dayOf(gameNow());
    if (this.ui.modalOpen || !dailyReady(this.state, today)) return;
    if (this.dailyShown !== 'off') this.dailyShown = today;
    if (!(await this.ui.showDaily(dailyStatus(this.state.daily, today)))) return;
    // the day of the click: the window may have stood open over midnight
    const r = claimDaily(this.state, dayOf(gameNow()));
    if (!r) return;
    this.logEvent('daily_claim', { day: r.step + 1, coins: r.coins, shine: r.shine, boost: r.boost, skin: r.skin ?? '' });
    if (r.shine > 0) this.logEvent('earn_shine', { amount: r.shine, source: 'daily' });
    this.save();
    const box = this.root.getBoundingClientRect();
    if (r.coins > 0) {
      this.ui.coinPop(box.width / 2, box.height * 0.45, r.coins, true);
      for (let i = 0; i < 6; i++) setTimeout(() => this.sound.coin(i), 600 + i * 70);
    }
    if (r.shine > 0) setTimeout(() => this.ui.shinePop(box.width / 2, box.height * 0.5, r.shine), r.coins > 0 ? 260 : 0);
    if (r.boost > 0) {
      const works = Object.values(this.state.helpers).some((l) => l > 0);
      this.ui.toast(t(works ? 'toast.boost' : 'toast.boost_wait', { mul: BOOST_MUL, time: fmtDuration(this.state.boost) }));
    }
    this.sound.chime(!!r.skin);
    this.ui.setDaily(false);
    this.ui.refresh();
    if (r.skin && (await this.ui.showDailySkin(r.skin))) this.selectSkin(r.skin);
  }

  /** Shows the gift while a reward waits (checked twice a second: midnight may pass with the game open). */
  private dailyFrame(dt: number) {
    this.dailyT -= dt;
    if (this.dailyT > 0) return;
    this.dailyT = 0.5;
    const today = dayOf(gameNow());
    this.ui.setDaily(dailyOpen(this.state) && dailyReady(this.state, today));
    syncTodayState(this.state, today);
    if (this.ui.updateToday()) this.updateHudZones();
  }

  // ---------- item of the day and weekly set (7.2) ----------

  /** «Почистить» was pressed with the current item half clean: the item of the day comes after it. */
  private dayNext = false;

  private async openToday() {
    if (this.ui.modalOpen || this.sheetOpen) return;
    if (!(await this.ui.showToday(this.dayNext))) return;
    if (this.phase !== 'clean' || this.cleaner.progress > 0.15 || !startDayItem(this.state)) {
      this.dayNext = true;
      this.ui.toast(t('today.next_toast'));
      return;
    }
    this.itemStarted();
    this.save();
    await this.loadCurrent();
  }

  /** What restoring the item gave for today and the week; the set's window before the next item. */
  private async todayDone(weekly: WeeklyTick | null) {
    if (!weekly) return;
    const r = weekly.reward;
    if (!r) {
      this.ui.toast(t('today.tick', { name: tk(`weekly.${this.state.weekly!.theme}`), have: weekly.have, total: weekly.total }));
      return;
    }
    this.logEvent('weekly_done', { theme: r.theme, decor: r.isNew ? r.decor : '', shine: r.shine });
    if (r.shine) this.logEvent('earn_shine', { amount: r.shine, source: 'weekly' });
    this.sound.chime(true);
    this.ui.refresh();
    this.save();
    await this.ui.showWeeklyDone(r);
    this.noteWindow();
  }

  private exclusivePics = new Map<string, string>();
  private exclusivePicture(kind: DecorKind, variant: string): string | null {
    let pic = this.exclusivePics.get(variant);
    if (!pic && !this.stage.contextLost) {
      setSignText(t('decor.sign_text'));
      pic = decorShot(this.stage.renderer, this.stage.scene.environment, kind, variant, 160);
      this.exclusivePics.set(variant, pic);
    }
    return pic ?? null;
  }

  /** HUD areas the item must stay clear of (Б13): the helper bubble, and the free band for framing (Р.4). */
  private updateHudZones() {
    // the workshop's HUD is hidden on the other tabs and has no size there: tabChanged measures it on the way back
    if (this.away) return;
    const r = this.root.getBoundingClientRect();
    const zone = (sel: string) => {
      const b = this.root.querySelector(sel)!.getBoundingClientRect();
      return { left: b.left - r.left, top: b.top - r.top, right: b.right - r.left, bottom: b.bottom - r.top };
    };
    // Р.4: the item is centred in the free band between the goal card and the item name; the bubble pushes it back
    const goal = zone('#goals');
    const info = zone('#item-info');
    const top = goal.bottom > goal.top ? goal.bottom + 8 : zone('#hud .top').bottom + 8;
    this.stage.setHudZones([zone('#helper-widget'), zone('#today-bubble'), zone('#cat-ws')].filter((z) => z.right > z.left), { top, bottom: info.top - 6 });
  }

  private silhouettes = new Map<string, string | null>();

  /** Album "next" card: renders the item's silhouette once (loads/prepares the model if needed). */
  private silhouette(itemId: string): string | null {
    if (this.silhouettes.has(itemId)) return this.silhouettes.get(itemId)!;
    this.silhouettes.set(itemId, null);
    void this.factory.build(itemById(itemId)).then(({ item }) => {
      this.silhouettes.set(itemId, this.stage.silhouette(item.meshes, item.box));
      for (const m of item.meshes) (m.material as THREE.Material).dispose();
      this.ui.rerenderCollection();
    });
    return null;
  }

  /** Refreshes the cached tool / item / skin used on every brush dab. */
  private syncCaches() {
    this.curTool = activeTool(this.state);
    if (this.state.current) this.curDef = currentDef(this.state.current); // the item of the day has layers of its own (7.2)
    this.skinColor = SKINS.find((k) => k.id === this.state.skin)!.color;
    // cracks count only once the putty brush is bought (before that they never block the item)
    this.puttyOwned = this.state.toolsOwned.includes(PUTTY.id);
    this.cleaner.optional[CRACK_I] = this.puttyOwned ? 0 : 1;
  }

  // ---------- items ----------

  /**
   * While the player looks at the before/after window, the next item is prepared (9.3): its model, mask, visibility and
   * shaders. The still picture hides the hitch, and after the sale only the dirt is left to do.
   */
  private async prepareAhead() {
    // sold at once: the next item is on the stand already
    if (!this.state.current?.done || this.stage.contextLost || this.dayNext) return;
    try {
      const { item } = await this.factory.build(currentDef(peekNextItem(this.state)));
      curvatureOf(item.raster);
      await this.stage.warm(item);
    } catch (e) {
      console.warn('the next item is not prepared in advance', e); // it is prepared as usual then
    }
  }

  private newItem() {
    if (!(this.dayNext && startDayItem(this.state))) startNextItem(this.state);
    this.itemStarted();
  }

  private itemStarted() {
    const c = this.state.current!;
    if (c.day) this.dayNext = false;
    c.startedAt = gameNow();
    c.activeSeconds = 0;
    this.logEvent('item_start', { item: c.itemId, rarity: c.rarity, golden: c.golden, n: c.n, ...(c.day && { day: true }) });
  }

  private async loadCurrent() {
    const c = this.state.current!;
    const def = currentDef(c);
    this.phase = 'loading';
    this.ui.setLoading(true);
    resetPrepTimes();
    const { item, sizeCm, radiusCm } = await this.factory.build(def);
    const dirt = timed('dirt', () => makeDirt(item.raster, def.layers, c.n * 7919 + def.price, START_VIEW, radiusCm));
    item.uniforms.uNoise.value = shaderNoiseScale(radiusCm);
    for (const tex of this.dirtTex) tex.dispose();
    this.dirtTex = [dirt.texture, dirt.texture2];
    const atlas = dirt.stickers.length ? stickerAtlas(c.n) : null;
    if (atlas) this.dirtTex.push(atlas);
    setStickerUniforms(item.uniforms, dirt.stickers, atlas);
    item.uniforms.uPulse2.value.set(0, 0, 0);
    item.uniforms.uMask.value = this.cleaner.texture;
    item.uniforms.uDirt.value = dirt.texture;
    item.uniforms.uMask2.value = this.cleaner.texture2;
    item.uniforms.uDirt2.value = dirt.texture2;
    item.uniforms.uGold.value = c.golden ? 1 : 0;
    item.uniforms.uSeed.value = (c.n % 17) * 1.37;
    // from item POLISH_FROM the clean surface is dull until polished
    item.uniforms.uDull.value = canPolish(c.n) ? 1 : 0;
    this.cleaner.reset(item.raster, itemLayers(def), dirt.amounts, dirt.stickers, dirt.cracks);
    this.teach = null;
    this.ui.catPoints(false);
    this.streakT = this.streakLevel = this.streakP = 0;
    this.streakLog = [];
    this.ui.refresh();
    this.updateHudZones(); // goals may have changed height (two-line names)
    const view0 = performance.now();
    this.stage.setItem(item, sizeCm, radiusCm);
    this.item = item;
    this.ui.setItem(def.id, c.rarity, c.golden, sizeCm, !!c.day);
    this.ui.setProgress(0);
    this.ui.setLoading(false);
    this.beforeShot = this.stage.snapshot(FINISH_SHOT); // the first frame of the item: textures go to the GPU here
    prepTimes.view = performance.now() - view0;
    if (this.stage.outOfMemory()) reportGl('out_of_memory', { ...this.stage.renderer.info.memory });
    this.beforeAngles = { yaw: this.stage.yaw, pitch: this.stage.pitch };
    this.syncCaches();
    resetQuality(this.quality);
    this.qWin.loading = true; // the window that saw the preparation does not count
    c.startedAt ??= gameNow();
    c.activeSeconds ??= 0;
    this.phase = 'clean';
    if (!this.benching) await this.introduceNew(def);
    // warm up upcoming models in the background
    this.factory.preload(preloadItems(this.state.restored));
  }

  /**
   * Something new on this item: the «Новое» card first (once per player), then the hand and the pulse. Usually that
   * is the intro item; a player who got past it before the layer existed (an older save) meets it on the first item
   * that has it. Cracks are introduced once the putty brush is in hand (on buying it, if the item has cracks).
   */
  private async introduceNew(def: ItemDef) {
    const c = this.state.current;
    // cracks without the brush: say where it is (once per session; they never block the item)
    if (this.cleaner.cracks.length && !this.puttyOwned && !this.puttyToldThisSession) {
      this.puttyToldThisSession = true;
      this.ui.toast(t('toast.cracks_putty'));
    }
    const tips = this.data.profile.tipsSeen;
    const ready = (id: LayerId) => this.cleaner.has(id) && (id !== 'crack' || (this.puttyOwned && this.cleaner.cracks.length > 0));
    const unseen = itemLayers(def).filter((l) => needsIntro(l) && ready(l.id) && !tips.includes(introTip(l.id)));
    for (const l of unseen) {
      await this.showIntro(l.id);
      this.noteWindow();
      tips.push(introTip(l.id));
      this.save();
    }
    const layerIntro = def.intro && def.intro !== 'polish' ? def.intro : null;
    const teachId = layerIntro && ready(layerIntro) && (unseen.length || !this.teach) ? layerIntro : unseen[0]?.id;
    if (teachId && this.state.current === c && this.phase === 'clean' && !this.cleaner.gestureDone(teachId)) {
      this.teach = { id: teachId, gesture: layerById(teachId).gesture, t: 0, stuckT: 0, done: 0, hand: true, spotT: 0, spot: { x: 0, y: 0, z: 0 } };
    }
  }

  // ---------- cleaning ----------

  private dabAt(x: number, y: number, scale = 1): boolean {
    const hit = this.stage.pick(x, y);
    if (!hit) return false;
    this.lastHit = hit.local;
    const hn = this.cleaner.hitNormal; // the brush cleans only this side of a thin wall (Б18)
    hn[0] = hit.normal.x;
    hn[1] = hit.normal.y;
    hn[2] = hit.normal.z;
    this.applyDab(hit.local, scale);
    if (Math.random() < 0.6 * scale + 0.1) this.fx.stroke(this.state.tool, x, y, this.skinColor);
    return true;
  }

  private applyDab(p: THREE.Vector3, scale: number) {
    const tool = this.curTool;
    // rubbing removes the 'rub' layers, each at its tool rate and effort (dust: base; rust: base × rate / 1.2),
    // and the sticky trace a peeled sticker leaves (like dust of `residue` thickness); cobwebs go with the sweep
    // (sweepDab), stickers with the pull (cleanMove)
    const raw = DAB * tool.strength * scale;
    const base = raw / this.curDef.layers.dust;
    const rates = this.cleaner.rates;
    for (let i = 0; i < LAYERS.length; i++) {
      const l = LAYERS[i];
      rates[i] = l.gesture === 'rub' ? (base * layerRate(l, tool)) / l.effort : l.residue ? (raw * layerRate(l, tool)) / l.residue : 0;
    }
    this.cleaner.dab(p.x, p.y, p.z, tool.radius * BRUSH_SCALE);
    this.painted = true;
  }

  /**
   * Cobweb: a moving finger sweeps it off with a wide brush; the longer the stroke, the more each pass takes, so one
   * long movement clears a nook (short jiggles only thin it). `px` — how far this step moved, pixels.
   */
  private sweepDab(p: THREE.Vector3, px: number) {
    const rates = this.cleaner.rates;
    const r = Math.max(1, this.itemPx.r);
    const k = Math.min(1, px / (0.06 * r)) * (0.25 + 0.75 * Math.min(1, this.strokeLen / (0.6 * r)));
    for (let i = 0; i < LAYERS.length; i++) rates[i] = LAYERS[i].gesture === 'swipe' ? 0.5 * k : 0;
    this.cleaner.dab(p.x, p.y, p.z, Math.max(this.curTool.radius * BRUSH_SCALE * 1.6, 0.12));
    this.painted = true;
  }

  private cleanStart(x: number, y: number) {
    this.sound.unlock();
    this.stage.stopInertia();
    this.strokeLen = 0;
    if (this.phase === 'polish') {
      this.polishHand = false;
      this.polishHandPt = null;
      this.polishIdle = 0;
      this.ui.showHint(false);
      this.ragAt(x, y);
      return;
    }
    // a finger on a sticker takes hold of it: pulling peels it, no rubbing in this stroke;
    // a finger on a crack (with the putty brush) fills it along the line, no rubbing either
    const crack = this.puttyOwned && this.cleaner.cracks.length > 0 && this.cleaner.layerDone('crack') < 1;
    const hit = this.cleaner.stickers.length || crack ? this.stage.pick(x, y) : null;
    const s = hit && this.cleaner.stickers.length ? this.cleaner.stickerAt(hit.local.x, hit.local.y, hit.local.z) : -1;
    if (hit && s >= 0) {
      this.cleaner.peelBegin(s, hit.local.x, hit.local.y, hit.local.z);
      this.lastHit = null;
    } else if (hit && crack && this.cleaner.crackAt(hit.local.x, hit.local.y, hit.local.z, PUTTY_REACH)) {
      this.puttyStroke = true;
      this.puttyLast.copy(hit.local);
      this.puttyHas = true;
      this.lastHit = null;
      this.ui.setCursorTool(PUTTY.id, this.state.skin);
    } else this.dabAt(x, y);
    if (!this.handTipSeen()) this.ui.showHint(false);
    if (this.teach?.hand) this.hideTeachHand();
  }

  private cleanMove(x0: number, y0: number, x1: number, y1: number) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    this.moveDist += dist;
    this.strokeLen += dist;
    if (this.phase === 'polish') {
      const steps = Math.min(6, Math.max(1, Math.ceil(dist / 12)));
      for (let i = 1; i <= steps; i++) this.ragAt(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      return;
    }
    if (this.cleaner.peeling >= 0) {
      this.peelMove(x1, y1, dist);
      return;
    }
    if (this.puttyStroke) {
      this.puttyMove(x0, y0, x1, y1, dist);
      return;
    }
    const spacing = Math.max(5, this.curTool.radius * BRUSH_SCALE * this.itemPx.r * 0.65);
    const steps = Math.min(6, Math.max(1, Math.ceil(dist / spacing)));
    const web = this.cleaner.has('web') && this.cleaner.layerDone('web') < 1;
    const wi = web ? LAYERS.findIndex((l) => l.id === 'web') : -1;
    if (web) this.cleaner.gained[wi] = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.dabAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) && web && this.lastHit) this.sweepDab(this.lastHit, dist / steps);
    }
    if (web && this.cleaner.gained[wi] > 2) {
      // threads fly off the finger, a quiet rustle
      if (Math.random() < 0.7) this.fx.threads(x1, y1, x1 - x0, y1 - y0);
      if (this.rustleT <= 0) {
        this.sound.rustle(Math.min(1, this.cleaner.gained[wi] / 60));
        this.rustleT = 0.12;
      }
    }
  }

  /** The rag at a screen point: shine by the distance moved over the surface (a wide, soft cloth). */
  private ragAt(x: number, y: number) {
    const hit = this.stage.pick(x, y);
    if (!hit) {
      this.ragHas = false;
      return;
    }
    const moved = this.ragHas ? hit.local.distanceTo(this.ragLast) : 0;
    this.ragLast.copy(hit.local);
    this.ragHas = true;
    const k = Math.min(1, moved / 0.06);
    const hn = this.cleaner.hitNormal; // only this side of a thin wall (Б18)
    hn[0] = hit.normal.x;
    hn[1] = hit.normal.y;
    hn[2] = hit.normal.z;
    if (k > 0) this.cleaner.polishDab(hit.local.x, hit.local.y, hit.local.z, RAG_RADIUS, RAG_RATE * k);
    this.painted = true;
    if (Math.random() < 0.3 * k) this.fx.stroke('rag', x, y, this.skinColor);
  }

  /**
   * The putty brush along a crack: a narrow brush that fills only the crack, by how far the finger moved (holding
   * still fills nothing), so the line is filled by tracing it.
   */
  private puttyMove(x0: number, y0: number, x1: number, y1: number, dist: number) {
    const rates = this.cleaner.rates;
    const r = Math.max(1, this.itemPx.r);
    const radius = PUTTY.radius * BRUSH_SCALE;
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / Math.max(3, radius * r * 0.5))));
    this.cleaner.gained[CRACK_I] = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const hit = this.stage.pick(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      if (!hit) continue;
      // fill by the distance moved over the surface (item units: the same at a grazing angle as face-on)
      const last = this.puttyLast;
      const moved = this.puttyHas ? hit.local.distanceTo(last) : 0;
      last.copy(hit.local);
      this.puttyHas = true;
      const k = Math.min(1, moved / 0.03);
      if (k <= 0) continue;
      for (let j = 0; j < LAYERS.length; j++) rates[j] = j === CRACK_I ? 0.8 * k : 0;
      this.cleaner.dab(hit.local.x, hit.local.y, hit.local.z, radius);
    }
    const g = this.cleaner.gained[CRACK_I];
    if (g > 0.5) {
      this.painted = true;
      if (Math.random() < 0.5) this.fx.stroke(PUTTY.id, x1, y1, this.skinColor);
      if (this.puttyT <= 0) {
        this.sound.putty(Math.min(1, g / 20));
        this.puttyT = 0.09;
      }
    }
  }

  /** Pulling a sticker: it comes off along the finger by the distance travelled. */
  private peelMove(x: number, y: number, distPx: number) {
    const hit = this.stage.pick(x, y);
    const res = this.cleaner.peelMove(hit ? hit.local : null, distPx / Math.max(1, this.itemPx.r));
    if (res === 'none') return;
    this.painted = true;
    const d = this.cleaner.peelDir;
    if (res === 'moved') {
      // the paper flap follows the finger
      let ang = 0;
      if (d && this.item) {
        const a = this.stage.itemToScreen(ORIGIN, this.teachPx);
        const ax = a.x, ay = a.y;
        peelTip.x = d[0];
        peelTip.y = d[1];
        peelTip.z = d[2];
        const b = this.stage.itemToScreen(peelTip, this.teachPx);
        ang = Math.atan2(b.y - ay, b.x - ax);
      }
      const f = this.flap;
      f.x = x;
      f.y = y;
      f.angle = ang;
      f.share = this.cleaner.peelShare;
      this.fx.flap = f;
      if (this.peelT <= 0 && distPx > 0.5) {
        this.sound.peel(Math.min(1, distPx / 14));
        if (++this.peelTicks % 2) this.haptic('peel'); // ten a second at most: a phone cannot do more
        this.peelT = 0.05;
      }
    } else {
      this.fx.flap = null;
      this.fx.paper(x, y);
      this.sound.peelDone();
      this.haptic('off');
    }
  }

  private cleanEnd() {
    this.puttyHas = false;
    this.ragHas = false;
    if (this.puttyStroke) {
      this.puttyStroke = false;
      this.ui.setCursorTool(this.state.tool, this.state.skin);
    }
    this.lastHit = null;
    this.fx.beam = null;
    this.fx.flap = null;
    this.cleaner.peelEnd();
    this.speed = 0;
    this.strokeLen = 0;
    this.sound.stopScrub(); // any interrupted gesture (lift, pinch, cancel, sheet, hide) silences scrub and laser hum
  }

  // ---------- teaching a new layer ----------

  private hideTeachHand() {
    if (!this.teach) return;
    this.teach.hand = false;
    this.ui.catPoints(false);
    this.teach.stuckT = 0; // 8 s from when the player took over
    this.ui.showHint(false);
  }

  /**
   * Per frame on the item where a layer is new: pulse, the hand on the layer, help when stuck.
   * `dt` — animation step; `real` — real seconds of play (the 8 s count real time, also at a low frame rate).
   */
  private teachFrame(dt: number, real: number) {
    const tc = this.teach;
    if (!tc || !this.item || this.ui.modalOpen || this.sheetOpen) return;
    tc.t += dt;
    // 1) the new layer softly pulses for the first 2 s
    const pulse = tc.t < 2 ? 0.5 - 0.5 * Math.cos(tc.t * Math.PI * 2) : 0;
    const l = layerById(tc.id);
    const pv = this.item.uniforms.uPulse2.value;
    pv.set(0, 0, 0).setComponent(l.channel, l.mask === 1 ? pulse : 0);
    // 2) progress on the layer resets the "stuck" timer
    const done = this.cleaner.layerDone(tc.id);
    if (this.cleaner.gestureDone(tc.id)) {
      this.hideTeachHand();
      this.teach = null;
      pv.set(0, 0, 0);
      return;
    }
    if (done > tc.done + 0.005 || this.input.cleaning) {
      if (done > tc.done + 0.005) {
        tc.done = done;
        tc.stuckT = 0;
        if (tc.hand && !this.input.cleaning) this.hideTeachHand();
      }
    } else tc.stuckT += Math.min(real, 0.5);
    // 3) 8 s without progress on it: the hand again, and the item turns that side to the player
    if (tc.stuckT > 8 && !tc.hand) {
      tc.stuckT = 0;
      tc.hand = true;
      tc.spotT = 0;
      const d = this.cleaner.layerDirection(tc.id);
      if (d) this.stage.faceDirection(d);
    }
    if (!tc.hand || this.input.cleaning) {
      if (!tc.hand) return;
      this.ui.catPoints(false);
      this.ui.showHint(false);
      return;
    }
    this.ui.catPoints(true);
    if (tc.gesture === 'trace') {
      this.traceHand(tc, dt);
      return;
    }
    // the hand sits on what is left of the layer, on a spot the player can see (re-picked twice a second)
    tc.spotT -= dt;
    if (tc.spotT <= 0) {
      tc.spotT = 0.5;
      if (!this.visibleLayerSpot(tc.id, tc.spot)) return;
    }
    const s = this.stage.itemToScreen(tc.spot, this.teachPx);
    this.ui.showHint(true, s.x, s.y, tc.gesture);
  }

  /** The intro hand leads along what is left of a crack (2 s along the line, a short pause, again). */
  private traceHand(tc: NonNullable<Game['teach']>, dt: number) {
    tc.spotT -= dt;
    if (tc.spotT <= 0) {
      tc.spotT = 0.5;
      this.tracePx = this.visibleCrackPx();
    }
    const pts = this.tracePx;
    if (!pts.length) return;
    const u = Math.min(1, (tc.t % 2.6) / 2) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(u));
    const a = pts[Math.max(0, i)], b = pts[Math.max(0, i) + 1] ?? a, f = u - Math.max(0, i);
    this.ui.showHint(true, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, 'trace');
  }

  /** Б17: share of mask texels shared by distant surface points, per item, before / after repacking (e2e, ?debug=uv). */
  async debugUvReport() {
    const rows: { id: string; texels: number; before: number; after: number; repacked: boolean }[] = [];
    for (const it of ITEMS) {
      const { item } = await this.factory.build(it);
      rows.push({ id: it.id, texels: item.uv.texels, before: +(item.uv.before * 100).toFixed(2), after: +(item.uv.after * 100).toFixed(2), repacked: item.uv.repacked });
      for (const m of item.meshes) (m.material as THREE.Material).dispose();
    }
    return rows;
  }

  /** ?debug=uv: a table of the UV overlap check over all items. */
  private async showUvReport() {
    const rows = await this.debugUvReport();
    console.table(rows);
    const html = rows
      .map((r) => `<tr class="${r.after > 1 ? 'bad' : ''}"><td>${r.id}</td><td>${r.texels}</td><td>${r.before.toFixed(2)} %</td><td>${r.after.toFixed(2)} %</td><td>${r.repacked ? 'yes' : ''}</td></tr>`)
      .join('');
    this.root.insertAdjacentHTML(
      'beforeend',
      `<div id="uv-report"><button id="uv-close">×</button><h3>UV mask: share of shared texels (dev page, not translated)</h3>
      <table><tr><th>Item</th><th>Texels</th><th>Before</th><th>After</th><th>Repacked</th></tr>${html}</table></div>`,
    );
    this.root.querySelector('#uv-close')!.addEventListener('click', () => this.root.querySelector('#uv-report')?.remove());
  }

  /** e2e on slow software GL: finish the current item through the normal path (mask full → progress → finish). */
  /** Layers with a «Новое» card (e2e and i18n-check open each one). */
  introIds(): IntroId[] {
    return [...LAYERS.filter(needsIntro).map((l) => l.id), 'polish'];
  }

  /** The live preview of the «Новое» card that is open now (e2e: frames drawn). */
  introPreview: IntroPreview | null = null;

  /** «Новое» card for a layer: the real shader on a small tile, cleaned by the layer's gesture in a loop. */
  async showIntro(id: IntroId): Promise<void> {
    const preview = new IntroPreview(this.stage.renderer, id);
    // dev check of layers without a card yet (?debug): the raw id instead of a text
    const text = hasKey(introKey(id)) ? tk(introKey(id)) : id;
    const { done, hand, box } = this.ui.showIntro(text, preview.canvas);
    this.introPreview = preview;
    const px = { x: 0, y: 0 };
    let last = performance.now();
    let alive = true;
    const loop = (now: number) => {
      if (!alive) return;
      if (!document.hidden && !this.stage.contextLost) {
        preview.step(Math.min(0.05, (now - last) / 1000));
        preview.handAt(px);
        const k = box.clientWidth / preview.size;
        hand.style.transform = `translate(${(px.x * k).toFixed(1)}px, ${(px.y * k).toFixed(1)}px)`;
      }
      last = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    await done;
    alive = false;
    this.introPreview = null;
    preview.dispose();
  }

  /**
   * A point on what is left of a layer that the player can see now: the first candidate whose screen point picks the
   * item right there (not hidden behind another part); the best candidate if none is in sight.
   */
  private visibleLayerSpot(id: LayerId, out: { x: number; y: number; z: number }): boolean {
    const cands = this.cleaner.layerSpots(id, this.stage.viewDir(tmpView));
    if (!cands.length) return false;
    let best = cands[0];
    for (const c of cands) {
      const s = this.stage.itemToScreen(c, this.teachPx);
      const hit = this.stage.pick(s.x, s.y);
      if (hit && hit.local.distanceToSquared(tmpView.set(c.x, c.y, c.z)) < 0.12 * 0.12) {
        best = c;
        break;
      }
    }
    out.x = best.x;
    out.y = best.y;
    out.z = best.z;
    return true;
  }

  /** e2e: screen point (canvas px) on what is left of a layer that the player can see; null if none. */
  debugLayerSpot(id: LayerId): { x: number; y: number } | null {
    const p = { x: 0, y: 0, z: 0 };
    if (!this.visibleLayerSpot(id, p)) return null;
    return this.stage.itemToScreen(p, { x: 0, y: 0 });
  }

  /** e2e: screen points of a sticker's centre and of its edge along the text (to pull from the centre outwards). */
  debugSticker(i = 0): { x: number; y: number; ex: number; ey: number } | null {
    const s = this.cleaner.stickers[i];
    if (!s) return null;
    const c = this.stage.itemToScreen({ x: s.c[0], y: s.c[1], z: s.c[2] }, { x: 0, y: 0 });
    const e = this.stage.itemToScreen({ x: s.c[0] + s.u[0] * s.hw, y: s.c[1] + s.u[1] * s.hw, z: s.c[2] + s.u[2] * s.hw }, { x: 0, y: 0 });
    return { x: c.x, y: c.y, ex: e.x, ey: e.y };
  }

  /**
   * Screen points (canvas px) along what is left of a crack that the player can see: the longest run of the crack's
   * unfilled points that are not hidden behind the item. [] if none is in sight (then the stuck help turns the item).
   */
  private visibleCrackPx(): { x: number; y: number }[] {
    const path = this.cleaner.crackPath(this.stage.viewDir(tmpView));
    if (!path) return [];
    let best: { x: number; y: number }[] = [];
    let run: { x: number; y: number }[] = [];
    for (const p of path) {
      const s = this.stage.itemToScreen({ x: p[0], y: p[1], z: p[2] }, { x: 0, y: 0 });
      const hit = this.stage.pick(s.x, s.y);
      if (hit && hit.local.distanceToSquared(tmpView.set(p[0], p[1], p[2])) < 0.04 * 0.04) run.push(s);
      else run = [];
      if (run.length > best.length) best = run;
    }
    return best.slice();
  }

  /** e2e: screen points (canvas px) along the visible rest of a crack (where the hand leads); [] if none. */
  debugCrack(): { x: number; y: number }[] {
    return this.visibleCrackPx();
  }

  /** e2e (11.1): prepared items and models in memory. */
  debugKept() {
    return this.factory.kept;
  }

  /** e2e (4.1): model keys the game may fetch now — the preload window and the item on the stand. */
  debugPreloadModels(): string[] {
    const cur = this.state.current ? itemById(this.state.current.itemId) : null;
    return [...new Set([...preloadItems(this.state.restored), ...(cur ? [cur] : [])].map((i) => i.model).filter((m): m is string => !!m))];
  }

  /** e2e on slow software GL: full shine at once (then «Готово» sells it). */
  debugPolishAll() {
    if (this.phase !== 'polish') return;
    this.cleaner.polishAll();
    this.painted = true;
    this.progressTimer = 1;
  }

  /** e2e: give the putty brush without buying it (the shop flow is checked separately). */
  debugGivePutty() {
    if (!this.state.toolsOwned.includes(PUTTY.id)) this.state.toolsOwned.push(PUTTY.id);
    this.syncCaches();
    this.ui.refresh();
  }

  /** e2e: a screen point that is on the item, not on a sticker or a crack (the item's centre may be empty space). */
  debugItemPoint(): { x: number; y: number } | null {
    const c = this.stage.itemScreen({ x: 0, y: 0, r: 0 });
    for (let k = 0; k <= 10; k++) for (let a = 0; a < 16; a++) {
      const x = c.x + Math.cos((a / 16) * Math.PI * 2) * c.r * k * 0.08, y = c.y + Math.sin((a / 16) * Math.PI * 2) * c.r * k * 0.08;
      const hit = this.stage.pick(x, y);
      // not on a sticker (a pull) or a crack (a putty stroke)
      if (hit && this.cleaner.stickerAt(hit.local.x, hit.local.y, hit.local.z) < 0 && !this.cleaner.crackAt(hit.local.x, hit.local.y, hit.local.z, PUTTY_REACH)) return { x, y };
    }
    return null;
  }

  /**
   * e2e (Б18): at screen point (x, y), how much of the first layer is removed within the brush on the touched side
   * and on the other side of the wall (texels facing away). Rubbing the outside of a cup must leave the inside dirty.
   */
  debugWallSides(x: number, y: number) {
    const hit = this.stage.pick(x, y);
    if (!hit) return null;
    return this.cleaner.debugSides(hit.local, hit.normal, this.curTool.radius * BRUSH_SCALE);
  }

  /** e2e: turn the side with the layer to the player (same as the "stuck" help). */
  debugFaceLayer(id: LayerId) {
    const d = this.cleaner.layerDirection(id);
    if (d) this.stage.faceDirection(d);
  }

  /** e2e: skip to item number `n` (the save keeps everything else): the intro item of a layer comes up there. */
  async debugJump(n: number) {
    if (this.phase !== 'clean') return;
    this.state.restored = n - 1;
    this.state.current = null;
    this.newItem();
    await this.loadCurrent();
  }

  /** e2e (4.2): every card of the collection but the last is in the album; the last one goes on the stand. */
  async debugAlmostCollection(id: CollectionId) {
    if (this.phase !== 'clean') return;
    const items = collectionItems(id);
    const last = items[items.length - 1];
    for (const it of items.slice(0, -1)) this.state.album[it.id] ??= { count: 1, best: 'common', golden: 0 };
    delete this.state.album[last.id];
    this.state.restored = Math.max(this.state.restored, last.unlockAt);
    this.state.current = { itemId: last.id, rarity: 'common', golden: false, n: this.state.restored + 1, done: false, startedAt: gameNow() };
    await this.loadCurrent();
  }

  debugCleanAll() {
    if (this.phase !== 'clean') return;
    this.cleaner.fillAll(1);
    this.painted = true;
    this.progressTimer = 1;
  }

  /** All catalog item ids (e2e walks every item). */
  debugItemIds() {
    return ITEMS.map((i) => i.id);
  }

  /** Projected item box and HUD rects (canvas px) — e2e checks the corner widget never covers the item (Б13). */
  debugLayout() {
    const r = this.root.getBoundingClientRect();
    const rect = (sel: string) => {
      const b = this.root.querySelector(sel)!.getBoundingClientRect();
      return { left: b.left - r.left, top: b.top - r.top, right: b.right - r.left, bottom: b.bottom - r.top };
    };
    return { item: this.stage.itemRect(), widget: rect('#helper-widget'), today: rect('#today-bubble'), goals: rect('#goals') };
  }

  /** e2e / i18n-check (7.2): today's item and the weekly set with `have` items restored. */
  debugToday(itemId: string, rarity: RarityId, theme: string, have: number) {
    const today = dayOf(gameNow());
    const set = themeItems(weeklyTheme(theme), Infinity).map((x) => x.id);
    this.state.dayItem = { day: today, itemId, rarity, done: false };
    this.state.weekly = { week: weekOf(today), theme, items: set.slice(0, WEEKLY_ITEMS), have: set.slice(0, have), done: false };
    this.ui.updateToday();
    this.updateHudZones();
  }
  /** Tips of the cat not shown yet (7.3). */
  debugTips = () => TOUR_IDS.flatMap((id) => tourLeft(id, this.data.profile.tipsSeen).map((n) => tourTip(id, n)));
  debugThemes = () => WEEKLY_THEMES.map((w) => w.id);
  debugThemeDecor = (id: string) => weeklyTheme(id).decor;

  /** Screen position/radius of the item and state the e2e check asserts on (scripts/shots.mjs). */
  debugInfo() {
    const c = this.stage.itemScreen({ x: 0, y: 0, r: 0 });
    return {
      debugMenu: DEBUG_MENU,
      timeShift: timeShift(),
      x: c.x,
      y: c.y,
      r: c.r,
      // the tool in hand with its level (5.2)
      brushRadius: this.curTool.radius,
      sheetRenders: this.ui.sheetRenders,
      phase: this.phase,
      progress: this.cleaner.progress,
      fps: this.fps,
      item: this.state.current?.itemId ?? null,
      pixelRatio: this.stage.renderer.getPixelRatio(),
      sessions: this.state.stats.sessions,
      itemActiveSeconds: this.state.current?.activeSeconds ?? 0,
      audio: this.sound.state,
      music: { mood: this.sound.music.mood, level: this.sound.music.level, notes: this.sound.music.liveNodes },
      pendingOffline: this.state.pendingOffline?.coins ?? 0,
      contextLost: this.stage.contextLost,
      tab: this.ui.tab,
      /** Done share of each spot layer on this item (1 = none left or not on the item). */
      layers: Object.fromEntries(LAYERS.filter((l) => l.kind === 'spot').map((l) => [l.id, this.cleaner.layerDone(l.id)])),
      /** The layer being taught on this item and whether its hand is up. */
      teach: this.teach ? { id: this.teach.id, hand: this.teach.hand, stuck: this.teach.stuckT, t: this.teach.t } : null,
      /** Glow of the new layer (pulses for 2 s at the item start). */
      pulse: this.item ? this.item.uniforms.uPulse2.value.length() : 0,
      hint: this.ui.hintState(),
      stickers: this.cleaner.stickers.length,
      cracks: this.cleaner.cracks.length,
      putty: this.puttyOwned,
      polish: this.phase === 'polish' || this.phase === 'choose' ? { share: this.polishShare, hand: this.polishHand, price: currentPrice(this.state) } : null,
      dull: this.item?.uniforms.uDull.value ?? 0,
      puttyStroke: this.puttyStroke,
      /** Cleaning streak words shown on this item (Р.4: 1 «Хорошо», 2 «Отлично», 3 «Блестяще!») and the tip hand. */
      streak: this.streakLog,
      tip: this.tipShown,
      /** The goals (`kind:id`; the card shows the first) and what the first one costs. */
      goals: goals(this.state).map((g) => `${g.kind}:${g.id}`),
      goalNeed: goals(this.state)[0]?.need ?? 0,
      /** WebGL frames drawn so far (stays still while another tab is in front). */
      renders: this.stage.renders,
      shopRenders: this.shop?.renders ?? 0,
      shopHall: this.shop?.hall ?? 0,
      shopDisplayed: this.shop?.displayed ?? 0,
      shopTags: this.shop ? this.shop.anchors().map((a) => ({ ...a })) : [],
      shopDecor: this.shop?.decorVisible ?? 0,
    };
  }

  private itemRadiusPx(): number {
    return this.stage.itemScreen(this.itemPx).r;
  }

  private async finish() {
    if (this.phase !== 'clean') return;
    this.phase = 'finishing';
    this.input.cancel();
    this.fx.beam = null;
    this.sound.scrub(0);
    this.finishT = 0;
    if (this.tipShown) {
      this.tipShown = null;
      this.ui.tipHand(null);
    }
    const c = this.state.current!;
    const def = itemById(c.itemId);
    const { isNew, collection, weekly } = completeItem(this.state);
    if (c.day) this.logEvent('day_item', { item: c.itemId, rarity: c.rarity });
    const active = c.activeSeconds ?? 0;
    this.state.stats.activeItemSeconds += active;
    this.state.stats.timedItems++;
    this.logEvent('item_done', {
      item: c.itemId,
      rarity: c.rarity,
      golden: c.golden,
      seconds: Math.round(active * 10) / 10,
      wallSeconds: Math.round((gameNow() - (c.startedAt ?? gameNow())) / 100) / 10,
    });
    if (!this.handTipSeen()) {
      this.data.profile.tipsSeen.push(TIP_HAND);
      this.ui.showHint(false);
    }
    this.hideTeachHand();
    this.teach = null;
    this.fx.flap = null;
    if (this.item) this.item.uniforms.uPulse2.value.set(0, 0, 0);
    this.stage.turnToAngles(this.beforeAngles.yaw, this.beforeAngles.pitch); // "after" shot from the same angle as "before"
    this.stage.setZoom(1);
    const center = this.stage.toScreen(this.stage.pivot.position);
    // the finish (README «Движение и звук»): sparks → the chime → the window with rays and confetti
    this.fx.sparkle(center.x, center.y, this.itemRadiusPx(), c.golden);
    setTimeout(() => {
      this.sound.chime(c.golden);
      this.haptic('finish');
    }, 280);
    this.save();
    await wait(1250);
    // from item POLISH_FROM: «Отполировать · до +30 %» in the before/after window (Р.5); the first time its «Новое» card
    let canPolishNow = canPolish(c.n) && this.state.current === c;
    let firstPolish = false;
    if (canPolishNow) {
      const tips = this.data.profile.tipsSeen;
      firstPolish = !tips.includes(introTip('polish'));
      if (firstPolish) {
        await this.showIntro('polish');
        tips.push(introTip('polish'));
        this.save();
      }
    }
    let note: string | undefined; // why a video gave nothing
    // the picture is of the finished item: neither the last of the dirt, still fading on a slow phone, nor the flash
    // of the finish, which turned brass white (Б23)
    this.cleaner.fillAll(1);
    this.cleaner.flush();
    if (this.item) this.item.uniforms.uShine.value = 0;
    let after = this.stage.snapshot(FINISH_SHOT);
    setTimeout(() => void this.prepareAhead(), 700); // the window has opened
    const orderSlot = matchingOrders(this.state)[0];
    // sell, polish, (6.2) put it on a showcase or (6.3) give it to an order; closing the showcase window goes back
    for (;;) {
      this.phase = canPolishNow ? 'choose' : 'finishing';
      this.ui.refresh();
      const finish = {
        before: this.beforeShot, after, id: def.id, rarity: c.rarity, golden: c.golden, price: currentPrice(this.state), shine: currentShine(this.state), isNew,
        display: displayOpen(this.state), order: orderSlot !== undefined, day: !!c.day, polish: canPolishNow ? { pct: Math.round(POLISH_MAX_BONUS * 100), first: firstPolish } : undefined,
        note,
      };
      const choice = await this.ui.showFinish(finish);
      if (choice === 'polish') {
        canPolishNow = false;
        if (await this.polishStep(c, firstPolish)) {
          this.stage.turnToAngles(this.beforeAngles.yaw, this.beforeAngles.pitch);
          this.stage.setZoom(1);
          await wait(700);
          after = this.stage.snapshot(FINISH_SHOT);
        }
        continue;
      }
      this.phase = 'finishing';
      if (choice === 'double') {
        const r = await this.watchVideo('sell');
        if (r !== 'rewarded') {
          note = t(r === 'failed' ? 'ad.failed' : 'ad.closed');
          continue;
        }
        this.saveThumb(def.id, c, after);
        this.sell(false, SELL_AD_MUL);
        this.save(); // the video is watched: a reload must not lose what it gave
        break;
      }
      if (choice === 'sell') {
        this.saveThumb(def.id, c, after);
        this.sell(false);
        break;
      }
      if (choice === 'order' && orderSlot !== undefined) {
        this.saveThumb(def.id, c, after);
        this.giveOrder(orderSlot);
        break;
      }
      const item = currentDisplayItem(this.state)!;
      const r = await this.ui.showShowcase(item, after, suggestPlace(this.state));
      if (r === null) continue;
      this.saveThumb(def.id, c, after);
      if (r === 'sell') this.sell(false);
      else this.putDisplay(r.put);
      break;
    }
    // the set's reward before the next item: its «Новое» card must not open under this window
    if (collection) await this.collectionDone(collection);
    await this.todayDone(weekly);
    const daily = this.dailyDue();
    if (daily) {
      if (!collection && !weekly?.reward) await wait(1100); // the coins of the sale land first
      await this.offerDaily();
    }
    const quiet = !collection && !weekly?.reward && !daily;
    const starter = await this.maybeStarter(quiet);
    await this.maybeInterstitial(quiet && !starter);
    this.newItem();
    await this.loadCurrent();
    this.save();
  }

  /** Album picture of the specimen just restored, if it is the first one or better than the saved one. */
  private saveThumb(id: string, c: NonNullable<GameState['current']>, after: string) {
    const rank = RARITY_ORDER.indexOf(c.rarity) + (c.golden ? 3 : 0);
    if (!after || !this.thumbs.wants(id, rank)) return;
    void thumbFrom(after)
      .then((blob) => blob && this.thumbs.put(id, rank, blob))
      .catch((e) => console.warn('album picture failed', e));
  }

  // ---------- the shop (6.1) ----------

  private tab: TabId = 'workshop';
  private shop: ShopScene | null = null;
  private shopAnchors: ShopAnchor[] = [];
  private shopRefresh = 0;
  private shopPics = new Map<string, string>();
  private shopThumbs = -1;
  private shopPtr: { id: number; x: number; y: number; dx: number; drag: boolean; canvas: boolean } | null = null;

  /** The diorama is built on the first visit to the shop (nothing of it loads with the workshop). */
  private openShop() {
    if (!this.shop) {
      setSignText(t('decor.sign_text'));
      this.shop = new ShopScene();
      // on the whole game, not the canvas: a swipe may start on a furniture tag
      this.root.addEventListener('pointerdown', this.shopDown);
      this.root.addEventListener('pointermove', this.shopMove);
      this.root.addEventListener('pointerup', this.shopUp);
      this.root.addEventListener('pointercancel', this.shopCancel);
      // a swipe that started on a tag must not also open its window
      this.root.addEventListener('click', (e) => {
        if (!this.shopSwiped) return;
        this.shopSwiped = false;
        e.stopPropagation();
        e.preventDefault();
      }, true);
    }
    this.shop.sync(this.state.furniture, this.state.restored);
    this.syncShopDisplay();
    this.shop.setDecor(this.state.decor.placed);
    this.ui.storeHall = this.shop.hall;
    this.ui.renderStore(true);
    this.resizeShop();
    void this.shopTour();
  }

  /** Room framing between the header with the hall bar and the tabs. */
  private resizeShop() {
    if (!this.shop) return;
    const r = this.root.getBoundingClientRect();
    const bar = this.root.querySelector('#store-bar')?.getBoundingClientRect();
    const tabs = this.root.querySelector('#tabs')?.getBoundingClientRect();
    let top = bar && bar.height ? bar.bottom - r.top + 34 : 150;
    let bottom = tabs && tabs.height ? r.bottom - tabs.top + 40 : 120;
    if (this.ui.decor) {
      // «Украсить»: the room fits between the decor bar and the drawer
      const db = this.root.querySelector('#decor-bar')?.getBoundingClientRect();
      const dr = this.root.querySelector('#decor-drawer')?.getBoundingClientRect();
      if (db?.height) top = db.bottom - r.top + 16;
      if (dr?.height) bottom = r.bottom - dr.top + 16;
      this.decorBand.top = top;
      this.decorBand.bottom = r.height - bottom;
    }
    this.shop.resize(r.width, r.height, top, bottom);
    // tags stay between the hall bar and the shop buttons (a flat rug or a hanging chandelier would reach them)
    const acts = this.root.querySelector('#store-actions')?.getBoundingClientRect();
    this.tagBand.top = bar && bar.height ? bar.bottom - r.top + 26 : 140;
    this.tagBand.bottom = acts && acts.height ? acts.top - r.top - 26 : r.height - 160;
  }

  /** Where furniture tags (and decor slots) may sit, px from the top of the game. */
  private tagBand = { top: 0, bottom: Infinity };
  private decorBand = { top: 0, bottom: Infinity };
  private decorAnchors: ShopAnchor[] = [];

  private shopFrame(dt: number) {
    const shop = this.shop!;
    shop.update(dt);
    this.shopRefresh -= dt;
    if (this.shopRefresh <= 0) {
      // tiers and «по карману» marks follow the currencies a few times a second, not every frame
      this.shopRefresh = 0.4;
      shop.sync(this.state.furniture, this.state.restored);
      if (this.thumbs.version !== this.shopThumbs) {
        // album pictures load from IndexedDB after the start: showcase sprites follow them
        this.shopThumbs = this.thumbs.version;
        this.syncShopDisplay();
      }
      this.ui.renderStore();
    }
    if (!this.stage.contextLost) shop.render(this.stage.renderer, this.stage.scene.environment);
    if (this.ui.decor) this.ui.placeDecorSlots(shop.decorAnchors(this.decorAnchors), shop.moving, this.decorBand);
    else this.ui.placeStoreTags(shop.anchors(this.shopAnchors), shop.moving || !!this.shopPtr?.drag, this.tagBand);
  }

  private shopLocal(e: PointerEvent) {
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private shopSwiped = false;

  private shopDown = (e: PointerEvent) => {
    if (this.tab !== 'store' || this.ui.modalOpen || this.shopPtr) return;
    // the hall bar, the tabs, the header, a closed hall's card and windows keep their own taps; «Украсить» stays in its hall
    if ((e.target as HTMLElement).closest?.('#store-bar, #tabs, header, #topbar, .lock-card, #modal, #sheet, #toasts, #decor-ui')) return;
    if (this.ui.decor) return;
    const p = this.shopLocal(e);
    this.shopSwiped = false;
    this.shopPtr = { id: e.pointerId, x: p.x, y: p.y, dx: 0, drag: false, canvas: e.target === this.stage.renderer.domElement };
  };

  private shopMove = (e: PointerEvent) => {
    const s = this.shopPtr;
    if (!s || s.id !== e.pointerId || !this.shop) return;
    const p = this.shopLocal(e);
    s.dx = p.x - s.x;
    if (!s.drag && Math.abs(s.dx) > 10) s.drag = true;
    if (s.drag) this.shop.dragBy(s.dx);
  };

  private shopUp = (e: PointerEvent) => {
    const s = this.shopPtr;
    if (!s || s.id !== e.pointerId || !this.shop) return;
    this.shopPtr = null;
    if (s.drag) {
      this.shopSwiped = true;
      setTimeout(() => (this.shopSwiped = false), 0);
      this.ui.storeHall = this.shop.release(s.dx);
      this.ui.renderStore(true);
      return;
    }
    if (!s.canvas) return; // a tag: its own click opens the window
    const id = this.shop.pick(s.x, s.y);
    if (id) void this.openFurniture(id);
  };

  private shopCancel = () => {
    if (this.shopPtr?.drag) this.ui.storeHall = this.shop!.release(0);
    this.shopPtr = null;
  };

  private furniturePic(id: string, tier: number): string {
    const key = `${id}:${tier}`;
    let pic = this.shopPics.get(key);
    if (!pic) {
      pic = this.shop!.picture(this.stage.renderer, this.stage.scene.environment, id, tier);
      this.shopPics.set(key, pic);
    }
    return pic;
  }

  /** The furniture window; buying raises the tier (shine, and coins for «Работа мастера»). */
  async openFurniture(id: string) {
    const f = furnitureById(id);
    if (!f || !this.shop || this.ui.modalOpen) return;
    if (!hallOpen(f.hall, this.state.restored)) return;
    const tier = tierOf(this.state.furniture, id);
    const pics = { now: this.furniturePic(id, tier), next: tier < FURNITURE_MAX_TIER ? this.furniturePic(id, tier + 1) : null };
    this.sound.click();
    const r = await this.ui.showFurniture(id, pics);
    if (r === 'go') {
      this.ui.setTab('workshop');
      return;
    }
    if (r !== 'buy') return;
    const rep0 = this.state.repTierPaid;
    const res = upgradeFurniture(this.state, id);
    if (!res.ok) return;
    this.noteReputation(rep0);
    // the free first restore (6.4) spends nothing
    if (res.cost.shine) this.logEvent('spend_shine', { amount: res.cost.shine, what: `furniture:${id}` });
    this.logEvent('furniture_up', { id, tier: res.tier, shine: res.cost.shine, coins: res.cost.coins, ...(res.cost.shine ? {} : { free: true }) });
    // dust → flash → stars of the new tier (Р.7); the piece changes under the flash, the chime with it
    const tag = this.root.querySelector(`.furn-tag[data-furn="${id}"]`)?.getBoundingClientRect();
    const rootR = this.root.getBoundingClientRect();
    const fx = tag && tag.width ? tag.left + tag.width / 2 - rootR.left : rootR.width / 2;
    const fy = tag && tag.width ? tag.top + tag.height / 2 - rootR.top - 30 : rootR.height * 0.45;
    const shop = this.shop;
    this.ui.restoreFx(fx, fy, res.tier, () => {
      shop.sync(this.state.furniture, this.state.restored);
      this.sound.chime(res.tier >= FURNITURE_MAX_TIER);
    });
    this.ui.toast(t('toast.furniture', { name: tk(`furniture.${id}`), tier: tk(`tier.${res.tier}`) }));
    this.ui.refresh();
    this.ui.renderStore(true);
    this.save();
    if (this.ui.storeTour) void this.shopTourDone();
  }

  // ---------- decor and the shop tour (6.4) ----------

  private decorMode(on: boolean) {
    this.shop?.setDecor(this.state.decor.placed);
    this.shop?.setWhole(on);
    // the room refits between the decor bar and the drawer (and back)
    requestAnimationFrame(() => this.resizeShop());
    if (!on) this.save();
  }

  private decorPlace(hall: HallId, slot: number, variant: string) {
    const res = placeDecor(this.state, hall, slot, variant);
    if (!res.ok) return res;
    const cost = res.bought;
    this.logEvent('decor_place', { hall, slot, kind: HALL_DECOR[slot], variant, coins: cost?.currency === 'coins' ? cost.amount : 0, shine: cost?.currency === 'shine' ? cost.amount : 0 });
    if (cost?.currency === 'shine') this.logEvent('spend_shine', { amount: cost.amount, what: `decor:${hall}:${slot}` });
    this.shop?.setDecor(this.state.decor.placed);
    // no toast: the tile says «Стоит», and toasts would cover «Готово»
    if (cost) this.sound.chime(false);
    else this.sound.click();
    this.ui.refresh();
    this.save();
    return res;
  }

  private decorPics = new Map<string, string>();

  /** A tile's sprite: the decor model in the design scene's studio light (cached by kind and variant). */
  private decorPicture(slot: number, variant: string): string | null {
    const key = `${HALL_DECOR[slot]}:${variant}`;
    let pic = this.decorPics.get(key);
    if (!pic && this.shop && !this.stage.contextLost) {
      pic = this.shop.decorPicture(this.stage.renderer, this.stage.scene.environment, slot, variant);
      this.decorPics.set(key, pic);
    }
    return pic ?? null;
  }

  /**
   * The shop tour (6.4, «Обучение новичка»): on the first visit — a card about the shop, then the hand taps the
   * cheapest dusty piece of the workshop and the hint says the first restore is free; after it — a card about what
   * comes next. Players who restored furniture before 6.4 skip it.
   */
  private async shopTour() {
    const seen = this.data.profile.tipsSeen;
    if (seen.includes(TIP_SHOP)) return;
    if (!this.state.freeRestore) {
      this.markTip(TIP_SHOP);
      return;
    }
    if (!seen.includes(TIP_SHOP_START) && !this.ui.modalOpen) {
      this.markTip(TIP_SHOP_START);
      await this.ui.tourCard(t('tour.shop_title'), t('tour.shop1'), this.furniturePic('bench', 0));
    }
    if (this.tab !== 'store' || !this.state.freeRestore) return;
    this.shop?.goTo(0);
    this.ui.storeHall = 0;
    this.ui.storeTour = 'bench';
    this.ui.renderStore(true);
  }

  /** After the free restore: the last card of the tour. */
  private async shopTourDone() {
    if (!this.ui.storeTour) return;
    this.ui.storeTour = null;
    this.ui.renderStore(true);
    this.markTip(TIP_SHOP);
    await this.ui.tourCard(t('tour.shop_done'), t('tour.shop3'), this.furniturePic('bench', 1));
  }

  // ---------- cleaning streak and the new places (Р.4) ----------

  private streakP = 0;
  private streakGain = 0;
  private streakT = 0;
  private streakLevel = 0;

  /**
   * «Хорошо» → «Отлично» → «Блестяще!»: every STREAK_STEP seconds of cleaning without a pause (the finger down and
   * the progress growing) — a word near the item, nothing else; a pause of STREAK_GAP ends the streak.
   */
  private streakFrame(dt: number) {
    this.streakGain -= dt;
    if (this.input.cleaning && this.streakGain > 0) this.streakT += dt;
    else if (this.streakGain < -STREAK_GAP) {
      this.streakT = 0;
      this.streakLevel = 0;
    }
    const level = Math.min(STREAK_MAX, Math.floor(this.streakT / STREAK_STEP));
    if (level > this.streakLevel) {
      this.streakLevel = level;
      this.ui.streak(level, this.itemPx.x + this.itemPx.r * 0.45, this.itemPx.y - this.itemPx.r * 0.55);
      this.logStreak(level);
    }
  }

  /** e2e: the streak levels reached on this item. */
  private streakLog: number[] = [];
  private logStreak(level: number) {
    if (this.streakLog.length < 32) this.streakLog.push(level);
  }

  private tipShown: 'goal' | 'helpers' | null = null;
  private tipT = 0;

  /** The hand shows the goal card once it is ready, then the helper bubble once a helper is affordable. */
  private tipFrame(dt: number) {
    this.tipT -= dt;
    if (this.tipT > 0) return;
    this.tipT = 0.4;
    const seen = this.data.profile.tipsSeen;
    const busy = this.sheetOpen || this.ui.modalOpen || this.phase !== 'clean' || !!this.teach || !this.handTipSeen();
    let want: 'goal' | 'helpers' | null = null;
    if (!busy) {
      const g = goals(this.state)[0];
      if (!seen.includes(TIP_GOAL) && g && g.kind !== 'album' && g.have >= g.need) want = 'goal';
      else if (!seen.includes(TIP_HELPERS) && this.ui.canHelp) want = 'helpers';
    }
    // the item of the day appeared (7.2): the cat shows its bubble — alone, not right after another window
    if (!want && !busy && !this.touring && this.state.dayItem && !this.state.dayItem.done && !this.state.current?.day && this.windowOn !== this.state.current?.n && tourLeft('today', seen).length) void this.runTour('today');
    if (want !== this.tipShown) {
      this.tipShown = want;
      this.ui.tipHand(want);
    }
  }

  private markTip(id: string) {
    const seen = this.data.profile.tipsSeen;
    if (!seen.includes(id)) seen.push(id);
    this.save();
  }

  /** All furniture ids (i18n-check opens every window). */
  debugFurnitureIds(): string[] {
    return FURNITURE.map((f) => f.id);
  }

  /** Pays shine for `what` (the shop, stage 6): spend_shine in the log. False if there is not enough. */
  spendShine(amount: number, what: string): boolean {
    if (!spendShine(this.state, amount)) return false;
    this.logEvent('spend_shine', { amount, what });
    this.ui.refresh();
    this.save();
    return true;
  }

  /** The last card of a collection: its reward (already credited by completeItem) in a window. */
  private async collectionDone(r: CollectionReward) {
    this.logEvent('collection_done', { collection: r.id, coins: r.coins, shine: r.shine, skin: r.skin });
    this.logEvent('earn_shine', { amount: r.shine, source: 'collections', collection: r.id });
    this.sound.chime(true);
    for (let i = 0; i < 5; i++) setTimeout(() => this.sound.coin(i), 300 + i * 70);
    this.ui.refresh();
    this.save();
    await this.ui.showCollectionDone(r);
    this.noteWindow();
  }

  /** Album card tapped: the restored item turning in a window (no cleaning). */
  private async viewItem(id: string) {
    if (this.viewer) return;
    const def = itemById(id);
    const { group, box } = await this.factory.cleanModel(def);
    const viewer = new ItemViewer(this.stage.renderer, group, box, this.stage.scene.environment);
    this.viewer = viewer;
    const e = this.state.album[id];
    const done = this.ui.showViewer(id, e, viewer.canvas);
    let last = performance.now();
    let alive = true;
    const loop = (now: number) => {
      if (!alive) return;
      if (!document.hidden && !this.stage.contextLost) viewer.step(Math.min(0.05, (now - last) / 1000));
      last = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    await done;
    alive = false;
    this.viewer = null;
    viewer.dispose();
  }

  /**
   * «Отполировать» / «Продать сразу», then the rag: shine 0..100 % over the visible surface, the price grows with it.
   * Resolves true if the item was polished. The «Новое» card comes first, once.
   */
  /** The rag after «Отполировать» in the before/after window; true if it left some shine (polish_done). */
  private async polishStep(c: NonNullable<GameState['current']>, first: boolean): Promise<boolean> {
    const base = basePrice(this.state);
    this.phase = 'polish';
    this.cleaner.polishReset();
    this.polishShare = 0;
    this.polishEndT = -1;
    this.polishTeach = first;
    this.polishHand = first;
    this.polishIdle = 0;
    this.sound.setTool('rag');
    this.ui.setCursorTool('rag', this.state.skin);
    this.ui.setPolish(0, base);
    await this.ui.polishing();
    this.input.cancel();
    this.ui.showHint(false);
    this.sound.stopScrub();
    this.sound.setTool(this.state.tool);
    this.ui.setCursorTool(this.state.tool, this.state.skin);
    this.phase = 'finishing';
    const share = this.cleaner.polishShare();
    if (share < 0.01 || this.state.current !== c) return false;
    setPolish(this.state, share);
    this.logEvent('polish_done', { item: c.itemId, percent: Math.round(share * 100) });
    this.sound.chime(true);
    const center = this.stage.toScreen(this.stage.pivot.position);
    this.fx.sparkle(center.x, center.y, this.itemRadiusPx(), false);
    this.save();
    return true;
  }

  /** Per frame while polishing: shine and price, the sound of the rag, the hand on the intro item, the end at 100 %. */
  private polishFrame(dt: number, real: number) {
    // the stand turns slowly while the rag works, so rubbing in one place goes all around the item
    if (this.input.cleaning) this.stage.spin(dt * 0.9);
    const target = this.input.cleaning ? Math.min(1, this.moveDist / Math.max(dt, 1e-3) / 1400 + 0.1) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 12);
    this.sound.scrub(this.speed < 0.02 ? 0 : this.speed * 0.8);
    this.moveDist = 0;
    this.progressTimer += dt;
    if (this.painted && this.progressTimer > 0.12) {
      this.progressTimer = 0;
      this.painted = false;
      const prev = this.polishShare;
      this.polishShare = this.cleaner.polishShare();
      if (this.polishShare > prev + 0.002) this.polishIdle = 0;
      this.ui.setPolish(this.polishShare, polishedPrice(basePrice(this.state), this.polishShare));
      // full shine: a moment to enjoy it, then on to the sale
      if (this.polishShare >= 0.995 && this.polishEndT < 0) this.polishEndT = 0.8;
    }
    if (this.polishEndT >= 0 && !this.input.cleaning) {
      this.polishEndT -= dt;
      if (this.polishEndT < 0) {
        this.polishEndT = 1e9;
        this.ui.endPolish();
      }
    }
    // the intro item: the hand rubs on the item until the first touch; 8 s without shine → the hand again
    if (this.polishTeach) {
      if (!this.input.cleaning) this.polishIdle += Math.min(real, 0.5);
      if (this.polishIdle > 8 && !this.polishHand) {
        this.polishIdle = 0;
        this.polishHand = true;
      }
      if (this.polishHand && !this.input.cleaning) {
        // a point on the item, found once per showing (raycasts; the item stands still while nobody rubs)
        this.polishHandPt ??= this.debugItemPoint();
        if (this.polishHandPt) this.ui.showHint(true, this.polishHandPt.x, this.polishHandPt.y, 'rub');
      }
    }
  }

  private sell(silent: boolean, mul = 1) {
    const c = this.state.current;
    if (!c) return;
    const shine = currentShine(this.state);
    const price = sellCurrent(this.state, mul);
    this.logEvent('sell', { item: c.itemId, coins: price, rarity: c.rarity, golden: c.golden, mul });
    if (shine > 0) this.logEvent('earn_shine', { amount: shine, source: 'items', item: c.itemId });
    if (!silent) {
      const r = this.root.getBoundingClientRect();
      this.ui.coinPop(r.width / 2, r.height * 0.42, price, true);
      if (shine > 0) setTimeout(() => this.ui.shinePop(r.width / 2, r.height * 0.5, shine), 260);
      for (let i = 0; i < 5; i++) setTimeout(() => this.sound.coin(i), 650 + i * 70);
    }
    this.ui.refresh();
  }

  /** The finished item goes on a showcase place instead of being sold (a taken place: its item is sold). */
  private putDisplay(place: number) {
    const c = this.state.current;
    if (!c) return;
    const shine = currentShine(this.state);
    const price = currentPrice(this.state);
    const rep0 = this.state.repTierPaid;
    const res = putOnDisplay(this.state, place);
    if (!res.ok) {
      this.sell(false);
      return;
    }
    this.noteReputation(rep0);
    const r = this.root.getBoundingClientRect();
    if (res.sold) {
      this.logEvent('display_sell', { item: res.sold.item.itemId, coins: res.sold.coins, place, replaced: true });
      this.ui.coinPop(r.width / 2, r.height * 0.42, res.sold.coins, true);
    }
    this.logEvent('display_put', { item: c.itemId, place, rarity: c.rarity, golden: c.golden, price });
    if (shine > 0) {
      this.logEvent('earn_shine', { amount: shine, source: 'items', item: c.itemId });
      setTimeout(() => this.ui.shinePop(r.width / 2, r.height * 0.5, shine), 200);
    }
    this.ui.toast(t('toast.display_put', { item: tk(`item.${c.itemId}`) }));
    this.sound.chime(false);
    this.syncShopDisplay();
    this.ui.refresh();
    this.save();
  }

  // ---------- customer orders and reputation (6.3) ----------

  /** Reputation tiers reached since `paidBefore` (furniture, showcases, orders): earn_shine and a toast each. */
  private noteReputation(paidBefore: number) {
    for (let tier = paidBefore + 1; tier <= this.state.repTierPaid; tier++) {
      const shine = REP_TIER_SHINE[tier] ?? 0;
      if (shine > 0) this.logEvent('earn_shine', { amount: shine, source: 'reputation', tier });
      this.ui.toast(t('toast.rep_up', { n: tier + 1, shine }));
      this.sound.chime(true);
    }
  }

  /** Gives the finished item to an order (from the before/after window). */
  private giveOrder(slot: number) {
    const c = this.state.current;
    if (!c) return;
    const shine = currentShine(this.state);
    const res = giveToOrder(this.state, slot);
    if (!res.ok) {
      this.sell(false);
      return;
    }
    const o = res.order;
    this.logEvent('order_take', { order: o.id, customer: o.customer, item: c.itemId, got: o.got.length, need: o.need });
    const r = this.root.getBoundingClientRect();
    if (shine > 0) {
      this.logEvent('earn_shine', { amount: shine, source: 'items', item: c.itemId });
      setTimeout(() => this.ui.shinePop(r.width / 2, r.height * 0.5, shine), 200);
    }
    this.ui.toast(t('toast.order_take', { item: tk(`item.${c.itemId}`), got: o.got.length, need: o.need }));
    this.sound.chime(false);
    this.ui.refresh();
    this.save();
  }

  /** The orders sheet (from the hall): hand filled orders over; it reopens after each one. */
  /** The orders tour starts once there is an order to show. */
  private async ordersTour() {
    if (this.state.orders.slots.some(Boolean)) await this.runTour('orders');
  }

  private async openOrders() {
    if (this.ui.modalOpen) return;
    for (const o of this.state.orders.slots) if (o) o.seen = true;
    this.ui.renderStore(true);
    this.preloadPortraits();
    void this.ordersTour();
    for (;;) {
      const slot = await this.ui.showOrders();
      if (slot === null) break;
      const rep0 = this.state.repTierPaid;
      giftOrder(this.state, slot); // the first one: the cat has the item (7.3)
      const res = completeOrder(this.state, slot);
      if (!res.ok) break;
      const o = res.order;
      this.logEvent('order_done', { order: o.id, customer: o.customer, kind: o.kind, coins: o.coins, shine: o.shine, rep: o.rep });
      this.logEvent('earn_shine', { amount: o.shine, source: 'orders', order: o.id });
      const r = this.root.getBoundingClientRect();
      // coins, shine and reputation fly to their counters over the sheet, which comes back at once (Р.7)
      this.ui.coinPop(r.width / 2, r.height * 0.45, o.coins, true);
      setTimeout(() => this.ui.shinePop(r.width / 2, r.height * 0.5, o.shine), 250);
      setTimeout(() => this.ui.repPop(r.width / 2, r.height * 0.55, o.rep), 500);
      for (let i = 0; i < 4; i++) setTimeout(() => this.sound.coin(i), 300 + i * 70);
      this.ui.toast(t('toast.order_done', { who: tk(`customer.${o.customer}`) }));
      this.noteReputation(rep0);
      this.ui.refresh();
      this.ui.renderStore(true);
      this.save();
    }
    this.ui.renderStore(true);
  }

  /** Studio sprites of clean item models by item id: customers' portraits (6.3), the item of the day, the weekly set (7.2). */
  private portraits = new Map<string, string>();
  private portraitsLoading = new Set<string>();

  /** A customer's portrait: the studio sprite of their item (the game model, like the design scene); null until ready. */
  private portrait(id: string): string | null {
    return this.portraits.get(CUSTOMERS.find((x) => x.id === id)?.portrait ?? '') ?? null;
  }

  /** Renders the portraits of the customers on the board (once each); the orders sheet refreshes when they are ready. */
  private preloadPortraits() {
    for (const o of this.state.orders.slots) {
      const c = o && CUSTOMERS.find((x) => x.id === o.customer);
      if (c) this.loadPortrait(c.portrait);
    }
  }

  private loadPortrait(itemId: string) {
    const def = itemById(itemId);
    if (!def || this.portraits.has(itemId) || this.portraitsLoading.has(itemId)) return;
    this.portraitsLoading.add(itemId);
    void this.factory
      .cleanModel(def)
      .then(({ group }) => {
        this.portraits.set(itemId, studioShot(this.stage.renderer, this.stage.scene.environment, group, 160));
        this.ui.refreshOrders();
        this.ui.itemPicReady(itemId);
      })
      .catch((e) => console.warn('portrait failed', e))
      .finally(() => this.portraitsLoading.delete(itemId));
  }

  /** The album snapshot of an item, or its studio sprite (rendered on the first call: null until ready). */
  private itemPic(itemId: string): string | null {
    const pic = this.thumbs.get(itemId) ?? this.portraits.get(itemId);
    if (!pic) this.loadPortrait(itemId);
    return pic ?? null;
  }

  /** The showcase manager (from the shop): sell items; it reopens after each sale. */
  private async openShowcases() {
    if (this.ui.modalOpen) return;
    for (;;) {
      const place = await this.ui.showShowcases();
      if (place === null) return;
      const d = this.state.display[place];
      const coins = sellDisplay(this.state, place);
      if (!d || !coins) return;
      this.logEvent('display_sell', { item: d.itemId, coins, place });
      const r = this.root.getBoundingClientRect();
      this.ui.coinPop(r.width / 2, r.height * 0.45, coins, true);
      for (let i = 0; i < 4; i++) setTimeout(() => this.sound.coin(i), 300 + i * 70);
      this.syncShopDisplay();
      this.ui.refresh();
      this.ui.renderStore(true);
      this.save();
    }
  }

  /** Items on showcases as sprites in the sales hall (their album pictures). */
  private syncShopDisplay() {
    this.shop?.setDisplay(this.state.display, (id) => this.thumbs.get(id));
  }

  // ---------- economy actions ----------

  private uiActions(): UiActions {
    return {
      adOffered: (place) => this.adOffered(place),
      boostsLeft: () => boostsLeft(this.state.ads, dayOf(gameNow()), remoteValues().ads),
      adBoost: () => void this.adBoost(),
      market: () =>
        this.shopStore.supported ? { state: this.marketState, prices: Object.fromEntries(this.products.map((p) => [p.key, p.price])), owned: this.data.profile.purchases } : null,
      marketOpen: () => {
        if (this.marketState === 'empty') void this.loadPrices();
      },
      marketBuy: (key) => void this.buyProduct(key),
      marketRestore: () => void this.restorePurchases(),
      selectTool: (id: string) => {
        this.state.tool = id;
        this.syncCaches();
        this.sound.setTool(id);
        this.sound.click();
        this.ui.setCursorTool(id, this.state.skin);
        this.ui.refresh();
        this.save();
      },
      buyTool: (id: string) => {
        const r = buyTool(this.state, id);
        if (!r.ok) return;
        this.logEvent('buy_tool', { tool: id, cost: r.cost });
        this.syncCaches();
        this.sound.chime();
        if (id !== PUTTY.id) {
          this.sound.setTool(id);
          this.ui.setCursorTool(id, this.state.skin);
        }
        this.ui.toast(t('toast.new_tool', { tool: tk(`tool.${id}`) }));
        this.ui.refresh();
        this.save();
        // the putty brush on an item with cracks: its card and the hand right away
        if (id === PUTTY.id && this.phase === 'clean' && this.curDef) void this.introduceNew(this.curDef);
      },
      buySkin: (id: string) => {
        const r = buySkin(this.state, id);
        if (!r.ok) return;
        this.logEvent('buy_skin', { skin: id, cost: r.cost });
        this.syncCaches();
        this.sound.coin(3);
        this.ui.setCursorTool(this.state.tool, id);
        this.ui.refresh();
        this.save();
      },
      selectSkin: (id: string) => this.selectSkin(id),
      openDaily: () => void this.openDaily(),
      openToday: () => void this.openToday(),
      exclusivePicture: (kind: DecorKind, variant: string) => this.exclusivePicture(kind, variant),
      upgradeTool: (id: string) => {
        const r = upgradeTool(this.state, id);
        if (!r.ok) return;
        this.logEvent('upgrade_tool', { tool: id, level: r.level!, cost: r.cost });
        this.syncCaches();
        this.sound.coin(3);
        this.ui.toast(t('toast.tool_level', { tool: tk(`tool.${id}`), level: r.level! }));
        this.ui.refresh();
        this.save();
      },
      buyHelper: (id: string) => {
        const r = buyHelper(this.state, id);
        if (!r.ok) return;
        this.logEvent('buy_helper', { helper: id, level: this.state.helpers[id], cost: r.cost });
        this.sound.coin(4);
        if (this.state.helpers[id] === 1) this.ui.toast(t('toast.helper_works', { helper: tk(`helper.${id}`) }));
        this.ui.refresh();
        this.save();
      },
      tipDone: (kind) => {
        this.markTip(kind === 'goal' ? TIP_GOAL : TIP_HELPERS);
        this.tipShown = null;
        this.ui.tipHand(null);
      },
      toggleSound: () => {
        this.sound.unlock();
        this.data.profile.muted = !this.data.profile.muted;
        this.sound.setMuted(this.data.profile.muted);
        this.ui.refresh();
        this.save();
      },
      profile: () => this.data.profile,
      setName: (raw) => {
        const name = sanitizeName(raw);
        if (!nameAllowed(name)) return;
        this.data.profile.name = name;
        this.save();
        this.account.mark();
      },
      setAvatar: (id) => {
        this.data.profile.avatar = id;
        this.sound.click();
        this.save();
        this.account.mark();
      },
      setLang: (lang) => {
        this.data.profile.lang = lang;
        this.save();
        this.reopen('profile', true);
      },
      setVolume: (kind, v, done) => {
        const p = this.data.profile;
        // sound off in the settings: moving a slider turns it on, the other one returns to its own volume
        if (p.muted && v > 0) p.muted = false;
        if (!p.muted) p[kind] = v;
        this.sound.unlock();
        this.sound.setMuted(p.muted);
        this.sound.setVolume(p.sound);
        this.sound.setMusicVolume(p.music);
        if (!done) return;
        if (kind === 'sound') this.sound.coin(0);
        this.save();
      },
      support: () => (location.href = this.debugSupportUrl()),
      account: () => (this.account.available ? { email: this.account.user?.email ?? null, status: this.account.status, providers: Object.keys(appSignIn) as AppProvider[] } : null),
      sendCode: (email) => this.account.sendCode(email),
      verifyCode: (email, code) => this.account.verify(email, code),
      signInWith: (provider) => this.account.signInWith(provider),
      signOut: () => void this.signOut(),
      deleteAccount: () => void this.deleteAccount(),
      adPrivacy: () => this.ads.privacyOptions === true,
      openAdPrivacy: () => void this.ads.openPrivacy?.(),
      debugAction: (id) => this.debugAction(id),
      statsData: () => this.statsData(),
      isMuted: () => this.data.profile.muted,
      analyticsOn: () => (this.telemetry.available ? this.telemetry.on : null),
      setAnalytics: (on) => this.setAnalytics(on ? 'yes' : 'no'),
      appSettings: () => this.appSettings(),
      setAppSetting: (kind, on) => this.setAppSetting(kind, on),
      statsText: () => this.statsText(),
      resetProgress: () => {
        this.resetting = true;
        this.account.mark(); // the account starts over too: the new game goes up, not the old one down
        this.saves.reset(this.data.profile);
        void this.thumbs.clear().finally(() => location.reload());
      },
      silhouette: (id: string) => this.silhouette(id),
      thumb: (id: string) => this.thumbs.get(id),
      itemPic: (id: string) => this.itemPic(id),
      thumbsVersion: () => this.thumbs.version,
      viewItem: (id: string) => void this.viewItem(id),
      shopHall: (i: number) => {
        if (!this.shop) return;
        this.ui.storeHall = this.shop.goTo(i);
        this.ui.renderStore(true);
      },
      openFurniture: (id: string) => void this.openFurniture(id),
      openShowcases: () => void this.openShowcases(),
      openOrders: () => void this.openOrders(),
      decorMode: (on: boolean) => this.decorMode(on),
      decorPreview: (hall: HallId, slot: number, variant: string | null) => this.shop?.setDecor(this.state.decor.placed, variant ? { hall, slot, variant } : null),
      decorPlace: (hall: HallId, slot: number, variant: string) => this.decorPlace(hall, slot, variant),
      decorPicture: (slot: number, variant: string) => this.decorPicture(slot, variant),
      portrait: (id: string) => this.portrait(id),
      tabChanged: (tab: TabId) => {
        this.tab = tab;
        if (tab === 'store') this.openShop();
        this.sound.setMood(tab === 'store' ? 'shop' : 'workshop');
        this.away = tab !== 'workshop';
        if (!this.away) this.updateHudZones();
        if (this.away) {
          this.input.cancel();
          this.sound.stopScrub();
          this.fx.beam = null;
          this.ui.showHint(false);
          // the goal / helper hand points at workshop parts: it must not stay over the shop (tipFrame brings it back)
          if (this.tipShown) {
            this.tipShown = null;
            this.ui.tipHand(null);
          }
        }
        if (tab === 'collection' || tab === 'profile') void this.runTour(tab);
        // the store / collection / profile screens are HTML over the paused canvas: no fps window spans the pause
        this.qWin.hidden = true;
      },
      sheetChanged: (open: boolean, kind?: string) => {
        this.sheetOpen = open;
        if (open) this.input.cancel();
        // the first tool is affordable: the cat shows the shop and gives it (7.3)
        const s = this.state;
        const gift = s.freeTool && toolPrice(s, TOOLS[1]) === 0;
        const taken = !s.freeTool && s.tool === TOOLS[1].id && this.data.profile.tipsSeen.includes(tourTip('tools', 2));
        if (kind === 'shop' && (gift || taken)) void this.runTour('tools');
      },
    };
  }

  /** The support letter's address (e2e reads it: a headless browser has no mail app). */
  debugSupportUrl = () => supportUrl({ version: APP_VERSION, build: APP_BUILD, playerId: this.data.playerId });

  /** Loads the game anew (another language, moved clock, a save from the cloud) and opens the same tab. */
  private reopen(tab: TabId, newLang = false) {
    try {
      sessionStorage.setItem(REOPEN_KEY, tab);
    } catch {
      /* no storage: the game opens in the workshop */
    }
    const url = new URL(location.href);
    if (newLang) url.searchParams.delete('lang'); // it must not override the choice
    if (url.href === location.href) location.reload();
    else location.replace(url.href);
  }

  /** Debug menu (8.1). Time travel saves at the present moment, moves the clock and reloads: the game sees a real absence. */
  private debugAction(id: DebugAction) {
    if (id === 'coins') this.state.economy.coins += 10_000;
    else if (id === 'shine') this.state.economy.shine += 500;
    else if (id === 'reset') this.uiActions().resetProgress();
    else if (id === 'perf') return this.setOverlay(!this.overlay);
    else if (id === 'bench') return void this.benchmark().then((r) => this.ui.benchResult(r)).then(() => this.reopen('profile'));
    else {
      this.save();
      this.resetting = true; // the unload must not stamp the save with the moved clock
      moveTime(id === 'now' ? null : id === 'hour' ? 3_600_000 : 86_400_000);
      this.reopen('workshop');
      return;
    }
    this.save();
    this.ui.refresh();
  }

  // ---------- performance overlay and benchmark (9.3) ----------

  private overlay = false;
  private overlayT = 0;
  private frameLog = new FrameLog();
  /** The player's data as they were before the benchmark: it plays with the state, and nothing of that is saved. */
  private benching: SaveData | null = null;

  private setOverlay(on: boolean) {
    this.overlay = on;
    try {
      if (on) localStorage.setItem(OVERLAY_KEY, '1');
      else localStorage.removeItem(OVERLAY_KEY);
    } catch {
      /* no storage: until the reload */
    }
    this.frameLog.take();
    if (!on) this.ui.perfText(null);
  }

  private sceneInfo(): SceneInfo {
    const { info } = this.stage.renderer;
    const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    return { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, pixelRatio: this.stage.renderer.getPixelRatio(), heapMb: heap ? heap.usedJSHeapSize / 1e6 : null, prepMs: prepTotal() };
  }

  /** The end of every frame. */
  private perfFrame(frameMs: number, start: number) {
    if (!this.overlay && !this.benching) return;
    if (frameMs) this.frameLog.push(frameMs, performance.now() - start);
    if (this.benching) return;
    this.overlayT += frameMs;
    if (this.overlayT < 500) return;
    this.overlayT = 0;
    this.ui.perfText(overlayText(this.frameLog.take(), this.sceneInfo()));
  }

  /** The finger of the benchmark: strokes over the item while it turns. */
  private benchStroke(now: number) {
    const { x, y, r } = this.itemPx;
    const at = (t: number) => [x + Math.sin(t / 170) * r * 0.55, y + Math.sin(t / 1100) * r * 0.6] as const;
    this.cleanMove(...at(now - 16), ...at(now));
    this.stage.rotate(1.5, 0);
    if (this.cleaner.progress > 0.8) this.cleaner.restart();
  }

  /** Five heavy items and the shop: preparation, frames at the screen's pixel ratio and at 1. Then the game reloads. */
  async benchmark(seconds = 3): Promise<string> {
    this.save();
    this.benching = structuredClone(this.data);
    this.resetting = true; // nothing is saved from here on
    this.touring = true; // no windows of their own accord
    const s = this.state, max = this.stage.maxPixelRatio, rows: BenchRow[] = [];
    this.data.profile.tipsSeen.push(TIP_HAND, TIP_SHOP, TIP_SHOP_START);
    s.tool = 'laser';
    s.helpers.bench = 8;
    this.syncCaches();
    const wait = (t: number) => new Promise((r) => setTimeout(r, t));
    const measure = async (pr: number) => {
      this.stage.setPixelRatio(pr);
      await wait(400);
      this.frameLog.take();
      await wait(seconds * 1000);
      return this.frameLog.take();
    };
    const scene = async (name: string, prepMs: number | null, aheadMs: number | null) => {
      const full = await measure(max), { calls, triangles } = this.sceneInfo(), low = await measure(1);
      rows.push({ name, prepMs, aheadMs, full, low, calls, triangles });
      this.stage.setPixelRatio(max);
    };
    this.ui.setTab('workshop');
    for (const id of BENCH_ITEMS) {
      const def = itemById(id);
      await this.factory.forget(def);
      s.current = { itemId: id, rarity: 'common', golden: false, n: 7, done: false };
      await this.loadCurrent();
      const fresh = prepTotal();
      await wait(300);
      await this.loadCurrent(); // its model, mask and shaders are ready, as after `prepareAhead`
      await scene(id, fresh, prepTotal());
    }
    for (const f of FURNITURE) s.furniture[f.id] = 2;
    s.restored = Math.max(s.restored, 60);
    this.ui.setTab('store');
    await wait(1500);
    await scene('shop', null, null);
    const g = graphicsInfo(this.stage.renderer.getContext());
    return benchTable([`${await deviceModel()} — ${g.gpu}`, `${screen.width}×${screen.height}, version ${APP_VERSION} (${APP_BUILD})`], rows, max);
  }

  private selectSkin(id: string) {
    this.state.skin = id;
    this.syncCaches();
    this.sound.click();
    this.ui.setCursorTool(this.state.tool, id);
    this.ui.refresh();
    this.save();
  }

  private statsData() {
    const s = this.state;
    const counts: [string, number][] = (['item_start', 'item_done', 'sell', 'polish_done', 'collection_done', 'buy_tool', 'upgrade_tool', 'buy_skin', 'buy_helper', 'offline_collect', 'earn_shine', 'spend_shine', 'furniture_up', 'display_put', 'display_sell', 'order_take', 'order_done', 'decor_place', 'daily_claim', 'day_item', 'weekly_done', 'ad_reward', 'ad_interstitial', 'ad_failed', 'purchase', 'purchase_fail', 'session_start', 'session_end'] as EventType[]).map((e) => [e, this.log.count(e)]);
    const golden = Object.values(s.album).reduce((a, e) => a + e.golden, 0);
    const rows: [string, string][] = [
      [t('stats.player'), this.data.playerId.slice(0, 8)],
      [t('stats.save_version'), String(this.data.version)],
      [t('stats.sessions'), fmtNum(s.stats.sessions)],
      [t('stats.play_time'), fmtDuration(s.stats.playSeconds)],
      [t('stats.restored'), fmtNum(s.restored)],
      [t('stats.avg_clean'), s.stats.timedItems ? fmtDuration(s.stats.activeItemSeconds / s.stats.timedItems) : '—'],
      [t('stats.golden'), fmtNum(golden)],
      [t('stats.polished'), fmtNum(s.stats.polished)],
      [t('stats.orders_done'), fmtNum(s.stats.ordersDone)],
      [t('stats.daily_claims'), fmtNum(s.daily.claims)],
      [t('stats.day_items'), fmtNum(s.stats.dayItems)],
      [t('stats.weekly_done'), fmtNum(s.stats.weeklyDone)],
      [t('stats.decor_bought'), fmtNum(s.stats.decorBought)],
      [t('stats.reputation'), `${fmtNum(s.reputation)} · ${reputationTier(s) + 1}`],
      [t('stats.coins_earned'), fmtNum(Math.floor(s.stats.coinsEarned))],
      [t('stats.coins_items'), fmtNum(Math.floor(s.stats.coinsFromItems))],
      [t('stats.coins_helpers'), fmtNum(Math.floor(s.stats.coinsFromHelpers))],
      [t('stats.coins_offline'), fmtNum(Math.floor(s.stats.coinsOffline))],
      [t('stats.coins_collections'), fmtNum(s.stats.coinsFromCollections)],
      [t('stats.coins_display'), fmtNum(s.stats.coinsFromDisplay)],
      [t('stats.coins_orders'), fmtNum(s.stats.coinsFromOrders)],
      [t('stats.coins_daily'), fmtNum(s.stats.coinsFromDaily)],
      [t('stats.shine_earned'), fmtNum(s.stats.shineEarned)],
      [t('stats.shine_items'), fmtNum(s.stats.shineFromItems)],
      [t('stats.shine_collections'), fmtNum(s.stats.shineFromCollections)],
      [t('stats.shine_display'), fmtNum(s.stats.shineFromDisplay)],
      [t('stats.shine_orders'), fmtNum(s.stats.shineFromOrders)],
      [t('stats.shine_reputation'), fmtNum(s.stats.shineFromReputation)],
      [t('stats.shine_daily'), fmtNum(s.stats.shineFromDaily)],
      [t('stats.shine_weekly'), fmtNum(s.stats.shineFromWeekly)],
      [t('stats.shine_spent'), fmtNum(s.stats.shineSpent)],
      [t('stats.helper_income'), t('stats.per_sec', { rate: fmtDec(helperIncome(s)) })],
      [t('stats.tools'), s.toolsOwned.map((id) => tk(`tool.${id}`)).join(', ')],
      ['FPS', `${Math.round(this.fps)} (pixel ratio ${this.stage.renderer.getPixelRatio()})`],
    ];
    return { rows, counts, events: this.log.events };
  }

  private statsText(): string {
    const d = this.statsData();
    return JSON.stringify(
      {
        game: 'shine-shop',
        playerId: this.data.playerId,
        saveVersion: this.data.version,
        exportedAt: new Date().toISOString(),
        summary: Object.fromEntries(d.rows),
        counts: Object.fromEntries(d.counts),
        state: { coins: Math.floor(this.state.economy.coins), restored: this.state.restored, helpers: this.state.helpers, tools: this.state.toolsOwned, skins: this.state.skinsOwned },
        events: d.events,
      },
      null,
      2,
    );
  }

  /** Shows the «Пока тебя не было» window for the pending reward; coins are credited only on «Забрать». */
  private async offerOffline() {
    const p = this.state.pendingOffline;
    if (!p || this.ui.modalOpen || this.offering) return;
    this.offering = true;
    this.sound.music.hold(true); // the sum is counted in quiet
    let mul = 1;
    let note: string | undefined;
    // «×2 за ролик»: the reward waits in the save while the video plays; it did not work out — the window is back with a note
    while ((await this.ui.showOffline(this.state.pendingOffline ?? p, note)) === 'double') {
      const r = await this.watchVideo('offline');
      if (r === 'rewarded') {
        mul = OFFLINE_AD_MUL;
        break;
      }
      note = t(r === 'failed' ? 'ad.failed' : 'ad.closed');
    }
    this.sound.music.hold(false);
    this.offering = false;
    const now = this.state.pendingOffline ?? p;
    const shine0 = this.state.economy.shine;
    const coins = collectPendingOffline(this.state, mul);
    const shine = this.state.economy.shine - shine0;
    if (shine > 0) this.logEvent('earn_shine', { amount: shine, source: 'display' });
    if (coins <= 0 && shine <= 0) return;
    this.logEvent('offline_collect', { coins, seconds: Math.round(now.seconds), items: now.items ?? 0, mul, shine });
    const r = this.root.getBoundingClientRect();
    this.ui.coinPop(r.width / 2, r.height * 0.45, coins, true);
    for (let i = 0; i < 6; i++) setTimeout(() => this.sound.coin(i), 600 + i * 70);
    this.ui.refresh();
    this.save();
  }
  private offering = false;

  private onContextChange(lost: boolean) {
    this.ui.setGlLost(lost);
    clearTimeout(this.glTimer);
    if (lost) {
      this.input.cancel();
      this.sound.stopScrub();
      // the browser usually restores within a moment; if not, explain instead of a frozen picture
      this.glTimer = window.setTimeout(() => {
        if (!this.stage.contextLost) return;
        reportGl('context_not_restored', {}, { hidden: String(document.hidden) });
        showWebglScreen(this.root);
      }, 5000);
    } else this.cleaner.reupload();
  }
  private glTimer = 0;

  // ---------- lifecycle ----------

  private logEvent(type: EventType, data?: GameEvent['data']) {
    this.log.log(type, data);
    if (BUY_EVENTS.has(type)) this.lastBuyAt = gameNow();
    if (type !== 'item_start') this.account.mark();
  }

  /** The first-item hand hint was already shown to this player (profile.tipsSeen). */
  private handTipSeen(): boolean {
    return this.data.profile.tipsSeen.includes(TIP_HAND);
  }

  private save() {
    if (this.resetting) return;
    this.sessions.touch(gameNow());
    this.data.state = this.state;
    this.data.events = this.log.events;
    this.saves.save(this.data);
  }

  private logSessions(ev: SessionEvent[], first = false) {
    for (const e of ev) {
      if (e.type === 'session_start') {
        this.state.stats.sessions++;
        this.log.log('session_start', { first }, e.at);
      } else this.log.log('session_end', { seconds: e.seconds, coins: Math.floor(this.state.economy.coins) }, e.at);
    }
  }

  /** Applies a slice of real time: helper work, play time, active item time, or the offline window. */
  private credit(c: Readonly<Credit>) {
    if (c.helperSeconds > 0) {
      this.payHelpers(tickHelpers(this.state, c.helperSeconds));
      // showcases (6.2) earn on the same clock as the helpers
      const d = tickDisplay(this.state, c.helperSeconds);
      if (d.shine > 0) this.logEvent('earn_shine', { amount: d.shine, source: 'display' });
      if (d.coins > 0 || d.shine > 0) this.ui.refreshLight();
      // orders (6.3): a new customer after the wait
      if (tickOrders(this.state, c.helperSeconds).length) this.ui.renderStore();
    }
    if (c.playSeconds > 0) {
      this.cloudPlayed += c.playSeconds;
      this.state.stats.playSeconds += c.playSeconds;
      const cur = this.state.current;
      if (cur && isCleaningActive(this.phase, this.sheetOpen || this.away, this.ui.modalOpen || this.adOn, document.hidden)) {
        cur.activeSeconds = (cur.activeSeconds ?? 0) + c.playSeconds;
      }
    }
    if (c.offlineSeconds > 0) tickOrders(this.state, c.offlineSeconds);
    if (c.offlineSeconds > 0 && addPendingOffline(this.state, c.offlineSeconds)) {
      this.save();
      void this.offerOffline();
    }
  }

  /** Coin pops for helper payouts; many at once (after a pause) become one pop. */
  private payHelpers(pays: readonly { id: string; coins: number }[]) {
    if (!pays.length) return;
    if (this.away) {
      // the widget is hidden behind another tab: just the coin counter in the header
      this.ui.refreshLight();
      return;
    }
    const w = this.root.querySelector('#helper-widget')!.getBoundingClientRect();
    const r = this.root.getBoundingClientRect();
    const x = w.left - r.left + w.width / 2, y = w.top - r.top + 30;
    if (pays.length > 3) {
      this.ui.coinPop(x, y, pays.reduce((a, p) => a + p.coins, 0));
      this.sound.coin(this.coinStreak++, 0.35);
    } else {
      for (const p of pays) {
        this.ui.coinPop(x, y, p.coins);
        this.sound.coin(this.coinStreak++, 0.35);
      }
    }
    this.ui.refreshLight(); // coins, income, goals, marks — not a full HUD rebuild
  }

  private cloudHide() {
    if (this.cloudPlayed > CLOUD_PLAY_S) this.account.mark();
    this.cloudPlayed = 0;
    this.account.hide();
  }

  private onHide() {
    if (this.resetting || this.clock.hidden) return;
    this.credit(this.clock.hide(performance.now()));
    this.logSessions(this.sessions.hide(gameNow()));
    this.input.cancel();
    this.sound.hide();
    this.save();
    this.cloudHide();
    this.setReminder();
  }

  private onShow() {
    if (this.resetting) return;
    if (this.data.profile.reminder) void this.reminder.clear();
    resetQuality(this.quality);
    this.qWin.hidden = true; // the window spanning the hidden period does not count
    this.sound.show();
    this.credit(this.clock.show(performance.now()));
    this.logSessions(this.sessions.show(gameNow()));
    this.save();
  }

  /** «The helpers have earned the maximum» for a player who is leaving. */
  private setReminder() {
    const at = this.data.profile.reminder ? reminderAt(this.state, Date.now()) : null;
    if (at !== null) void this.reminder.set(at);
  }

  private haptic(kind: Haptic) {
    if (this.data.profile.vibration) appShell.haptic?.(kind);
  }

  /** «Back» of Android: the window → the sheet → the workshop → out of the app. */
  private back() {
    if (this.adOn || this.paying || this.benching) return;
    if (!this.ui.back()) appShell.minimize?.();
  }

  private onPageHide() {
    if (this.resetting) return;
    if (!this.clock.hidden) this.credit(this.clock.hide(performance.now()));
    this.logSessions(this.sessions.pagehide(gameNow()));
    this.input.cancel();
    this.sound.hide();
    this.save();
    this.cloudHide();
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    // real time for money and play time; capped dt only for animations
    const c = this.clock.frame(now);
    const dt = c.animDt;
    this.credit(c);
    this.dailyFrame(dt);
    this.ui.cat.frame(now, !this.away && this.phase === 'clean' && this.input.cleaning);

    const start = performance.now();
    // fps over 2 s windows → adaptive pixel ratio (src/core/quality.ts)
    const frameMs = this.fpsLast ? now - this.fpsLast : 0;
    this.fpsLast = now;
    this.frames++;
    this.fpsT += frameMs / 1000;
    if (frameMs > this.qWin.maxFrameMs) this.qWin.maxFrameMs = frameMs;
    if (this.phase === 'loading') this.qWin.loading = true;
    if (document.hidden || this.benching) this.qWin.hidden = true;
    if (this.fpsT >= 2) {
      this.fps = this.frames / this.fpsT;
      const pr = this.stage.renderer.getPixelRatio();
      const next = adaptPixelRatio(
        this.quality,
        { fps: this.fps, seconds: this.fpsT, visible: !this.qWin.hidden, loading: this.qWin.loading, maxFrameMs: this.qWin.maxFrameMs },
        pr,
        this.stage.maxPixelRatio,
      );
      this.stage.setPixelRatio(next);
      this.frames = 0;
      this.fpsT = 0;
      this.qWin.maxFrameMs = 0;
      this.qWin.loading = false;
      this.qWin.hidden = false;
    }

    if (this.away) {
      // another tab: the WebGL context and the item stay as they are, the workshop is not drawn; helpers keep earning
      // (credit above) and the coin counter in the header stays live. The shop tab draws its diorama instead.
      this.qWin.hidden = true;
      this.ui.refreshCoins();
      if (this.tab === 'store' && this.shop) this.shopFrame(dt);
      this.tickSave(dt);
      this.perfFrame(frameMs, start);
      return;
    }

    this.ui.drawHelper(dt);
    this.tipFrame(dt);
    if (this.benching && this.phase === 'clean') this.benchStroke(now);

    // cleaning: scrub-in-place while holding, sound by finger speed, progress
    if (this.phase === 'clean') {
      if (this.input.cleaning && this.lastHit) {
        const p = this.input.pos;
        if (this.moveDist < 1) this.applyDab(this.lastHit, dt * 2.5);
        const tool = this.state.tool;
        if (tool === 'laser' || tool === 'washer') {
          this.beam.x = p.x;
          this.beam.y = p.y;
          this.beam.tool = tool;
          this.fx.beam = this.beam;
        } else this.fx.beam = null;
        if ((tool === 'laser' || tool === 'washer') && Math.random() < 0.5) this.fx.stroke(tool, p.x, p.y, '#ffb3a0');
      }
      const target = this.input.cleaning ? Math.min(1, this.moveDist / Math.max(dt, 1e-3) / 1400 + 0.12) : 0;
      this.speed += (target - this.speed) * Math.min(1, dt * 12);
      this.sound.scrub(this.speed < 0.02 ? 0 : this.speed);
      this.moveDist = 0;
      this.progressTimer += dt;
      if (this.painted && this.progressTimer > 0.12) {
        this.progressTimer = 0;
        this.painted = false;
        const p = this.cleaner.computeProgress();
        if (p > this.streakP + 0.0004) this.streakGain = STREAK_GAP;
        this.streakP = p;
        this.ui.setProgress(p);
        if (p >= AUTO_FINISH) void this.finish();
      }
      // stuck on the last few % → gently turn the dirtiest side to the player
      this.idleT = this.input.cleaning ? 0 : this.idleT + dt;
      if (this.idleT > 2.2 && this.cleaner.progress > 0.8) {
        this.idleT = -4;
        const d = this.cleaner.dirtiestDirection();
        if (d) this.stage.faceDirection(d);
      }
      this.streakFrame(dt);
      this.rustleT -= dt;
      this.puttyT -= dt;
      this.peelT -= dt;
      this.teachFrame(dt, c.playSeconds);
      if (!this.handTipSeen() && !this.teach && this.cleaner.progress < 0.03 && !this.input.cleaning) {
        this.ui.showHint(true, this.itemPx.x, this.itemPx.y);
      } else if (!this.handTipSeen() && this.cleaner.progress >= 0.03) this.ui.showHint(false);
    }

    if (this.phase === 'polish') this.polishFrame(dt, c.playSeconds);

    if (this.phase === 'finishing' && this.item) {
      this.finishT += dt;
      if (this.finishT < 0.7) this.cleaner.fillAll(Math.min(1, dt * 1.8));
      this.item.uniforms.uShine.value = this.finishT < 0.35 ? this.finishT / 0.35 : Math.max(0.25, 1 - (this.finishT - 0.35));
      if (this.finishT < 0.75) this.ui.setProgress(Math.min(1, this.cleaner.progress + this.finishT));
      else this.ui.setProgress(1);
    } else if (this.item && this.item.uniforms.uShine.value) this.item.uniforms.uShine.value = 0;

    // cursor follows the finger / mouse
    const showCursor = (this.phase === 'clean' || this.phase === 'polish') && !this.sheetOpen && (this.input.cleaning || this.finePointer);
    this.ui.setCursor(this.input.pos.x, this.input.pos.y, showCursor, this.input.cleaning);

    this.ui.refreshCoins();
    this.cleaner.flush();
    this.stage.bob += dt * 1.2;
    this.stage.update(dt);
    this.stage.itemScreen(this.itemPx); // once per frame; used by strokes and the hint
    this.stage.render();
    this.fx.update(dt);

    this.tickSave(dt);
    this.perfFrame(frameMs, start);
  };

  private tickSave(dt: number) {
    this.saveTimer += dt;
    if (this.saveTimer > 5) {
      this.saveTimer = 0;
      this.save();
    }
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tmpView = new THREE.Vector3();
const CRACK_I = LAYERS.findIndex((l) => l.id === 'crack');
/** How close to a crack a stroke must start to become a putty stroke, item units (a fingertip's tolerance). */
const PUTTY_REACH = 0.12;
/** The polishing rag: radius (item units) and shine per dab at full speed. */
const RAG_RADIUS = 0.3;
const RAG_RATE = 0.22;
const ORIGIN = { x: 0, y: 0, z: 0 };
const peelTip = { x: 0, y: 0, z: 0 };
const START_VIEW = startViewDir();
