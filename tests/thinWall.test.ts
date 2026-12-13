// Б18: rubbing the outer side of a thin wall (a cup) must not clean the inner side right behind it, and back.
import { beforeAll, describe, expect, it } from 'vitest';
import { LAYERS, itemLayers, type ItemDef } from '../src/core';
import type { Cleaner as CleanerT } from '../src/game/cleaner';
import * as THREE from 'three';
import { GRID, prepareTemplate, surfaceNormal, type Raster } from '../src/game/itemPrep';

beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData() {} }),
      addEventListener() {},
    }),
  };
});

const WALL = 0.02;

/**
 * A thin two-sided wall: the left half of the mask is the outer side z = +WALL/2 (normal +z), the right half the
 * inner side z = −WALL/2 (normal −z); both cover x, y in −0.9…0.9. Texel (x, y) on the outer side mirrors (x + S/2, y).
 */
function shell(): Raster & { nrm: Float32Array } {
  const S = 64, H = S / 2, N = S * S;
  const pos = new Float32Array(N * 3);
  const nrm = new Float32Array(N * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    const outer = x < H;
    pos[k * 3] = (((x % H) + 0.5) / H) * 1.8 - 0.9;
    pos[k * 3 + 1] = ((y + 0.5) / S) * 1.8 - 0.9;
    pos[k * 3 + 2] = outer ? WALL / 2 : -WALL / 2;
    nrm[k * 3 + 2] = outer ? 1 : -1;
  }
  return rebuildHash({
    size: S, pos, nrm, covered: new Uint8Array(N).fill(1), cellStart: new Int32Array(0), cellItems: new Int32Array(0), low: new Int32Array(0), lowNrm: new Float32Array(0), lowCount: 0,
    visibleCount: N, coveredCount: N, overlapCount: 0, overlap: new Uint8Array(N), visDirs: new Uint8Array(N).fill(20), visTotal: 40,
  });
}

/** Spatial hash for the brush, like buildRaster. */
function rebuildHash(r: Raster & { nrm: Float32Array }): Raster & { nrm: Float32Array } {
  const pos = r.pos, N = r.size * r.size;
  const { min, cell, dim } = GRID;
  const cellOf = (k: number) => {
    const c = (v: number) => Math.min(dim - 1, Math.max(0, Math.floor((v - min) / cell)));
    return (c(pos[k * 3 + 2]) * dim + c(pos[k * 3 + 1])) * dim + c(pos[k * 3]);
  };
  const cells = dim ** 3;
  const count = new Int32Array(cells + 1);
  for (let k = 0; k < N; k++) count[cellOf(k) + 1]++;
  for (let i = 0; i < cells; i++) count[i + 1] += count[i];
  const cellStart = count.slice();
  const fill = count.slice(0, cells);
  const cellItems = new Int32Array(N);
  for (let k = 0; k < N; k++) cellItems[fill[cellOf(k)]++] = k;
  return { ...r, cellStart, cellItems };
}

const item: ItemDef = { id: 't', price: 1, layers: { dust: 1 }, unlockAt: 0, sizeCm: 10, shape: 'cup', look: 'clay', collection: 'tea' };
const DUST = LAYERS.findIndex((l) => l.id === 'dust');
/** The largest real brush: washer radius × BRUSH_SCALE ≈ 0.21 (the wall is ten times thinner). */
const RADIUS = 0.21;

/** Dust removed on the outer and on the inner side (sum over texels), read back through the mask image. */
function removedBySide(c: CleanerT, r: Raster) {
  const img = (c as unknown as { actImg: Uint8ClampedArray[] }).actImg[0];
  let outer = 0, inner = 0;
  for (let k = 0; k < r.size * r.size; k++) {
    const v = img[k * 4] / 255;
    if (k % r.size < r.size / 2) outer += v;
    else inner += v;
  }
  return { outer, inner };
}

