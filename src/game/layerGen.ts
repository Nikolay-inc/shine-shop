// Where the spot layers lie on an item (pure functions over the surface raster — no three.js, no DOM; tests in
// tests/layerGen.test.ts):
//   cobwebs — in the nooks: texels seen from few of the visibility directions;
//   stickers — 1–3 paper rectangles on flat, open spots (normals of the low-res samples barely turn under them);
//   peeling — the front of a sticker moves along the finger's direction by the distance the finger travelled.

/** The part of the surface raster these functions need (see Raster in itemPrep.ts). */
export interface LayerRaster {
  size: number;
  /** Item-space position per texel (xyz). */
  pos: Float32Array;
  /** 0 = empty, 1 = visible surface, 2 = hidden surface. */
  covered: Uint8Array;
  /** One representative texel per low-res block (-1 = none), visible ones only. */
  low: Int32Array;
  /** Unit normal of each low-res representative. */
  lowNrm: Float32Array;
  /** From how many of the visibility directions each texel is seen (0 = never). */
  visDirs: Uint8Array;
  /** Number of visibility directions (visDirs ≤ this). */
  visTotal: number;
}

type V3 = [number, number, number];

export interface Sticker {
  /** Centre on the surface, item space. */
  c: V3;
  /** Unit axes: u — along the text (right), v — up the text, n — out of the surface. */
  u: V3;
  v: V3;
  n: V3;
  /** Half width / half height, item units. */
  hw: number;
  hh: number;
  /** Look (row in the sticker atlas): 0 price tag, 1 «Уценка», 2 lot number. */
  design: number;
  /** Mask texels under the sticker. */
  texels: Int32Array;
}

/** Sticker art cell, px (the atlas has one row per design); corners are rounded with STICKER_CORNER px. */
export const STICKER_CELL = { w: 320, h: 192 };
export const STICKER_CORNER = 22;
export const STICKER_DESIGNS = 3;

/** Small deterministic RNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise 0..1. */
function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of a nook texel k is: 1 = seen from no direction, 0 = seen from all; a little noise breaks it up. */
function nookScore(r: LayerRaster, k: number, so: number) {
  const p = r.pos;
  const closed = 1 - r.visDirs[k] / r.visTotal;
  return closed * 0.8 + 0.2 * noise3(p[k * 3] * 3.1 + so, p[k * 3 + 1] * 3.1 - so, p[k * 3 + 2] * 3.1 + 5.3);
}

/**
 * Cobwebs (0..1 per texel) on about `share` of the visible surface, in the most closed-in places.
 * The threshold is taken from the low-res samples (quantile), like rust.
 */
