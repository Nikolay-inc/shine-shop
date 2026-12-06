// Headless play-through in Chrome (puppeteer-core): screenshots, or a pass/fail check.
//   node scripts/shots.mjs [url] [outDir]       screenshots into docs/screenshots
//   node scripts/shots.mjs --check [url]        no screenshots; exit 1 on a console error or an item that
//                                               does not get clean within 40 passes
// Chrome: env CHROME, otherwise the standard install paths of macOS / Linux / Windows.
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const CHECK = argv.includes('--check');
const positional = argv.filter((a) => !a.startsWith('--'));
const URL_ = positional[0] ?? 'http://localhost:5173/';
const OUT = positional[1] ?? 'docs/screenshots';
const MAX_PASSES = 40;

export function findChrome(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.CHROME) return env.CHROME;
  const home = os.homedir();
  const candidates = {
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    ],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
    win32: [
      path.join(env.PROGRAMFILES ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData\\Local'), 'Google\\Chrome\\Application\\chrome.exe'),
    ],
  }[platform] ?? [];
  const found = candidates.find((p) => exists(p));
  if (!found) throw new Error(`Chrome not found. Set CHROME=/path/to/chrome (looked in: ${candidates.join(', ') || 'nothing for ' + platform})`);
  return found;
}

/** GPU flags per platform: Metal on macOS, SwiftShader (software WebGL) on Linux / CI, D3D11 on Windows. */
export function chromeArgs(platform = process.platform) {
  const common = ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist'];
  if (platform === 'darwin') return [...common, '--use-angle=metal', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'];
  if (platform === 'linux') return [...common, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
  if (platform === 'win32') return [...common, '--use-angle=d3d11', '--enable-gpu'];
  return common;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const failures = [];

async function info(page) {
  return page.evaluate(() => window.__shine?.debugInfo());
}

async function shot(page, name, opts = {}) {
  if (!CHECK) await page.screenshot({ path: path.join(OUT, name), ...opts });
}

/** Zig-zag touch strokes over the item; rotates it between passes so every side gets cleaned. */
async function cleanItem(page, { shotAt, shotName } = {}) {
  let shot_ = false;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const d = await info(page);
    if (!d || d.phase !== 'clean') return { ...d, passes: pass };
    if (shotAt && !shot_ && d.progress >= shotAt) {
      await shot(page, shotName);
      shot_ = true;
    }
    const r = d.r * 0.85;
    const rows = 9;
    await page.touchscreen.touchStart(d.x, d.y); // start on the item = cleaning gesture
    for (let i = 0; i <= rows; i++) {
      const y = d.y - r + (2 * r * i) / rows;
      const x0 = i % 2 ? d.x + r : d.x - r;
      const x1 = i % 2 ? d.x - r : d.x + r;
      for (let k = 0; k <= 8; k++) await page.touchscreen.touchMove(x0 + ((x1 - x0) * k) / 8, y);
    }
    await page.touchscreen.touchEnd();
    const after = await info(page);
    if (process.env.DEBUG) console.log('pass', pass, after.item, after.phase, after.progress.toFixed(3));
    if (after.phase !== 'clean') return { ...after, passes: pass + 1 };
    if (after.progress > 0.85) {
      // pause like a player: the game turns the dirtiest side towards us
      await sleep(2700);
      continue;
    }
    // rotate the item: drag on empty space near the top-right (yaw, then tilt up / down)
    const W = page.viewport().width;
    const sx = W - 30, sy = d.y - d.r - 20;
    const tilt = pass % 4 === 1 ? 10 : pass % 4 === 3 ? -10 : 0;
    await page.touchscreen.touchStart(sx, sy);
    for (let k = 1; k <= 8; k++) await page.touchscreen.touchMove(sx - (tilt ? 0 : k * 9), sy + k * tilt);
    await page.touchscreen.touchEnd();
    await sleep(160);
  }
  const d = await info(page);
  if (d?.phase === 'clean') failures.push(`${d.item}: not clean after ${MAX_PASSES} passes (progress ${(d.progress * 100).toFixed(1)}%)`);
  return { ...d, passes: MAX_PASSES };
}

/** Cleans the current item and sells it; returns how many passes it took. */
async function cleanAndSell(page, tag, shotName) {
  const r = await cleanItem(page);
  if (r.phase === 'clean') return r;
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 });
  await sleep(500);
  if (shotName) await shot(page, `${tag}-${shotName}.png`);
  await page.click('#sell-btn');
  await sleep(1500);
  return r;
}

