// Cleaning masks: two 512² canvas textures sampled by the dirt shader.
//   mask 0: R = dust removed, G = rust removed, B = polished (3.4);  mask 1: R = web removed, G = sticker removed,
//   B = crack removed.
// Alpha is always 255 (putImageData with transparency would alter the values).
// The brush is 3D: every surface texel within the tool radius of the touched point gets cleaned, so UV seams,
// fragmented UV islands and nooks next to the touched surface behave naturally on any model.
// Progress: surface layers (dust, rust) per texel as before; each spot layer (web, sticker, crack) is `weight` of the whole.
import * as THREE from 'three';
import { LAYERS, PEELED, type LayerDef, type LayerId } from '../core';
import { GRID, type Raster } from './itemPrep';
import { inPlane, peelOrder, stickerLocal, type Crack, type Sticker } from './layerGen';

/** Removed ≥ 80 % counts as clean — the shader shows no dirt from that point either. */
const CLEAN_AT = 0.8;
/**
 * Б18: behind the touched surface (deeper than BEHIND along its normal) the brush only cleans texels facing the way
 * it faces: cos(texel normal, hit normal) at or below FACE_FROM — nothing (the inner side of a cup wall behind the
 * touched outer side: ≈ −1), from FACE_FULL up — full strength, linear in between (rims and edges, ≈ 0, still get
 * cleaned from either side). In front of the tangent plane nothing is filtered: the inner rim of a lens frame rises
 * above the glass and can only be reached from it (the glass takes every touch).
 */
export const FACE_FROM = -0.5;
export const FACE_FULL = 0.1;
export const BEHIND = 0.005;
const NL = LAYERS.length;
const CRACK = LAYERS.findIndex((l) => l.id === 'crack');
/** A texel polished this much counts as fully shiny. */
const POLISH_FULL = 0.7;

function maskCanvas(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false; // canvas row y ↔ mask v (same layout as the raster)
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return { canvas, ctx, img, texture, dirty: false };
}

/** Per-texel amount of each layer on the current item; dust is everywhere (null = 1 on every texel). */
export type LayerAmounts = Partial<Record<LayerId, Float32Array>>;

export class Cleaner {
  private masks: ReturnType<typeof maskCanvas>[];
  /** Removed 0..1 per layer (index in LAYERS) per texel. */
  private removed: Float32Array[] = [];
  /** Amount per layer per texel; null = 1 everywhere (dust). */
  private amount: (Float32Array | null)[] = [];
  /** Indices (in LAYERS) of the layers on this item. */
  private active: number[] = [];
  /** Per active layer (same order): removed array, mask pixels and channel — resolved once per item for the hot path. */
  private actRemoved: Float32Array[] = [];
  private actImg: Uint8ClampedArray[] = [];
  private actCh: number[] = [];
  /** Rubbing only works from this value up (stickers: the sticky trace is rubbed once the paper is peeled). */
  private actFloor: number[] = [];
  private raster: Raster | null = null;
  /** Unit normal (item space) of the touched surface for the next dabs; (0, 0, 0) = no facing filter. */
  readonly hitNormal = new Float32Array(3);
  /** Removal per dab, by layer index (set by the caller before dab()). */
  readonly rates = new Float32Array(NL);
  /** How much each layer lost in dabs since the caller last zeroed it (sum over texels) — for particles and sound. */
  readonly gained = new Float32Array(NL);
  /** Done share (0..1) of each spot layer, from the last computeProgress(); 1 if the item does not have it. */
  readonly done = new Float32Array(NL).fill(1);
  /**
   * 1 = the layer is on the item but does not count for progress (cracks before the putty brush is bought): it never
   * blocks the item and goes with the auto-finish like the rest.
   */
  readonly optional = new Uint8Array(NL);
  /** Crack lines on this item. */
  cracks: Crack[] = [];
  /** Polish 0..1 per texel (after the auto-finish, with the rag); empty until polishReset(). */
  private polished = new Float32Array(0);
  progress = 0;
  /** Stickers on this item; `peeled[i]` — fully peeled. */
  stickers: Sticker[] = [];
  private peeled: boolean[] = [];
  private peel: { s: number; dir: [number, number, number] | null; at: Float32Array | null; length: number; travelled: number; start: [number, number, number] } | null = null;

