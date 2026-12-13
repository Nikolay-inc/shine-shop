import { beforeAll, describe, expect, it } from 'vitest';
import { AUTO_FINISH, LAYERS, PEELED, itemLayers, type ItemDef } from '../src/core';
import type { Cleaner as CleanerT } from '../src/game/cleaner';
import { GRID, type Raster } from '../src/game/itemPrep';
import { placeStickers } from '../src/game/layerGen';

// the cleaner draws its masks into 2D canvases: a minimal stand-in is enough here (node has no DOM)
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

/** A flat plate z = 0 from −0.9 to 0.9, all visible; the left fifth is a nook (seen from few directions). */
function plate(): Raster {
  const S = 64, LOW = 16, B = S / LOW, N = S * S;
  const pos = new Float32Array(N * 3);
  const covered = new Uint8Array(N).fill(1);
  const visDirs = new Uint8Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    pos[k * 3] = ((x + 0.5) / S) * 1.8 - 0.9;
    pos[k * 3 + 1] = ((y + 0.5) / S) * 1.8 - 0.9;
    visDirs[k] = pos[k * 3] < -0.54 ? 3 : 20;
  }
  const low = new Int32Array(LOW * LOW);
  const lowNrm = new Float32Array(LOW * LOW * 3);
  for (let b = 0; b < LOW * LOW; b++) {
    low[b] = Math.floor(b / LOW) * B * S + (b % LOW) * B;
    lowNrm[b * 3 + 2] = 1;
  }
  // spatial hash like buildRaster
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
  return { size: S, pos, covered, cellStart, cellItems, low, lowNrm, lowCount: LOW * LOW, visibleCount: N, coveredCount: N, overlapCount: 0, overlap: new Uint8Array(N), visDirs, visTotal: 40 };
}

const item = (layers: ItemDef['layers']): ItemDef => ({ id: 't', price: 1, layers, unlockAt: 0, sizeCm: 10, shape: 'cup', look: 'clay', collection: 'tea' });
const li = (id: string) => LAYERS.findIndex((l) => l.id === id);

/** Rubs the whole plate (all 'rub' layers and the sticky trace) `passes` times. */
function rubAll(c: CleanerT, r: Raster, passes: number) {
  c.rates.fill(0);
  for (const l of LAYERS) if (l.gesture === 'rub' || l.residue) c.rates[LAYERS.indexOf(l)] = 1;
  for (let p = 0; p < passes; p++) for (let x = -0.9; x <= 0.9; x += 0.05) for (let y = -0.9; y <= 0.9; y += 0.05) c.dab(x, y, 0, 0.08);
  void r;
}

