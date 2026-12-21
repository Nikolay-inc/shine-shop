// Dev measurement: 30 s of continuous cleaning with helpers working; frame times and garbage collections.
//   node scripts/perf.mjs [url] [--glow] [--size=WxH]   (needs a running server, e.g. npm run dev / preview)
//   --size: viewport in CSS px, default 375x667
//   --glow: the next tool is affordable, so its button (and the goal) pulse — measures the HUD animation cost
// Frame time = time between requestAnimationFrame callbacks with the frame-rate limit off (macOS), so it
// reflects the work per frame. GC = V8 --trace-gc lines from the renderer.
import puppeteer from 'puppeteer-core';
import { chromeArgs, findChrome } from './shots.mjs';

const URL_ = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://localhost:5173/';
const SECONDS = 30;
const GLOW = process.argv.includes('--glow');
const [VW, VH] = (process.argv.find((a) => a.startsWith('--size='))?.slice(7) ?? '375x667').split('x').map(Number);
const gcLines = [];
// dumpio echoes all Chrome output into ours; keep only the result line
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => (String(chunk).startsWith('PERF ') ? write(chunk, ...rest) : true);
}
const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: true,
  dumpio: true, // renderer output carries the --trace-gc lines (also echoed; the result is the PERF line)
  args: [...chromeArgs(), '--js-flags=--trace-gc', '--enable-precise-memory-info'],
});
browser.process().stdout.on('data', (b) => gcLines.push(...String(b).split('\n').filter((l) => /Scavenge|Mark-Compact|Mark-sweep|Minor Mark/.test(l))));
browser.process().stderr.on('data', (b) => gcLines.push(...String(b).split('\n').filter((l) => /Scavenge|Mark-Compact|Mark-sweep|Minor Mark/.test(l))));
const page = await browser.newPage();
await page.emulate({ viewport: { width: VW, height: VH, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone)' });
await page.evaluateOnNewDocument(() => localStorage.clear());
await page.goto(URL_, { waitUntil: 'load' });
await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60000 });
// helpers on (payouts every ~1.5 s), the laser — or with --glow: brush in hand, the washer affordable (pulsing)
await page.evaluate((glow) => {
  const g = window.__shine;
  g.state.helpers.bench = 8;
  g.state.helpers.polisher = 6;
  g.state.toolsOwned = glow ? ['sponge', 'brush'] : ['sponge', 'brush', 'washer', 'laser'];
  g.state.tool = glow ? 'brush' : 'laser';
  if (glow) g.state.economy.coins = 1000;
  g.syncCaches?.(); // the game caches the current tool for the per-dab path
  g.ui.refresh(); // state was changed behind the game's back: rebuild the HUD like a purchase would
}, GLOW);
// the same item every run (texel density and materials differ between items)
await page.evaluate(async () => {
  const g = window.__shine;
  // the teapot has cobwebs and a sticker (the sweep runs with every stroke); their «Новое» cards count as seen
  g.data.profile.tipsSeen.push(...g.introIds().map((id) => `intro:${id}`));
  g.state.current = { itemId: 'teapot', rarity: 'common', golden: false, n: 7, done: false };
  await g.loadCurrent();
});
await new Promise((r) => setTimeout(r, 1500));
await page.evaluate(() => {
  window.__perf = { t: [], heap0: performance.memory?.usedJSHeapSize ?? 0 };
  const loop = (t) => {
    window.__perf.t.push(t);
    if (!window.__perf.stop) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
const gc0 = gcLines.length;
const t0 = Date.now();
const d = await page.evaluate(() => window.__shine.debugInfo());
let i = 0;
await page.touchscreen.touchStart(d.x, d.y);
while (Date.now() - t0 < SECONDS * 1000) {
  // keep scrubbing in circles over the item; the item never finishes in 30 s at this pace (progress is reset)
  const a = i++ * 0.35;
  await page.touchscreen.touchMove(d.x + Math.cos(a) * d.r * 0.5, d.y + Math.sin(a * 0.7) * d.r * 0.5);
  if (i % 200 === 0) await page.evaluate(() => window.__shine.cleaner.computeProgress() > 0.9 && window.__shine.cleaner.restart());
}
await page.touchscreen.touchEnd();
const res = await page.evaluate(() => {
  window.__perf.stop = true;
  const t = window.__perf.t;
  const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
  const q = (p) => d[Math.min(d.length - 1, Math.floor(d.length * p))];
  return {
    frames: d.length,
    avgMs: d.reduce((a, b) => a + b, 0) / d.length,
    p95Ms: q(0.95),
    p99Ms: q(0.99),
    maxMs: d[d.length - 1],
    heapMB: ((performance.memory?.usedJSHeapSize ?? 0) - window.__perf.heap0) / 1e6,
    pixelRatio: window.__shine.debugInfo().pixelRatio,
  };
});
const gc = gcLines.slice(gc0);
const gcMs = gc.reduce((a, l) => a + (parseFloat((l.match(/MB,\s*([\d.]+)\s*\/\s*[\d.]+\s*ms/) ?? [])[1]) || 0), 0);
const out = {
  seconds: SECONDS,
  frames: res.frames,
  fps: +(res.frames / SECONDS).toFixed(0),
  avgFrameMs: +res.avgMs.toFixed(2),
  p95FrameMs: +res.p95Ms.toFixed(2),
  p99FrameMs: +res.p99Ms.toFixed(2),
  maxFrameMs: +res.maxMs.toFixed(1),
  gcCount: gc.length,
  gcScavenges: gc.filter((l) => /Scavenge|Minor/.test(l)).length,
  gcMajor: gc.filter((l) => /Mark-Compact|Mark-sweep/.test(l)).length,
  gcTotalMs: +gcMs.toFixed(1),
  heapGrowthMB: +res.heapMB.toFixed(1),
  pixelRatio: res.pixelRatio,
};
console.log('PERF ' + JSON.stringify(out));
await browser.close();
