import { describe, expect, it } from 'vitest';
import { insideSticker, peelOrder, placeCracks, placeStickers, placeWeb, stickerLocal, type LayerRaster } from '../src/game/layerGen';

/**
 * A synthetic raster: a flat plate (z = 0) from −1 to 1, texel (x, y) ↔ point (x, y).
 * `nook(x, y)` — the part seen from few directions; `bumpy` — normals jump around (no flat spot anywhere).
 */
function plate(opts: { nook?: (x: number, y: number) => boolean; bumpy?: boolean } = {}): LayerRaster {
  const S = 64, LOW = 16, B = S / LOW;
  const N = S * S;
  const pos = new Float32Array(N * 3);
  const covered = new Uint8Array(N);
  const visDirs = new Uint8Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    const px = (x + 0.5) / S * 2 - 1, py = (y + 0.5) / S * 2 - 1;
    pos[k * 3] = px;
    pos[k * 3 + 1] = py;
    covered[k] = 1;
    visDirs[k] = opts.nook?.(px, py) ? 3 : 30;
  }
  const low = new Int32Array(LOW * LOW).fill(-1);
  const lowNrm = new Float32Array(LOW * LOW * 3);
  for (let by = 0; by < LOW; by++) for (let bx = 0; bx < LOW; bx++) {
    const b = by * LOW + bx;
    low[b] = by * B * S + bx * B;
    if (opts.bumpy) {
      const a = (bx * 1.7 + by * 2.3) % 6.28;
      lowNrm.set([Math.sin(a) * 0.8, Math.cos(a) * 0.8, 0.6], b * 3);
    } else lowNrm.set([0, 0, 1], b * 3);
  }
  return { size: S, pos, covered, low, lowNrm, visDirs, visTotal: 40 };
}

describe('cobwebs', () => {
  it('lie in the nooks, on about the given share of the surface', () => {
    const r = plate({ nook: (x) => x < -0.6 }); // 20 % of the plate is a nook
    const web = placeWeb(r, 0.15, 3);
    let inNook = 0, outside = 0, nNook = 0, nOut = 0;
    for (let k = 0; k < web.length; k++) {
      if (r.pos[k * 3] < -0.6) { inNook += web[k]; nNook++; } else { outside += web[k]; nOut++; }
    }
    expect(outside / nOut).toBeLessThan(0.01);
    expect(inNook / nNook).toBeGreaterThan(0.5);
    const share = (inNook + outside) / web.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.2);
  });

  it('none when the share is 0', () => {
    expect(placeWeb(plate(), 0, 1).every((v) => v === 0)).toBe(true);
  });
});

describe('stickers', () => {
  it('fit on a flat plate without overlapping, the texels are under the paper', () => {
    const r = plate();
    for (const count of [1, 2, 3]) {
      const st = placeStickers(r, count, 0.22, 5 + count);
      expect(st.length).toBe(count);
      for (let i = 0; i < st.length; i++) {
        const s = st[i];
        expect(s.texels.length).toBeGreaterThan(20);
        const loc = { lu: 0, lv: 0, d: 0 };
        for (const k of s.texels) {
          stickerLocal(s, r.pos[k * 3], r.pos[k * 3 + 1], r.pos[k * 3 + 2], loc);
          expect(insideSticker(loc.lu, loc.lv)).toBe(true);
        }
        for (let j = 0; j < i; j++) for (const k of s.texels) expect(st[j].texels.includes(k)).toBe(false);
        // the whole rectangle is on the plate (flat spot, not hanging over the edge)
        for (const [pu, pv] of [[1, 1], [-1, -1]]) {
          const x = s.c[0] + s.u[0] * pu * s.hw + s.v[0] * pv * s.hh, y = s.c[1] + s.u[1] * pu * s.hw + s.v[1] * pv * s.hh;
          expect(Math.abs(x)).toBeLessThan(1);
          expect(Math.abs(y)).toBeLessThan(1);
        }
      }
    }
  });

  it('are not put where the surface bends', () => {
    expect(placeStickers(plate({ bumpy: true }), 3, 0.22, 1)).toEqual([]);
  });

  it('are not put in nooks', () => {
    expect(placeStickers(plate({ nook: () => true }), 2, 0.22, 1)).toEqual([]);
  });

  it('the same seed gives the same stickers', () => {
    const a = placeStickers(plate(), 2, 0.2, 9), b = placeStickers(plate(), 2, 0.2, 9);
    expect(a.map((s) => s.c)).toEqual(b.map((s) => s.c));
  });
});