describe('cleaner with cobwebs and stickers', async () => {
  const { Cleaner } = await import('../src/game/cleaner');
  const { placeWeb } = await import('../src/game/layerGen');

  it('rubbing alone cannot reach the auto-finish while cobwebs are left; a sweep takes them', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const web = placeWeb(r, 0.2, 1);
    c.reset(r, itemLayers(item({ dust: 1, web: 0.2 })), { web });
    rubAll(c, r, 2);
    const p = c.computeProgress();
    expect(p).toBeLessThan(AUTO_FINISH);
    expect(p).toBeCloseTo(1 - LAYERS[li('web')].weight, 2);
    expect(c.layerDone('web')).toBe(0);
    // sweeping: only the web rate
    c.rates.fill(0);
    c.rates[li('web')] = 1;
    for (let x = -0.9; x <= 0.9; x += 0.05) for (let y = -0.9; y <= 0.9; y += 0.05) c.dab(x, y, 0, 0.1);
    expect(c.computeProgress()).toBeGreaterThan(AUTO_FINISH);
    expect(c.layerDone('web')).toBe(1);
  });

  it('a sticker peels along the pull by the distance travelled; its trace is rubbed only after peeling', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const stickers = placeStickers(r, 1, 0.3, 4);
    expect(stickers.length).toBe(1);
    const s = stickers[0];
    const amount = new Float32Array(r.size * r.size);
    for (const k of s.texels) amount[k] = 1;
    c.reset(r, itemLayers(item({ dust: 1, sticker: 1 })), { sticker: amount }, stickers);
    // rubbing over the paper does not take it
    rubAll(c, r, 3);
    c.computeProgress();
    expect(c.layerDone('sticker')).toBe(0);
    expect(c.computeProgress()).toBeLessThan(AUTO_FINISH);
    // take hold at the left edge and pull right: half the length → about half the paper
    expect(c.stickerAt(s.c[0], s.c[1], 0)).toBe(0);
    const start = [s.c[0] - s.u[0] * s.hw * 0.9, s.c[1] - s.u[1] * s.hw * 0.9, 0];
    c.peelBegin(0, start[0], start[1], 0);
    const step = s.hw * 0.1;
    let res = c.peelMove({ x: start[0] + s.u[0] * step * 3, y: start[1] + s.u[1] * step * 3, z: 0 }, step * 3);
    expect(res).toBe('moved');
    for (let i = 0; i < 5; i++) res = c.peelMove(null, step);
    expect(c.peelShare).toBeGreaterThan(0.35);
    expect(c.peelShare).toBeLessThan(0.75);
    c.computeProgress();
    const half = c.layerDone('sticker');
    expect(half).toBeGreaterThan(0.1);
    expect(half).toBeLessThan(PEELED / 0.8);
    // letting go keeps it; the next pull finishes it
    c.peelEnd();
    expect(c.stickerAt(s.c[0], s.c[1], 0)).toBe(0);
    c.peelBegin(0, start[0], start[1], 0);
    res = c.peelMove({ x: start[0] + s.u[0] * step * 3, y: start[1] + s.u[1] * step * 3, z: 0 }, step * 3);
    for (let i = 0; i < 40 && res !== 'done'; i++) res = c.peelMove(null, step);
    expect(res).toBe('done');
    expect(c.stickerAt(s.c[0], s.c[1], 0)).toBe(-1);
    c.computeProgress();
    // the paper is gone, the sticky trace is left (peeled = PEELED of the way)
    expect(c.layerDone('sticker')).toBeCloseTo(PEELED / 0.8, 2);
    // now rubbing takes the trace off, and the item can finish
    rubAll(c, r, 4);
    expect(c.computeProgress()).toBeGreaterThan(AUTO_FINISH);
    expect(c.layerDone('sticker')).toBe(1);
  });

  it('the auto-finish sweep (fillAll) clears every layer', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const stickers = placeStickers(r, 2, 0.2, 2);
    const amount = new Float32Array(r.size * r.size);
    for (const st of stickers) for (const k of st.texels) amount[k] = 1;
    c.reset(r, itemLayers(item({ dust: 1, rust: 0.3, web: 0.2, sticker: 2 })), { web: placeWeb(r, 0.2, 3), sticker: amount, rust: new Float32Array(r.size * r.size).fill(0.5) }, stickers);
    expect(c.computeProgress()).toBeLessThan(0.05);
    c.fillAll(1);
    expect(c.computeProgress()).toBeCloseTo(1, 5);
  });

  it('points the hand at what is left of a layer', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const web = placeWeb(r, 0.2, 1);
    c.reset(r, itemLayers(item({ dust: 1, web: 0.2 })), { web });
    const spots = c.layerSpots('web', { x: 0, y: 0, z: 1 });
    expect(spots.length).toBeGreaterThan(0);
    for (const p of spots) expect(p.x).toBeLessThan(-0.45); // in the nook
    expect(c.layerDirection('web')).not.toBeNull();
  });
});