describe('thin wall (Б18)', async () => {
  const { Cleaner } = await import('../src/game/cleaner');

  function cleaner(r: Raster) {
    const c = new Cleaner(r.size);
    c.reset(r, itemLayers(item), {});
    c.rates.fill(0);
    c.rates[DUST] = 1;
    return c;
  }

  it('a dab on the outer side cleans no texel of the inner side', () => {
    const r = shell();
    const c = cleaner(r);
    c.hitNormal.set([0, 0, 1]);
    for (let i = 0; i < 5; i++) c.dab(0, 0, WALL / 2, RADIUS);
    const s = removedBySide(c, r);
    expect(s.outer).toBeGreaterThan(20);
    expect(s.inner).toBe(0);
  });

  it('a dab on the inner side cleans no texel of the outer side', () => {
    const r = shell();
    const c = cleaner(r);
    c.hitNormal.set([0, 0, -1]);
    for (let i = 0; i < 5; i++) c.dab(0.3, -0.2, -WALL / 2, RADIUS);
    const s = removedBySide(c, r);
    expect(s.inner).toBeGreaterThan(20);
    expect(s.outer).toBe(0);
  });

  it('the polishing rag does not shine the other side of the wall either (3.4)', () => {
    const r = shell();
    const c = cleaner(r);
    c.polishReset();
    c.hitNormal.set([0, 0, 1]);
    for (let i = 0; i < 5; i++) c.polishDab(0, 0, WALL / 2, 0.3, 0.3);
    const img = (c as unknown as { masks: { img: { data: Uint8ClampedArray } }[] }).masks[0].img.data;
    let outer = 0, inner = 0;
    for (let k = 0; k < r.size * r.size; k++) {
      const v = img[k * 4 + 2] / 255;
      if (k % r.size < r.size / 2) outer += v;
      else inner += v;
    }
    expect(outer).toBeGreaterThan(20);
    expect(inner).toBe(0);
  });

  it('without the hit normal the brush goes through the wall (what the bug was)', () => {
    const r = shell();
    const c = cleaner(r);
    for (let i = 0; i < 5; i++) c.dab(0, 0, WALL / 2, RADIUS);
    const s = removedBySide(c, r);
    expect(s.inner).toBeGreaterThan(0.9 * s.outer);
  });

  it('each side cleans fully from its own side: nothing becomes unreachable', () => {
    const r = shell();
    const c = cleaner(r);
    const sweep = (z: number, nz: number) => {
      c.hitNormal.set([0, 0, nz]);
      for (let p = 0; p < 3; p++) for (let x = -0.9; x <= 0.9; x += 0.05) for (let y = -0.9; y <= 0.9; y += 0.05) c.dab(x, y, z, 0.14);
    };
    sweep(WALL / 2, 1);
    expect(c.computeProgress()).toBeCloseTo(0.5, 2);
    sweep(-WALL / 2, -1);
    expect(c.computeProgress()).toBeCloseTo(1, 5);
  });

  it('in front of the touched surface the normal does not matter: the inner rim of a lens frame is cleaned from the glass', () => {
    // a lens edge tilted towards the frame (hit normal) and the frame's inner rim rising above it, facing the lens centre
    const r = shell();
    const S = r.size, H = S / 2;
    for (let y = 0; y < S; y++) for (let x = H; x < S; x++) {
      const k = y * S + x;
      r.pos[k * 3] = 0.02;
      r.pos[k * 3 + 2] = ((x - H + 0.5) / H) * 0.1; // 0…0.1 above the glass
      r.nrm.set([-1, 0, 0], k * 3);
    }
    const c = new Cleaner(S);
    // the spatial hash must match the new positions
    const r2 = rebuildHash(r);
    c.reset(r2, itemLayers(item), {});
    c.rates.fill(0);
    c.rates[DUST] = 1;
    const tilt = [0.5, 0, Math.sqrt(0.75)];
    c.hitNormal.set(tilt);
    for (let i = 0; i < 5; i++) c.dab(0, 0, 0, RADIUS);
    expect(removedBySide(c, r2).inner).toBeGreaterThan(20);
  });

  it('a real thin-walled cup: rubbing the outside leaves the inside of the wall dirty, and the inside cleans on its own', () => {
    // the procedural cup's body (wall ≈ 0.05 after normalizing, brush up to 0.21), through the real raster and normals
    const V = (x: number, y: number) => new THREE.Vector2(x, y);
    const profile = [V(0, -0.5), V(0.36, -0.5), V(0.4, -0.45), V(0.38, -0.4), V(0.55, -0.25), V(0.66, 0.2), V(0.7, 0.5), V(0.64, 0.5), V(0.6, 0.2), V(0.5, -0.24), V(0, -0.3)];
    const t = prepareTemplate(new THREE.Mesh(new THREE.LatheGeometry(profile, 48), new THREE.MeshStandardMaterial()), false);
    const r = t.raster;
    expect(r.nrm).toBeDefined();
    const mesh = new THREE.Mesh(t.geos[0].geo);
    const ray = new THREE.Raycaster();
    const pick = (origin: THREE.Vector3, dir: THREE.Vector3) => {
      ray.set(origin, dir.normalize());
      const h = ray.intersectObject(mesh, false)[0];
      expect(h).toBeDefined();
      const n = surfaceNormal(mesh.geometry, h.face!.a, h.face!.b, h.face!.c, h.point, new THREE.Vector3());
      return { p: h.point.clone(), n };
    };
    const c = new Cleaner(r.size);
    c.reset(r, itemLayers(item), {});
    c.rates.fill(0);
    c.rates[DUST] = 1;
    const img = (c as unknown as { actImg: Uint8ClampedArray[] }).actImg[0];
    const dab = (h: { p: THREE.Vector3; n: THREE.Vector3 }) => {
      c.hitNormal.set([h.n.x, h.n.y, h.n.z]);
      for (let i = 0; i < 5; i++) c.dab(h.p.x, h.p.y, h.p.z, RADIUS);
    };
    // the outer side, from outside; the inner side right behind it, from above through the opening
    const out = pick(new THREE.Vector3(3, 0, 0), new THREE.Vector3(-1, 0, 0));
    const top = new THREE.Vector3(0, 3, 0);
    const inn = pick(top, new THREE.Vector3(out.p.x - 0.08, out.p.y, 0).sub(top));
    const wall = Math.hypot(out.p.x, out.p.z) - Math.hypot(inn.p.x, inn.p.z);
    expect(wall).toBeGreaterThan(0.01);
    expect(wall).toBeLessThan(RADIUS / 2);
    expect(Math.abs(out.p.y - inn.p.y)).toBeLessThan(0.05);
    expect(out.n.dot(inn.n)).toBeLessThan(-0.5);
    // texels within 0.04 of each point, on its side of the wall (by the distance from the axis)
    const mid = Math.hypot(out.p.x, out.p.z) - wall / 2;
    const near = (h: { p: THREE.Vector3 }, outer: boolean) => {
      const ks: number[] = [];
      for (let k = 0; k < r.covered.length; k++) {
        if (!r.covered[k]) continue;
        const x = r.pos[k * 3], y = r.pos[k * 3 + 1], z = r.pos[k * 3 + 2];
        if ((x - h.p.x) ** 2 + (y - h.p.y) ** 2 + (z - h.p.z) ** 2 > 0.04 ** 2) continue;
        if (Math.hypot(x, z) > mid === outer) ks.push(k);
      }
      expect(ks.length).toBeGreaterThan(10);
      return ks;
    };
    const removed = (ks: number[]) => ks.reduce((s, k) => s + img[k * 4], 0) / (255 * ks.length);
    const outside = near(out, true), inside = near(inn, false);
    dab(out);
    expect(removed(outside)).toBeGreaterThan(0.9);
    expect(removed(inside)).toBe(0);
    dab(inn);
    expect(removed(inside)).toBeGreaterThan(0.9);
    // the old brush (no facing test) reached through the wall
    c.restart();
    c.rates[DUST] = 1;
    c.hitNormal.fill(0);
    for (let i = 0; i < 5; i++) c.dab(out.p.x, out.p.y, out.p.z, RADIUS);
    expect(removed(inside)).toBeGreaterThan(0.5);
  });
});