describe('peeling', () => {
  it('goes along the pull: half the length peels the half the finger started from', () => {
    const r = plate();
    const [s] = placeStickers(r, 1, 0.25, 2);
    const { at, length } = peelOrder(s, r.pos, s.u);
    expect(length).toBeGreaterThan(s.hw * 1.6);
    expect(length).toBeLessThan(s.hw * 2.1);
    let half = 0;
    for (let i = 0; i < at.length; i++) {
      if (at[i] > length / 2) continue;
      half++;
      // peeled texels are on the side the pull started from (−u)
      const k = s.texels[i];
      const lu = ((r.pos[k * 3] - s.c[0]) * s.u[0] + (r.pos[k * 3 + 1] - s.c[1]) * s.u[1]) / s.hw;
      expect(lu).toBeLessThan(0.15);
    }
    expect(half / at.length).toBeGreaterThan(0.35);
    expect(half / at.length).toBeLessThan(0.65);
    expect(Math.max(...at)).toBeCloseTo(length, 5);
  });
});

describe('cracks', () => {
  it('are long continuous lines on open surface, deterministic, apart from each other and from stickers', () => {
    const r = bigPlate();
    for (const count of [1, 2, 3]) {
      const cr = placeCracks(r, count, 11 + count, [0, 0, 1]);
      expect(cr.length).toBe(count);
      for (const c of cr) {
        let len = 0;
        for (let i = 1; i < c.pts.length; i++) {
          const d = Math.hypot(c.pts[i][0] - c.pts[i - 1][0], c.pts[i][1] - c.pts[i - 1][1], c.pts[i][2] - c.pts[i - 1][2]);
          expect(d).toBeLessThan(0.08); // no jumps
          len += d;
        }
        expect(len).toBeGreaterThan(0.2);
        expect(c.texels.length).toBeGreaterThan(20);
        for (const k of c.texels) expect(r.covered[k]).toBe(1);
      }
      // no texel is shared by two cracks
      const all = cr.flatMap((c) => [...c.texels]);
      expect(new Set(all).size).toBe(all.length);
    }
    expect(placeCracks(r, 2, 5)).toEqual(placeCracks(r, 2, 5));
    // a sticker area is avoided
    const avoid = new Float32Array(r.size * r.size);
    for (let k = 0; k < avoid.length; k++) if (r.pos[k * 3] > 0) avoid[k] = 1;
    for (const c of placeCracks(r, 2, 3, undefined, avoid)) for (const k of c.texels) expect(avoid[k]).toBe(0);
    // nothing on an inner wall (facing the item's axis)
    const inner = { ...r, lowNrm: r.lowNrm.map((v, i) => (i % 3 === 2 ? -v : v)) };
    expect(placeCracks(inner, 2, 1)).toEqual([]);
    // nothing on hidden surface
    const hidden = { ...r, covered: r.covered.map(() => 2) };
    expect(placeCracks(hidden, 2, 1)).toEqual([]);
  });
});

/** A plate with real texel density (256² over 2×2 units ≈ 0.008 per texel, like a 512² mask on an item). */
function bigPlate(): LayerRaster {
  const S = 256, LOW = 64, B = S / LOW;
  const N = S * S;
  const pos = new Float32Array(N * 3);
  const covered = new Uint8Array(N).fill(1);
  const visDirs = new Uint8Array(N).fill(30);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    pos[k * 3] = ((x + 0.5) / S) * 2 - 1;
    pos[k * 3 + 1] = ((y + 0.5) / S) * 2 - 1;
    pos[k * 3 + 2] = 1; // the front of an item, facing out (+z)
  }
  const low = new Int32Array(LOW * LOW);
  const lowNrm = new Float32Array(LOW * LOW * 3);
  for (let by = 0; by < LOW; by++) for (let bx = 0; bx < LOW; bx++) {
    low[by * LOW + bx] = by * B * S + bx * B;
    lowNrm.set([0, 0, 1], (by * LOW + bx) * 3);
  }
  return { size: S, pos, covered, low, lowNrm, visDirs, visTotal: 40 };
}
