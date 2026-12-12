// Game orchestrator: wires core state, 3D stage, cleaning, input, audio, UI, saves and the event log.
import * as THREE from 'three';
import {
  AUTO_FINISH, EventLog, ITEMS, LAYERS, PlayClock, SKINS, SaveService, SessionTracker, buyHelper, buySkin, buyTool,
  addPendingOffline, collectPendingOffline, completeItem, currentPrice, isCleaningActive, itemById, itemLayers, layerRate, sellCurrent,
  startNextItem, tickHelpers, toolById, totalHelperRate, adaptPixelRatio, newQualityState, resetQuality, type Credit,
  type EventType, type GameEvent, type GameState, type ItemDef, type SaveData, type SessionEvent, type ToolDef, TIP_HAND,
  introKey, introTip, needsIntro, type LayerId,
} from '../core';
import { Sound } from '../audio/sound';
import { Ui, type TabId, type UiActions } from '../ui/ui';
import { fmtDec, fmtDuration, fmtNum, hasKey, t, tk } from '../i18n';
import { showWebglScreen } from '../ui/fatal';
import { BRUSH_SCALE, DAB } from './brush';
import { Cleaner } from './cleaner';
import { Fx } from './fx';
import { Input } from './input';
import { makeDirt, type PreparedItem } from './itemPrep';
import { IntroPreview } from './introCard';
import { ItemFactory } from './items';
import { Stage } from './stage';

type Phase = 'loading' | 'clean' | 'finishing' | 'sold';


export function safeStorage(): Storage | null {
  try {
    const k = '__shine_probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    return null;
  }
}

export class Game {
  private saves = new SaveService(safeStorage());
  private data!: SaveData;
  state!: GameState;
  private log!: EventLog;
  private stage!: Stage;
  private cleaner = new Cleaner();
  private fx!: Fx;
  private sound = new Sound();
  private ui!: Ui;
  private input!: Input;
  private factory = new ItemFactory();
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
  private finePointer = false;
  private beam = { x: 0, y: 0, tool: '', color: '#ff6b6b' };
  /** Current tool / item / skin colour, cached for the per-dab path. */
  private curTool!: ToolDef;
  private curDef!: ItemDef;
  private skinColor = '#f4c27a';

  constructor(private root: HTMLElement) {}

