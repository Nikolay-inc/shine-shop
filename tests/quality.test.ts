import { describe, expect, it } from 'vitest';
import { adaptPixelRatio, newQualityState, resetQuality, type QualityWindow } from '../src/core';

const win = (fps: number, extra: Partial<QualityWindow> = {}): QualityWindow => ({ fps, seconds: 2, visible: true, loading: false, maxFrameMs: 1000 / fps, ...extra });

/** Feeds a series of windows and returns the pixel ratio after each. */
function run(series: QualityWindow[], start = 2, max = 2) {
  const st = newQualityState();
  let pr = start;
  return series.map((w) => (pr = adaptPixelRatio(st, w, pr, max)));
}

describe('adaptive pixel ratio (Б1)', () => {
  it('lowers by 0.25 only after 3 slow windows in a row', () => {
    expect(run([win(40), win(40)])).toEqual([2, 2]);
    expect(run([win(40), win(40), win(40)])).toEqual([2, 2, 1.75]);
    expect(run([win(40), win(40), win(55), win(40), win(40)])).toEqual([2, 2, 2, 2, 2]);
  });

  it('ignores slow windows with a hidden tab, item loading or long frames (pauses)', () => {
    expect(run([win(30, { visible: false }), win(30, { visible: false }), win(30, { visible: false })])).toEqual([2, 2, 2]);
    expect(run([win(30, { loading: true }), win(30), win(30)])).toEqual([2, 2, 2]);
    expect(run([win(20), win(20, { maxFrameMs: 400 }), win(20), win(20)])).toEqual([2, 2, 2, 2]);
  });

  it('a pause breaks the streak: it needs 3 fresh slow windows after it', () => {
    expect(run([win(40), win(40), win(40, { maxFrameMs: 300 }), win(40), win(40), win(40)])).toEqual([2, 2, 2, 2, 2, 1.75]);
  });

  it('never goes below 1', () => {
    expect(run(Array.from({ length: 30 }, () => win(10))).at(-1)).toBe(1);
  });

  it('raises back by 0.25 after 10 s of fps >= 57, up to the device limit', () => {
    const fast = Array.from({ length: 5 }, () => win(60));
    expect(run(fast, 1.5).at(-1)).toBe(1.75);
    expect(run(fast.slice(0, 4), 1.5).at(-1)).toBe(1.5);
    expect(run([...fast, ...fast, ...fast], 1.5, 2).at(-1)).toBe(2);
    expect(run(fast, 2, 2).at(-1)).toBe(2);
    expect(run(fast, 1, 1.5).at(-1)).toBe(1.25);
  });

  it('fps between 50 and 57 neither lowers nor raises', () => {
    expect(run(Array.from({ length: 10 }, () => win(53)), 1.5).at(-1)).toBe(1.5);
  });

  it('the old bug: a few dips over a minute no longer drop 2 → 1', () => {
    const minute = Array.from({ length: 30 }, (_, i) => (i % 4 === 0 ? win(35) : win(60)));
    expect(run(minute).at(-1)).toBe(2);
  });

  it('reset clears the streaks (item change, return to the tab)', () => {
    const st = newQualityState();
    let pr = 2;
    pr = adaptPixelRatio(st, win(40), pr, 2);
    pr = adaptPixelRatio(st, win(40), pr, 2);
    resetQuality(st);
    pr = adaptPixelRatio(st, win(40), pr, 2);
    expect(pr).toBe(2);
  });
});