  constructor(readonly size = 512) {
    this.masks = [maskCanvas(size), maskCanvas(size)];
  }

  /** Mask 0 (dust, rust) — kept for the existing callers. */
  get texture() {
    return this.masks[0].texture;
  }
  /** Mask 1 (web, sticker, crack). */
  get texture2() {
    return this.masks[1].texture;
  }

  /** `layers` — the layers present on the item; `amounts` — where they lie (dust may be omitted: it covers everything). */
  reset(raster: Raster, layers: readonly LayerDef[], amounts: LayerAmounts, stickers: Sticker[] = [], cracks: Crack[] = []) {
    this.last = { raster, layers, amounts, stickers, cracks };
    this.raster = raster;
    this.cracks = cracks;
    this.stickers = stickers;
    this.peeled = stickers.map(() => false);
    this.peel = null;
    this.hitNormal.fill(0);
    this.gained.fill(0);
    this.done.fill(1);
    const N = this.size * this.size;
    this.active = layers.map((l) => LAYERS.indexOf(l));
    this.removed = LAYERS.map(() => new Float32Array(0));
    this.amount = LAYERS.map(() => null);
    for (const i of this.active) {
      this.removed[i] = new Float32Array(N);
      this.amount[i] = amounts[LAYERS[i].id] ?? null;
    }
    this.actRemoved = this.active.map((i) => this.removed[i]);
    this.actImg = this.active.map((i) => this.masks[LAYERS[i].mask].img.data);
    this.actCh = this.active.map((i) => LAYERS[i].channel);
    this.actFloor = this.active.map((i) => (LAYERS[i].residue ? PEELED - 0.01 : 0));
    for (const i of this.active) if (LAYERS[i].kind === 'spot') this.done[i] = 0;
    for (const m of this.masks) {
      const d = m.img.data;
      for (let i = 0; i < N; i++) {
        d[i * 4] = 0;
        d[i * 4 + 1] = 0;
        d[i * 4 + 2] = 0;
        d[i * 4 + 3] = 255;
      }
      m.dirty = true;
    }
    this.progress = 0;
    this.flush();
  }

  private last: { raster: Raster; layers: readonly LayerDef[]; amounts: LayerAmounts; stickers: Sticker[]; cracks: Crack[] } | null = null;

  /** The same item dirty again (scripts/perf.mjs cleans for 30 s). */
  restart() {
    const l = this.last;
    if (l) this.reset(l.raster, l.layers, l.amounts, l.stickers, l.cracks);
  }

  // ---------- polishing: the rag after the auto-finish ----------

  /** Starts polishing this item: nothing polished yet. */
  polishReset() {
    const N = this.size * this.size;
    if (this.polished.length !== N) this.polished = new Float32Array(N);
    else this.polished.fill(0);
    const d = this.masks[0].img.data;
    for (let k = 0; k < N; k++) d[k * 4 + 2] = 0;
    this.masks[0].dirty = true;
  }