  async start() {
    const { data, isNew } = this.saves.load();
    this.data = data;
    this.state = data.state;
    this.log = new EventLog(data.events);
    this.sessions = new SessionTracker(() => this.state.session, (v) => (this.state.session = v));
    this.logSessions(this.sessions.start(Date.now()), isNew);

    const gl = this.root.querySelector<HTMLCanvasElement>('#gl')!;
    const fxc = this.root.querySelector<HTMLCanvasElement>('#fx')!;
    this.stage = new Stage(gl);
    this.stage.onContextChange = (lost) => this.onContextChange(lost);
    this.factory.setRenderer(this.stage.renderer);
    this.fx = new Fx(fxc);
    this.ui = new Ui(this.root, this.uiActions(), () => this.state);
    this.input = new Input(gl, {
      enabled: () => this.phase === 'clean' && !this.sheetOpen && !this.away && !this.ui.modalOpen,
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
    this.root.addEventListener('pointerdown', () => this.sound.unlock(), { capture: true });
    this.sound.setMuted(this.data.profile.muted);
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
      this.updateHudZones();
    };
    new ResizeObserver(resize).observe(this.root);
    resize();

    document.addEventListener('visibilitychange', () => (document.hidden ? this.onHide() : this.onShow()));
    window.addEventListener('pagehide', () => this.onPageHide());
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) this.onShow(); // restored from bfcache after pagehide
    });

    this.ui.refresh();
    await this.factory.init();

    // offline income since the last session (added to the pending reward; credited on «Забрать»)
    if (!isNew) addPendingOffline(this.state, this.saves.secondsAway(data));

    // an item restored but not sold before closing → sell it now
    if (this.state.current?.done) this.sell(true);
    if (!this.state.current) this.newItem();
    await this.loadCurrent();
    this.clock.start(performance.now());
    requestAnimationFrame(this.frame);
    (window as unknown as { __shine: Game }).__shine = this; // debug / e2e hook (before any waiting window)
    if (new URLSearchParams(location.search).get('debug') === 'uv') void this.showUvReport();
    this.save(); // the pending reward is saved before the window shows: a reload cannot lose or double it
    await this.offerOffline();
  }

  /** HUD areas the item must stay clear of (Б13): the corner helper widget and the goals row. */
  private updateHudZones() {
    const r = this.root.getBoundingClientRect();
    const zone = (sel: string) => {
      const b = this.root.querySelector(sel)!.getBoundingClientRect();
      return { left: b.left - r.left, top: b.top - r.top, right: b.right - r.left, bottom: b.bottom - r.top };
    };
    this.stage.setHudZones([zone('#helper-widget'), zone('#goals')]);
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
    this.curTool = toolById(this.state.tool);
    if (this.state.current) this.curDef = itemById(this.state.current.itemId);
    this.skinColor = SKINS.find((k) => k.id === this.state.skin)!.color;
  }

  // ---------- items ----------

  private newItem() {
    const c = startNextItem(this.state);
    c.startedAt = Date.now();
    c.activeSeconds = 0;
    this.logEvent('item_start', { item: c.itemId, rarity: c.rarity, golden: c.golden, n: c.n });
  }

  private async loadCurrent() {
    const c = this.state.current!;
    const def = itemById(c.itemId);
    this.phase = 'loading';
    this.ui.setLoading(true);
    const { item, sizeCm, radiusCm } = await this.factory.build(def);
    const dirt = makeDirt(item.raster, def.layers, c.n * 7919 + def.price);
    for (const tex of this.dirtTex) tex.dispose();
    this.dirtTex = [dirt.texture, dirt.texture2];
    item.uniforms.uMask.value = this.cleaner.texture;
    item.uniforms.uDirt.value = dirt.texture;
    item.uniforms.uMask2.value = this.cleaner.texture2;
    item.uniforms.uDirt2.value = dirt.texture2;
    item.uniforms.uGold.value = c.golden ? 1 : 0;
    item.uniforms.uSeed.value = (c.n % 17) * 1.37;
    this.cleaner.reset(item.raster, itemLayers(def), dirt.amounts);
    this.ui.refresh();
    this.updateHudZones(); // goals may have changed height (two-line names)
    this.stage.setItem(item, sizeCm, radiusCm);
    this.item = item;
    this.ui.setItem(def.id, c.rarity, c.golden, sizeCm);
    this.ui.setProgress(0);
    this.ui.setLoading(false);
    this.beforeShot = this.stage.snapshot();
    this.beforeAngles = { yaw: this.stage.yaw, pitch: this.stage.pitch };
    this.syncCaches();
    resetQuality(this.quality);
    this.qWin.loading = true; // the window that saw the preparation does not count
    c.startedAt ??= Date.now();
    c.activeSeconds ??= 0;
    this.phase = 'clean';
    // something new on this item: the «Новое» card first (once per player)
    if (def.intro && !this.data.profile.tipsSeen.includes(introTip(def.intro))) {
      await this.showIntro(def.intro);
      this.data.profile.tipsSeen.push(introTip(def.intro));
      this.save();
    }
    // warm up upcoming models in the background
    for (const it of ITEMS) if (it.unlockAt <= this.state.restored + 8) this.factory.preload(it);
  }

  // ---------- cleaning ----------

  private dabAt(x: number, y: number, scale = 1): boolean {
    const hit = this.stage.pick(x, y);
    if (!hit) return false;
    this.lastHit = hit.local;
    this.applyDab(hit.local, scale);
    if (Math.random() < 0.6 * scale + 0.1) this.fx.stroke(this.state.tool, x, y, this.skinColor);
    return true;
  }

  private applyDab(p: THREE.Vector3, scale: number) {
    const tool = this.curTool;
    // rubbing removes the 'rub' layers, each at its tool rate and effort (dust: base; rust: base × rate / 1.2);
    // the other gestures (swipe, peel, trace) remove their layers in their own handlers
    const base = (DAB * tool.strength * scale) / this.curDef.layers.dust;
    const rates = this.cleaner.rates;
    for (let i = 0; i < LAYERS.length; i++) {
      const l = LAYERS[i];
      rates[i] = l.gesture === 'rub' ? (base * layerRate(l, tool)) / l.effort : 0;
    }
    this.cleaner.dab(p.x, p.y, p.z, tool.radius * BRUSH_SCALE);
    this.painted = true;
  }

  private cleanStart(x: number, y: number) {
    this.sound.unlock();
    this.stage.stopInertia();
    this.dabAt(x, y);
    if (!this.handTipSeen()) this.ui.showHint(false);
  }

  private cleanMove(x0: number, y0: number, x1: number, y1: number) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    this.moveDist += dist;
    const spacing = Math.max(5, this.curTool.radius * BRUSH_SCALE * this.itemPx.r * 0.65);
    const steps = Math.min(6, Math.max(1, Math.ceil(dist / spacing)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.dabAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    }
  }

  private cleanEnd() {
    this.lastHit = null;
    this.fx.beam = null;
    this.speed = 0;
    this.sound.stopScrub(); // any interrupted gesture (lift, pinch, cancel, sheet, hide) silences scrub and laser hum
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
  introIds(): LayerId[] {
    return LAYERS.filter(needsIntro).map((l) => l.id);
  }

  /** The live preview of the «Новое» card that is open now (e2e: frames drawn). */
  introPreview: IntroPreview | null = null;

  /** «Новое» card for a layer: the real shader on a small tile, cleaned by the layer's gesture in a loop. */
  async showIntro(id: LayerId): Promise<void> {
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
    return { item: this.stage.itemRect(), widget: rect('#helper-widget'), goals: rect('#goals') };
  }

  /** Screen position/radius of the item and state the e2e check asserts on (scripts/shots.mjs). */
  debugInfo() {
    const c = this.stage.itemScreen({ x: 0, y: 0, r: 0 });
    return {
      x: c.x,
      y: c.y,
      r: c.r,
      sheetRenders: this.ui.sheetRenders,
      phase: this.phase,
      progress: this.cleaner.progress,
      fps: this.fps,
      item: this.state.current?.itemId ?? null,
      pixelRatio: this.stage.renderer.getPixelRatio(),
      sessions: this.state.stats.sessions,
      itemActiveSeconds: this.state.current?.activeSeconds ?? 0,
      audio: this.sound.state,
      pendingOffline: this.state.pendingOffline?.coins ?? 0,
      contextLost: this.stage.contextLost,
      tab: this.ui.tab,
      /** WebGL frames drawn so far (stays still while another tab is in front). */
      renders: this.stage.renderer.info.render.frame,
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
    const c = this.state.current!;
    const def = itemById(c.itemId);
    const { isNew } = completeItem(this.state);
    const active = c.activeSeconds ?? 0;
    this.state.stats.activeItemSeconds += active;
    this.state.stats.timedItems++;
    this.logEvent('item_done', {
      item: c.itemId,
      rarity: c.rarity,
      golden: c.golden,
      seconds: Math.round(active * 10) / 10,
      wallSeconds: Math.round((Date.now() - (c.startedAt ?? Date.now())) / 100) / 10,
    });
    if (!this.handTipSeen()) {
      this.data.profile.tipsSeen.push(TIP_HAND);
      this.ui.showHint(false);
    }
    this.sound.chime(c.golden);
    this.stage.turnToAngles(this.beforeAngles.yaw, this.beforeAngles.pitch); // "after" shot from the same angle as "before"
    this.stage.setZoom(1);
    const center = this.stage.toScreen(this.stage.pivot.position);
    this.fx.sparkle(center.x, center.y, this.itemRadiusPx(), c.golden);
    this.save();
    await wait(1250);
    const after = this.stage.snapshot();
    this.ui.refresh();
    await this.ui.showFinish({ before: this.beforeShot, after, id: def.id, rarity: c.rarity, golden: c.golden, price: currentPrice(this.state), isNew });
    this.sell(false);
    this.newItem();
    await this.loadCurrent();
    this.save();
  }

  private sell(silent: boolean) {
    const c = this.state.current;
    if (!c) return;
    const price = sellCurrent(this.state);
    this.logEvent('sell', { item: c.itemId, coins: price, rarity: c.rarity, golden: c.golden });
    if (!silent) {
      const r = this.root.getBoundingClientRect();
      this.ui.coinPop(r.width / 2, r.height * 0.42, price, true);
      for (let i = 0; i < 5; i++) setTimeout(() => this.sound.coin(i), 650 + i * 70);
    }
    this.ui.refresh();
  }

  // ---------- economy actions ----------

  private uiActions(): UiActions {
    return {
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
        this.sound.setTool(id);
        this.sound.chime();
        this.ui.setCursorTool(id, this.state.skin);
        this.ui.toast(t('toast.new_tool', { tool: tk(`tool.${id}`) }));
        this.ui.refresh();
        this.save();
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
      selectSkin: (id: string) => {
        this.state.skin = id;
        this.syncCaches();
        this.sound.click();
        this.ui.setCursorTool(this.state.tool, id);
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
      toggleSound: () => {
        this.sound.unlock();
        this.data.profile.muted = !this.data.profile.muted;
        this.sound.setMuted(this.data.profile.muted);
        this.ui.refresh();
        this.save();
      },
      statsData: () => this.statsData(),
      isMuted: () => this.data.profile.muted,
      statsText: () => this.statsText(),
      resetProgress: () => {
        this.resetting = true;
        this.saves.reset(this.data.profile);
        location.reload();
      },
      silhouette: (id: string) => this.silhouette(id),
      tabChanged: (tab: TabId) => {
        this.away = tab !== 'workshop';
        if (this.away) {
          this.input.cancel();
          this.sound.stopScrub();
          this.fx.beam = null;
          this.ui.showHint(false);
        }
        // the store / collection / profile screens are HTML over the paused canvas: no fps window spans the pause
        this.qWin.hidden = true;
      },
      sheetChanged: (open: boolean) => {
        this.sheetOpen = open;
        if (open) this.input.cancel();
      },
    };
  }

  private statsData() {
    const s = this.state;
    const counts: [string, number][] = (['item_start', 'item_done', 'sell', 'buy_tool', 'buy_skin', 'buy_helper', 'offline_collect', 'session_start', 'session_end'] as EventType[]).map((e) => [e, this.log.count(e)]);
    const golden = Object.values(s.album).reduce((a, e) => a + e.golden, 0);
    const rows: [string, string][] = [
      [t('stats.player'), this.data.playerId.slice(0, 8)],
      [t('stats.save_version'), String(this.data.version)],
      [t('stats.sessions'), fmtNum(s.stats.sessions)],
      [t('stats.play_time'), fmtDuration(s.stats.playSeconds)],
      [t('stats.restored'), fmtNum(s.restored)],
      [t('stats.avg_clean'), s.stats.timedItems ? fmtDuration(s.stats.activeItemSeconds / s.stats.timedItems) : '—'],
      [t('stats.golden'), fmtNum(golden)],
      [t('stats.coins_earned'), fmtNum(Math.floor(s.stats.coinsEarned))],
      [t('stats.coins_items'), fmtNum(Math.floor(s.stats.coinsFromItems))],
      [t('stats.coins_helpers'), fmtNum(Math.floor(s.stats.coinsFromHelpers))],
      [t('stats.coins_offline'), fmtNum(Math.floor(s.stats.coinsOffline))],
      [t('stats.helper_income'), t('stats.per_sec', { rate: fmtDec(totalHelperRate(s.helpers)) })],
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
    await this.ui.showOffline(p.coins, p.seconds);
    this.offering = false;
    const seconds = this.state.pendingOffline?.seconds ?? p.seconds;
    const coins = collectPendingOffline(this.state);
    if (coins <= 0) return;
    this.logEvent('offline_collect', { coins, seconds: Math.round(seconds) });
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
      this.glTimer = window.setTimeout(() => this.stage.contextLost && showWebglScreen(this.root), 5000);
    } else this.cleaner.reupload();
  }
  private glTimer = 0;

  // ---------- lifecycle ----------

  private logEvent(type: EventType, data?: GameEvent['data']) {
    this.log.log(type, data);
  }

  /** The first-item hand hint was already shown to this player (profile.tipsSeen). */
  private handTipSeen(): boolean {
    return this.data.profile.tipsSeen.includes(TIP_HAND);
  }

  private save() {
    if (this.resetting) return;
    this.sessions.touch(Date.now());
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
    if (c.helperSeconds > 0) this.payHelpers(tickHelpers(this.state, c.helperSeconds));
    if (c.playSeconds > 0) {
      this.state.stats.playSeconds += c.playSeconds;
      const cur = this.state.current;
      if (cur && isCleaningActive(this.phase, this.sheetOpen || this.away, this.ui.modalOpen, document.hidden)) {
        cur.activeSeconds = (cur.activeSeconds ?? 0) + c.playSeconds;
      }
    }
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

  private onHide() {
    if (this.resetting || this.clock.hidden) return;
    this.credit(this.clock.hide(performance.now()));
    this.logSessions(this.sessions.hide(Date.now()));
    this.input.cancel();
    this.sound.hide();
    this.save();
  }

  private onShow() {
    if (this.resetting) return;
    resetQuality(this.quality);
    this.qWin.hidden = true; // the window spanning the hidden period does not count
    this.sound.show();
    this.credit(this.clock.show(performance.now()));
    this.logSessions(this.sessions.show(Date.now()));
    this.save();
  }

  private onPageHide() {
    if (this.resetting) return;
    if (!this.clock.hidden) this.credit(this.clock.hide(performance.now()));
    this.logSessions(this.sessions.pagehide(Date.now()));
    this.input.cancel();
    this.sound.hide();
    this.save();
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    // real time for money and play time; capped dt only for animations
    const c = this.clock.frame(now);
    const dt = c.animDt;
    this.credit(c);

    // fps over 2 s windows → adaptive pixel ratio (src/core/quality.ts)
    const frameMs = this.fpsLast ? now - this.fpsLast : 0;
    this.fpsLast = now;
    this.frames++;
    this.fpsT += frameMs / 1000;
    if (frameMs > this.qWin.maxFrameMs) this.qWin.maxFrameMs = frameMs;
    if (this.phase === 'loading') this.qWin.loading = true;
    if (document.hidden) this.qWin.hidden = true;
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
      // another tab: the WebGL context and the item stay as they are, only rendering pauses; helpers keep earning
      // (credit above) and the coin counter in the header stays live
      this.qWin.hidden = true;
      this.ui.refreshCoins();
      this.tickSave(dt);
      return;
    }

    this.ui.drawHelper(dt);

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
      if (!this.handTipSeen() && this.cleaner.progress < 0.03 && !this.input.cleaning) {
        this.ui.showHint(true, this.itemPx.x, this.itemPx.y);
      } else if (!this.handTipSeen() && this.cleaner.progress >= 0.03) this.ui.showHint(false);
    }

    if (this.phase === 'finishing' && this.item) {
      this.finishT += dt;
      if (this.finishT < 0.7) this.cleaner.fillAll(Math.min(1, dt * 1.8));
      this.item.uniforms.uShine.value = this.finishT < 0.35 ? this.finishT / 0.35 : Math.max(0.25, 1 - (this.finishT - 0.35));
      if (this.finishT < 0.75) this.ui.setProgress(Math.min(1, this.cleaner.progress + this.finishT));
      else this.ui.setProgress(1);
    } else if (this.item && this.item.uniforms.uShine.value) this.item.uniforms.uShine.value = 0;

    // cursor follows the finger / mouse
    const showCursor = this.phase === 'clean' && !this.sheetOpen && (this.input.cleaning || this.finePointer);
    this.ui.setCursor(this.input.pos.x, this.input.pos.y, showCursor, this.input.cleaning);

    this.ui.refreshCoins();
    this.cleaner.flush();
    this.stage.bob += dt * 1.2;
    this.stage.update(dt);
    this.stage.itemScreen(this.itemPx); // once per frame; used by strokes and the hint
    this.stage.render();
    this.fx.update(dt);

    this.tickSave(dt);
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
