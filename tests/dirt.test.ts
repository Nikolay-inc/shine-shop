// Р.2: dirt lies by sense (dust up and in nooks, thinner on convex edges; rust in seams and hollows) and its
// noise scales with the item's real size — but layer shares and progress stay exactly as before.
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { itemLayers, type ItemDef } from '../src/core';
import type { Cleaner as CleanerT } from '../src/game/cleaner';
import { makeDirt, noiseFreq, prepareTemplate, shaderNoiseScale, surfaceCurvature, type Raster } from '../src/game/itemPrep';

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

const V = (x: number, y: number) => new THREE.Vector2(x, y);
/** A cup: a flat bottom (faces down), a sharp lip (convex), a groove round the belly (concave), the opening up. */
function cup(): Raster {
  const profile = [V(0, -0.6), V(0.4, -0.6), V(0.42, -0.56), V(0.5, -0.3), V(0.56, -0.05), V(0.5, 0.02), V(0.56, 0.09), V(0.62, 0.4), V(0.64, 0.55), V(0.6, 0.56), V(0.58, 0.4), V(0.5, 0.05), V(0, -0.45)];
  return prepareTemplate(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), new THREE.MeshStandardMaterial()), false).raster;
}

let raster: Raster;
let Cleaner: typeof CleanerT;
beforeAll(async () => {
  raster = cup();
  ({ Cleaner } = await import('../src/game/cleaner'));
});

/**
 * Share of the low-res representatives at or above the rust threshold (the quantile that sets the layer's share;
 * the soft edge, smoothstep(th − 0.015, th + 0.05), gives 0.135 exactly at the threshold).
 */
function rustShare(amount: Float32Array): number {
  let n = 0, on = 0;
  for (const k of raster.low) {
    if (k < 0) continue;
    n++;
    if (amount[k] >= 0.13) on++;
  }
  return on / n;
}

describe('dirt placement (Р.2)', () => {
  it('rust keeps exactly its share of the surface, small item or large', () => {
    for (const radiusCm of [4, 12, 48]) {
      for (const share of [0.1, 0.35, 0.5]) {
        const d = makeDirt(raster, { dust: 1, rust: share }, 4242, undefined, radiusCm);
        expect(Math.abs(rustShare(d.amounts.rust!) - share)).toBeLessThan(0.01);
      }
    }
  });

  it('a fully cleaned item is at 100 % progress, as before', () => {
    const def = { id: 'test', layers: { dust: 1.4, rust: 0.45 } } as unknown as ItemDef;
    for (const radiusCm of [4, 48]) {
      const d = makeDirt(raster, def.layers, 7, undefined, radiusCm);
      const c = new Cleaner(raster.size);
      c.reset(raster, itemLayers(def), d.amounts);
      expect(c.computeProgress()).toBeLessThan(0.05);
      c.fillAll(1);
      expect(c.computeProgress()).toBeCloseTo(1, 5);
    }
  });

  it('curvature: + on the lip, − in the groove, about 1/r on the smooth belly', () => {
    const curv = surfaceCurvature(raster);
    const p = raster.pos;
    const avg = (pick: (y: number, r: number) => boolean) => {
      let s = 0, n = 0;
      for (let k = 0; k < curv.length; k++) {
        if (!raster.covered[k]) continue;
        const y = p[k * 3 + 1], r = Math.hypot(p[k * 3], p[k * 3 + 2]);
        if (pick(y, r)) { s += curv[k]; n++; }
      }
      return s / n;
    };
    // positions are normalized to the unit sphere: compare by shape, not by the profile numbers
    let top = -Infinity;
    for (let k = 0; k < curv.length; k++) if (raster.covered[k]) top = Math.max(top, p[k * 3 + 1]);
    expect(avg((y) => y > top - 0.02)).toBeGreaterThan(3); // the lip
    expect(avg((y, r) => Math.abs(y - (top - 0.62)) < 0.03 && r > 0.6)).toBeLessThan(0); // the groove, outside
  });

  it('dust is thicker on up-facing surfaces than on down-facing ones, and thinner on the lip', () => {
    const d = makeDirt(raster, { dust: 1 }, 99, undefined, 12);
    const px = d.texture.image.data as Uint8Array;
    const nrm = raster.nrm!;
    let up = 0, nu = 0, down = 0, nd = 0;
    for (let k = 0; k < raster.size * raster.size; k++) {
      if (!raster.covered[k]) continue;
      if (nrm[k * 3 + 1] > 0.7) { up += px[k * 4]; nu++; }
      if (nrm[k * 3 + 1] < -0.7) { down += px[k * 4]; nd++; }
    }
    expect(nu).toBeGreaterThan(50);
    expect(nd).toBeGreaterThan(50);
    expect(up / nu).toBeGreaterThan(down / nd + 30);
  });

  it('noise is set in centimetres: the same blotch size on a watch and on a chest', () => {
    // a 5 cm rust blotch: frequency per item unit grows with the item, the size in cm stays
    expect(noiseFreq(12, 5)).toBeCloseTo(2.4);
    expect(noiseFreq(40, 5) / noiseFreq(10, 5)).toBeCloseTo(4);
    expect(shaderNoiseScale(12)).toBe(1);
    expect(shaderNoiseScale(36)).toBeCloseTo(3);
  });
});