  /** One rag dab at item-space (x, y, z): adds `rate` (0..1) of shine at the centre, soft edge. Hot path. */
  polishDab(x: number, y: number, z: number, radius: number, rate: number) {
    const r = this.raster;
    const P = this.polished;
    if (!r || !P.length || rate <= 0) return;
    const pos = r.pos, start = r.cellStart, items = r.cellItems, img = this.masks[0].img.data;
    const hn = this.hitNormal, hx = hn[0], hy = hn[1], hz = hn[2];
    const nrm = hx || hy || hz ? r.nrm : undefined;
    const { min, cell, dim } = GRID;
    const lo = (v: number) => Math.min(dim - 1, Math.max(0, Math.floor((v - radius - min) / cell)));
    const hi = (v: number) => Math.min(dim - 1, Math.max(0, Math.floor((v + radius - min) / cell)));
    const r2 = radius * radius;
    const x0 = lo(x), x1 = hi(x), y0 = lo(y), y1 = hi(y), z0 = lo(z), z1 = hi(z);
    let touched = false;
    for (let cz = z0; cz <= z1; cz++) for (let cy = y0; cy <= y1; cy++) {
      const row = (cz * dim + cy) * dim;
      const end = start[row + x1 + 1];
      for (let i = start[row + x0]; i < end; i++) {
        const k = items[i];
        const k3 = k * 3;
        const dx = pos[k3] - x, dy = pos[k3 + 1] - y, dz = pos[k3 + 2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r2) continue;
        const old = P[k];
        if (old >= 1) continue;
        const t = 1 - d2 / r2;
        let f = t < 0.5 ? t * 2 : 1;
        if (nrm && dx * hx + dy * hy + dz * hz < -BEHIND) {
          // the rag does not polish the other side of a thin wall either (Б18)
          const c = nrm[k3] * hx + nrm[k3 + 1] * hy + nrm[k3 + 2] * hz;
          if (c <= FACE_FROM) continue;
          if (c < FACE_FULL) f *= (c - FACE_FROM) / (FACE_FULL - FACE_FROM);
        }
        const nv = old + rate * f;
        P[k] = nv > 1 ? 1 : nv;
        img[k * 4 + 2] = (P[k] * 255) | 0;
        touched = true;
      }
    }
    if (touched) this.masks[0].dirty = true;
  }

  /** Shine 0..1: polished share of the visible surface (a texel counts in full from POLISH_FULL). */
  polishShare(): number {
    const r = this.raster;
    const P = this.polished;
    if (!r || !P.length || !r.visibleCount) return 0;
    const cov = r.covered;
    let sum = 0;
    for (let k = 0; k < cov.length; k++) if (cov[k] === 1) sum += P[k] >= POLISH_FULL ? 1 : P[k] / POLISH_FULL;
    return sum / r.visibleCount;
  }

  /** Polishes everything (debug / e2e on slow software GL). */
  polishAll() {
    if (!this.polished.length) this.polishReset();
    this.polished.fill(1);
    const d = this.masks[0].img.data;
    for (let k = 0; k < this.polished.length; k++) d[k * 4 + 2] = 255;
    this.masks[0].dirty = true;
  }

  // ---------- cracks: the putty brush along the line ----------