/** Б3 / Б4: a short hide keeps the session; an open sheet does not count as active cleaning time. */
async function checkTimeAndSessions(page) {
  const setHidden = (h) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, h);
  const before = await info(page);
  const endsBefore = await page.evaluate(() => window.__shine.log.count('session_end'));
  await setHidden(true);
  await sleep(1500);
  await setHidden(false);
  await sleep(300);
  const after = await info(page);
  const endsAfter = await page.evaluate(() => window.__shine.log.count('session_end'));
  if (after.sessions !== before.sessions || endsAfter !== endsBefore) failures.push(`short hide started a new session (sessions ${before.sessions} → ${after.sessions}, session_end +${endsAfter - endsBefore})`);

  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 20000 });
  const a = await info(page);
  await page.click('[data-sheet="shop"]');
  await sleep(2500);
  const b = await info(page);
  await page.click('#sheet-close');
  if (b.itemActiveSeconds - a.itemActiveSeconds > 0.3) failures.push(`active item time grew by ${(b.itemActiveSeconds - a.itemActiveSeconds).toFixed(2)} s with the shop open`);
}

/** Б5: coins ticking must not re-render the sheet or eat a tap. Б1: pauses must not lower the pixel ratio. */
async function checkSheetsAndQuality(page) {
  // ~20 coins/s from helpers, starting with nothing affordable
  await page.evaluate(() => {
    const s = window.__shine.state;
    s.helpers.polisher = 6;
    s.coins = 0;
  });
  await page.click('[data-sheet="shop"]');
  await sleep(300);
  const r0 = (await info(page)).sheetRenders;
  const c0 = await page.evaluate(() => window.__shine.state.coins);
  await sleep(10000);
  const r1 = (await info(page)).sheetRenders;
  const c1 = await page.evaluate(() => window.__shine.state.coins);
  if (c1 - c0 < 150) failures.push(`helpers earned only ${Math.round(c1 - c0)} coins in 10 s (expected ~200)`);
  if (r1 - r0 > 2) failures.push(`shop sheet re-rendered ${r1 - r0} times in 10 s while coins ticked`);

  // a press that starts before a payout and ends after it still buys
  await page.evaluate(() => (window.__shine.state.coins = 100000));
  await sleep(300);
  const owned0 = await page.evaluate(() => window.__shine.state.toolsOwned.length);
  const btn = await page.$('#sheet-body [data-action="buy-tool"]');
  if (!btn) failures.push('no buy-tool button in the shop');
  else {
    const box = await btn.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await sleep(2400); // longer than a helper cycle → at least one payout during the press
    await page.mouse.up();
    await sleep(300);
    const owned1 = await page.evaluate(() => window.__shine.state.toolsOwned.length);
    if (owned1 !== owned0 + 1) failures.push('a press across a helper payout did not buy the tool');
  }
  await page.click('#sheet-close');
  await page.evaluate(() => {
    window.__shine.state.helpers.polisher = 0;
  });

  // ~25 fps with a 300 ms pause in every window: the pauses mark it as "not a weak device" → pixel ratio stays
  const pr0 = (await info(page)).pixelRatio;
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const end = performance.now() + 10000;
        let n = 0;
        const stall = () => {
          const t = performance.now() + (++n % 25 === 0 ? 300 : 40);
          while (performance.now() < t);
          if (performance.now() < end) requestAnimationFrame(stall);
          else resolve();
        };
        requestAnimationFrame(stall);
      }),
  );
  await sleep(500);
  const pr1 = (await info(page)).pixelRatio;
  if (pr1 < pr0) failures.push(`pixel ratio dropped ${pr0} → ${pr1} during stalls`);
}