export function placeWeb(r: LayerRaster, share: number, seed: number): Float32Array {
  const N = r.size * r.size;
  const out = new Float32Array(N);
  if (share <= 0) return out;
  const so = (seed % 997) * 0.41;
  const vals: number[] = [];
  for (let i = 0; i < r.low.length; i++) if (r.low[i] >= 0) vals.push(nookScore(r, r.low[i], so));
  if (!vals.length) return out;
  vals.sort((a, b) => a - b);
  const th = vals[Math.min(vals.length - 1, Math.floor(vals.length * (1 - Math.min(share, 0.9))))];
  for (let k = 0; k < N; k++) {
    if (!r.covered[k]) continue;
    out[k] = smooth(th - 0.02, th + 0.04, nookScore(r, k, so));
  }
  return out;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Is the sticker-local point (lu, lv ∈ −1..1) inside the rounded rectangle of the art? */
export function insideSticker(lu: number, lv: number): boolean {
  const { w, h } = STICKER_CELL;
  const x = Math.abs(lu) * (w / 2), y = Math.abs(lv) * (h / 2);
  if (x > w / 2 || y > h / 2) return false;
  const cx = w / 2 - STICKER_CORNER, cy = h / 2 - STICKER_CORNER;
  if (x <= cx || y <= cy) return true;
  return (x - cx) ** 2 + (y - cy) ** 2 <= STICKER_CORNER ** 2;
}

/** Sticker-local coordinates of an item-space point: lu, lv (−1..1 inside) and the distance from its plane. */
export function stickerLocal(s: Sticker, x: number, y: number, z: number, out = { lu: 0, lv: 0, d: 0 }) {
  const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
  out.lu = (dx * s.u[0] + dy * s.u[1] + dz * s.u[2]) / s.hw;
  out.lv = (dx * s.v[0] + dy * s.v[1] + dz * s.v[2]) / s.hh;
  out.d = dx * s.n[0] + dy * s.n[1] + dz * s.n[2];
  return out;
}

/** Low-res samples in a uniform grid, for "is there surface near this point" queries. */
function lowGrid(r: LayerRaster, cell: number) {
  const map = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => ((Math.floor(x / cell) + 512) * 1024 + (Math.floor(y / cell) + 512)) * 1024 + (Math.floor(z / cell) + 512);
  for (let i = 0; i < r.low.length; i++) {
    const k = r.low[i];
    if (k < 0) continue;
    const kk = key(r.pos[k * 3], r.pos[k * 3 + 1], r.pos[k * 3 + 2]);
    let a = map.get(kk);
    if (!a) map.set(kk, (a = []));
    a.push(i);
  }
  /** Is there a low-res sample within `rad` (≤ cell) of the point that `hit` accepts? */
  return (x: number, y: number, z: number, rad: number, hit: (i: number) => boolean): boolean => {
    const fx = Math.floor(x / cell), fy = Math.floor(y / cell), fz = Math.floor(z / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const list = map.get(((fx + a + 512) * 1024 + (fy + b + 512)) * 1024 + (fz + c + 512));
      if (!list) continue;
      for (const i of list) {
        const k = r.low[i];
        const dx = r.pos[k * 3] - x, dy = r.pos[k * 3 + 1] - y, dz = r.pos[k * 3 + 2] - z;
        if (dx * dx + dy * dy + dz * dz <= rad * rad && hit(i)) return true;
      }
    }
    return false;
  };
}

/**
 * `count` stickers of half width `hw` on flat, open spots: the surface under the whole rectangle (its edges included)
 * faces the same way within ~30°, is seen from many directions, is not the bottom, and the stickers do not overlap. Fewer are placed
 * if the item has no room (at least one whenever there is any flat spot).
 */
export function placeStickers(r: LayerRaster, count: number, hw: number, seed: number, face?: V3): Sticker[] {
  const out: Sticker[] = [];
  if (count <= 0) return out;
  const rand = rng(seed * 7919 + 17);
  const hh = hw * 0.6;
  const near = lowGrid(r, hw * 1.25);
  const lowN = (i: number): V3 => [r.lowNrm[i * 3], r.lowNrm[i * 3 + 1], r.lowNrm[i * 3 + 2]];
  // candidates: open low-res samples, in random order
  const cand: number[] = [];
  for (let i = 0; i < r.low.length; i++) if (r.low[i] >= 0 && r.visDirs[r.low[i]] >= r.visTotal * 0.3) cand.push(i);
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  // `face` (towards the player in the start pose): spots on that side first, still a little random
  if (face) {
    const key = new Map(cand.map((i) => [i, r.lowNrm[i * 3] * face[0] + r.lowNrm[i * 3 + 1] * face[1] + r.lowNrm[i * 3 + 2] * face[2] + rand() * 0.6]));
    cand.sort((a, b) => key.get(b)! - key.get(a)!);
  }
  const tries = Math.min(cand.length, 400);
  for (let t = 0; t < tries && out.length < count; t++) {
    const i = cand[t];
    const k = r.low[i];
    const c: V3 = [r.pos[k * 3], r.pos[k * 3 + 1], r.pos[k * 3 + 2]];
    const n = norm(lowN(i));
    // not on the bottom: the item stands on it and the player would have to turn it over
    if (n[1] < -0.6) continue;
    if (out.some((s) => Math.hypot(s.c[0] - c[0], s.c[1] - c[1], s.c[2] - c[2]) < (s.hw + hw) * 1.3)) continue;
    // text runs horizontally (up = item +y projected on the surface), tilted a little
    let up: V3 = Math.abs(n[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0];
    up = norm([up[0] - n[0] * dot(up, n), up[1] - n[1] * dot(up, n), up[2] - n[2] * dot(up, n)]);
    const right = cross(up, n);
    const a = (rand() - 0.5) * 0.5;
    const u = norm([right[0] * Math.cos(a) + up[0] * Math.sin(a), right[1] * Math.cos(a) + up[1] * Math.sin(a), right[2] * Math.cos(a) + up[2] * Math.sin(a)]);
    const v = cross(n, u);
    // flat: every edge point and the centre have surface right there, facing the same way
    let ok = true;
    for (const [pu, pv] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const px = c[0] + (u[0] * pu * hw + v[0] * pv * hh) * 0.95;
      const py = c[1] + (u[1] * pu * hw + v[1] * pv * hh) * 0.95;
      const pz = c[2] + (u[2] * pu * hw + v[2] * pv * hh) * 0.95;
      const support = near(px, py, pz, hw * 0.4, (j) => {
        if (r.lowNrm[j * 3] * n[0] + r.lowNrm[j * 3 + 1] * n[1] + r.lowNrm[j * 3 + 2] * n[2] <= 0.85) return false;
        const kj = r.low[j];
        const d = (r.pos[kj * 3] - px) * n[0] + (r.pos[kj * 3 + 1] - py) * n[1] + (r.pos[kj * 3 + 2] - pz) * n[2];
        return Math.abs(d) < hw * 0.3;
      });
      if (!support) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    out.push({ c, u, v, n, hw, hh, design: out.length % STICKER_DESIGNS, texels: new Int32Array(0) });
  }
  // the texels under each sticker: inside the rounded rectangle, close to its plane, facing its way
  const B = r.size / Math.round(Math.sqrt(r.low.length));
  const LOW = Math.round(Math.sqrt(r.low.length));
  const loc = { lu: 0, lv: 0, d: 0 };
  const lists: number[][] = out.map(() => []);
  for (let k = 0; k < r.covered.length; k++) {
    if (!r.covered[k]) continue;
    const x = r.pos[k * 3], y = r.pos[k * 3 + 1], z = r.pos[k * 3 + 2];
    for (let s = 0; s < out.length; s++) {
      const st = out[s];
      const ex = x - st.c[0], ey = y - st.c[1], ez = z - st.c[2];
      if (ex * ex + ey * ey + ez * ez > (st.hw * st.hw) * 1.25 + st.hh * st.hh + 1e-6) continue; // outside its box for sure
      stickerLocal(st, x, y, z, loc);
      if (Math.abs(loc.d) > st.hw * 0.5 || !insideSticker(loc.lu, loc.lv)) continue;
      // facing: the normal of the low-res block this texel is in (the back of a thin item is excluded)
      const bx = Math.floor((k % r.size) / B), by = Math.floor(Math.floor(k / r.size) / B);
      const bi = by * LOW + bx;
      if (r.low[bi] >= 0 && dot(lowN(bi), st.n) < 0.5) continue;
      lists[s].push(k);
      break;
    }
  }
  out.forEach((s, i) => (s.texels = Int32Array.from(lists[i])));
  return out.filter((s) => s.texels.length > 0);
}

/**
 * Peeling order: for each texel of the sticker, how far (item units) the front has to travel along `dir` to reach it,
 * starting from the edge where the pull begins. Returns the distances and the full length.
 */
export function peelOrder(s: Sticker, pos: Float32Array, dir: V3): { at: Float32Array; length: number } {
  const at = new Float32Array(s.texels.length);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < s.texels.length; i++) {
    const k = s.texels[i];
    const t = pos[k * 3] * dir[0] + pos[k * 3 + 1] * dir[1] + pos[k * 3 + 2] * dir[2];
    at[i] = t;
    if (t < lo) lo = t;
    if (t > hi) hi = t;
  }
  for (let i = 0; i < at.length; i++) at[i] -= lo;
  return { at, length: Math.max(1e-6, hi - lo) };
}

/** Projects `d` on the sticker plane and normalizes it (null if it is along the normal). */
export function inPlane(s: Sticker, d: V3): V3 | null {
  const k = dot(d, s.n);
  const p: V3 = [d[0] - s.n[0] * k, d[1] - s.n[1] * k, d[2] - s.n[2] * k];
  const l = Math.hypot(p[0], p[1], p[2]);
  return l < 1e-6 ? null : [p[0] / l, p[1] / l, p[2] / l];
}

export interface Crack {
  /** Points along the crack, item space, about CRACK_STEP apart (the hand follows them on the intro). */
  pts: V3[];
  /** Mask texels of the crack line. */
  texels: Int32Array;
  /** The path texel at each of `pts` (filled or not). */
  at: Int32Array;
}

/** Spacing of Crack.pts, item units. */
export const CRACK_STEP = 0.03;

/**
 * `count` cracks: random walks over the mask raster (a slowly turning direction with an occasional kink) on open,
 * visible surface, not on the bottom, preferring the side towards `face`; each about 0.45–0.75 item units long,
 * a line ~2 texels wide. A walk stops at the edge of a UV island (no jumping across seams) and at `avoid` texels
 * (stickers). Too short walks are dropped and another start is tried.
 */
export function placeCracks(r: LayerRaster, count: number, seed: number, face?: V3, avoid?: Float32Array | null): Crack[] {
  const out: Crack[] = [];
  if (count <= 0) return out;
  const S = r.size;
  const rand = rng(seed * 4099 + 31);
  const P = r.pos;
  const LOWS = Math.round(Math.sqrt(r.low.length)), B = S / LOWS;
  // on the outside only: the block normal points away from the item's axis (not the inside of a cup or a funnel)
  const outward = (k: number) => {
    const bi = Math.floor(Math.floor(k / S) / B) * LOWS + Math.floor((k % S) / B);
    if (r.low[bi] < 0) return true;
    const px = P[k * 3], pz = P[k * 3 + 2], l = Math.hypot(px, pz);
    return l < 0.15 || (r.lowNrm[bi * 3] * px + r.lowNrm[bi * 3 + 2] * pz) / l > 0.2;
  };
  const ok = (k: number) => r.covered[k] === 1 && !(avoid && avoid[k] > 0) && r.visDirs[k] >= r.visTotal * 0.25 && outward(k);
  const d3 = (a: number, b: number) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  const cand: number[] = [];
  for (let i = 0; i < r.low.length; i++) {
    const k = r.low[i];
    if (k >= 0 && ok(k) && r.visDirs[k] >= r.visTotal * 0.4 && Math.abs(r.lowNrm[i * 3 + 1]) < 0.6) cand.push(i);
  }
  // the side towards the player first; the walls rather than the shoulders
  const key = new Map(cand.map((i) => [i, (face ? r.lowNrm[i * 3] * face[0] + r.lowNrm[i * 3 + 2] * face[2] : 0) - Math.abs(r.lowNrm[i * 3 + 1]) + rand() * 0.9]));
  cand.sort((a, b) => key.get(b)! - key.get(a)!);
  const used = new Uint8Array(S * S);
  for (let t = 0; t < Math.min(cand.length, 300) && out.length < count; t++) {
    const k0 = r.low[cand[t]];
    if (out.some((c) => Math.hypot(c.pts[0][0] - P[k0 * 3], c.pts[0][1] - P[k0 * 3 + 1], c.pts[0][2] - P[k0 * 3 + 2]) < 0.35)) continue;
    // texel spacing here: a step farther than a few of these crosses a UV seam
    const nb = k0 % S < S - 1 && r.covered[k0 + 1] ? k0 + 1 : k0 - 1;
    const jump = Math.max(0.02, 5 * d3(k0, nb));
    const target = 0.8 + 0.4 * rand(); // along the texel staircase: ~0.6–0.9 item units as the crow flies
    let x = (k0 % S) + 0.5, y = Math.floor(k0 / S) + 0.5;
    let th = rand() * Math.PI * 2;
    let prev = k0, len = 0, since = 0;
    const path = [k0];
    const pts: V3[] = [[P[k0 * 3], P[k0 * 3 + 1], P[k0 * 3 + 2]]];
    const at = [k0];
    for (let step = 0; step < 3000 && len < target; step++) {
      th += (rand() - 0.5) * 0.3;
      if (rand() < 0.03) th += (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.5);
      let next = -1;
      for (const turn of [0, 0.5, -0.5, 1, -1]) {
        const a = th + turn;
        const nx = x + Math.cos(a) * 0.7, ny = y + Math.sin(a) * 0.7;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const k = Math.floor(ny) * S + Math.floor(nx);
        if (k !== prev && (!ok(k) || used[k] || d3(prev, k) > jump)) continue;
        th = a;
        x = nx;
        y = ny;
        next = k;
        break;
      }
      if (next < 0) break;
      if (next === prev) continue;
      const d = d3(prev, next);
      len += d;
      since += d;
      prev = next;
      path.push(next);
      if (since >= CRACK_STEP) {
        since = 0;
        pts.push([P[next * 3], P[next * 3 + 1], P[next * 3 + 2]]);
        at.push(next);
      }
    }
    if (len < 0.35) continue;
    // the line: the path and a texel around it (≈ 3 texels wide)
    const set = new Set<number>();
    for (const k of path) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = k + dy * S + dx;
        if (n >= 0 && n < S * S && r.covered[n] === 1 && !(avoid && avoid[n] > 0) && d3(k, n) < jump) set.add(n);
      }
    }
    for (const k of set) used[k] = 1;
    out.push({ pts, texels: Int32Array.from(set), at: Int32Array.from(at) });
  }
  return out;
}