  /** Is there an unfilled part of a crack within `radius` of item-space point (x, y, z)? */
  crackAt(x: number, y: number, z: number, radius: number): boolean {
    const li = CRACK;
    if (!this.cracks.length || !this.active.includes(li)) return false;
    const R = this.removed[li];
    const r2 = radius * radius;
    for (const c of this.cracks) {
      for (let i = 0; i < c.pts.length; i++) {
        if (R[c.at[i]] >= CLEAN_AT) continue;
        const p = c.pts[i];
        if ((p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2 < r2) return true;
      }
    }
    return false;
  }

  /**
   * The crack the hand should lead along: the one with most unfilled points facing `view` (unit, item space);
   * its unfilled points in order (the hand traces them), or null.
   */
  crackPath(view: { x: number; y: number; z: number }): readonly (readonly number[])[] | null {
    const li = CRACK;
    if (!this.active.includes(li) || !this.raster) return null;
    const R = this.removed[li];
    let best: (readonly number[])[] | null = null;
    let bestScore = -Infinity;
    for (const c of this.cracks) {
      const left = c.pts.filter((_, i) => R[c.at[i]] < CLEAN_AT);
      if (!left.length) continue;
      // facing: the crack's middle from the item centre (cracks lie on the outside)
      const m = left[left.length >> 1];
      const l = Math.hypot(m[0], m[1], m[2]) || 1;
      const score = left.length * 0.02 + (m[0] * view.x + m[1] * view.y + m[2] * view.z) / l;
      if (score > bestScore) {
        bestScore = score;
        best = left;
      }
    }
    return best;
  }

  /** Is this layer on the current item? */
  has(id: LayerId): boolean {
    return this.active.some((i) => LAYERS[i].id === id);
  }

  /** One brush dab at item-space point (x, y, z): removes `rates[layer]` (0..1) at the centre. Hot path — no closures. */
  dab(x: number, y: number, z: number, radius: number) {
    const r = this.raster;
    if (!r) return;
    const pos = r.pos, start = r.cellStart, items = r.cellItems, act = this.active, rates = this.rates;
    const hn = this.hitNormal, hx = hn[0], hy = hn[1], hz = hn[2];
    const nrm = hx || hy || hz ? r.nrm : undefined;
    const actR = this.actRemoved, actImg = this.actImg, actCh = this.actCh, actFloor = this.actFloor, gained = this.gained, na = act.length;
    const { min, cell, dim } = GRID;
    const lo = (v: number) => Math.min(dim - 1, Math.max(0, Math.floor((v - radius - min) / cell)));
    const hi = (v: number) => Math.min(dim - 1, Math.max(0, Math.floor((v + radius - min) / cell)));
    const r2 = radius * radius;
    const x0 = lo(x), x1 = hi(x), y0 = lo(y), y1 = hi(y), z0 = lo(z), z1 = hi(z);
    let touched = false;
    for (let cz = z0; cz <= z1; cz++) for (let cy = y0; cy <= y1; cy++) {
      const row = (cz * dim + cy) * dim;
      const end = start[row + x1 + 1];
      for (let i = start[row + x0]; i < end; i++) {
        const k = items[i];
        const k3 = k * 3;
        const dx = pos[k3] - x, dy = pos[k3 + 1] - y, dz = pos[k3 + 2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r2) continue;
        const t = 1 - d2 / r2;
        let f = t < 0.5 ? t * 2 : 1; // soft edge, flat centre
        if (nrm && dx * hx + dy * hy + dz * hz < -BEHIND) {
          // the other side of a thin wall is out of reach (Б18)
          const c = nrm[k3] * hx + nrm[k3 + 1] * hy + nrm[k3 + 2] * hz;
          if (c <= FACE_FROM) continue;
          if (c < FACE_FULL) f *= (c - FACE_FROM) / (FACE_FULL - FACE_FROM);
        }
        for (let a = 0; a < na; a++) {
          const rate = rates[act[a]];
          if (rate <= 0) continue;
          const R = actR[a];
          const old = R[k];
          if (old < actFloor[a] || old >= 1) continue;
          const nv = old + rate * f;
          R[k] = nv > 1 ? 1 : nv;
          gained[act[a]] += R[k] - old;
          actImg[a][k * 4 + actCh[a]] = (R[k] * 255) | 0;
          touched = true;
        }
      }
    }
    if (touched) for (const li of act) if (rates[li] > 0) this.masks[LAYERS[li].mask].dirty = true;
  }

  /**
   * e2e (Б18): mean removed share of the first layer over texels within `radius` of item-space point `p`, split into
   * those facing like `n` (cos > 0.5) and those facing away (cos < −0.5: the other side of a thin wall).
   */
  debugSides(p: { x: number; y: number; z: number }, n: { x: number; y: number; z: number }, radius: number) {
    const r = this.raster;
    const out = { facing: 0, nFacing: 0, away: 0, nAway: 0 };
    if (!r?.nrm || !this.active.length) return out;
    const R = this.removed[this.active[0]];
    for (let k = 0; k < r.covered.length; k++) {
      if (!r.covered[k]) continue;
      const dx = r.pos[k * 3] - p.x, dy = r.pos[k * 3 + 1] - p.y, dz = r.pos[k * 3 + 2] - p.z;
      if (dx * dx + dy * dy + dz * dz >= radius * radius) continue;
      const c = r.nrm[k * 3] * n.x + r.nrm[k * 3 + 1] * n.y + r.nrm[k * 3 + 2] * n.z;
      if (c > 0.5) {
        out.facing += R[k];
        out.nFacing++;
      } else if (c < -0.5) {
        out.away += R[k];
        out.nAway++;
      }
    }
    if (out.nFacing) out.facing /= out.nFacing;
    if (out.nAway) out.away /= out.nAway;
    return out;
  }

  // ---------- stickers: hold and pull ----------

  /** The sticker (not yet peeled) under item-space point (x, y, z), or -1. */
  stickerAt(x: number, y: number, z: number): number {
    const loc = { lu: 0, lv: 0, d: 0 };
    for (let i = 0; i < this.stickers.length; i++) {
      if (this.peeled[i]) continue;
      const s = this.stickers[i];
      stickerLocal(s, x, y, z, loc);
      if (Math.abs(loc.lu) <= 1.15 && Math.abs(loc.lv) <= 1.2 && Math.abs(loc.d) < s.hw * 0.4) return i;
    }
    return -1;
  }

  /** The finger took hold of sticker `s` at (x, y, z). */
  peelBegin(s: number, x: number, y: number, z: number) {
    this.peel = { s, dir: null, at: null, length: 1, travelled: 0, start: [x, y, z] };
  }

  /** Index of the sticker being peeled, or -1. */
  get peeling(): number {
    return this.peel ? this.peel.s : -1;
  }

  /** Peel direction in item space (once known), for the paper flap. */
  get peelDir(): readonly number[] | null {
    return this.peel?.dir ?? null;
  }

  /**
   * The finger moved: `hit` — where it is now on the item (null when off the item), `dist` — how far it went, item
   * units. The direction is taken from the first clear move over the item (along the sticker), then the front
   * advances by the distance travelled. Returns 'done' when the whole sticker came off.
   */
  peelMove(hit: { x: number; y: number; z: number } | null, dist: number): 'none' | 'moved' | 'done' {
    const p = this.peel;
    const r = this.raster;
    if (!p || !r) return 'none';
    const st = this.stickers[p.s];
    if (!p.dir) {
      if (hit) {
        const d = inPlane(st, [hit.x - p.start[0], hit.y - p.start[1], hit.z - p.start[2]]);
        const far = Math.hypot(hit.x - p.start[0], hit.y - p.start[1], hit.z - p.start[2]) > st.hw * 0.15;
        if (d && far) p.dir = d;
      }
      p.travelled += dist;
      // the finger left the item before a direction showed up: pull along the text
      if (!p.dir && p.travelled > st.hw * 0.4) p.dir = [st.u[0], st.u[1], st.u[2]];
      if (!p.dir) return 'none';
      const o = peelOrder(st, r.pos, p.dir);
      p.at = o.at;
      p.length = o.length;
    } else p.travelled += dist;
    const R = this.removed[LAYERS.findIndex((l) => l.id === 'sticker')];
    const L = LAYERS.find((l) => l.id === 'sticker')!;
    const img = this.masks[L.mask].img.data;
    const at = p.at!;
    // a little ahead of the finger: the paper lifts from the edge it is pulled by
    const front = p.travelled * 1.15 + st.hw * 0.1;
    let left = 0;
    for (let i = 0; i < at.length; i++) {
      const k = st.texels[i];
      if (R[k] >= PEELED) continue;
      if (at[i] <= front) {
        R[k] = PEELED;
        img[k * 4 + L.channel] = (PEELED * 255) | 0;
      } else left++;
    }
    this.masks[L.mask].dirty = true;
    if (!left) {
      this.peeled[p.s] = true;
      this.peel = null;
      return 'done';
    }
    return 'moved';
  }

  /** How far along the current peel is (0..1). */
  get peelShare(): number {
    const p = this.peel;
    return p && p.dir ? Math.min(1, (p.travelled * 1.15 + this.stickers[p.s].hw * 0.1) / p.length) : 0;
  }

  /** The finger let go (the sticker stays as far as it was peeled; the next pull continues from there). */
  peelEnd() {
    this.peel = null;
  }

  /**
   * The layer's own gesture is done: every sticker peeled (its trace is rubbed like dust), every other layer gone.
   * Teaching a new layer ends here.
   */
  gestureDone(id: LayerId): boolean {
    if (id === 'sticker') return this.peeled.every(Boolean);
    // cracks: a few stray texels of the line's edge may sit at a seam or a grazing angle — the line is done
    if (id === 'crack') return this.layerDone(id) >= 0.97;
    return this.layerDone(id) >= 0.999;
  }

  /** Done share of a layer (0..1) from the last computeProgress(); 1 if the item does not have it. */
  layerDone(id: LayerId): number {
    return this.done[LAYERS.findIndex((l) => l.id === id)];
  }

  /**
   * Item-space points on what is left of a layer, best first, preferring spots that face `view` (unit, item space,
   * towards the camera): centres of unpeeled stickers, or low-res samples with cobweb (up to `max`). The caller
   * checks which of them is not hidden behind another part of the item.
   */
  layerSpots(id: LayerId, view: { x: number; y: number; z: number }, max = 8): { x: number; y: number; z: number }[] {
    const r = this.raster;
    const li = LAYERS.findIndex((l) => l.id === id);
    if (!r || !this.active.includes(li)) return [];
    const scored: { f: number; x: number; y: number; z: number }[] = [];
    if (id === 'sticker') {
      this.stickers.forEach((s, i) => {
        if (!this.peeled[i]) scored.push({ f: s.n[0] * view.x + s.n[1] * view.y + s.n[2] * view.z, x: s.c[0], y: s.c[1], z: s.c[2] });
      });
    } else if (id === 'crack') {
      // thin lines: their own points (the low-res samples would miss them), facing like from the item centre
      const R = this.removed[li];
      for (const c of this.cracks) for (let i = 0; i < c.pts.length; i += 3) {
        if (R[c.at[i]] >= CLEAN_AT) continue;
        const p = c.pts[i];
        const l = Math.hypot(p[0], p[1], p[2]) || 1;
        scored.push({ f: (p[0] * view.x + p[1] * view.y + p[2] * view.z) / l, x: p[0], y: p[1], z: p[2] });
      }
    } else {
      const a = this.amount[li];
      const R = this.removed[li];
      if (!a) return [];
      for (let i = 0; i < r.low.length; i++) {
        const k = r.low[i];
        if (k < 0) continue;
        const left = a[k] * (R[k] >= CLEAN_AT ? 0 : 1 - R[k] / CLEAN_AT);
        if (left < 0.3) continue;
        const f = left + 1.5 * (r.lowNrm[i * 3] * view.x + r.lowNrm[i * 3 + 1] * view.y + r.lowNrm[i * 3 + 2] * view.z);
        scored.push({ f, x: r.pos[k * 3], y: r.pos[k * 3 + 1], z: r.pos[k * 3 + 2] });
      }
    }
    scored.sort((p, q) => q.f - p.f);
    // spread the candidates: skip ones right next to a better one
    const out: { x: number; y: number; z: number }[] = [];
    for (const p of scored) {
      if (out.some((o) => (o.x - p.x) ** 2 + (o.y - p.y) ** 2 + (o.z - p.z) ** 2 < 0.01)) continue;
      out.push(p);
      if (out.length >= max) break;
    }
    return out;
  }

  /** The best point on what is left of a layer (see layerSpots), or false. */
  layerSpot(id: LayerId, view: { x: number; y: number; z: number }, out: { x: number; y: number; z: number }): boolean {
    const p = this.layerSpots(id, view, 1)[0];
    if (!p) return false;
    out.x = p.x;
    out.y = p.y;
    out.z = p.z;
    return true;
  }

  /** Item-space direction (unit) towards what is left of one layer, or null (help for the new layer). */
  layerDirection(id: LayerId): THREE.Vector3 | null {
    const p = { x: 0, y: 0, z: 0 };
    // the remaining spot that is best regardless of the view: average of all directions
    if (!this.layerSpot(id, { x: 0, y: 0, z: 0 }, p)) return null;
    const v = new THREE.Vector3(p.x, p.y, p.z);
    const st = id === 'sticker' ? this.stickers.find((_, i) => !this.peeled[i]) : null;
    if (st) v.set(st.n[0], st.n[1], st.n[2]);
    return v.lengthSq() > 1e-6 ? v.normalize() : null;
  }

  /** Adds `amount` everywhere on every layer (auto-finish sweep). */
  fillAll(amount: number) {
    for (const li of this.active) {
      const R = this.removed[li];
      const L = LAYERS[li];
      const img = this.masks[L.mask].img.data;
      for (let k = 0; k < R.length; k++) {
        R[k] = Math.min(1, R[k] + amount);
        img[k * 4 + L.channel] = (R[k] * 255) | 0;
      }
      this.masks[L.mask].dirty = true;
    }
  }

  /** Copies the masks into their canvases and uploads them, once per frame at most. */
  flush() {
    for (const m of this.masks) {
      if (!m.dirty) continue;
      m.ctx.putImageData(m.img, 0, 0);
      m.texture.needsUpdate = true;
      m.dirty = false;
    }
  }

  /** Marks both masks for re-upload (after a WebGL context restore). */
  reupload() {
    for (const m of this.masks) m.texture.needsUpdate = true;
  }

  /** How dirty texel k still is (0 clean … 1), surface layers combined like computeProgress, spot layers added. */
  private dirtAt(k: number): number {
    let clean = 1;
    let spot = 0;
    for (const li of this.active) {
      const L = LAYERS[li];
      const R = this.removed[li][k];
      const c = R >= CLEAN_AT ? 1 : R / CLEAN_AT;
      const a = this.amount[li];
      if (L.kind === 'surface') clean *= a === null ? c : 1 - a[k] * (1 - c);
      else if (a && !this.optional[li]) spot += a[k] * (1 - c) * 4;
    }
    return 1 - clean + spot;
  }

  /** Item-space direction (unit) towards the largest remaining dirty area, or null if clean. */
  dirtiestDirection(): THREE.Vector3 | null {
    const r = this.raster;
    if (!r) return null;
    const dirs: THREE.Vector3[] = [];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) dirs.push(new THREE.Vector3(x, y, z).normalize());
    const score = new Float32Array(dirs.length);
    const p = new THREE.Vector3();
    for (let i = 0; i < r.low.length; i++) {
      const k = r.low[i];
      if (k < 0) continue;
      const dirt = this.dirtAt(k);
      if (dirt < 0.05) continue;
      p.set(r.lowNrm[i * 3], r.lowNrm[i * 3 + 1], r.lowNrm[i * 3 + 2]);
      for (let j = 0; j < dirs.length; j++) if (p.dot(dirs[j]) > 0.5) score[j] += dirt;
    }
    let best = -1;
    for (let j = 0; j < dirs.length; j++) if (score[j] > 0 && (best < 0 || score[j] > score[best])) best = j;
    return best < 0 ? null : dirs[best];
  }