describe('cleaner with cracks', async () => {
  const { Cleaner } = await import('../src/game/cleaner');

  /** A straight crack along y = 0.3 from x = −0.6 to 0.6 (texels within one texel of the line). */
  function crackOn(r: Raster) {
    const S = r.size;
    const texels: number[] = [];
    const pts: [number, number, number][] = [];
    const at: number[] = [];
    for (let k = 0; k < S * S; k++) {
      const x = r.pos[k * 3], y = r.pos[k * 3 + 1];
      if (Math.abs(y - 0.3) < 0.03 && x > -0.6 && x < 0.6) texels.push(k);
    }
    for (let x = -0.58; x <= 0.58; x += 0.03) {
      const k = texels.reduce((b, t) => (Math.hypot(r.pos[t * 3] - x, r.pos[t * 3 + 1] - 0.3) < Math.hypot(r.pos[b * 3] - x, r.pos[b * 3 + 1] - 0.3) ? t : b), texels[0]);
      pts.push([r.pos[k * 3], r.pos[k * 3 + 1], 0]);
      at.push(k);
    }
    const amount = new Float32Array(S * S);
    for (const k of texels) amount[k] = 1;
    return { crack: { pts, texels: Int32Array.from(texels), at: Int32Array.from(at) }, amount };
  }

  it('rubbing never fills a crack; with the brush owned the item waits for the putty along the line', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const { crack, amount } = crackOn(r);
    c.reset(r, itemLayers(item({ dust: 1, crack: 1 })), { crack: amount }, [], [crack]);
    rubAll(c, r, 3);
    expect(c.computeProgress()).toBeCloseTo(1 - LAYERS[li('crack')].weight, 2);
    expect(c.computeProgress()).toBeLessThan(AUTO_FINISH);
    expect(c.crackAt(0, 0.3, 0, 0.1)).toBe(true);
    expect(c.crackAt(0, -0.5, 0, 0.1)).toBe(false);
    // putty dabs off the line fill nothing
    c.rates.fill(0);
    c.rates[li('crack')] = 1;
    for (let x = -0.6; x <= 0.6; x += 0.02) c.dab(x, -0.2, 0, 0.11);
    c.computeProgress();
    expect(c.layerDone('crack')).toBe(0);
    // along the line: filled, the item can finish
    for (let x = -0.6; x <= 0.6; x += 0.02) c.dab(x, 0.3, 0, 0.11);
    expect(c.computeProgress()).toBeGreaterThan(0.99);
    expect(c.gestureDone('crack')).toBe(true);
    expect(c.crackAt(0, 0.3, 0, 0.1)).toBe(false);
  });

  it('without the brush (optional) cracks do not count, and the auto-finish fills them', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const { crack, amount } = crackOn(r);
    c.reset(r, itemLayers(item({ dust: 1, crack: 1 })), { crack: amount }, [], [crack]);
    c.optional[li('crack')] = 1;
    rubAll(c, r, 3);
    expect(c.computeProgress()).toBeGreaterThan(0.99);
    c.fillAll(1);
    c.optional[li('crack')] = 0;
    c.computeProgress();
    expect(c.layerDone('crack')).toBe(1);
  });

  it('the hand path is the unfilled part of the crack, in order', () => {
    const r = plate();
    const c = new Cleaner(r.size);
    const { crack, amount } = crackOn(r);
    c.reset(r, itemLayers(item({ dust: 1, crack: 1 })), { crack: amount }, [], [crack]);
    const full = c.crackPath({ x: 0, y: 0, z: 1 })!;
    expect(full.length).toBe(crack.pts.length);
    c.rates.fill(0);
    c.rates[li('crack')] = 1;
    for (let x = -0.6; x <= 0; x += 0.02) c.dab(x, 0.3, 0, 0.11);
    const rest = c.crackPath({ x: 0, y: 0, z: 1 })!;
    expect(rest.length).toBeLessThan(full.length * 0.6);
    expect(rest.every((p) => p[0] > -0.1)).toBe(true);
    for (let i = 1; i < rest.length; i++) expect(rest[i][0]).toBeGreaterThan(rest[i - 1][0]);
  });
});
