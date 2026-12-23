// Frame statistics (9.3): what the overlay and the benchmark show. Pure; tests — tests/perfMeter.test.ts.
export interface FrameStats {
  fps: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  /** Our own work per frame (game + draw calls), ms: how much of the frame is left. The GPU works on top of it. */
  cpuMs: number;
}

/** Frame times of one stretch, without allocations while it records. */
export class FrameLog {
  private frame = new Float32Array(4096);
  private n = 0;
  private cpu = 0;

  push(frameMs: number, cpuMs: number) {
    if (this.n === this.frame.length) return;
    this.frame[this.n++] = frameMs;
    this.cpu += cpuMs;
  }

  /** The statistics so far; starts over. */
  take(): FrameStats {
    const n = this.n;
    const sorted = this.frame.slice(0, n).sort();
    let sum = 0;
    for (const v of sorted) sum += v;
    const out = n
      ? { fps: sum ? (n * 1000) / sum : 0, avgMs: sum / n, p95Ms: sorted[Math.min(n - 1, Math.floor(n * 0.95))], maxMs: sorted[n - 1], cpuMs: this.cpu / n }
      : { fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0, cpuMs: 0 };
    this.n = 0;
    this.cpu = 0;
    return out;
  }
}

export interface SceneInfo {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  /** JS heap, MB; null — the browser does not tell (Safari, Firefox). */
  heapMb: number | null;
  prepMs: number;
}

const ms = (v: number) => (v < 10 ? v.toFixed(1) : v.toFixed(0));

export function overlayText(f: FrameStats, s: SceneInfo): string {
  return [
    `${f.fps.toFixed(0)} fps  px ${s.pixelRatio.toFixed(2)}`,
    `frame ${ms(f.avgMs)} ms  max ${ms(f.maxMs)}`,
    `cpu ${ms(f.cpuMs)} ms`,
    `draw ${s.calls}  tri ${(s.triangles / 1000).toFixed(0)}k`,
    `heap ${s.heapMb === null ? 'n/a' : `${s.heapMb.toFixed(0)} MB`}`,
    `geo ${s.geometries}  tex ${s.textures}`,
    `prep ${ms(s.prepMs)} ms`,
  ].join('\n');
}

export interface BenchRow {
  name: string;
  /** Preparation of a new item from scratch, ms; null — the shop. */
  prepMs: number | null;
  /** The same when it was prepared behind the before/after window: what the player waits after a sale. */
  aheadMs: number | null;
  /** At the screen's own pixel ratio (≤ 2) and at 1. */
  full: FrameStats;
  low: FrameStats;
  calls: number;
  triangles: number;
}

/** A Markdown table: goes to docs/REPORT.md as it is. */
export function benchTable(head: string[], rows: BenchRow[], pixelRatio: number): string {
  const col = (f: FrameStats) => `${f.fps.toFixed(0)} fps, p95 ${ms(f.p95Ms)}, cpu ${ms(f.cpuMs)}`;
  const prep = (t: number | null) => (t === null ? '—' : t.toFixed(0));
  return [
    ...head,
    '',
    `| Scene | New item, ms | After a sale, ms | Pixel ratio ${pixelRatio} | Pixel ratio 1 | Draw calls | Triangles |`,
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.name} | ${prep(r.prepMs)} | ${prep(r.aheadMs)} | ${col(r.full)} | ${col(r.low)} | ${r.calls} | ${r.triangles} |`),
  ].join('\n');
}