async function run(browser, vw, vh, tag, full) {
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag}] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  // fresh player: wipe the save before any game script runs (a reload would re-save the old state on pagehide)
  await page.evaluateOnNewDocument(() => {
    if (!sessionStorage.getItem('__shots')) {
      localStorage.clear();
      sessionStorage.setItem('__shots', '1');
    }
  });
  await page.goto(URL_, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60000 });
  await sleep(900);
  await shot(page, `${tag}-01-first-run.png`);
  const report = { tag, items: [] };
  const t0 = Date.now();
  const first = await cleanItem(page, { shotAt: 0.4, shotName: `${tag}-02-cleaning.png` });
  report.items.push({ item: first.item, passes: first.passes });
  report.firstItemSeconds = Math.round((Date.now() - t0) / 1000);
  if (first.phase !== 'clean') {
    await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 });
    await sleep(500);
    await shot(page, `${tag}-03-before-after.png`);
    if (!CHECK) {
      const imgs = await page.$$eval('.ba img', (els) => els.map((e) => e.src));
      for (const [i, name] of ['before', 'after'].entries()) {
        await writeFile(path.join(OUT, `${tag}-${name}.jpg`), Buffer.from(imgs[i].split(',')[1], 'base64'));
      }
    }
    await page.click('#sell-btn');
    await sleep(1500);
  }
  if (full) {
    // give coins to look at shop / helpers / album states, then items with the brush
    await page.evaluate(() => {
      window.__shine.state.coins += 400;
    });
    await page.click('[data-sheet="shop"]');
    await sleep(400);
    await shot(page, `${tag}-04-shop.png`);
    await page.click('[data-action="buy-tool"]');
    await sleep(300);
    await page.click('#sheet-close');
    await page.click('[data-sheet="helpers"]');
    await sleep(300);
    await page.click('[data-action="buy-helper"]');
    await sleep(400);
    await shot(page, `${tag}-05-helpers.png`);
    await page.click('#sheet-close');
    await sleep(2500);
    await shot(page, `${tag}-06-helper-working.png`);
    for (let i = 0; i < 3; i++) {
      const r = await cleanAndSell(page, tag, i === 2 ? '07-second-before-after' : '');
      report.items.push({ item: r.item, passes: r.passes });
    }
    await checkTimeAndSessions(page);
    await checkSheetsAndQuality(page);
    await page.click('[data-sheet="album"]');
    await sleep(400);
    await shot(page, `${tag}-08-album.png`);
    await page.click('#sheet-close');
    await page.click('#btn-stats');
    await sleep(400);
    await shot(page, `${tag}-09-stats.png`);
    await page.click('#sheet-close');
    // leave the game (session_end + save), then pretend it happened 3 hours ago
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('shine-shop/save'));
      raw.lastSeen = Date.now() - 3 * 3600 * 1000;
      localStorage.setItem('shine-shop/save', JSON.stringify(raw));
      window.__shine.resetting = true; // do not overwrite on unload
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#collect-btn', { visible: true, timeout: 30000 });
    await sleep(400);
    await shot(page, `${tag}-10-offline.png`);
    await page.click('#collect-btn');
    await sleep(2000);
    const d = await info(page);
    report.fps = Math.round(d.fps);
    report.debug = d;
    report.events = await page.evaluate(() => window.__shine.log.events.map((e) => e.type));
  }
  await page.close();
  return report;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  if (!CHECK) await mkdir(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: chromeArgs() });
  let code = 0;
  try {
    const a = await run(browser, 375, 667, '375x667', true);
    const b = await run(browser, 430, 932, '430x932', false);
    console.log(JSON.stringify({ a: { ...a, events: undefined }, b, eventTypes: [...new Set(a.events)] }, null, 2));
    console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console: no errors');
    if (failures.length) console.log(`FAILURES:\n${failures.join('\n')}`);
    if (CHECK && (errors.length || failures.length)) code = 1;
  } catch (e) {
    console.error(e);
    code = 1;
  } finally {
    await browser.close();
  }
  process.exit(code);
}
