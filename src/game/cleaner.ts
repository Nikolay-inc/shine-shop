// Cleaning masks: two 512² canvas textures sampled by the dirt shader.
//   mask 0: R = dust removed, G = rust removed;  mask 1: R = web removed, G = sticker removed, B = crack removed.
// Alpha is always 255 (putImageData with transparency would alter the values).
// The brush is 3D: every surface texel within the tool radius of the touched point gets cleaned, so UV seams,
// fragmented UV islands and nooks next to the touched surface behave naturally on any model.
// Progress: surface layers (dust, rust) per texel as before; each spot layer (web, sticker, crack) is `weight` of the whole.
import * as THREE from 'three';
import { LAYERS, type LayerDef, type LayerId } from '../core';
import { GRID, type Raster } from './itemPrep';

/** Removed ≥ 80 % counts as clean — the shader shows no dirt from that point either. */
const CLEAN_AT = 0.8;
const NL = LAYERS.length;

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
  private raster: Raster | null = null;
  /** Removal per dab, by layer index (set by the caller before dab()). */
  readonly rates = new Float32Array(NL);
  progress = 0;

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
  reset(raster: Raster, layers: readonly LayerDef[], amounts: LayerAmounts) {
    this.raster = raster;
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

  /** Is this layer on the current item? */
  has(id: LayerId): boolean {
    return this.active.some((i) => LAYERS[i].id === id);
  }

  /** One brush dab at item-space point (x, y, z): removes `rates[layer]` (0..1) at the centre. Hot path — no closures. */
  dab(x: number, y: number, z: number, radius: number) {
    const r = this.raster;
    if (!r) return;
    const pos = r.pos, start = r.cellStart, items = r.cellItems, act = this.active, rates = this.rates;
    const actR = this.actRemoved, actImg = this.actImg, actCh = this.actCh, na = act.length;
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
        const f = t < 0.5 ? t * 2 : 1; // soft edge, flat centre
        for (let a = 0; a < na; a++) {
          const rate = rates[act[a]];
          if (rate <= 0) continue;
          const R = actR[a];
          const nv = R[k] + rate * f;
          R[k] = nv > 1 ? 1 : nv;
          actImg[a][k * 4 + actCh[a]] = (R[k] * 255) | 0;
          touched = true;
        }
      }
    }
    if (touched) for (const li of act) if (rates[li] > 0) this.masks[LAYERS[li].mask].dirty = true;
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
      else if (a) spot += a[k] * (1 - c) * 4;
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
        if (have <= 0) continue; // the layer ended up on hidden texels only
        wSum += LAYERS[li].weight;
        wDone += LAYERS[li].weight * (done / have);
      }
      total = (1 - wSum) * total + wDone;
    }
    this.progress = total;
    return total;
  }
}
