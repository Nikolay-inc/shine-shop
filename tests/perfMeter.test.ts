// 9.3: frame statistics of the overlay and the benchmark.
import { describe, expect, it } from 'vitest';
import { benchTable, FrameLog, overlayText } from '../src/game/perfMeter';

describe('FrameLog', () => {
  it('fps from the time that passed, the 95th percentile, the worst frame', () => {
    const l = new FrameLog();
    for (let i = 0; i < 95; i++) l.push(10, 2);
    for (let i = 0; i < 5; i++) l.push(50, 6);
    const s = l.take();
    expect(s.fps).toBeCloseTo(100 / 1.2, 3);
    expect([s.avgMs, s.p95Ms, s.maxMs]).toEqual([12, 50, 50]);
    expect(s.cpuMs).toBeCloseTo(2.2);
    expect(l.take()).toEqual({ fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0, cpuMs: 0 }); // starts over
  });
  it('a long stretch does not grow the memory', () => {
    const l = new FrameLog();
    for (let i = 0; i < 9000; i++) l.push(16, 1);
    expect(l.take().avgMs).toBeCloseTo(16);
  });
});

it('the overlay and the table', () => {
  const f = { fps: 59.6, avgMs: 16.8, p95Ms: 18.2, maxMs: 31, cpuMs: 4.12 };
  const text = overlayText(f, { calls: 84, triangles: 41_200, geometries: 12, textures: 31, pixelRatio: 1.75, heapMb: null, prepMs: 312 });
  expect(text.split('\n')).toEqual(['60 fps  px 1.75', 'frame 17 ms  max 31', 'cpu 4.1 ms', 'draw 84  tri 41k', 'heap n/a', 'geo 12  tex 31', 'prep 312 ms']);
  const table = benchTable(['Phone'], [{ name: 'chest', prepMs: 380.4, aheadMs: 120.2, full: f, low: f, calls: 80, triangles: 11_000 }, { name: 'shop', prepMs: null, aheadMs: null, full: f, low: f, calls: 90, triangles: 9000 }], 2).split('\n');
  expect(table[4]).toBe('| chest | 380 | 120 | 60 fps, p95 18, cpu 4.1 | 60 fps, p95 18, cpu 4.1 | 80 | 11000 |');
  expect(table[5]).toMatch(/^\| shop \| — \|/);
});