  /**
   * Cleanliness 0..1 over every visible surface texel of the mask (hidden texels never count).
   * Surface layers per texel: dust removed × (rust removed where there is rust). 80 % removed counts as clean.
   * Each spot layer: removed share of its own texels, worth `weight` of the total.
   */
  computeProgress(): number {
    const r = this.raster;
    if (!r || !r.visibleCount) return 0;
    const cov = r.covered;
    const surf: number[] = [];
    const spot: number[] = [];
    for (const li of this.active) (LAYERS[li].kind === 'surface' ? surf : spot).push(li);
    let sum = 0;
    for (let k = 0; k < cov.length; k++) {
      if (cov[k] !== 1) continue;
      let p = 1;
      for (let s = 0; s < surf.length; s++) {
        const li = surf[s];
        const R = this.removed[li][k];
        const c = R >= CLEAN_AT ? 1 : R / CLEAN_AT;
        const a = this.amount[li];
        p *= a === null ? c : 1 - a[k] * (1 - c);
      }
      sum += p;
    }
    let total = sum / r.visibleCount;
    if (spot.length) {
      let wSum = 0;
      let wDone = 0;
      for (const li of spot) {
        const a = this.amount[li];
        const R = this.removed[li];
        let have = 0;
        let done = 0;
        if (a) for (let k = 0; k < cov.length; k++) {
          if (cov[k] !== 1 || a[k] <= 0) continue;
          have += a[k];
          done += a[k] * (R[k] >= CLEAN_AT ? 1 : R[k] / CLEAN_AT);
        }
        if (have <= 0 || this.optional[li]) {
          this.done[li] = have <= 0 ? 1 : done / have; // only on hidden texels / does not count (no putty brush yet)
          continue;
        }
        wSum += LAYERS[li].weight;
        wDone += LAYERS[li].weight * (done / have);
        this.done[li] = done / have;
      }
      total = (1 - wSum) * total + wDone;
    }
    this.progress = total;
    return total;
  }
}
