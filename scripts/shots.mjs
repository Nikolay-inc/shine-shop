// Headless play-through in Chrome (puppeteer-core): screenshots, or a pass/fail check.
//   node scripts/shots.mjs [url] [outDir]       screenshots into docs/screenshots
//   node scripts/shots.mjs --check [url]        no screenshots; exit 1 on a console error or an item that
//                                               does not get clean within 40 passes
//   --part=play|screens|wide                    one of three independent parts (CI runs them on separate machines):
//                                               play — 375×667, the play-through; screens — 375×667, texts, shop and
//                                               windows; wide — 430×932 with a notch, no WebGL, v1 save, reduced motion
// Chrome: env CHROME, otherwise the standard install paths of macOS / Linux / Windows.
import puppeteer from 'puppeteer-core';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const CHECK = argv.includes('--check');
const positional = argv.filter((a) => !a.startsWith('--'));
const URL_RAW = positional[0] ?? 'http://localhost:5173/';
const OUT = positional[1] ?? 'docs/screenshots';
export const PARTS = ['play', 'screens', 'wide'];
const PART = argv.find((a) => a.startsWith('--part='))?.slice('--part='.length);
if (PART !== undefined && !PARTS.includes(PART)) throw new Error(`--part=${PART}: expected ${PARTS.join(' | ')}`);
const MAX_PASSES = 40;
/** Slow software GL (CI): real touches only for this many passes, then the item is finished programmatically. */
const SOFT_PASSES = 3;
const SOFT_MIN_PROGRESS = 0.15;
/** Tilt per rotation pass (px per drag step, 0 = yaw): 8 steps × 22 px turn the underside towards the camera. */
const TILTS = [0, 10, 0, -10, 0, -22, 0, 22];
/** GPU flags: the platform's, or the CI software renderer when E2E_GPU=swiftshader (to reproduce CI locally). */
const GPU_PLATFORM = process.env.E2E_GPU === 'swiftshader' ? 'linux' : process.platform;
/** Software WebGL (SwiftShader on CI) is several times slower: every timeout is scaled. */
const T = GPU_PLATFORM === 'linux' ? 4 : 1;
/** Software rendering: device pixel ratio 1 (4× fewer pixels; CSS layout is the same). */
const DPR = T > 1 ? 1 : 2;
const t0run = Date.now();
/** On software GL the game runs with ?quality=low (no MSAA / shadows): frames are what costs there, logic is the same. */
// the checks read Russian texts: the game picks the system language, so ask for Russian explicitly
const withQuery = (u, q) => (u.includes(q.split('=')[0] + '=') ? u : u + (u.includes('?') ? '&' : '?') + q);
// ?ads=off, ?store=off: the dev server has stand-ins for ads and purchases, the site has none (checkAds and checkStore turn them on)
// ?tips=off: neither the cat's introductions nor its gifts (checkCat opens the game with them)
// ?daily=off: the daily reward's window does not open by itself in the middle of other checks (checkDaily opens the game without it)
const URL_ = withQuery(withQuery(T > 1 ? withQuery(URL_RAW, 'quality=low') : URL_RAW, 'lang=ru'), 'daily=off&tips=off&ads=off&store=off');
/** Elapsed time per step in the log (CI shows where the time goes). */
const step = (name, notice = false) => {
  const line = `[e2e ${((Date.now() - t0run) / 1000).toFixed(0).padStart(4)}s] ${name}`;
  console.log(line);
  // GitHub annotations are readable through the API without signing in (logs are not): key steps only (≤ 10 per step)
  if (notice && process.env.GITHUB_ACTIONS) console.log(`::notice title=e2e::${line}`);
};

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
/** page.click that survives the element being re-rendered between lookup and click (shop tags, cards). */
/** Opens a workshop sheet the way a set-up step needs it (the taps that open them are checked on their own). */
async function openSheet(page, kind) {
  await page.evaluate((k) => window.__shine.ui.openSheet(k), kind);
}

async function clickLive(page, sel) {
  for (let i = 0; ; i++) {
    try {
      return await page.click(sel);
    } catch (e) {
      if (i >= 3 || !/detached|not clickable/i.test(String(e))) throw e;
      await sleep(150);
    }
  }
}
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
      // the game fills the gaps between touch points with dabs, so 4 segments per row cover the same on slow GL
      const seg = T > 1 ? 4 : 8;
      for (let k = 0; k <= seg; k++) await page.touchscreen.touchMove(x0 + ((x1 - x0) * k) / seg, y);
    }
    await page.touchscreen.touchEnd();
    const after = await info(page);
    if (process.env.DEBUG || T > 1) console.log('pass', pass, after.item, after.phase, after.progress.toFixed(3));
    if (after.phase !== 'clean') return { ...after, passes: pass + 1 };
    if (T > 1 && pass + 1 === SOFT_PASSES) {
      // a few frames per second: touches are coalesced, so a full clean takes ages; check that touches clean at all
      if (after.progress < SOFT_MIN_PROGRESS) failures.push(`${after.item}: real touches cleaned only ${(after.progress * 100).toFixed(1)}% in ${SOFT_PASSES} passes`);
      await page.evaluate(() => window.__shine.debugCleanAll());
      await page.waitForFunction(() => window.__shine.debugInfo().phase !== 'clean', { timeout: 20000 * T });
      return { ...(await info(page)), passes: SOFT_PASSES };
    }
    if (after.progress > 0.85) {
      // pause like a player: the game turns the dirtiest side towards us
      await sleep(2700);
      continue;
    }
    // rotate the item: drag on empty space near the top-right (yaw, then tilt: top towards us, back, underside up,
    // back). The brush cleans one side of a wall only (Б18), so the bottom has to be turned up like a player would.
    // the drag must start on empty canvas, not on the item (that would be a cleaning stroke) and not next to a HUD
    // button (mobile Chrome moves a touch onto a clickable element within ~20 px): big items (Р.1 frames them at
    // ~60 % of the screen) push the old top-right spot against the goals, so the first free spot of a few is taken
    const [sx, sy] = await page.evaluate((d) => {
      const W = innerWidth;
      const spots = [[W - 30, d.y - d.r - 20], [W - 18, d.y], [18, d.y], [W - 18, d.y + d.r * 0.5], [18, d.y + d.r * 0.5], [W - 18, d.y - d.r * 0.5]];
      const free = (x, y) => [[0, 0], [-26, 0], [26, 0], [0, -26], [0, 26]].every(([ox, oy]) => {
        const e = document.elementFromPoint(Math.min(W - 1, Math.max(0, x + ox)), y + oy);
        return !e || e.tagName === 'CANVAS';
      });
      for (const [x, y] of spots) if (y > 0 && free(x, y) && !window.__shine.stage.pick(x, y)) return [x, y];
      return spots[0];
    }, d);
    const tilt = TILTS[pass % TILTS.length];
    await page.touchscreen.touchStart(sx, sy);
    for (let k = 1; k <= 8; k++) await page.touchscreen.touchMove(sx - (tilt ? 0 : k * 9), sy + k * tilt);
    await page.touchscreen.touchEnd();
    await sleep(160);
  }
  const d = await info(page);
  if (d?.phase === 'clean') failures.push(`${d.item}: not clean after ${MAX_PASSES} passes (progress ${(d.progress * 100).toFixed(1)}%)`);
  return { ...d, passes: MAX_PASSES };
}

/**
 * Cleans the current item and sells it; returns how many passes it took. On slow software GL (CI) the extra items
 * are finished programmatically; the first item at 375×667 gets real touches (on software GL only SOFT_PASSES passes).
 */
async function cleanAndSell(page, tag, shotName) {
  if (T > 1) {
    await page.evaluate(() => window.__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
    await sleep(300);
    if (shotName) await shot(page, `${tag}-${shotName}.png`);
    const item = (await info(page)).item;
    await page.click('#sell-btn');
    await sleep(1500);
    return { item, passes: 0, phase: 'sold' };
  }
  const r = await cleanItem(page);
  if (r.phase === 'clean') return r;
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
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
  const hiddenAudio = (await info(page)).audio;
  await setHidden(false);
  await sleep(300);
  const shownAudio = (await info(page)).audio;
  // Б7: the AudioContext (ambience, scrub, laser hum) is suspended while the tab is hidden
  if (before.audio !== 'none' && hiddenAudio !== 'suspended') failures.push(`audio not suspended while hidden (${hiddenAudio})`);
  if (before.audio === 'running' && shownAudio !== 'running') failures.push(`audio not resumed after return (${shownAudio})`);
  await sleep(300);
  const after = await info(page);
  const endsAfter = await page.evaluate(() => window.__shine.log.count('session_end'));
  if (after.sessions !== before.sessions || endsAfter !== endsBefore) failures.push(`short hide started a new session (sessions ${before.sessions} → ${after.sessions}, session_end +${endsAfter - endsBefore})`);

  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 20000 * T });
  const a = await info(page);
  await openSheet(page, 'shop');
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
    s.helpers.polisher = 9;
    s.economy.coins = 0;
  });
  await openSheet(page, 'shop');
  await sleep(300);
  const r0 = (await info(page)).sheetRenders;
  const c0 = await page.evaluate(() => window.__shine.state.economy.coins);
  await sleep(10000);
  const r1 = (await info(page)).sheetRenders;
  const c1 = await page.evaluate(() => window.__shine.state.economy.coins);
  if (c1 - c0 < 150) failures.push(`helpers earned only ${Math.round(c1 - c0)} coins in 10 s (expected ~200)`);
  if (r1 - r0 > 2) failures.push(`shop sheet re-rendered ${r1 - r0} times in 10 s while coins ticked`);

  // a press that starts before a payout and ends after it still buys
  await page.evaluate(() => (window.__shine.state.economy.coins = 100000));
  await sleep(300);
  const owned0 = await page.evaluate(() => window.__shine.state.toolsOwned.length);
  const btn = await page.$('#sheet-body [data-action="buy-tool"]');
  if (!btn) failures.push('no buy-tool button in the shop');
  else {
    // (Р.5: tiles in two columns — the next tool may be below the fold of the sheet)
    await btn.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await sleep(200);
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

/** Words broken across lines (letter-by-letter wrapping) and cut text inside the given elements. */
async function brokenText(page, selector) {
  return page.evaluate((selector) => {
    const bad = [];
    for (const el of document.querySelectorAll(selector)) {
      if (el.offsetParent === null) continue;
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') bad.push(`cut: "${el.textContent.trim()}"`);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const re = /\S+/g;
        for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
          const r = document.createRange();
          // a compound word may wrap after its hyphen ("Робот-" / "полировщик"); each part must stay on one line
          let at = m.index;
          for (const part of m[0].split(/(?<=-)/)) {
            r.setStart(n, at);
            r.setEnd(n, at + part.length);
            at += part.length;
            const lines = new Set([...r.getClientRects()].map((q) => Math.round(q.top)));
            if (lines.size > 1) bad.push(`broken word: "${m[0]}"`);
          }
        }
      }
    }
    return bad;
  }, selector);
}

/** 2.1: no visible text in the HUD, sheets and windows is smaller than the caption threshold (13 px). */
async function smallText(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.querySelector('#app'), NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.data.trim() || !el || el.closest('#uv-report, canvas')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('.hidden')) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 13 - 0.01) out.push(`"${n.data.trim().slice(0, 30)}" ${fs}px`);
    }
    return [...new Set(out)];
  });
  if (bad.length) failures.push(`[${label}] text under 13 px: ${bad.slice(0, 6).join('; ')}`);
}

/** 2.1: with a notch and a home indicator (?safe=top,bottom) nothing goes under them. */
const SAFE = { top: 47, bottom: 34 };
async function checkSafeArea(page, label) {
  // a sheet / window still sliding in (slow software GL) is measured where it ends up
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  const bad = await page.evaluate(({ top, bottom }) => {
    const H = document.querySelector('#app').getBoundingClientRect().height;
    // a bottom sheet (the showcase window) runs its background under the home indicator: its buttons must not
    const sel = '#hud .top > *, #goals, #helper-widget, #item-info, #tools, #tabs button, #toasts > *, #sheet .sheet-head, #sheet-body, #screen .screen-panel, #modal .modal-card, #modal .modal-card.showcase .modal-actions .btn';
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('.hidden') || getComputedStyle(el).visibility === 'hidden') continue;
      const sheet = el.matches('.modal-card.showcase');
      if (r.top < top - 0.5 || (!sheet && r.bottom > H - bottom + 0.5)) out.push(`${el.id || el.className || el.tagName} ${Math.round(r.top)}…${Math.round(r.bottom)}`);
    }
    return out;
  }, SAFE);
  if (bad.length) failures.push(`[${label}] under the notch / home indicator (safe ${SAFE.top}/${SAFE.bottom}): ${bad.join('; ')}`);
}

/** 2.1: reset confirmation and offline windows: text size and safe area; closing the offline one still pays. */
async function checkOtherWindows(page, label, safe) {
  await page.click('[data-tab="profile"]');
  await sleep(400);
  await page.click('[data-action="reset"]');
  await sleep(400);
  await shot(page, `${label}-11-confirm.png`);
  await smallText(page, `${label} confirm`);
  if (safe) await checkSafeArea(page, `${label} confirm`);
  await page.click('#confirm-cancel');
  await sleep(200);
  await page.click('[data-tab="workshop"]');
  await sleep(200);
  const before = await page.evaluate(() => {
    const g = window.__shine;
    g.state.pendingOffline = { coins: 12345, seconds: 9000, items: 321, cap: 7200 };
    void g.offerOffline();
    return g.state.stats.coinsOffline;
  });
  await page.waitForSelector('#collect-btn', { visible: true });
  await sleep(400);
  await shot(page, `${label}-12-offline.png`);
  await smallText(page, `${label} offline`);
  if (safe) await checkSafeArea(page, `${label} offline`);
  // 5.3: the window says how many items the helpers restored and that the cap was reached; ×2 is hidden by the flag
  const win = await page.evaluate(() => ({ text: document.querySelector('#modal').textContent, double: !!document.querySelector('#double-btn'), rows: document.querySelectorAll('#modal .ret-row').length, chest: !!document.querySelector('#modal .ret-chest img'), helpers: Object.values(window.__shine.state.helpers).filter((l) => l > 0).length }));
  // Р.5: a chest over the card and a row per working helper
  if (!win.chest || win.rows !== win.helpers) failures.push(`[${label}] offline window: chest ${win.chest}, ${win.rows} rows for ${win.helpers} helpers`);
  if (!win.text.includes('Восстановили 321 предмет')) failures.push(`[${label}] offline window: no items line («${win.text.slice(0, 120)}»)`);
  if (!win.text.includes('максимум 2 ч')) failures.push(`[${label}] offline window: no cap («${win.text.slice(0, 160)}»)`);
  if (win.double) failures.push(`[${label}] offline window: «×2 за ролик» on a page without ads`);
  await page.click('#modal .modal-x');
  await sleep(400);
  const after = await page.evaluate(() => ({ offline: window.__shine.state.stats.coinsOffline, pending: window.__shine.state.pendingOffline }));
  if (after.offline - before !== 12345 || after.pending) failures.push(`[${label}] closing the offline window by the cross did not collect the reward (${after.offline - before})`);

  // where there are ads (10.1): the ×2 button plays the video and doubles the reward, text fits, logged with mul 2
  const before2 = await page.evaluate(() => {
    const g = window.__shine;
    g.debugAds({ ms: 200 });
    g.state.pendingOffline = { coins: 1000, seconds: 600, items: 5, cap: 7200 };
    void g.offerOffline();
    return g.state.stats.coinsOffline;
  });
  await page.waitForSelector('#double-btn', { visible: true });
  await sleep(300);
  await smallText(page, `${label} offline ×2`);
  const bad = await brokenText(page, '#modal .modal-card button');
  if (bad.length) failures.push(`[${label}] offline ×2 buttons: ${bad.join('; ')}`);
  if (safe) await checkSafeArea(page, `${label} offline ×2`);
  await page.click('#double-btn');
  await page.waitForFunction(() => !window.__shine.state.pendingOffline, { timeout: 10_000 * T });
  await sleep(200);
  const after2 = await page.evaluate(() => {
    const g = window.__shine;
    g.debugAds('off');
    const e = [...g.log.events].reverse().find((x) => x.type === 'offline_collect');
    return { offline: g.state.stats.coinsOffline, mul: e?.data?.mul, items: e?.data?.items };
  });
  if (after2.offline - before2 !== 2000 || after2.mul !== 2 || after2.items !== 5) failures.push(`[${label}] ×2 for a video: +${after2.offline - before2}, mul ${after2.mul}, items ${after2.items}`);
}

/**
 * 2.4: tabs. Another tab pauses WebGL rendering (same canvas and context, no re-creation), does not count as active
 * cleaning time, and helpers keep earning; the workshop resumes rendering. Each screen: text size and safe area.
 */
async function checkTabs(page, tag, safe) {
  const info = () => page.evaluate(() => {
    const d = window.__shine.debugInfo();
    return { renders: d.renders, active: d.itemActiveSeconds, coins: window.__shine.state.economy.coins, tab: d.tab, sameCanvas: window.__canvas0 === document.querySelector('#app canvas'), lost: d.contextLost };
  });
  await page.evaluate(() => {
    const g = window.__shine;
    g.state.helpers.bench = Math.max(g.state.helpers.bench, 6);
    g.ui.refresh();
    window.__canvas0 = document.querySelector('#app canvas');
  });
  await page.click('[data-tab="store"]');
  await sleep(500);
  const a = await info();
  await sleep(2500 * Math.min(T, 2));
  let b = await info();
  // a helper pays at the end of its cycle (5–8 s): wait for one
  for (let i = 0; i < 20 && !(b.coins > a.coins); i++) {
    await sleep(500);
    b = await info();
  }
  if (a.tab !== 'store') failures.push(`[${tag}] store tab did not open (${a.tab})`);
  if (b.renders - a.renders > 1) failures.push(`[${tag}] workshop kept rendering behind the store tab (${b.renders - a.renders} frames)`);
  if (b.active - a.active > 0.05) failures.push(`[${tag}] the store tab counted as active cleaning (+${(b.active - a.active).toFixed(2)} s)`);
  if (!(b.coins > a.coins)) failures.push(`[${tag}] helpers stopped earning on the store tab (${a.coins} → ${b.coins})`);
  if (await page.$eval('#tools', (e) => e.offsetParent !== null)) failures.push(`[${tag}] workshop HUD visible on the store tab`);
  for (const tab of ['store', 'collection', 'profile']) {
    await page.click(`[data-tab="${tab}"]`);
    await sleep(400);
    await shot(page, `${tag}-tab-${tab}.png`);
    await smallText(page, `${tag} ${tab}`);
    if (safe) await checkSafeArea(page, `${tag} ${tab}`);
    const bad = await brokenText(page, '#tabs span, #screen-title');
    if (bad.length) failures.push(`[${tag}] ${tab}: ${bad.join('; ')}`);
  }
  const selected = await page.$$eval('#tabs [aria-selected="true"]', (l) => l.map((e) => e.dataset.tab));
  if (selected.join() !== 'profile') failures.push(`[${tag}] tab selection did not follow (${selected})`);
  await page.click('[data-tab="collection"]');
  await sleep(300);
  {
    // 4.2: the album is split into 5 collections of 12, one tab each
    const tabs = await page.$$eval('#screen-body .col-tab', (l) => l.length);
    const n = await page.$$eval('#screen-body .acard', (l) => l.length);
    const all = await page.evaluate(() => window.__shine.debugItemIds().length);
    if (tabs * n !== all || n !== 12) failures.push(`[${tag}] album: ${tabs} collection tabs × ${n} cards ≠ ${all} items`);
  }
  await page.click('[data-tab="profile"]');
  await sleep(300);
  if (!(await page.$('#screen-body table.stats')) || !(await page.$('#screen-body [data-action="reset"]'))) failures.push(`[${tag}] profile tab has no statistics / reset`);
  await page.click('[data-tab="workshop"]');
  await sleep(700);
  const c = await info();
  // waits for a frame instead of a fixed half a second: a loaded machine may take longer to draw one
  await page
    .waitForFunction((n) => window.__shine.debugInfo().renders > n, { timeout: 10_000 * T, polling: 100 }, c.renders)
    .catch(() => failures.push(`[${tag}] workshop did not resume rendering`));
  const d = await info();
  if (!d.sameCanvas || d.lost) failures.push(`[${tag}] switching tabs re-created the WebGL canvas`);
  if (await page.$eval('#tools', (e) => e.offsetParent === null)) failures.push(`[${tag}] workshop HUD hidden after coming back`);
}

/**
 * 6.1: the shop. Its diorama draws on the shared canvas while the workshop does not; 8 tags per open hall on screen;
 * a tap on a piece opens the furniture window (pictures, bonus «было → станет», price); buying spends shine, logs
 * furniture_up and spend_shine; not enough shine — «Не хватает», where to earn and «В мастерскую»; a swipe moves to
 * the next hall; a closed hall shows its lock. Texts, safe area, buttons inside the window.
 */
async function checkShop(page, tag, safe) {
  const info = () => page.evaluate(() => {
    const d = window.__shine.debugInfo();
    return { renders: d.renders, shopRenders: d.shopRenders, hall: d.shopHall, tags: d.shopTags };
  });
  const saved = await page.evaluate(() => {
    const s = window.__shine.state;
    const keep = { restored: s.restored, shine: s.economy.shine, furniture: { ...s.furniture } };
    s.restored = Math.max(s.restored, 30);
    s.economy.shine = 500;
    s.furniture = {};
    return keep;
  });
  await page.click('[data-tab="store"]');
  await page.evaluate(() => {
    const b = document.querySelector('#store-prev');
    for (let i = 0; i < 3; i++) if (!b.disabled) b.click();
  });
  await sleep(1500 * T);
  const a = await info();
  await sleep(1500 * T);
  const b = await info();
  if (!(b.shopRenders > a.shopRenders)) failures.push(`[${tag}] shop: the diorama does not draw (${a.shopRenders} → ${b.shopRenders})`);
  if (b.renders - a.renders > 1) failures.push(`[${tag}] shop: the workshop scene drew behind the shop (${b.renders - a.renders} frames)`);
  if (b.hall !== 0) failures.push(`[${tag}] shop: the arrows did not lead back to the workshop hall (${b.hall})`);
  const vp = page.viewport();
  const tags = await page.$$eval('#store-tags .furn-tag', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.furn, l: r.left, t: r.top, r: r.right, b: r.bottom }; }));
  const bar = await page.$eval('#store-bar', (e) => e.getBoundingClientRect().bottom);
  const tabsTop = await page.$eval('#tabs', (e) => e.getBoundingClientRect().top);
  if (tags.length !== 8) failures.push(`[${tag}] shop: ${tags.length} furniture tags, expected 8`);
  for (const t of tags) if (t.l < 0 || t.r > vp.width || t.t < bar - 2 || t.b > tabsTop) failures.push(`[${tag}] shop: tag «${t.id}» off the free area (${Math.round(t.l)},${Math.round(t.t)})`);
  await shot(page, `${tag}-shop.png`);
  await smallText(page, `${tag} shop`);
  if (safe) await checkSafeArea(page, `${tag} shop`);
  {
    const bad = await brokenText(page, '#store-name, #store-hint, #store-showcases');
    if (bad.length) failures.push(`[${tag}] shop: ${bad.join('; ')}`);
  }

  // a tap on the rug-free floor piece: the window comes from the canvas pick, not only from the tag
  const piece = b.tags.find((x) => x.id === 'armchair') ?? b.tags[0];
  // above its tag (the tag sits on the piece's front, a bit under the middle)
  await page.mouse.click(piece.x, piece.y - 25);
  await sleep(700 * T);
  let open = await page.$('.modal-card.furniture');
  if (!open) failures.push(`[${tag}] shop: a tap on «${piece.id}» did not open its window`);
  else await page.keyboard.press('Escape');
  await sleep(400);

  // buy tier 1 of the bench through its tag
  await clickLive(page, '[data-furn="bench"]');
  await sleep(700 * T);
  open = await page.$('.modal-card.furniture');
  if (!open) failures.push(`[${tag}] shop: the bench tag did not open the window`);
  else {
    const w = await page.evaluate(() => {
      const c = document.querySelector('.modal-card.furniture');
      const imgs = [...c.querySelectorAll('.furn-pics img')].map((i) => i.naturalWidth);
      return { imgs, bonus: c.querySelector('.furn-bonus')?.textContent ?? '', buy: !!c.querySelector('#furn-buy:not([disabled])'), text: c.textContent };
    });
    if (w.imgs.length !== 2 || w.imgs.some((x) => !x)) failures.push(`[${tag}] shop: window pictures ${JSON.stringify(w.imgs)}`);
    if (!/→/.test(w.bonus)) failures.push(`[${tag}] shop: no «было → станет» in the bonus (${w.bonus})`);
    if (!w.buy) failures.push(`[${tag}] shop: no buy button with 500 shine`);
    await smallText(page, `${tag} furniture window`);
    if (safe) await checkSafeArea(page, `${tag} furniture window`);
    const bad = await brokenText(page, '.modal-card.furniture .btn, .modal-card.furniture .modal-title, .furn-bonus span');
    if (bad.length) failures.push(`[${tag}] furniture window: ${bad.join('; ')}`);
    await shot(page, `${tag}-furniture.png`);
    const n0 = await page.evaluate(() => window.__shine.log.events.length);
    await page.click('#furn-buy');
    await sleep(300);
    // Р.7: dust → flash → the stars of the new tier over the piece
    const rfx = await page.evaluate(() => ({ dust: document.querySelectorAll('.restore-fx .rf-dust').length, flash: document.querySelectorAll('.restore-fx .rf-flash').length, stars: document.querySelectorAll('.restore-fx .rf-star').length }));
    if (rfx.dust < 6 || rfx.flash !== 1 || rfx.stars !== 1) failures.push(`[${tag}] shop: restoring the bench shows no dust / flash / star ${JSON.stringify(rfx)}`);
    await sleep(300);
    const r = await page.evaluate((n0) => {
      const g = window.__shine;
      const ev = g.log.events.slice(n0);
      return { tier: g.state.furniture.bench, shine: g.state.economy.shine, up: ev.filter((e) => e.type === 'furniture_up').length, spend: ev.find((e) => e.type === 'spend_shine')?.data?.what };
    }, n0);
    if (r.tier !== 1 || r.up !== 1 || r.spend !== 'furniture:bench' || !(r.shine < 500)) failures.push(`[${tag}] shop: buying the bench: ${JSON.stringify(r)}`);
  }

  // not enough shine: «Не хватает», where to earn, the price button disabled, «В мастерскую» goes there
  await page.evaluate(() => (window.__shine.state.economy.shine = 0));
  await clickLive(page, '[data-furn="sink"]');
  await sleep(700 * T);
  {
    const w = await page.evaluate(() => ({
      short: document.querySelector('#furn-buy[disabled]')?.textContent ?? '',
      line: !!document.querySelector('.furn-short'),
      where: !!document.querySelector('#furn-where'),
    }));
    if (!/Не хватает/.test(w.short) || !w.line || !w.where) failures.push(`[${tag}] shop: short of shine: ${JSON.stringify(w)}`);
    await smallText(page, `${tag} furniture short`);
    if (safe) await checkSafeArea(page, `${tag} furniture short`);
    {
      const bad = await brokenText(page, '.modal-card.furniture .btn, .furn-short');
      if (bad.length) failures.push(`[${tag}] furniture short: ${bad.join('; ')}`);
    }
    await shot(page, `${tag}-furniture-short.png`);
    // «Где заработать» explains the sources and leads to the workshop
    await page.click('#furn-where');
    await page.waitForSelector('#furn-go', { visible: true, timeout: 3000 * T }).catch(() => {});
    const ww = await page.evaluate(() => ({ where: !!document.querySelector('.furn-where'), go: !!document.querySelector('#furn-go') }));
    if (!ww.where || !ww.go) failures.push(`[${tag}] shop: «Где заработать»: ${JSON.stringify(ww)}`);
    await smallText(page, `${tag} where to earn`);
    await page.click('#furn-go');
    await sleep(500);
    const tab = await page.evaluate(() => window.__shine.debugInfo().tab);
    if (tab !== 'workshop') failures.push(`[${tag}] shop: «В мастерскую» led to ${tab}`);
  }

  // swipe to the trading hall, then the attic is locked below 60 items
  await page.evaluate((r) => (window.__shine.state.restored = Math.min(59, Math.max(r, 30))), saved.restored);
  await page.click('[data-tab="store"]');
  await sleep(500 * T);
  const y = Math.round(vp.height * 0.55);
  await page.mouse.move(vp.width * 0.8, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(vp.width * (0.8 - i * 0.075), y);
  await page.mouse.up();
  await sleep(1500 * T);
  const c = await info();
  if (c.hall !== 1) failures.push(`[${tag}] shop: a swipe did not move to the trading hall (${c.hall})`);
  await page.click('#store-next');
  await sleep(1500 * T);
  const lock = await page.evaluate(() => ({ hidden: document.querySelector('#store-lock').classList.contains('hidden'), text: document.querySelector('#store-lock-text').textContent, tags: document.querySelector('#store-tags').classList.contains('hidden') }));
  if (lock.hidden || !/60/.test(lock.text) || !lock.tags) failures.push(`[${tag}] shop: the attic is not locked: ${JSON.stringify(lock)}`);
  await smallText(page, `${tag} shop attic`);
  if (safe) await checkSafeArea(page, `${tag} shop attic`);
  await shot(page, `${tag}-shop-attic.png`);

  await page.evaluate((k) => {
    const s = window.__shine.state;
    s.restored = k.restored;
    s.economy.shine = k.shine;
    s.furniture = k.furniture;
    s.workshopFurniture = 0;
  }, saved);
  await page.click('[data-tab="workshop"]');
  await sleep(500);
}

/**
 * 6.4: the shop tour on the first visit. Card 1 (picture, text), then the hand taps the bench tag and the hint says the
 * first restore is free; the window's button is «бесплатно» and pulses; restoring spends no shine (furniture_up with
 * free, no spend_shine), the last card follows, the hand goes, the tour is not shown again.
 */
async function checkShopTour(page, tag, safe) {
  const saved = await page.evaluate(() => {
    const g = window.__shine;
    const s = g.state;
    const keep = { restored: s.restored, furniture: { ...s.furniture }, shine: s.economy.shine };
    s.restored = Math.max(s.restored, 30);
    s.furniture = {};
    s.freeRestore = true;
    s.economy.shine = 0;
    const tips = g.data.profile.tipsSeen;
    for (const id of ['tour:shop1', 'tour:shop']) if (tips.includes(id)) tips.splice(tips.indexOf(id), 1);
    return keep;
  });
  const card = async (what) => {
    const ok = await page.waitForSelector('.modal-card.tour', { visible: true, timeout: 8000 * T }).then(() => true, () => false);
    if (!ok) {
      failures.push(`[${tag}] shop tour: no ${what} card`);
      return;
    }
    await sleep(500 * T);
    const c = await page.evaluate(() => {
      const el = document.querySelector('.modal-card.tour');
      return { img: el.querySelector('.tour-pic img')?.naturalWidth ?? 0, text: el.querySelector('.modal-text')?.textContent ?? '' };
    });
    if (!c.img || c.text.length < 20) failures.push(`[${tag}] shop tour ${what}: ${JSON.stringify(c)}`);
    await smallText(page, `${tag} shop tour ${what}`);
    if (safe) await checkSafeArea(page, `${tag} shop tour ${what}`);
    const bad = await brokenText(page, '.modal-card.tour .btn, .modal-card.tour .modal-title');
    if (bad.length) failures.push(`[${tag}] shop tour ${what}: ${bad.join('; ')}`);
    await shot(page, `${tag}-tour-${what}.png`);
    await page.click('#tour-ok');
    await page.waitForFunction(() => !window.__shine.ui.modalOpen, { timeout: 5000 * T }).catch(() => {});
  };
  await page.click('[data-tab="store"]');
  await card('first');
  await sleep(1200 * T);
  const hand = await page.evaluate(() => {
    const h = document.querySelector('#store-hand');
    const b = document.querySelector('[data-furn="bench"]');
    if (!h || !b || h.classList.contains('hidden')) return null;
    const r = h.getBoundingClientRect(), q = b.getBoundingClientRect();
    return { d: Math.hypot(r.left - (q.left + q.width / 2), r.top - (q.top + q.height / 2)), hint: document.querySelector('#store-hint')?.textContent ?? '' };
  });
  if (!hand || hand.d > 60 || !/бесплатно/.test(hand.hint)) failures.push(`[${tag}] shop tour: the hand on the bench ${JSON.stringify(hand)}`);
  // the three hall buttons stay in one row (mockup 10): two rows squeezed the room and the tags covered each other
  {
    const tops = await page.evaluate(() => [...document.querySelectorAll('.store-row .store-btn')].map((b) => Math.round(b.getBoundingClientRect().top)));
    if (tops.length !== 3 || Math.max(...tops) - Math.min(...tops) > 2) failures.push(`[${tag}] shop: the hall buttons are not in one row (${tops})`);
  }
  await shot(page, `${tag}-tour-hand.png`);
  await clickLive(page, '[data-furn="bench"]');
  await page.waitForSelector('#furn-buy', { visible: true, timeout: 5000 * T }).catch(() => {});
  const btn = await page.evaluate(() => {
    const b = document.querySelector('#furn-buy');
    return b ? { text: b.textContent, disabled: b.disabled, pulse: b.classList.contains('pulse') } : null;
  });
  if (!btn || btn.disabled || !btn.pulse || !/бесплатно/.test(btn.text)) failures.push(`[${tag}] shop tour: the free button ${JSON.stringify(btn)}`);
  {
    const bad = await brokenText(page, '.modal-card.furniture .btn');
    if (bad.length) failures.push(`[${tag}] shop tour: ${bad.join('; ')}`);
  }
  await page.click('#furn-buy').catch(() => {});
  await sleep(400);
  const r = await page.evaluate(() => {
    const g = window.__shine;
    const ev = g.log.events.slice(-4);
    return { tier: g.state.furniture.bench, shine: g.state.economy.shine, free: g.state.freeRestore, up: ev.find((e) => e.type === 'furniture_up')?.data, spend: ev.some((e) => e.type === 'spend_shine') };
  });
  if (r.tier !== 1 || r.shine !== 0 || r.free || !r.up?.free || r.spend) failures.push(`[${tag}] shop tour: the free restore ${JSON.stringify(r)}`);
  await card('done');
  const after = await page.evaluate(() => ({
    hand: !document.querySelector('#store-hand') || document.querySelector('#store-hand').classList.contains('hidden'),
    seen: window.__shine.data.profile.tipsSeen.includes('tour:shop'),
  }));
  if (!after.hand || !after.seen) failures.push(`[${tag}] shop tour: after the tour ${JSON.stringify(after)}`);
  // not again
  await page.click('[data-tab="workshop"]');
  await sleep(300);
  await page.click('[data-tab="store"]');
  await sleep(1000 * T);
  if (await page.evaluate(() => window.__shine.ui.modalOpen)) failures.push(`[${tag}] shop tour: shown again`);
  await page.evaluate((k) => {
    const s = window.__shine.state;
    s.restored = k.restored;
    s.furniture = k.furniture;
    s.economy.shine = k.shine;
  }, saved);
  await page.click('[data-tab="workshop"]');
  await sleep(400);
}

/**
 * 6.4: «Украсить». The mode hides the hall bar and tags, shows 12 slots inside the room, the drawer with 5 kinds and
 * tiles (pictures, names and prices fit); a first tap on a price tile tries it on, the second buys it (decor_place,
 * spend_shine for shine), a bought variant swaps back for free (decor_place without cost), not enough — the price stays
 * and nothing is placed; «Готово» returns the hall with the decor standing in it.
 */
async function checkDecor(page, tag, safe) {
  const saved = await page.evaluate(() => {
    const s = window.__shine.state;
    const keep = JSON.parse(JSON.stringify({ restored: s.restored, decor: s.decor, coins: s.economy.coins, shine: s.economy.shine }));
    s.restored = Math.max(s.restored, 30);
    s.decor = { owned: [], placed: {}, exclusive: [] };
    s.economy.coins = 10000;
    s.economy.shine = 100;
    return keep;
  });
  await page.click('[data-tab="store"]');
  await page.evaluate(() => {
    const b = document.querySelector('#store-prev');
    for (let i = 0; i < 3; i++) if (!b.disabled) b.click();
  });
  await sleep(1500 * T);
  if (!(await page.$('#store-decor'))) {
    failures.push(`[${tag}] decor: no «Украсить» in the hall`);
    return;
  }
  await page.click('#store-decor');
  await sleep(1500 * T);
  const vp = page.viewport();
  const m = await page.evaluate(() => {
    const vis = (q) => { const e = document.querySelector(q); return !!e && e.offsetParent !== null && getComputedStyle(e).display !== 'none'; };
    const bar = document.querySelector('#decor-bar').getBoundingClientRect();
    const drawer = document.querySelector('#decor-drawer').getBoundingClientRect();
    const slots = [...document.querySelectorAll('.decor-slot')].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, hidden: e.classList.contains('hidden') }; });
    return {
      on: document.querySelector('#store').classList.contains('decor'),
      hallBar: vis('#store-bar'), tags: vis('#store-tags'),
      barBottom: bar.bottom, drawerTop: drawer.top,
      slots, kinds: document.querySelectorAll('.decor-tab').length,
      tiles: [...document.querySelectorAll('.decor-tile')].map((e) => ({ v: e.dataset.variant, img: e.querySelector('img')?.naturalWidth ?? 0 })),
    };
  });
  if (!m.on || m.hallBar || m.tags) failures.push(`[${tag}] decor: the mode ${JSON.stringify({ on: m.on, bar: m.hallBar, tags: m.tags })}`);
  if (m.slots.length !== 12 || m.kinds !== 5 || m.tiles.length !== 5 || m.tiles.at(-1).v !== 'sakura' || m.tiles.some((x) => !x.img)) failures.push(`[${tag}] decor: ${m.slots.length} slots, ${m.kinds} kinds, tiles ${JSON.stringify(m.tiles)}`);
  for (const [i, s] of m.slots.entries())
    if (!s.hidden && (s.l < -2 || s.r > vp.width + 2 || s.t < m.barBottom - 24 || s.b > m.drawerTop + 24)) failures.push(`[${tag}] decor: slot ${i} off the room (${Math.round(s.l)},${Math.round(s.t)})`);
  // two markers never cover each other (a covered «+» sat on brass and could not be read or tapped)
  for (const [i, a] of m.slots.entries())
    for (const [j, b] of m.slots.entries()) {
      if (j <= i || a.hidden || b.hidden) continue;
      const d = Math.hypot((a.l + a.r - b.l - b.r) / 2, (a.t + a.b - b.t - b.b) / 2);
      if (d < (a.r - a.l) * 0.95) failures.push(`[${tag}] decor: slots ${i} and ${j} overlap (${Math.round(d)} px apart)`);
    }
  await smallText(page, `${tag} decor`);
  if (safe) await checkSafeArea(page, `${tag} decor`);
  {
    const bad = await brokenText(page, '#decor-bar h2, #decor-sub, #decor-done, .decor-tab, .tile-name, .tile-status');
    if (bad.length) failures.push(`[${tag}] decor: ${bad.join('; ')}`);
  }
  await shot(page, `${tag}-decor.png`);
  // slot 0 is a plant: variants 0 coins, 1 shine, and the weekly set's sakura last (7.2); try on, then buy
  const [coinV, shineV] = m.tiles.map((x) => x.v);
  const tile = (v) => page.click(`.decor-tile[data-variant="${v}"]`);
  await page.click('.decor-slot[data-slot="0"]');
  await tile(shineV);
  await sleep(300);
  const tried = await page.evaluate(() => ({ placed: window.__shine.state.decor.placed['workshop:0'] ?? null, sel: document.querySelector('.decor-tile.selected')?.dataset.variant }));
  if (tried.placed || tried.sel !== shineV) failures.push(`[${tag}] decor: trying on bought it or did not select ${JSON.stringify(tried)}`);
  await tile(shineV);
  await sleep(300);
  const bought = await page.evaluate(() => {
    const g = window.__shine;
    const ev = g.log.events.slice(-3);
    return { placed: g.state.decor.placed['workshop:0'], shine: g.state.economy.shine, put: ev.find((e) => e.type === 'decor_place')?.data, spend: ev.find((e) => e.type === 'spend_shine')?.data?.what, status: document.querySelector('.decor-tile.placed')?.dataset.variant };
  });
  if (bought.placed !== shineV || !(bought.shine < 100) || !bought.put || bought.spend !== 'decor:workshop:0' || bought.status !== shineV) failures.push(`[${tag}] decor: buying ${JSON.stringify(bought)}`);
  await tile(coinV);
  await tile(coinV);
  await sleep(300);
  // back to the bought one — free
  // (helpers keep paying coins meanwhile: the event says what the swap cost)
  const c0 = await page.evaluate(() => window.__shine.state.economy.shine);
  await tile(shineV);
  await sleep(300);
  const swap = await page.evaluate(() => {
    const g = window.__shine;
    const e = g.log.events.filter((x) => x.type === 'decor_place').at(-1)?.data;
    return { placed: g.state.decor.placed['workshop:0'], shine: g.state.economy.shine, ev: e };
  });
  if (swap.placed !== shineV || swap.shine !== c0 || swap.ev?.variant !== shineV || swap.ev.coins || swap.ev.shine) failures.push(`[${tag}] decor: a free swap ${JSON.stringify({ swap, c0 })}`);
  // not enough: nothing is placed
  await page.evaluate(() => { window.__shine.state.economy.coins = 0; window.__shine.state.economy.shine = 0; });
  await page.click('.decor-slot[data-slot="4"]');
  const v4 = await page.$$eval('.decor-tile', (l) => l[3].dataset.variant);
  await tile(v4);
  await tile(v4);
  await sleep(300);
  if (await page.evaluate(() => window.__shine.state.decor.placed['workshop:4'])) failures.push(`[${tag}] decor: placed without the money`);
  await page.click('#decor-done');
  await sleep(1200 * T);
  const back = await page.evaluate(() => ({
    on: document.querySelector('#store').classList.contains('decor'),
    tags: document.querySelectorAll('#store-tags .furn-tag').length,
    visible: window.__shine.debugInfo().shopDecor,
  }));
  if (back.on || back.tags !== 8 || back.visible !== 1) failures.push(`[${tag}] decor: after «Готово» ${JSON.stringify(back)}`);
  await shot(page, `${tag}-decor-hall.png`);
  await page.evaluate((k) => {
    const s = window.__shine.state;
    s.restored = k.restored;
    s.decor = k.decor;
    s.economy.coins = k.coins;
    s.economy.shine = k.shine;
  }, saved);
  await page.click('[data-tab="workshop"]');
  await sleep(400);
}

/**
 * 6.2: showcases. Before the sales hall opens the before/after window has no «На витрину»; after it, the button opens
 * the place sheet (free / taken / closed places, texts fit, nothing small or under the notch), «Поставить» logs
 * display_put and earn_shine, the item stands in the hall as a sprite; the showcase manager sells it (display_sell,
 * coins); a full counter replaces the cheapest item (display_sell with replaced).
 */
async function checkShowcase(page, tag, safe) {
  const finish = async () => {
    await page.evaluate(() => window.__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true, timeout: 30000 * T });
    await sleep(300);
  };
  const saved = await page.evaluate(() => {
    const s = window.__shine.state;
    const keep = { restored: s.restored, display: s.display, furniture: { ...s.furniture } };
    s.restored = Math.min(s.restored, 20);
    s.display = [];
    return keep;
  });
  await finish();
  if (await page.$('#display-btn')) failures.push(`[${tag}] showcase: «На витрину» before the sales hall opens`);
  await page.click('#sell-btn');
  await page.waitForFunction(() => !window.__shine.ui.modalOpen, { timeout: 10000 * T }).catch(() => {});
  await sleep(500);

  await page.evaluate(() => {
    const s = window.__shine.state;
    s.restored = Math.max(s.restored, 30);
    s.furniture = { ...s.furniture, case1: 1 };
  });
  await finish();
  if (!(await page.$('#display-btn'))) failures.push(`[${tag}] showcase: no «На витрину» in the before/after window`);
  else {
    await page.click('#display-btn');
    await page.waitForSelector('.modal-card.showcase', { visible: true, timeout: 5000 * T });
    await sleep(500);
    const w = await page.evaluate(() => {
      const c = document.querySelector('.modal-card.showcase');
      const slots = [...c.querySelectorAll('.show-slot')].map((e) => [...e.classList].filter((x) => ['free', 'taken', 'closed', 'selected'].includes(x)).join('+'));
      return { slots, put: !!c.querySelector('#show-put'), sell: !!c.querySelector('#show-sell'), income: c.querySelector('.show-income')?.textContent ?? '' };
    });
    // 4 counter places + 1 from the first case at tier 1 + the next closed place
    if (w.slots.length !== 6 || w.slots.filter((x) => x.startsWith('free')).length !== 5 || !w.slots.at(-1).startsWith('closed') || !w.slots.some((x) => x.includes('selected'))) failures.push(`[${tag}] showcase: places ${JSON.stringify(w.slots)}`);
    if (!w.put || !w.sell) failures.push(`[${tag}] showcase: buttons ${JSON.stringify(w)}`);
    await smallText(page, `${tag} showcase`);
    if (safe) await checkSafeArea(page, `${tag} showcase`);
    const bad = await brokenText(page, '.modal-card.showcase .btn, .modal-card.showcase .modal-title, .show-slot .slot-free, .show-head b');
    if (bad.length) failures.push(`[${tag}] showcase: ${bad.join('; ')}`);
    await shot(page, `${tag}-showcase.png`);
    // pick the second place, then put
    await page.click('.show-slot[data-place="1"]');
    await sleep(300);
    await page.click('#show-put');
    await sleep(800);
    const r = await page.evaluate(() => {
      const g = window.__shine;
      const ev = g.log.events.slice(-6);
      return { put: ev.find((e) => e.type === 'display_put')?.data, earn: ev.some((e) => e.type === 'earn_shine'), at: g.state.display.findIndex((d) => !!d), current: !!g.state.current };
    });
    if (!r.put || r.put.place !== 1 || r.at !== 1 || !r.earn) failures.push(`[${tag}] showcase: putting: ${JSON.stringify(r)}`);
  }
  await page.waitForFunction(() => !window.__shine.ui.modalOpen, { timeout: 10000 * T }).catch(() => {});

  // the item stands in the sales hall; the manager sells it
  await page.click('[data-tab="store"]');
  await page.evaluate(() => {
    const b = document.querySelector('#store-prev');
    for (let i = 0; i < 3; i++) if (!b.disabled) b.click();
    document.querySelector('#store-next').click();
  });
  await sleep(2000 * T);
  const shown = await page.evaluate(() => window.__shine.debugInfo().shopDisplayed);
  if (shown !== 1) failures.push(`[${tag}] showcase: ${shown} sprites in the hall, expected 1`);
  await shot(page, `${tag}-shop-display.png`);
  const label = await page.$eval('#store-showcases', (e) => e.textContent);
  if (!/1\/5/.test(label)) failures.push(`[${tag}] showcase: the hall button says «${label}»`);
  await page.click('#store-showcases');
  await page.waitForSelector('.modal-card.manage', { visible: true, timeout: 5000 * T });
  await sleep(300);
  await smallText(page, `${tag} showcase manager`);
  if (safe) await checkSafeArea(page, `${tag} showcase manager`);
  {
    const bad = await brokenText(page, '.modal-card.manage .btn, .show-slot .slot-name');
    if (bad.length) failures.push(`[${tag}] showcase manager: ${bad.join('; ')}`);
  }
  await shot(page, `${tag}-showcase-manager.png`);
  const coins0 = await page.evaluate(() => window.__shine.state.economy.coins);
  await page.click('[data-modal="sell-1"]');
  await sleep(800);
  const sold = await page.evaluate(() => {
    const g = window.__shine;
    return { ev: g.log.events.slice(-4).find((e) => e.type === 'display_sell')?.data, left: g.state.display.filter(Boolean).length, coins: g.state.economy.coins };
  });
  if (!sold.ev || sold.left !== 0 || !(sold.coins > coins0)) failures.push(`[${tag}] showcase: selling from the manager: ${JSON.stringify(sold)}`);
  if (await page.evaluate(() => window.__shine.ui.modalOpen)) await page.keyboard.press('Escape');
  await sleep(300);

  await page.evaluate((k) => {
    const s = window.__shine.state;
    s.restored = k.restored;
    s.display = k.display;
    s.furniture = k.furniture;
  }, saved);
  await page.click('[data-tab="workshop"]');
  await sleep(500);
}

/**
 * 6.3: customer orders. A board with an order for the item on the stand (plus a set order for two) and an empty slot:
 * «В заказ» in the before/after window gives it (`order_take`), the bubble «!» over the counter and the badge on
 * «Заказы», the sheet (reputation, cards, timer, texts fit, safe area), «Отдать» hands it over (`order_done`,
 * coins, shine, reputation), the slot waits for a new customer.
 */
async function checkOrders(page, tag, safe) {
  const saved = await page.evaluate(() => {
    const s = window.__shine.state;
    const keep = JSON.parse(JSON.stringify({ restored: s.restored, orders: s.orders, reputation: s.reputation, repTierPaid: s.repTierPaid }));
    s.restored = Math.max(s.restored, 30);
    const item = s.current.itemId;
    const other = window.__shine.debugItemIds().find((id) => id !== item);
    s.orders.slots = [
      { id: 900, customer: 'collector', kind: 'item', item, need: 1, got: [], coins: 120, shine: 6, rep: 4 },
      { id: 901, customer: 'tea', kind: 'set', collection: 'tea', need: 2, got: [{ itemId: other, rarity: 'common', golden: false }], coins: 340, shine: 12, rep: 7 },
      null,
    ];
    s.orders.wait = [0, 0, 760];
    return keep;
  });
  await page.evaluate(() => window.__shine.debugCleanAll());
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 30000 * T });
  await sleep(300);
  if (!(await page.$('#order-btn'))) failures.push(`[${tag}] orders: no «В заказ» in the before/after window`);
  else {
    const bad = await brokenText(page, '#modal .modal-actions .btn');
    if (bad.length) failures.push(`[${tag}] orders: finish buttons: ${bad.join('; ')}`);
    await page.click('#order-btn');
    await page.waitForFunction(() => !window.__shine.ui.modalOpen, { timeout: 10000 * T }).catch(() => {});
    await sleep(500);
    const r = await page.evaluate(() => {
      const g = window.__shine;
      const o = g.state.orders.slots[0];
      return { take: g.log.events.slice(-6).find((e) => e.type === 'order_take')?.data, got: o?.got.length };
    });
    if (!r.take || r.take.order !== 900 || r.got !== 1) failures.push(`[${tag}] orders: giving: ${JSON.stringify(r)}`);
  }

  // the hall: bubble over the counter, badge on «Заказы»
  await page.click('[data-tab="store"]');
  await page.evaluate(() => {
    const b = document.querySelector('#store-prev');
    for (let i = 0; i < 3; i++) if (!b.disabled) b.click();
    document.querySelector('#store-next').click();
  });
  await sleep(2000 * T);
  const hall = await page.evaluate(() => ({
    bubble: !!document.querySelector('#store-customer.ready'),
    badge: document.querySelector('#store-orders .store-badge')?.textContent ?? '',
    rep: !!document.querySelector('#store-actions .rep-bar'),
  }));
  if (!hall.bubble || !hall.badge || !hall.rep) failures.push(`[${tag}] orders: hall ${JSON.stringify(hall)}`);
  {
    const bad = await brokenText(page, '#store-orders, #store-showcases');
    if (bad.length) failures.push(`[${tag}] orders: hall buttons: ${bad.join('; ')}`);
  }
  if (safe) await checkSafeArea(page, `${tag} orders hall`);
  await shot(page, `${tag}-shop-orders.png`);
  await page.click('#store-customer');
  await page.waitForSelector('.modal-card.orders', { visible: true, timeout: 5000 * T });
  await sleep(600);
  const sheet = await page.evaluate(() => {
    const c = document.querySelector('.modal-card.orders');
    return {
      cards: c.querySelectorAll('.order-card').length,
      ready: c.querySelectorAll('.order-card.ready').length,
      wait: c.querySelector('.order-time')?.textContent ?? '',
      missing: c.querySelectorAll('.piece.missing').length,
      done: c.querySelectorAll('.piece.done').length,
      give: !!c.querySelector('[data-modal="give-0"]'),
      rep: c.querySelector('.rep-note')?.textContent ?? '',
    };
  });
  if (sheet.cards !== 3 || sheet.ready !== 1 || !sheet.give || sheet.missing !== 1 || sheet.done !== 2 || !/\d+:\d\d/.test(sheet.wait) || !sheet.rep) failures.push(`[${tag}] orders: sheet ${JSON.stringify(sheet)}`);
  await smallText(page, `${tag} orders`);
  if (safe) await checkSafeArea(page, `${tag} orders`);
  {
    const bad = await brokenText(page, '.modal-card.orders .btn, .order-title, .order-who, .order-wait, .rep-note, .order-progress, .order-caption');
    if (bad.length) failures.push(`[${tag}] orders: ${bad.join('; ')}`);
  }
  await shot(page, `${tag}-orders.png`);
  const before = await page.evaluate(() => ({ coins: window.__shine.state.economy.coins, shine: window.__shine.state.economy.shine, rep: window.__shine.state.reputation }));
  await page.click('[data-modal="give-0"]');
  await sleep(800);
  const after = await page.evaluate(() => {
    const g = window.__shine;
    const s = g.state;
    return { ev: g.log.events.slice(-8).find((e) => e.type === 'order_done')?.data, coins: s.economy.coins, shine: s.economy.shine, rep: s.reputation, slot: s.orders.slots[0], wait: s.orders.wait[0], open: !!document.querySelector('.modal-card.orders') };
  });
  if (!after.ev || after.ev.order !== 900 || after.coins < before.coins + 120 || after.shine < before.shine + 6 || after.rep < before.rep + 4 || after.slot || !(after.wait > 0) || !after.open)
    failures.push(`[${tag}] orders: handing over: ${JSON.stringify({ ...after, before })}`);
  if (await page.evaluate(() => window.__shine.ui.modalOpen)) await page.keyboard.press('Escape');
  await sleep(300);
  await page.evaluate((k) => Object.assign(window.__shine.state, k), saved);
  await page.click('[data-tab="workshop"]');
  await sleep(500);
}

/**
 * 3.1: every «Новое» card (plus a dust card as a smoke test of the shared card): the live preview draws and moves,
 * the hand is there, texts are not small or cut, nothing under the notch; «Понятно» closes it.
 */
async function checkIntroCards(page, tag, safe) {
  const ids = [...(await page.evaluate(() => window.__shine.introIds())), 'dust'];
  for (const id of ids) {
    await page.evaluate((id) => void window.__shine.showIntro(id), id);
    await page.waitForSelector('#intro-ok', { visible: true });
    await sleep(900 * Math.min(T, 2));
    const a = await page.evaluate(() => {
      const c = document.querySelector('#modal .intro-anim canvas');
      const g = c?.getContext('2d');
      if (!g) return null;
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0, sum2 = 0, n = 0;
      for (let i = 0; i < d.length; i += 4 * 97) { const v = d[i] + d[i + 1] + d[i + 2]; sum += v; sum2 += v * v; n++; }
      return { frames: window.__shine.introPreview?.frames ?? 0, spread: Math.sqrt(sum2 / n - (sum / n) ** 2), hand: !!document.querySelector('#modal .intro-hand svg') };
    });
    // the picture changes where the hand is (the mask and the hand use the same coordinates)
    const near = await page.evaluate(async () => {
      const c = document.querySelector('#modal .intro-anim canvas');
      const pv = window.__shine.introPreview;
      if (!c || !pv) return null;
      const g = c.getContext('2d');
      const grab = () => g.getImageData(0, 0, c.width, c.height).data;
      const a = grab();
      const h0 = pv.handAt();
      await new Promise((r) => setTimeout(r, 250));
      const b = grab();
      const h1 = pv.handAt();
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
        const i = (y * c.width + x) * 4;
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) { sx += x; sy += y; n++; }
      }
      if (n < 4) return { n };
      const hx = (h0.x + h1.x) / 2, hy = (h0.y + h1.y) / 2;
      return { n, off: Math.hypot(sx / n - hx, sy / n - hy) / c.width };
    });
    if (near && near.n >= 4 && near.off > 0.25) failures.push(`[${tag}] intro ${id}: the picture changes away from the hand (${(near.off * 100) | 0}% of the card)`);
    await sleep(250);
    const b = await page.evaluate(() => window.__shine.introPreview?.frames ?? 0);
    if (!a) failures.push(`[${tag}] intro ${id}: no preview canvas`);
    else {
      if (a.spread < 8) failures.push(`[${tag}] intro ${id}: preview is blank (spread ${a.spread.toFixed(1)})`);
      if (b <= a.frames) failures.push(`[${tag}] intro ${id}: preview does not animate (${a.frames} → ${b} frames)`);
      if (!a.hand) failures.push(`[${tag}] intro ${id}: no hand`);
    }
    await shot(page, `${tag}-intro-${id}.png`);
    await smallText(page, `${tag} intro ${id}`);
    if (safe) await checkSafeArea(page, `${tag} intro ${id}`);
    const bad = await brokenText(page, '#modal .modal-title, #modal .modal-text');
    if (bad.length) failures.push(`[${tag}] intro ${id}: ${bad.join('; ')}`);
    await page.click('#intro-ok');
    await sleep(400);
    const st = await page.evaluate(() => ({ open: window.__shine.ui.modalOpen, preview: !!window.__shine.introPreview }));
    if (st.open || st.preview) failures.push(`[${tag}] intro ${id}: card did not close (${JSON.stringify(st)})`);
  }
}

/**
 * Р.5: «Как новенькие!» — title, rarity ribbon, name, reward chips; the «До» circle opens the curtain, «До» / «После»
 * move it to the ends, a drag puts it under the finger; the pictures differ (before ≠ after).
 */
async function checkFinish(page, tag) {
  const label = `[${tag}] before/after`;
  const w = await page.evaluate(() => {
    const m = document.querySelector('#modal .modal-card.finish');
    return {
      title: m?.querySelector('.modal-title')?.textContent ?? '',
      ribbon: !!m?.querySelector(':scope > .ribbon'),
      name: m?.querySelector('.finish-name')?.textContent ?? '',
      chips: m?.querySelectorAll('.chip-r').length ?? 0,
      rays: !!m?.querySelector('.finish-fx .rays'),
      same: m?.querySelector('.ba-before')?.src === m?.querySelector('.ba-after')?.src,
    };
  });
  // Б23: the picture is the item itself, without the flash of the finish (brass came out white)
  const lit = await page.evaluate(async () => {
    const g = window.__shine;
    const luma = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 40;
      const x = c.getContext('2d');
      x.drawImage(img, img.width * 0.35, img.height * 0.35, img.width * 0.3, img.height * 0.3, 0, 0, 40, 40);
      const d = x.getImageData(0, 0, 40, 40).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      return sum / 1600;
    };
    g.item.uniforms.uShine.value = 0;
    const real = g.stage.snapshot(300);
    return { real: await luma(real), shown: await luma(document.querySelector('#modal .ba-after').src) };
  });
  if (Math.abs(lit.real - lit.shown) > 8) failures.push(`${label}: the «after» picture is lit differently from the item (${lit.shown.toFixed(0)} against ${lit.real.toFixed(0)})`);
  if (!/Как новенькие|Золотая находка/.test(w.title)) failures.push(`${label}: title «${w.title}»`);
  if (!w.ribbon || !w.name || w.chips < 2 || !w.rays) failures.push(`${label}: window parts ${JSON.stringify(w)}`);
  if (w.same) failures.push(`${label}: the «До» picture is the «После» picture`);
  const x = () => page.$eval('#modal .ba', (e) => [e.dataset.mode, parseFloat(e.style.getPropertyValue('--x'))]);
  await page.click('#ba-open');
  await sleep(150);
  let [mode] = await x();
  if (mode !== 'curtain') failures.push(`${label}: the «До» circle did not open the curtain (${mode})`);
  await page.click('#ba-before');
  const full = (await x())[1];
  await page.click('#ba-after');
  const none = (await x())[1];
  if (full !== 100 || none !== 0) failures.push(`${label}: «До» / «После» set the curtain to ${full} / ${none}`);
  const r = await page.$eval('#modal .ba', (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  await page.touchscreen.touchStart(r.x + r.w * 0.8, r.y + r.h * 0.3);
  for (let k = 1; k <= 6; k++) await page.touchscreen.touchMove(r.x + r.w * (0.8 - k * 0.09), r.y + r.h * 0.3);
  await page.touchscreen.touchEnd();
  const dragged = (await x())[1];
  if (!(Math.abs(dragged - 26) < 8)) failures.push(`${label}: dragging the curtain to 26 % left it at ${dragged} %`);
  await shot(page, `${tag}-03b-curtain.png`);
  await smallText(page, `${tag} curtain`);
}

/**
 * 3.4: polishing. Item #50 (the vase): after the auto-finish the «Новое» card, then the before/after window (Р.5) with
 * «Отполировать · до +30 %» (pulses the first time) and «Продать» at the base price; the rag raises the shine and the
 * price, the hand shows the rub and comes back after 8 s without shine; «Готово» goes back to the window, now without
 * «Отполировать», at the polished price; selling logs polish_done with the percent; the stats screen counts it.
 * The next item from #50 sold right away: base price, no polish_done, no pulse.
 */
async function checkPolish(page, tag) {
  const label = `[${tag}] polish #50`;
  void page.evaluate(() => window.__shine.debugJump(50));
  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean' && window.__shine.state.current?.n === 50, { timeout: 30000 * T });
  let d = await info(page);
  if (d.item !== 'vase') failures.push(`${label}: item ${d.item}, expected vase`);
  if (d.dull !== 1) failures.push(`${label}: the clean surface is not dull before polishing`);
  await page.evaluate(() => window.__shine.debugCleanAll());
  await page.waitForSelector('#intro-ok', { visible: true, timeout: 30000 * T });
  const text = await page.$eval('#modal .modal-text', (e) => e.innerHTML);
  if ((text.match(/<b>/g) ?? []).length !== 1) failures.push(`${label}: card text needs one highlighted word: ${text}`);
  await shot(page, `${tag}-polish-card.png`);
  await page.click('#intro-ok');
  await page.waitForSelector('#modal #polish-btn', { visible: true, timeout: 10000 * T });
  await sleep(300);
  const choose = await page.evaluate(() => ({
    sell: document.querySelector('#sell-btn')?.textContent ?? '',
    pulse: document.querySelector('#polish-btn')?.classList.contains('pulse'),
    text: document.querySelector('#polish-btn')?.textContent ?? '',
    base: window.__shine.debugInfo().polish?.price,
  }));
  if (!choose.pulse) failures.push(`${label}: «Отполировать» is not highlighted the first time`);
  if (!/Отполировать.*30/.test(choose.text)) failures.push(`${label}: the polish button reads «${choose.text}»`);
  if (!choose.sell.includes(String(choose.base))) failures.push(`${label}: «Продать» does not show the base price ${choose.base}: ${choose.sell}`);
  await shot(page, `${tag}-polish-choose.png`);
  await smallText(page, `${tag} polish choose`);
  let bad = await brokenText(page, '#modal .btn');
  if (bad.length) failures.push(`${label}: ${bad.join('; ')}`);
  await page.click('#polish-btn');
  await sleep(500);
  d = await info(page);
  if (d.phase !== 'polish') failures.push(`${label}: phase ${d.phase} after «Отполировать»`);
  if (d.hint?.gesture !== 'rub') failures.push(`${label}: no hand showing the rag (${JSON.stringify(d.hint)})`);
  // rub with the rag
  const rub = async (ms) => {
    const c = await info(page);
    await page.touchscreen.touchStart(c.x, c.y);
    const t0 = Date.now();
    for (let i = 0; Date.now() - t0 < ms; i++) await page.touchscreen.touchMove(c.x + Math.cos(i * 0.3) * c.r * 0.6, c.y + Math.sin(i * 0.39) * c.r * 0.7);
    await page.touchscreen.touchEnd();
    await sleep(300);
  };
  await rub(1500 * Math.min(T, 2));
  d = await info(page);
  if (d.hint) failures.push(`${label}: the hand stays while polishing`);
  if (!(d.polish?.share > 0.02)) failures.push(`${label}: rubbing did not raise the shine (${JSON.stringify(d.polish)})`);
  const t0 = Date.now();
  try {
    await page.waitForFunction(() => window.__shine.debugInfo().polish?.hand === true, { timeout: 20000 * T });
    const waited = (Date.now() - t0) / 1000;
    if (waited < 6.5) failures.push(`${label}: the hand came back after ${waited.toFixed(1)} s (expected 8 s without shine)`);
  } catch {
    failures.push(`${label}: no hand after 8 s without polishing`);
  }
  if (T === 1) await rub(5000);
  else await page.evaluate(() => window.__shine.debugPolishAll());
  // the share is counted by the game's frame: in software GL 400 ms may hold none
  await page.waitForFunction(() => (window.__shine.debugInfo().polish?.share ?? 1) > 0.5, { polling: 50, timeout: 5000 * T }).catch(() => {});
  await sleep(400);
  const mid = await page.evaluate(() => ({ share: window.__shine.debugInfo().polish?.share ?? 1, done: document.querySelector('#polish-done')?.textContent ?? '', bar: document.querySelector('#progress-text')?.textContent ?? '' }));
  if (!(mid.share > 0.5)) failures.push(`${label}: the shine is ${(mid.share * 100) | 0}% after rubbing all around`);
  await shot(page, `${tag}-polish-rag.png`);
  bad = await brokenText(page, '#polish-bar .btn, #item-info');
  if (bad.length) failures.push(`${label}: ${bad.join('; ')}`);
  if ((await info(page)).phase === 'polish') await page.click('#polish-done').catch(() => {}); // (full shine ends it by itself)
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
  if (await page.$('#modal #polish-btn')) failures.push(`${label}: «Отполировать» is offered again after polishing`);
  const sold = await page.evaluate(() => {
    const g = window.__shine;
    const ev = g.log.events.filter((e) => e.type === 'polish_done');
    return { ev: ev.at(-1)?.data, n: ev.length, price: g.state.current?.polish ? document.querySelector('#sell-btn')?.textContent ?? '' : '', polish: g.state.current?.polish ?? 0 };
  });
  if (sold.n !== 1 || !(sold.ev?.percent > 50) || sold.ev?.item !== 'vase') failures.push(`${label}: polish_done ${JSON.stringify(sold)}`);
  const expect = Math.round(choose.base * (1 + 0.3 * sold.polish));
  if (!sold.price.includes(String(expect))) failures.push(`${label}: sold at «${sold.price}», expected ${expect} (base ${choose.base}, shine ${sold.polish.toFixed(2)})`);
  await page.click('#sell-btn');
  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 60000 * T });
  // the stats screen counts it
  await page.click('[data-tab="profile"]');
  await sleep(400);
  const stats = await page.$eval('#screen-body', (e) => e.textContent);
  if (!/Отполировано\s*1/.test(stats)) failures.push(`${label}: the stats screen does not count the polished item`);
  await page.click('[data-tab="workshop"]');
  await sleep(300);
  // the next item: «Продать» right away sells at the base price, without polish_done; no card, no pulse
  await page.evaluate(() => window.__shine.debugCleanAll());
  await page.waitForSelector('#modal #polish-btn', { visible: true, timeout: 30000 * T });
  if (await page.$('#modal .intro-anim')) failures.push(`${label}: the polish card shows a second time`);
  if (await page.$eval('#polish-btn', (e) => e.classList.contains('pulse'))) failures.push(`${label}: «Отполировать» pulses the second time`);
  const base2 = (await info(page)).polish?.price;
  const price2 = await page.$eval('#sell-btn', (e) => e.textContent);
  if (!price2.includes(String(base2))) failures.push(`${label}: «Продать» without polishing shows «${price2}», expected ${base2}`);
  const n2 = await page.evaluate(() => window.__shine.log.events.filter((e) => e.type === 'polish_done').length);
  if (n2 !== 1) failures.push(`${label}: selling without polishing logged polish_done`);
  await page.click('#sell-btn');
  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 60000 * T });
}

/**
 * 3.2: meeting a new layer on its intro item (cobwebs on #12, stickers on #20): the «Новое» card with one highlighted
 * word, the layer pulses, the hand shows the layer's gesture on the layer; after a touch elsewhere and 8 s without
 * progress on it the hand comes back; the gesture itself (one long sweep / pull) removes the layer.
 */
async function checkLayerIntros(page, tag) {
  for (const [n, id, item, gesture] of [[12, 'web', 'goblet', 'swipe'], [20, 'sticker', 'oilcan', 'peel'], [35, 'crack', 'metaljug', 'trace']]) {
    const label = `[${tag}] intro #${n} ${id}`;
    if (id === 'crack') await buyPutty(page, label);
    void page.evaluate((n) => window.__shine.debugJump(n), n); // resolves after the card is closed
    await page.waitForSelector('#intro-ok', { visible: true, timeout: 30000 * T });
    const text = await page.$eval('#modal .modal-text', (e) => e.innerHTML);
    if ((text.match(/<b>/g) ?? []).length !== 1) failures.push(`${label}: card text needs one highlighted word: ${text}`);
    await shot(page, `${tag}-layer-${id}-card.png`);
    await page.click('#intro-ok');
    await sleep(400);
    let d = await info(page);
    if (d.item !== item) failures.push(`${label}: item ${d.item}, expected ${item}`);
    if (d.teach?.id !== id) failures.push(`${label}: not teaching ${id} (${JSON.stringify(d.teach)})`);
    // the pulse lasts 2 s of the game's own time: wait for it, a loaded machine draws few frames in 400 ms
    const pulsed = await page.waitForFunction(() => { const i = window.__shine.debugInfo(); return i.pulse > 0.02 ? 'yes' : !i.teach || i.teach.t > 1.9 ? 'late' : false; }, { polling: 30, timeout: 15000 * T }).then((h) => h.jsonValue(), () => 'no');
    if (pulsed === 'no' || (pulsed === 'late' && d.teach?.t < 0.8 && !(d.pulse > 0.02))) failures.push(`${label}: the new layer does not pulse (${pulsed}, ${d.pulse} at ${d.teach?.t})`);
    if (id === 'sticker' && !d.stickers) failures.push(`${label}: no sticker was placed`);
    try {
      await page.waitForFunction((g) => window.__shine.debugInfo().hint?.gesture === g, { timeout: 10000 * T }, gesture);
    } catch {
      failures.push(`${label}: no hand with the ${gesture} gesture (${JSON.stringify((await info(page)).hint)})`);
    }
    // the hand sits on the layer (a crack: the hand moves along it)
    d = await info(page);
    if (id === 'crack') {
      const line = await page.evaluate(() => window.__shine.debugCrack());
      const near = line.length && d.hint ? Math.min(...line.map((q) => Math.hypot(d.hint.x - q.x, d.hint.y - q.y))) : Infinity;
      if (near > 40) failures.push(`${label}: the hand is not on the crack (${near | 0} px off, ${line.length} points)`);
    } else {
      const spot = await page.evaluate((id) => window.__shine.debugLayerSpot(id), id);
      if (spot && d.hint && Math.hypot(d.hint.x - spot.x, d.hint.y - spot.y) > 40) failures.push(`${label}: hand at ${d.hint.x | 0},${d.hint.y | 0}, layer at ${spot.x | 0},${spot.y | 0}`);
    }
    await shot(page, `${tag}-layer-${id}-hand.png`);
    // a touch somewhere else: the hand goes; 8 s without progress on the layer — it comes back
    const on = (await page.evaluate(() => window.__shine.debugItemPoint())) ?? d;
    await page.touchscreen.touchStart(on.x, on.y);
    await sleep(150);
    await page.touchscreen.touchEnd();
    await sleep(200);
    const t0 = Date.now();
    if ((await info(page)).teach?.hand) failures.push(`${label}: the hand stays after a touch`);
    try {
      await page.waitForFunction(() => window.__shine.debugInfo().teach?.hand === true, { timeout: 20000 * T });
      const waited = (Date.now() - t0) / 1000;
      if (waited < 7) failures.push(`${label}: the hand came back after ${waited.toFixed(1)} s (expected 8 s without progress)`);
    } catch {
      failures.push(`${label}: no help after 8 s without progress`);
    }
    await sleep(1600); // the item turns that side to the player
    await shot(page, `${tag}-layer-${id}-stuck.png`);
    // the gesture
    const before = (await info(page)).layers[id];
    const cracklog = [];
    if (id === 'crack') {
      // trace the visible rest of a crack with the finger; turn the item when none is in sight
      let last = -1;
      for (let pass = 0; pass < 8 && (await info(page)).teach; pass++) {
        let line = await page.evaluate(() => window.__shine.debugCrack());
        const now = (await info(page)).layers.crack;
        // nothing in sight, or the rest is at the outline (the last pass did nothing): turn that side to the player
        if (line.length < 2 || now <= last + 0.001) {
          await page.evaluate(() => window.__shine.debugFaceLayer('crack'));
          await sleep(1500);
          line = await page.evaluate(() => window.__shine.debugCrack());
        }
        if (line.length < 2) break;
        cracklog.push(`${line.length}pt ${((await info(page)).layers.crack * 100).toFixed(1)}%`);
        await page.touchscreen.touchStart(line[0].x, line[0].y);
        if (pass === 0 && !(await info(page)).puttyStroke) failures.push(`${label}: a touch on the crack is not a putty stroke`);
        last = now;
        // the first pass a little off the line (a finger is not precise), then right on it
        const off = pass === 0 ? 2 : 0;
        for (let i = 1; i < line.length; i++) await page.touchscreen.touchMove(line[i].x + off, line[i].y - off);
        await page.touchscreen.touchEnd();
        await sleep(300);
      }
    } else if (id === 'web') {
      const s = await page.evaluate(() => window.__shine.debugLayerSpot('web'));
      if (!s) failures.push(`${label}: no cobweb spot to sweep`);
      else {
        await page.touchscreen.touchStart(s.x, s.y);
        for (let i = 1; i <= 16; i++) await page.touchscreen.touchMove(s.x + i * 9, s.y - i * 2);
        await page.touchscreen.touchEnd();
      }
    } else {
      const s = await page.evaluate(() => window.__shine.debugSticker(0));
      if (!s) failures.push(`${label}: no sticker on screen`);
      else {
        // take hold of the paper a little left of its centre (its edge may be at the item's outline) and pull along it
        const dx = s.ex - s.x, dy = s.ey - s.y;
        await page.touchscreen.touchStart(s.x - dx * 0.3, s.y - dy * 0.3);
        for (let i = 1; i <= 24; i++) await page.touchscreen.touchMove(s.x - dx * 0.3 + dx * i * 0.15, s.y - dy * 0.3 + dy * i * 0.15);
        await page.touchscreen.touchEnd();
      }
    }
    await sleep(600);
    d = await info(page);
    await shot(page, `${tag}-layer-${id}-after.png`);
    const after = d.layers[id];
    if (id === 'web' && !(after > before + 0.03)) failures.push(`${label}: one long sweep took ${(after - before) * 100 | 0}% of the cobweb`);
    if (id === 'sticker') {
      if (!(after >= 0.6)) failures.push(`${label}: the pull did not peel the sticker (${(after * 100) | 0}%)`);
      if (d.teach) failures.push(`${label}: teaching goes on after the sticker came off`);
    }
    if (id === 'crack') {
      if (!(after >= 0.9)) failures.push(`${label}: tracing filled ${(after * 100) | 0}% of the cracks`);
      if (d.teach) failures.push(`${label}: teaching goes on after the cracks were filled (${(after * 100).toFixed(1)}%; passes: ${cracklog.join(', ')})`);
      // rubbing never fills a crack: checked in tests/cleaner.test.ts
    }
    if (d.phase !== 'clean') failures.push(`${label}: phase ${d.phase}`);
  }
  // finish and sell the last intro item: the checks after this one start on an ordinary item
  await page.evaluate(() => window.__shine.debugCleanAll());
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
  await page.click('#sell-btn');
  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 60000 * T });
}

/**
 * 3.3: the putty brush is in the shop from item #35 only; buying it does not take it in hand and does not touch the
 * tool chain; the goal shows it until bought.
 */
async function buyPutty(page, label) {
  const before = await page.evaluate(() => {
    const g = window.__shine;
    g.state.restored = 33;
    g.state.economy.coins = 1000;
    g.ui.refresh();
    return { tool: g.state.tool };
  });
  await openSheet(page, 'shop');
  await sleep(300);
  if (await page.$('[data-action="buy-tool"][data-id="putty"]')) failures.push(`${label}: the putty brush is in the shop before item #35`);
  await page.click('#sheet-close');
  await sleep(200);
  await page.evaluate(() => {
    const g = window.__shine;
    g.state.restored = 34;
    g.ui.refresh();
  });
  const goal = await page.$eval('#goals', (e) => e.textContent);
  if (!/Замазка/.test(goal)) failures.push(`${label}: the goal does not show the putty brush (${goal.trim()})`);
  // Р.4: no «Магазин» button — a tap on the goal opens the shop
  await page.click('#goals .goal[data-kind="tool"]');
  await sleep(400);
  if ((await page.$eval('#sheet', (e) => (e.classList.contains('hidden') ? '' : e.dataset.kind))) !== 'shop') failures.push(`${label}: a tap on the goal did not open the shop`);
  await sleep(300);
  const btn = await page.$('[data-action="buy-tool"][data-id="putty"]');
  if (!btn) failures.push(`${label}: no putty brush in the shop at item #35`);
  else {
    await btn.click();
    await sleep(300);
    await smallText(page, `${label} shop`);
  }
  await page.click('#sheet-close');
  await sleep(200);
  const st = await page.evaluate(() => ({ owned: window.__shine.state.toolsOwned.includes('putty'), tool: window.__shine.state.tool }));
  if (!st.owned) failures.push(`${label}: the putty brush was not bought`);
  if (st.tool !== before.tool) failures.push(`${label}: buying the putty brush put it in hand (${st.tool})`);
}

/** 2.1: the shared window closes by the cross and by a backdrop tap (and resolves as "cancel"). */
async function checkModalClose(page, label) {
  const restored = await page.evaluate(() => window.__shine.state.restored);
  for (const how of ['cross', 'backdrop']) {
    await page.click('[data-tab="profile"]');
    await sleep(400);
    await page.click('[data-action="reset"]');
    await sleep(300);
    if (how === 'cross') await page.click('#modal .modal-x');
    else await page.mouse.click(6, 6);
    await sleep(300);
    const st = await page.evaluate(() => ({ open: window.__shine.ui.modalOpen, restored: window.__shine.state.restored }));
    if (st.open) failures.push(`[${label}] confirmation did not close by the ${how}`);
    if (st.restored !== restored) failures.push(`[${label}] closing the confirmation by the ${how} reset the progress`);
    await page.click('[data-tab="workshop"]');
    await sleep(200);
  }
}

/**
 * 5.1: the sale that completed a set gave the item's shine (as the window said) and the collection's — two
 * earn_shine; the header shows the total; spending logs spend_shine; the statistics show both counters and sums.
 */
async function checkShine(page, tag, startShine, fin, finShine) {
  const s = await page.evaluate(() => {
    const g = window.__shine;
    const col = [...g.log.events].reverse().find((e) => e.type === 'collection_done');
    return { shine: g.state.economy.shine, earn: g.log.count('earn_shine'), colShine: col?.data?.shine ?? 0, header: document.querySelector('#shine').textContent };
  });
  // the collection's shine comes with the last card (before the window), the item's with the sale
  if (s.shine !== startShine + finShine + s.colShine || fin.shine !== startShine + s.colShine || !(s.colShine > 0)) {
    failures.push(`[${tag}] shine: ${startShine} + ${s.colShine} (collection, window shows ${fin.shine}) + ${finShine} (item) ≠ ${s.shine}`);
  }
  if (s.earn !== fin.earn + 2) failures.push(`[${tag}] earn_shine: ${fin.earn} → ${s.earn}, expected +2 (item and collection)`);
  if (Number(s.header.replace(/\D/g, '')) !== s.shine) failures.push(`[${tag}] header shows shine ${s.header}, state ${s.shine}`);
  const spent = await page.evaluate(() => {
    const g = window.__shine;
    const before = g.state.economy.shine;
    const n0 = g.log.count('spend_shine'); // the shop check (6.1) has spent some already
    const ok = g.spendShine(3, 'e2e');
    const no = g.spendShine(before * 10 + 10, 'e2e');
    return { ok, no, before, after: g.state.economy.shine, n: g.log.count('spend_shine') - n0, total: g.log.count('spend_shine'), header: document.querySelector('#shine').textContent };
  });
  if (!spent.ok || spent.no || spent.after !== spent.before - 3 || spent.n !== 1 || Number(spent.header.replace(/\D/g, '')) !== spent.after) {
    failures.push(`[${tag}] spending shine: ${JSON.stringify(spent)}`);
  }
  await page.click('[data-tab="profile"]');
  await sleep(400);
  const stats = await page.$eval('#screen', (e) => e.textContent);
  for (const want of ['Блеска получено', 'Блеска потрачено', 'earn_shine', `spend_shine: ${spent.total}`, 'furniture_up']) if (!stats.includes(want)) failures.push(`[${tag}] statistics: no «${want}»`);
  await page.click('[data-tab="workshop"]');
  await sleep(400);
}

/**
 * 5.2: four helpers and tool levels. The widget shows the helper that earns the most (not the last one bought) and
 * draws its own scene; a tap opens the sheet with all four. "Upgrade" in the shop raises the newest tool one level,
 * logs upgrade_tool and makes the brush stronger; older tools have no button.
 */
async function checkHelpersAndLevels(page, tag) {
  const saved = await page.evaluate(() => {
    const g = window.__shine;
    const keep = { helpers: { ...g.state.helpers }, toolsOwned: [...g.state.toolsOwned], tool: g.state.tool, toolLevels: { ...g.state.toolLevels }, coins: g.state.economy.coins };
    g.state.helpers = { bench: 12, bath: 1, polisher: 0, blaster: 0 };
    g.ui.refresh();
    return keep;
  });
  const sceneOf = (helpers) => page.evaluate(async (h) => {
    const g = window.__shine;
    Object.assign(g.state.helpers, h);
    g.ui.refresh();
    // the scene is drawn by the game's frame: wait for frames, not for time (software GL on a loaded machine)
    const drawn = g.debugInfo().renders + 3;
    for (let i = 0; i < 200 && g.debugInfo().renders < drawn; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 400));
    const w = document.querySelector('#helper-widget');
    const c = w.querySelector('canvas');
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) ink++;
    // a hash of the picture: different helpers draw different scenes
    let hash = 0;
    for (let i = 0; i < px.length; i += 97) hash = (hash * 31 + px[i]) | 0;
    return { id: w.dataset.helper, title: w.title, ink, hash };
  }, helpers);
  // a top-level bench earns more than a fresh bath → the bench is shown
  const a = await sceneOf({});
  if (a.id !== 'bench' || !a.title.includes('Верстак')) failures.push(`[${tag}] widget: bench 12 vs bath 1 shows ${a.id} «${a.title}»`);
  const scenes = new Set();
  for (const [id, h] of [['bench', { bench: 1, bath: 0, polisher: 0, blaster: 0 }], ['bath', { bath: 5 }], ['polisher', { polisher: 5 }], ['blaster', { blaster: 5 }]]) {
    const r = await sceneOf(h);
    if (r.id !== id) failures.push(`[${tag}] widget shows ${r.id}, expected the strongest — ${id}`);
    if (r.ink < 500) failures.push(`[${tag}] widget scene of ${id} is empty (${r.ink} px)`);
    scenes.add(r.hash);
  }
  if (scenes.size < 4) failures.push(`[${tag}] helper scenes look alike (${scenes.size} different of 4)`);
  await page.click('#helper-widget');
  await sleep(400);
  const cards = await page.$$eval('#sheet-body .helper-ico', (els) => els.map((e) => [...e.classList].find((c) => !['card-ico', 'helper-ico', 'tile-medal', 'brass', 'dashed'].includes(c))));
  if (cards.join() !== 'bench,bath,polisher,blaster') failures.push(`[${tag}] helpers sheet from the widget: ${cards.join()}`);
  await page.click('#sheet-close');
  await sleep(300);

  // tool levels: brush is the newest → one "Upgrade" button, on the brush card
  await page.evaluate(() => {
    const g = window.__shine;
    g.state.toolsOwned = ['sponge', 'brush'];
    g.state.tool = 'brush';
    g.state.toolLevels = {};
    g.state.economy.coins = 100000;
    g.ui.refresh();
  });
  await openSheet(page, 'shop');
  await sleep(300);
  const ups = await page.$$eval('#sheet-body [data-action="upgrade-tool"]', (els) => els.map((e) => e.dataset.id));
  if (ups.join() !== 'brush') failures.push(`[${tag}] upgrade buttons: ${ups.join() || 'none'}, expected only the brush`);
  // two taps on the button (the sheet re-renders with the new level and price under the finger each time)
  const lv = await page.evaluate(async () => {
    const g = window.__shine;
    const n0 = g.log.count('upgrade_tool');
    const tap = async () => {
      document.querySelector('#sheet-body [data-action="upgrade-tool"]').click();
      await new Promise((r) => setTimeout(r, 300));
      const card = document.querySelector('#sheet-body [data-action="upgrade-tool"]')?.closest('.card');
      return { r: g.debugInfo().brushRadius, card: card?.querySelector('.lvl-stars')?.getAttribute('aria-label') ?? '' };
    };
    const a = await tap();
    const b = await tap();
    return { level: g.state.toolLevels.brush, n: g.log.count('upgrade_tool') - n0, a, b };
  });
  if (lv.level !== 3 || lv.n !== 2) failures.push(`[${tag}] upgrade: level ${lv.level}, upgrade_tool +${lv.n} (expected 3 and +2)`);
  if (!(lv.b.r > lv.a.r)) failures.push(`[${tag}] upgrade did not grow the brush (${lv.a.r} → ${lv.b.r})`);
  if (!lv.a.card.includes('Уровень 2/5') || !lv.b.card.includes('Уровень 3/5')) failures.push(`[${tag}] brush card after upgrades: «${lv.a.card}» / «${lv.b.card}»`);
  await page.click('#sheet-close');
  await sleep(300);
  await page.evaluate((k) => {
    const g = window.__shine;
    Object.assign(g.state, { helpers: k.helpers, toolsOwned: k.toolsOwned, tool: k.tool, toolLevels: k.toolLevels });
    g.state.economy.coins = k.coins;
    g.ui.refresh();
  }, saved);
}

/**
 * Р.4 workshop (01-workshop): no «Магазин» / «Помощники» row; the item sits in the free band between the goal card and
 * its name; the gear opens the settings with the sound; the cleaning streak showed up on the first item; the hand shows
 * the goal card once it is ready (a tap opens the shop) and then the helper bubble (a tap opens the helpers).
 */
async function checkWorkshop(page, tag, streak) {
  if (await page.$('#nav')) failures.push(`[${tag}] workshop: the «Магазин / Помощники» row is still there`);
  const lay = await page.evaluate(() => {
    const d = window.__shine.debugInfo();
    const g = document.querySelector('#goals').getBoundingClientRect();
    const i = document.querySelector('#item-info').getBoundingClientRect();
    return { y: d.y, r: d.r, top: g.bottom, bottom: i.top };
  });
  const mid = (lay.top + lay.bottom) / 2;
  if (Math.abs(lay.y - mid) > (lay.bottom - lay.top) * 0.12) failures.push(`[${tag}] workshop: the item is not centred between the goal and its name (${JSON.stringify(lay)})`);
  // the streak: a slow stroke back and forth over the dirty item for ~6 s — «Хорошо», «Отлично», in order; the
  // passes of cleanItem are too quick for it (a player cleans for longer)
  if (T === 1) {
    // a snake over the points that hit the item (a thin item would let a fixed path slip onto empty space and turn it)
    const path = await page.evaluate(() => {
      const g = window.__shine;
      const d = g.debugInfo();
      const rows = [];
      for (let j = -4; j <= 4; j++) {
        const row = [];
        for (let i = -6; i <= 6; i++) {
          const x = d.x + (i / 6) * d.r * 0.9, y = d.y + (j / 4) * d.r * 0.8;
          if (g.stage.pick(x, y)) row.push([x, y]);
        }
        if (row.length) rows.push(rows.length % 2 ? row.reverse() : row);
      }
      return rows.flat();
    });
    if (path.length > 2) {
      await page.touchscreen.touchStart(...path[0]);
      for (let k = 0; k < 220; k++) {
        const i = k % (2 * path.length - 2);
        const [x, y] = path[i < path.length ? i : 2 * path.length - 2 - i];
        await page.touchscreen.touchMove(x, y);
        await sleep(30);
      }
      await page.touchscreen.touchEnd();
    }
    const st = (await info(page)).streak;
    // a busy computer may hold the finger for longer than STREAK_GAP: then the series honestly starts again from 1
    if (Math.max(0, ...st) < 2 || st.some((l, k) => l !== 1 && l !== (st[k - 1] ?? 0) + 1)) failures.push(`[${tag}] workshop: cleaning streak ${JSON.stringify(st)} (first item: ${JSON.stringify(streak)})`);
  }
  // settings: the gear, the sound row toggles the profile, «Готово» closes
  await page.click('#btn-settings');
  await page.waitForSelector('.modal-card.settings #set-sound', { visible: true });
  const m0 = await page.evaluate(() => window.__shine.data.profile.muted);
  await page.click('#set-sound');
  await sleep(150);
  const m1 = await page.evaluate(() => [window.__shine.data.profile.muted, document.querySelector('#set-sound b').textContent]);
  if (m1[0] === m0 || m1[1] !== (m1[0] ? 'Выкл.' : 'Вкл.')) failures.push(`[${tag}] settings: the sound row did not toggle (${m0} → ${JSON.stringify(m1)})`);
  await page.click('#set-sound');
  await smallText(page, `${tag} settings`);
  await page.click('#settings-ok');
  await sleep(300);
  if (await page.$('#modal:not(.hidden) .modal-card.settings')) failures.push(`[${tag}] settings: «Готово» did not close the window`);
  // the goal tip: the goal is ready → the hand on it; a tap opens the shop and the tip is done
  await page.evaluate(() => {
    const g = window.__shine;
    g.state.economy.coins = g.debugInfo().goalNeed;
    g.ui.refresh();
  });
  await page.waitForFunction(() => window.__shine.debugInfo().tip === 'goal', { timeout: 5000 * T }).catch(() => {});
  const tip = await page.evaluate(() => {
    const h = document.querySelector('#tip-hand');
    const g = document.querySelector('#goals .goal').getBoundingClientRect();
    const r = h.getBoundingClientRect();
    return { tip: window.__shine.debugInfo().tip, visible: !h.classList.contains('hidden'), on: r.left >= g.left - 10 && r.left <= g.right && r.top >= g.top && r.top <= g.bottom + 10 };
  });
  if (tip.tip !== 'goal' || !tip.visible || !tip.on) failures.push(`[${tag}] workshop: no hand on the ready goal ${JSON.stringify(tip)}`);
  await shot(page, `${tag}-01b-goal-tip.png`);
  await page.click('#goals .goal');
  await sleep(400);
  const after = await page.evaluate(() => ({ sheet: document.querySelector('#sheet').classList.contains('hidden') ? '' : document.querySelector('#sheet').dataset.kind, tip: window.__shine.debugInfo().tip, seen: window.__shine.data.profile.tipsSeen.includes('tip:goal') }));
  if (after.sheet !== 'shop' || after.tip || !after.seen) failures.push(`[${tag}] workshop: a tap on the goal ${JSON.stringify(after)}`);
  await page.click('#sheet-close');
  await sleep(300);
  // the helpers tip: a helper is affordable → the hand on the bubble, a tap opens the helpers
  await page.evaluate(() => {
    window.__shine.state.economy.coins = Math.max(window.__shine.state.economy.coins, 200);
    window.__shine.ui.refresh();
  });
  await page.waitForFunction(() => window.__shine.debugInfo().tip === 'helpers', { timeout: 5000 * T }).catch(() => {});
  const dot = await page.evaluate(() => [window.__shine.debugInfo().tip, document.querySelector('#helper-widget').classList.contains('dot')]);
  if (dot[0] !== 'helpers' || !dot[1]) failures.push(`[${tag}] workshop: no hand / dot on the helper bubble ${JSON.stringify(dot)}`);
  // the hand points at workshop parts: another tab hides it, coming back shows it again (Р.6: it stayed over the shop)
  await page.click('#tabs [data-tab=profile]');
  await sleep(300);
  const away = await page.evaluate(() => [window.__shine.debugInfo().tip, document.querySelector('#tip-hand').classList.contains('hidden')]);
  if (away[0] || !away[1]) failures.push(`[${tag}] workshop: the tip hand stayed on another tab ${JSON.stringify(away)}`);
  await page.click('#tabs [data-tab=workshop]');
  await page.waitForFunction(() => window.__shine.debugInfo().tip === 'helpers', { timeout: 5000 * T }).catch(() => {});
  if ((await page.evaluate(() => window.__shine.debugInfo().tip)) !== 'helpers') failures.push(`[${tag}] workshop: the tip hand did not come back on the workshop tab`);
  await page.click('#helper-widget');
  await sleep(400);
  const h = await page.evaluate(() => [document.querySelector('#sheet').dataset.kind, window.__shine.debugInfo().tip, window.__shine.data.profile.tipsSeen.includes('tip:helpers')]);
  if (h[0] !== 'helpers' || h[1] || !h[2]) failures.push(`[${tag}] workshop: a tap on the bubble ${JSON.stringify(h)}`);
  await page.click('#sheet-close');
  await sleep(300);
}

/** Б8, Б10, Б11, Б12: shop/helpers cards wrap by words, goals are not cut, album "next" = goal, one new-card notice. */
async function checkTexts(page, tag, safe = false) {
  const hudBad = await brokenText(page, '#helper-widget small, #item-info .item-line, #goals .g-tag');
  if (hudBad.length) failures.push(`[${tag}] hud: ${hudBad.join('; ')}`);
  const goalsBad = await brokenText(page, '#goals .gt span');
  if (goalsBad.length) failures.push(`[${tag}] goals: ${goalsBad.join('; ')}`);
  // a state where locks and long names show up: brush owned, washer and laser locked/affordable mixes
  await page.evaluate(() => {
    const g = window.__shine;
    g.state.toolsOwned = ['sponge', 'brush'];
    g.state.economy.coins = 700;
    g.ui.refresh();
  });
  for (const sheet of ['shop', 'helpers']) {
    await openSheet(page, sheet);
    await sleep(300);
    await smallText(page, `${tag} ${sheet}`);
    if (safe) await checkSafeArea(page, `${tag} ${sheet}`);
    const bad = await brokenText(page, '#sheet-body .card-main, #sheet-body .card-act');
    if (bad.length) failures.push(`[${tag}] ${sheet} cards: ${bad.join('; ')}`);
    // buttons and texts stay inside their card (a long price button must not stick out of it)
    const out = await page.$$eval('#sheet-body .card', (cards) => cards.flatMap((c) => {
      const r = c.getBoundingClientRect();
      return [...c.querySelectorAll('*')].filter((e) => {
        const q = e.getBoundingClientRect();
        return q.width && (q.left < r.left - 1 || q.right > r.right + 1);
      }).map((e) => `"${e.textContent.trim().slice(0, 24)}"`);
    }));
    if (out.length) failures.push(`[${tag}] ${sheet}: sticks out of its card: ${[...new Set(out)].join('; ')}`);
    const narrow = await page.$$eval('#sheet-body .card-main', (els) => els.filter((e) => e.getBoundingClientRect().width < 120).length);
    if (narrow) failures.push(`[${tag}] ${sheet}: ${narrow} card descriptions squeezed under 120 px`);
    if (sheet === 'shop') {
      const lock = await page.$$eval('#sheet-body .lock-line', (els) => els.map((e) => e.textContent.trim()));
      if (!lock.some((t) => t === 'Откроется после мойки')) failures.push(`[${tag}] shop: no "Откроется после мойки" line for the laser (${lock.join(', ')})`);
      const lockedBtn = await page.$('#sheet-body button.buy.locked[aria-disabled="true"]');
      if (!lockedBtn) failures.push(`[${tag}] shop: locked tool has no disabled price button`);
    }
    await page.click('#sheet-close');
    await sleep(200);
  }
  // album "next" card names the same item as the album goal (Р.4: the card shows it once everything is bought)
  const goalItem = await page.evaluate(() => window.__shine.debugInfo().goals.find((g) => g.startsWith('album:'))?.slice(6) ?? null);
  await page.click('[data-tab="collection"]');
  await sleep(1500); // silhouette renders async
  await smallText(page, `${tag} album`);
  if (safe) await checkSafeArea(page, `${tag} album`);
  const next = await page.$eval('#screen-body .acard.next', (e) => ({ id: e.dataset.id, text: e.textContent, img: !!e.querySelector('img') })).catch(() => null);
  await page.click('[data-tab="workshop"]');
  if (goalItem && (!next || next.id !== goalItem)) failures.push(`[${tag}] album next card (${next?.id}) ≠ goal item (${goalItem})`);
  if (next && !/через \d+ предмет/.test(next.text)) failures.push(`[${tag}] album next card has no "через N предметов"`);
  if (next && !next.img) failures.push(`[${tag}] album next card has no silhouette`);
}

/**
 * 4.2 collections: every album tab has 12 cards and fitting texts; restored cards show their 128² "after" picture,
 * kept in IndexedDB; a tap opens the item turning in a window (the finger turns it), the cross closes it; the last
 * card of a set gives the reward once (coins + skin, a window, `collection_done`), the skin is in the shop as a reward.
 */
async function checkCollections(page, tag, safe) {
  await page.click('[data-tab="collection"]');
  await sleep(500);
  const ids = await page.$$eval('#screen-body .col-tab', (l) => l.map((e) => e.dataset.id));
  if (ids.length !== 5) failures.push(`[${tag}] album has ${ids.length} collection tabs, not 5`);
  let pics = 0, owned = 0;
  for (const id of ids) {
    await page.click(`#screen-body .col-tab[data-id="${id}"]`);
    await sleep(250);
    const d = await page.evaluate(() => ({
      on: document.querySelector('#screen-body .col-tab.on')?.dataset.id,
      cards: document.querySelectorAll('#screen-body .album .acard').length,
      owned: document.querySelectorAll('#screen-body .acard.owned').length,
      pics: [...document.querySelectorAll('#screen-body .acard.owned .acard-pic img')].filter((i) => i.complete && i.naturalWidth === 128).length,
      reward: !!document.querySelector('#screen-body .col-reward'),
    }));
    if (d.on !== id || d.cards !== 12 || !d.reward) failures.push(`[${tag}] album tab ${id}: on=${d.on}, ${d.cards} cards, reward line ${d.reward}`);
    pics += d.pics;
    owned += d.owned;
    const bad = await brokenText(page, '#screen-body .col-tab span, #screen-body .acard b, #screen-body .acard small, #screen-body .col-reward');
    if (bad.length) failures.push(`[${tag}] album ${id}: ${bad.join('; ')}`);
    await smallText(page, `${tag} album ${id}`);
    if (safe) await checkSafeArea(page, `${tag} album ${id}`);
  }
  if (pics < 3) failures.push(`[${tag}] album: only ${pics} of ${owned} restored cards show a 128² picture`);
  const stored = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('shine-shop');
    r.onsuccess = () => {
      const q = r.result.transaction('thumbs').objectStore('thumbs').count();
      q.onsuccess = () => res(q.result);
      q.onerror = () => res(-1);
    };
    r.onerror = () => res(-1);
  }));
  if (!(stored >= pics)) failures.push(`[${tag}] album pictures not in IndexedDB (${stored} stored, ${pics} shown)`);
  // the 3D view: an owned card with a picture
  const card = await page.$('#screen-body .acard.owned');
  if (!card) {
    const first = await page.$$eval('#screen-body .col-tab', (l) => l.find((e) => !/^0\//.test(e.querySelector('b').textContent))?.dataset.id);
    if (first) await page.click(`#screen-body .col-tab[data-id="${first}"]`);
    await sleep(250);
  }
  await page.click('#screen-body .acard.owned');
  await page.waitForSelector('#modal .viewer-box canvas', { visible: true, timeout: 20000 * T });
  await sleep(800);
  const v0 = await page.evaluate(() => ({ f: window.__shine.viewer?.frames ?? 0, a: window.__shine.viewer?.angle ?? 0 }));
  const box = await page.$eval('#modal .viewer-box canvas', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.move(box.x + box.w * 0.3, box.y + box.h / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.w * (0.3 + i * 0.05), box.y + box.h / 2);
  await page.mouse.up();
  await sleep(400 * T);
  const v1 = await page.evaluate(() => {
    const c = document.querySelector('#modal .viewer-box canvas');
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let drawn = 0;
    for (let i = 3; i < px.length; i += 16) if (px[i] > 200) drawn++;
    return { f: window.__shine.viewer?.frames ?? 0, a: window.__shine.viewer?.angle ?? 0, drawn: drawn / (px.length / 16) };
  });
  if (v1.f <= v0.f) failures.push(`[${tag}] album 3D view does not draw (${v0.f} → ${v1.f} frames)`);
  if (Math.abs(v1.a - v0.a) < 0.5) failures.push(`[${tag}] album 3D view did not turn under the finger (${v0.a.toFixed(2)} → ${v1.a.toFixed(2)})`);
  if (!(v1.drawn > 0.04)) failures.push(`[${tag}] album 3D view is empty (${(v1.drawn * 100).toFixed(1)}% drawn)`);
  await shot(page, `${tag}-album-3d.png`);
  await smallText(page, `${tag} album 3D`);
  if (safe) await checkSafeArea(page, `${tag} album 3D`);
  await page.click('#modal .modal-x');
  await sleep(400);
  if (await page.evaluate(() => !!window.__shine.viewer || window.__shine.ui.modalOpen)) failures.push(`[${tag}] album 3D view did not close`);
  await page.click('[data-tab="workshop"]');
  await sleep(500);
  // the reward: the last card of a set
  const before = await page.evaluate(() => ({ coins: window.__shine.state.economy.coins, shine: window.__shine.state.economy.shine, n: window.__shine.log.count('collection_done') }));
  await page.evaluate(() => window.__shine.debugAlmostCollection('sea'));
  await page.evaluate(() => window.__shine.debugCleanAll());
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 30000 * T });
  await sleep(300);
  // 5.1: the window shows the shine of the sale; selling it flies shine to the header
  const fin = await page.evaluate(() => ({
    text: document.querySelector('#modal .finish-shine')?.textContent ?? '',
    shine: window.__shine.state.economy.shine,
    earn: window.__shine.log.count('earn_shine'),
  }));
  const finShine = Number(fin.text.replace(/\D/g, ''));
  if (!(finShine > 0)) failures.push(`[${tag}] before/after window: no shine chip (${fin.text})`);
  await page.click('#sell-btn');
  if (!(await page.waitForSelector('.coin-pop.shine-pop', { timeout: 3000 * T }).then(() => true, () => false))) failures.push(`[${tag}] no shine flying to the header after the sale`);
  const got = await page.waitForSelector('#collection-ok', { visible: true, timeout: 10000 * T }).then(() => true, () => false);
  if (!got) failures.push(`[${tag}] no reward window for the complete collection`);
  else {
    await shot(page, `${tag}-collection-done.png`);
    await smallText(page, `${tag} collection done`);
    const bad = await brokenText(page, '#modal .modal-title, #modal .modal-text, #modal .btn');
    if (bad.length) failures.push(`[${tag}] collection reward: ${bad.join('; ')}`);
    await page.click('#collection-ok');
    await sleep(800);
  }
  const after = await page.evaluate(() => ({
    coins: window.__shine.state.economy.coins,
    n: window.__shine.log.count('collection_done'),
    skin: window.__shine.state.skinsOwned.includes('marine'),
    done: window.__shine.state.collections.includes('sea'),
  }));
  if (after.n !== before.n + 1 || !after.skin || !after.done) failures.push(`[${tag}] collection reward: event ${before.n}→${after.n}, skin ${after.skin}, done ${after.done}`);
  if (!(after.coins > before.coins)) failures.push(`[${tag}] collection reward gave no coins (${before.coins} → ${after.coins})`);
  await checkShine(page, tag, before.shine, fin, finShine);
  await page.click('[data-tab="collection"]');
  await sleep(300);
  await page.click('#screen-body .col-tab[data-id="sea"]');
  await sleep(250);
  if (!(await page.$('#screen-body .col-tab[data-id="sea"].done')) || !(await page.$('#screen-body .col-reward.done'))) failures.push(`[${tag}] album does not show the sea collection as complete`);
  await page.click('[data-tab="workshop"]');
  await sleep(300);
  await openSheet(page, 'shop');
  await sleep(400);
  await page.click('[data-action="shop-tab"][data-id="skins"]');
  await sleep(300);
  const shop = await page.evaluate(() => ({
    reward: document.querySelectorAll('#sheet-body .card.skin .skin-reward').length,
    buy: [...document.querySelectorAll('#sheet-body [data-action="buy-skin"]')].map((b) => b.dataset.id),
  }));
  // the 4 other collections' skins and the 3 of the daily reward (7.1) have no price
  if (shop.reward !== 7 || shop.buy.join() !== 'mint,gold') failures.push(`[${tag}] shop: reward skins ${JSON.stringify(shop)}`);
  await page.click('#sheet-close').catch(() => {});
  await sleep(300);
}

/** Б13: the corner helper widget must not cover any item (375×667, initial pose). */
async function checkWidgetOverlap(page) {
  const items = await page.evaluate(() => window.__shine.debugItemIds());
  const hits = [];
  // loading an item with a layer the player has not met opens its «Новое» card and waits for it: this check is only
  // about the layout, so the cards count as seen for its duration (checkLayerIntros walks them afterwards)
  await page.evaluate(() => {
    const tips = window.__shine.data.profile.tipsSeen;
    window.__tipsBackup = [...tips];
    tips.push(...window.__shine.introIds().map((id) => `intro:${id}`));
    window.__todayBackup = { restored: window.__shine.state.restored, dayItem: window.__shine.state.dayItem, weekly: window.__shine.state.weekly };
    window.__shine.state.restored = Math.max(window.__shine.state.restored, 60);
    window.__shine.debugToday('teacup', 'rare', 'tea', 0);
  });
  if (await page.evaluate(() => document.querySelector('#today-bubble').classList.contains('hidden'))) failures.push('the item of the day bubble is not shown');
  for (const id of items) {
    const l = await page.evaluate(async (id) => {
      const g = window.__shine;
      g.state.current = { itemId: id, rarity: 'common', golden: false, n: 9, done: false };
      await g.loadCurrent();
      return g.debugLayout();
    }, id);
    const a = l.item;
    // the helper's bubble on the left and, since 7.2, the item of the day on the right
    for (const [name, w] of [['widget', l.widget], ['today', l.today]])
      if (a.left < w.right && a.right > w.left && a.top < w.bottom && a.bottom > w.top) hits.push(`${id} (item ${Math.round(a.left)},${Math.round(a.top)}–${Math.round(a.right)},${Math.round(a.bottom)} vs ${name} bottom ${Math.round(w.bottom)})`);
  }
  await page.evaluate(() => {
    const tips = window.__shine.data.profile.tipsSeen;
    tips.splice(0, tips.length, ...window.__tipsBackup);
    Object.assign(window.__shine.state, window.__todayBackup);
  });
  if (hits.length) failures.push(`helper widget covers: ${hits.join('; ')}`);
  return items.length;
}

/** Б16: a lost WebGL context is restored without a reload and the game keeps working. */
async function checkContextLoss(page) {
  const lost = await page.evaluate(async () => {
    const gl = window.__shine.stage.renderer.getContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) return 'no-ext';
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 400));
    const overlay = !!document.querySelector('#gl-lost');
    ext.restoreContext();
    await new Promise((r) => setTimeout(r, 1500));
    return { overlay, lostNow: gl.isContextLost(), overlayAfter: !!document.querySelector('#gl-lost'), env: !!window.__shine.stage.scene.environment };
  });
  if (lost === 'no-ext') return;
  if (!lost.overlay) failures.push('no "restoring" overlay while the WebGL context was lost');
  if (lost.lostNow || lost.overlayAfter) failures.push('WebGL context not restored');
  const before = (await info(page)).progress;
  await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean', { timeout: 20000 * T });
  const d = await info(page);
  // from a point on the item (the centre of some items is empty space)
  const on = (await page.evaluate(() => window.__shine.debugItemPoint())) ?? d;
  await page.touchscreen.touchStart(on.x, on.y);
  for (let k = 0; k < 20; k++) await page.touchscreen.touchMove(on.x - d.r * 0.25 + (k * d.r) / 40, on.y + (k % 2 ? 6 : -6));
  await page.touchscreen.touchEnd();
  await sleep(300);
  const after = (await info(page)).progress;
  if (!(after > before)) failures.push('cleaning does not work after the WebGL context came back');
}

/** Б15: reset asks in the game's own dialog (no window.confirm). */
async function checkReset(page) {
  let nativeDialog = false;
  const onDialog = (dlg) => {
    nativeDialog = true;
    void dlg.dismiss();
  };
  page.on('dialog', onDialog);
  await page.click('[data-tab="profile"]');
  await sleep(400);
  await page.click('[data-action="reset"]');
  await sleep(300);
  const ok = await page.$('#confirm-ok');
  if (!ok || nativeDialog) failures.push('reset did not open the game-styled confirmation');
  if (ok) {
    const restored = await page.evaluate(() => window.__shine.state.restored);
    await page.click('#confirm-cancel');
    await sleep(300);
    if ((await page.evaluate(() => window.__shine.state.restored)) !== restored) failures.push('«Оставить» reset the progress');
    await page.click('[data-action="reset"]');
    await sleep(300);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#confirm-ok')]);
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60000 * T });
    if ((await page.evaluate(() => window.__shine.state.restored)) !== 0) failures.push('«Сбросить» did not reset the progress');
  }
  page.off('dialog', onDialog);
}

/** Б16: without WebGL the player sees a clear screen with «Обновить», not a raw error. */
async function checkNoWebgl() {
  const b = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: [...chromeArgs(GPU_PLATFORM).filter((a) => !a.startsWith('--use-angle')), '--disable-webgl', '--disable-3d-apis'] });
  try {
    const page = await b.newPage();
    page.on('pageerror', (e) => errors.push(`[no-webgl] ${e.message}`));
    await page.goto(URL_, { waitUntil: 'load' });
    await page.waitForSelector('#fatal-screen', { timeout: 15000 * T }).catch(() => null);
    const t = await page.$eval('#fatal-screen', (e) => ({ kind: e.dataset.kind, text: e.textContent, btn: !!e.querySelector('#fatal-reload') })).catch(() => null);
    if (!t || t.kind !== 'webgl' || !/Игре нужен WebGL/.test(t.text) || !t.btn) failures.push(`no-WebGL screen missing (${JSON.stringify(t)})`);
  } finally {
    await b.close();
  }
}

/** 2.3: a real v1 save (tests/fixtures) opens in the v2 build with its progress, sound setting and no hand hint. */
/**
 * Р.7 «reduce motion»: nothing moves by itself — no running endless animation but the teaching hands (#hint) and the
 * spinner, the helper's scene and the shop's glints stand still, a sale makes the counter jump without flying coins;
 * the sheet still takes 320 ms in the normal mode (checked here first).
 */
async function checkReducedMotion(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[reduced motion] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[reduced motion] ${e.message}`));
  const endless = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
        .map((a) => a.effect.target)
        .filter((el) => el && !el.closest('#hint') && !el.classList.contains('spinner'))
        .map((el) => `${el.tagName.toLowerCase()}#${el.id}.${[...el.classList].join('.')}`),
    );
  try {
    await page.emulate({ viewport: { width: 375, height: 667, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await page.goto(URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    // the normal mode first: a sheet slides in for 320 ms with an overshoot
    await openSheet(page, 'shop');
    await sleep(100);
    const sheetT = await page.evaluate(() => [...document.querySelectorAll('#sheet, #sheet *')].map((e) => getComputedStyle(e)).find((c) => c.animationName === 'sheetIn')?.animationDuration ?? '');
    if (sheetT !== '0.32s') failures.push(`[motion] the sheet slides in for «${sheetT}», not 320 ms`);
    await page.click('#sheet-close');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    await page.evaluate(() => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push('hand');
      g.state.helpers.bench = 3;
      g.state.economy.coins = 1e6;
      g.ui.refresh();
    });
    await sleep(1200);
    const h0 = await page.evaluate(() => window.__shine.ui.helperT);
    await sleep(800);
    const h1 = await page.evaluate(() => window.__shine.ui.helperT);
    if (h0 !== h1) failures.push(`[reduced motion] the helper's scene still moves (${h0} → ${h1})`);
    let moving = await endless();
    if (moving.length) failures.push(`[reduced motion] workshop: endless animations ${moving.join(', ')}`);
    await page.evaluate(() => window.__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
    await sleep(400);
    moving = await endless();
    if (moving.length) failures.push(`[reduced motion] before/after: endless animations ${moving.join(', ')}`);
    await page.evaluate(() => {
      window.__fly = { ico: 0, bump: 0 };
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains('fly-ico') && window.__fly.ico++))).observe(document.body, { childList: true, subtree: true });
      const pill = document.querySelector('#coins-pill');
      new MutationObserver(() => pill.classList.contains('bump') && window.__fly.bump++).observe(pill, { attributes: true, attributeFilter: ['class'] });
    });
    await page.click('#sell-btn');
    await sleep(1200);
    const fly = await page.evaluate(() => window.__fly);
    if (fly.ico || !fly.bump) failures.push(`[reduced motion] selling: coins still fly or the counter does not jump ${JSON.stringify(fly)}`);
    // the shop: pulsing «+», the customer's bubble, glints
    await page.evaluate(() => {
      const g = window.__shine;
      g.state.restored = Math.max(g.state.restored, 30);
      g.state.economy.shine = 5000;
      g.data.profile.tipsSeen.push('tip:shop', 'tip:shop_start');
      g.state.freeRestore = false;
    });
    await page.click('#tabs [data-tab=store]');
    await sleep(1500);
    await page.evaluate(() => document.querySelector('#modal:not(.hidden) [data-modal]:not([data-modal=x])')?.click());
    await sleep(600);
    moving = await endless();
    if (moving.length) failures.push(`[reduced motion] shop: endless animations ${moving.join(', ')}`);
    // the cat's tip (7.3) stands still too, and the cat does not move
    await page.click('#tabs [data-tab=profile]'); // the tip points at the sliders there (8.1)
    await page.evaluate(() => void window.__shine.ui.catStep('profile', 2, () => {}));
    await page.waitForSelector('#cat-tip:not(.hidden)', { visible: true });
    moving = await endless();
    if (moving.length) failures.push(`[reduced motion] cat's tip: endless animations ${moving.join(', ')}`);
  } finally {
    await page.close();
  }
}

/**
 * 8.3: the music — starts with the first touch, a mood per tab, steps back while the finger cleans (−40 %), under the
 * chime and under the return window; its slider at 0 stops it and leaves the effects alone.
 */
async function checkMusic(browser, vw, vh, tag) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} music] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag} music] ${e.message}`));
  const bad = (m) => failures.push(`[${tag} music] ${m}`);
  const music = () => page.evaluate(() => window.__shine.debugInfo().music);
  /** Waits for a level (0..1 of full volume): ducking ends on the music's own clock. */
  const level = (v, what) =>
    page
      .waitForFunction((v) => Math.abs(window.__shine.debugInfo().music.level - v) < 0.005, { timeout: 12_000 * T, polling: 50 }, v)
      .catch(async () => bad(`${what}: level ${(await music()).level}, expected ${v}`));
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await page.goto(URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    await page.evaluate(() => window.__shine.data.profile.tipsSeen.push('tour:shop1', 'tour:shop')); // no shop tour card over the tabs
    if ((await music()).notes) bad('it plays before the first touch');
    await page.click('[data-tab="store"]');
    await page.waitForFunction(() => window.__shine.debugInfo().music.notes > 0, { timeout: 10_000 * T }).catch(() => bad('no notes after the first touch'));
    if ((await music()).mood !== 'shop') bad('the shop has the workshop’s mood');
    await page.click('[data-tab="workshop"]');
    await sleep(300);
    if ((await music()).mood !== 'workshop') bad('back in the workshop the mood did not change');
    await level(0.5, 'by default');
    // the finger rubs the item: seen from inside the page, a slow machine may miss the moment from outside
    await page.evaluate(() => {
      window.__low = 1;
      const look = () => {
        window.__low = Math.min(window.__low, window.__shine.debugInfo().music.level);
        requestAnimationFrame(look);
      };
      look();
    });
    // from a point on the item: the first one is drawn at random, and left of the centre the magnifier is not there
    const it = await page.evaluate(() => window.__shine.debugItemPoint() ?? window.__shine.debugInfo());
    await page.mouse.move(it.x, it.y);
    await page.mouse.down();
    for (let i = 0; i < 24; i++) {
      await page.mouse.move(it.x - 20 + 40 * (i % 2), it.y + (i % 5) * 4);
      await sleep(30);
    }
    await page.mouse.up();
    const low = await page.evaluate(() => window.__low);
    if (Math.abs(low - 0.3) > 0.005) bad(`while cleaning the level is ${low}, expected 0.3 (−40 %)`);
    await level(0.5, 'after the stroke');
    await page.evaluate(() => window.__shine.sound.chime());
    await level(0.175, 'under the chime');
    await level(0.5, 'after the chime');
    await page.evaluate(() => {
      const g = window.__shine;
      g.state.pendingOffline = { coins: 500, seconds: 3600, items: 5, cap: 7200 };
      void g.offerOffline();
    });
    await page.waitForSelector('#collect-btn', { visible: true });
    await level(0.15, 'under the return window');
    await page.click('#collect-btn');
    await level(0.5, 'after the return window');
    // the slider at 0: silence, the effects stay
    await page.evaluate(() => window.__shine.ui.a.setVolume('music', 0, true));
    await page.waitForFunction(() => window.__shine.debugInfo().music.notes === 0, { timeout: 15_000 * T }).catch(() => bad('at 0 % notes are still planned'));
    if ((await page.evaluate(() => window.__shine.debugInfo().audio)) !== 'running') bad('at 0 % of music the effects are off too');
  } finally {
    await page.close();
  }
}

/**
 * 10.1: ads. Without them (the site) nothing offers a video. With the stand-in: the helpers' boost (×2, 4 a day, the
 * button goes after that), ×2 for a sale and what happens when the video does not load or is closed early (the item is
 * still there, a note, the usual sale), the game is silent and cannot be touched during an ad, an interstitial after
 * item 20 between two items, and none after the next one or right after a purchase.
 */
async function checkAds(browser, vw, vh, tag, safe) {
  const bad = (m) => failures.push(`[${tag} ads] ${m}`);
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000 * T);
    page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} ads] ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`[${tag} ads] ${e.message}`));
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.goto(URL_ + (safe ? '&safe=47,34' : ''), { waitUntil: 'load', timeout: 60_000 * T });
    const clean = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean' && !document.querySelector('#test-ad'), { timeout: 60_000 * T });
    const st = () => page.evaluate(() => {
      const g = window.__shine;
      return { coins: g.state.economy.coins, items: g.state.stats.coinsFromItems, shine: g.state.stats.shineFromItems, boost: g.state.boost, n: g.state.restored, ads: { ...g.state.ads }, log: g.log.events.filter((e) => e.type.startsWith('ad_')).map((e) => `${e.type}:${e.data?.place ?? ''}`) };
    });
    const look = async (label, selector) => {
      await smallText(page, `${tag} ${label}`);
      const broken = await brokenText(page, selector);
      if (broken.length) bad(`${label}: ${broken.join('; ')}`);
      if (safe) await checkSafeArea(page, `${tag} ${label}`);
    };
    /** The item is done: waits for the before/after window and says what it offers. */
    const finish = async () => {
      await clean();
      await page.evaluate(() => window.__shine.debugCleanAll());
      await page.waitForSelector('#sell-btn', { visible: true });
      await sleep(300);
      return page.evaluate(() => ({ double: !!document.querySelector('#double-btn'), price: window.__shine.state.current && Number(document.querySelector('#sell-btn').textContent.replace(/\D/g, '')) }));
    };
    await clean();
    await page.evaluate(() => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push('hand', 'tip:goal', 'tip:helpers', ...g.introIds().map((id) => `intro:${id}`));
      g.state.helpers.bench = 1;
      g.state.restored = 3;
      g.ui.openSheet('helpers');
    });
    await sleep(400);
    if (await page.$('#boost-btn, .boost-offer')) bad('a page without ads offers a video in the helpers’ sheet');

    // the boost: 4 a day
    await page.evaluate(() => window.__shine.debugAds({ ms: 500 }));
    await page.waitForSelector('#boost-btn', { visible: true });
    await sleep(400);
    await look('boost offer', '#sheet-body .boost-offer *');
    await page.click('#boost-btn');
    await page.waitForSelector('#test-ad', { visible: true });
    const during = await page.evaluate(() => ({ audio: window.__shine.debugInfo().audio, wait: !!document.querySelector('#ad-wait'), on: document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.id }));
    if (during.audio === 'running') bad('the game sounds over the ad');
    if (!during.wait || during.on !== 'test-ad') bad(`during the ad the game can be touched (${JSON.stringify(during)})`);
    for (let i = 1; i <= 4; i++) {
      await page.waitForFunction((n) => window.__shine.state.ads.boosts === n && !document.querySelector('#test-ad'), {}, i);
      if (i < 4) await page.click('#boost-btn');
    }
    await sleep(300);
    const b = await st();
    if (b.boost < 4 * 1800 - 60 || b.boost > 4 * 1800) bad(`4 videos gave ${b.boost} s of boost, expected 7200`);
    if (await page.$('#boost-btn')) bad('a fifth boost on the same day is offered');
    await look('boost used up', '#sheet-body .boost-offer *');
    await page.evaluate(() => window.__shine.ui.closeSheet());
    await sleep(400);
    if (await page.evaluate(() => window.__shine.debugInfo().audio === 'suspended')) bad('the sound did not come back after the ads');

    // ×2 for a sale
    let f = await finish();
    if (!f.double) bad('no «×2 за ролик» in the before/after window');
    await look('×2 for a sale', '#modal .btn, #modal .chip-r');
    let s0 = await st();
    await page.click('#double-btn');
    await clean();
    let s1 = await st();
    if (s1.items - s0.items !== f.price * 2) bad(`×2 for a sale: +${s1.items - s0.items}, the price is ${f.price}`);

    // the video does not load, then is closed early: nothing lost, the usual sale
    for (const result of ['failed', 'dismissed']) {
      f = await finish();
      await page.evaluate((result) => window.__shine.debugAds({ result, ms: 200 }), result);
      s0 = await st();
      await page.click('#double-btn');
      await page.waitForSelector('#modal .ad-note', { visible: true });
      await sleep(300);
      await look(`video ${result}`, '#modal .btn, #modal .ad-note');
      if (await page.$('#double-btn')) bad(`${result}: the offer is still there`);
      if ((await st()).items !== s0.items) bad(`${result}: coins changed before the sale`);
      await page.click('#sell-btn');
      await clean();
      s1 = await st();
      if (s1.items - s0.items !== f.price) bad(`${result}: the sale gave ${s1.items - s0.items}, the price is ${f.price}`);
      await page.evaluate(() => window.__shine.debugAds({ ms: 500 }));
    }

    // an interstitial after item 20; not after the next one; not right after a purchase
    const sellNow = async (setup) => {
      await finish();
      await page.evaluate(setup);
      await page.click('#sell-btn');
      const shown = await page.waitForFunction(() => (document.querySelector('#test-ad')?.dataset.kind === 'interstitial' ? 'ad' : window.__shine.debugInfo().phase === 'clean' ? 'clean' : null), { timeout: 30_000 * T, polling: 50 });
      const r = await shown.jsonValue();
      const now = await page.evaluate(() => ({ n: window.__shine.state.restored, current: !!window.__shine.state.current }));
      await clean();
      return { r, ...now };
    };
    const quiet = 'Object.assign(window.__shine.state.ads, { lastAt: 0 }); window.__shine.lastBuyAt = 0;';
    await clean();
    await page.evaluate(() => (window.__shine.state.restored = 18));
    let i = await sellNow(quiet);
    if (i.r !== 'clean') bad(`an interstitial after item ${i.n}, they start at 20`);
    i = await sellNow(quiet);
    if (i.r !== 'ad' || i.n !== 20 || i.current) bad(`after item 20: ${JSON.stringify(i)}, expected an ad between the items`);
    i = await sellNow(quiet);
    if (i.r !== 'clean') bad(`an interstitial after item ${i.n}, the next one is due at 26`);
    await page.evaluate(() => (window.__shine.state.restored = 26));
    i = await sellNow('window.__shine.state.ads.lastAt = 0; window.__shine.lastBuyAt = Date.now();');
    if (i.r !== 'clean') bad('an interstitial right after a purchase');
    const end = (await st()).log.join(' ');
    const want = 'ad_reward:boost ad_reward:boost ad_reward:boost ad_reward:boost ad_reward:sell ad_failed:sell ad_interstitial:';
    if (end !== want) bad(`events: ${end}`);
    await page.reload({ waitUntil: 'load' });
    await clean();
    if ((await st()).ads.boosts !== 4) bad('a reload forgets the boosts of the day');
  } finally {
    await context.close();
  }
}

/**
 * 10.2: purchases. The site has no store: no «+», no skin of the starter pack. With the stand-in: the sheet with the
 * store's prices, a purchase credited once with its event, a cancel and an error that change nothing, a purchase whose
 * answer never came credited on the next start (once), «Без рекламы» stops interstitials and keeps the videos, the
 * starter pack's window once after item 15, a reset keeps what was paid for, «Восстановить покупки».
 */
async function checkStore(browser, vw, vh, tag, safe) {
  const bad = (m) => failures.push(`[${tag} store] ${m}`);
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000 * T);
    page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} store] ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`[${tag} store] ${e.message}`));
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.goto(URL_ + (safe ? '&safe=47,34' : ''), { waitUntil: 'load', timeout: 60_000 * T });
    const clean = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    const st = () => page.evaluate(() => {
      const g = window.__shine;
      return { coins: g.state.economy.coins, shine: g.state.economy.shine, own: { ...g.data.profile.purchases }, skins: g.state.skinsOwned.join(), log: g.log.events.filter((e) => e.type.startsWith('purchase')).map((e) => `${e.type}:${e.data.product}:${e.data.price ?? e.data.why}`) };
    });
    const look = async (label, selector) => {
      await smallText(page, `${tag} ${label}`);
      const broken = await brokenText(page, selector);
      if (broken.length) bad(`${label}: ${broken.join('; ')}`);
      if (safe) await checkSafeArea(page, `${tag} ${label}`);
    };
    const press = async (sel) => {
      await page.waitForSelector(sel, { visible: true });
      await page.$eval(sel, (e) => e.scrollIntoView({ block: 'nearest' }));
      await sleep(100);
      await page.click(sel);
    };
    const buy = async (key, answer = 'buy') => {
      await press(`[data-action="market-buy"][data-id="${key}"]`);
      await page.waitForSelector('#test-store', { visible: true });
      if (!(await page.$('#ad-wait'))) bad(`${key}: the game under the store can be touched`);
      await page.click(`#test-store [data-id="${answer}"]`);
    };
    const thanks = async (label) => {
      await page.waitForSelector('.modal-card.purchased', { visible: true });
      await sleep(400);
      await look(label, '#modal .btn, #modal .chip-r');
      await page.click('#bought-ok');
      await sleep(400);
    };
    const toast = (text) => page.waitForFunction((x) => document.querySelector('#toasts').textContent.includes(x), {}, text).catch(() => bad(`no message «${text}»`));
    await clean();
    if (await page.evaluate(() => getComputedStyle(document.querySelector('#btn-market')).display !== 'none')) bad('«+» on a page without a store');
    await page.evaluate(() => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push('hand', 'tip:goal', 'tip:helpers', ...g.introIds().map((id) => `intro:${id}`));
      g.ui.openSheet('shop');
      document.querySelector('[data-action="shop-tab"][data-id="skins"]').click();
    });
    if (await page.evaluate(() => document.querySelector('#sheet-body').textContent.includes('Королевский'))) bad('the skin of the starter pack is shown where it cannot be bought');
    await page.evaluate(() => {
      window.__shine.ui.closeSheet();
      return window.__shine.debugStore({});
    });

    // the sheet, a purchase, a cancel, an error
    await press('#btn-market');
    await page.waitForSelector('.market-row', { visible: true });
    await sleep(400);
    await look('purchases', '#sheet-body .btn, #sheet-body b, #sheet-body small');
    const sheet = await page.$$eval('.market-buy', (b) => b.map((x) => `${x.dataset.id} ${x.textContent}`).join(', '));
    if (sheet !== 'starter $4.99, shine_s $1.99, shine_m $4.99, shine_l $9.99, noads $3.99') bad(`the sheet offers: ${sheet}`);
    const s0 = await st();
    await buy('shine_s');
    await thanks('thanks for the purchase');
    let s1 = await st();
    if (s1.shine - s0.shine !== 200) bad(`a pack of 200 shine gave ${s1.shine - s0.shine}`);
    await buy('shine_m', 'cancel');
    await toast('Покупка отменена');
    await page.evaluate(() => (window.__shineStore.result = 'error'));
    await buy('shine_l');
    await toast('Покупка не прошла');
    s1 = await st();
    if (s1.shine - s0.shine !== 200) bad('a cancelled or failed purchase gave shine');
    const want = 'purchase:shine_s:1.99 purchase_fail:shine_m:cancelled purchase_fail:shine_l:error';
    if (s1.log.join(' ') !== want) bad(`events: ${s1.log.join(' ')}`);

    // the answer never came (shine_l is still waited for): the next start finds the payment, the one after it does not
    await page.evaluate(() => {
      const k = 'shine-shop/test-store';
      localStorage.setItem(k, JSON.stringify([...JSON.parse(localStorage.getItem(k)), { key: 'shine_l', txId: 'late' }]));
    });
    await page.evaluateOnNewDocument(() => (window.__shineStore = {}));
    await page.reload({ waitUntil: 'load' });
    await thanks('a late purchase');
    let s2 = await st();
    if (s2.shine - s1.shine !== 1500 || s2.own.buying) bad(`a late purchase gave ${s2.shine - s1.shine}, waiting for ${s2.own.buying}`);
    await page.reload({ waitUntil: 'load' });
    await clean();
    await page.waitForFunction(() => window.__shine.marketState === 'ready');
    await sleep(500);
    if ((await st()).shine !== s2.shine) bad('a late purchase was credited twice');

    // «Без рекламы»: no interstitial after item 20, the video for a reward stays; the starter pack is offered once
    await press('#btn-market');
    await buy('noads');
    await thanks('thanks for «Без рекламы»');
    if (!(await page.$('.market-row.noads .tag'))) bad('«Без рекламы» is not marked as bought');
    await page.evaluate(() => {
      const g = window.__shine;
      g.ui.closeSheet();
      g.debugAds({ ms: 200 });
      g.state.restored = 18; // sold as items 19 and 20
      g.lastBuyAt = 0;
    });
    for (const n of [19, 20]) {
      await clean();
      await page.evaluate(() => window.__shine.debugCleanAll());
      await page.waitForSelector('#sell-btn', { visible: true });
      if (n === 20 && !(await page.$('#double-btn'))) bad('«Без рекламы» took away the video for a reward');
      await page.click('#sell-btn');
      const seen = await (await page.waitForFunction(() => (document.querySelector('.starter-offer') ? 'offer' : document.querySelector('#test-ad') ? 'ad' : window.__shine.debugInfo().phase === 'clean' ? 'clean' : null), { polling: 50, timeout: 60_000 * T })).jsonValue();
      if (seen !== (n === 19 ? 'offer' : 'clean')) bad(`after item ${n}: ${seen}`);
      if (seen !== 'offer') continue;
      await sleep(400);
      await look('starter pack', '#modal .btn, #modal .chip-r');
      await page.click('#modal .modal-x');
    }
    await clean();

    // the pack, a reset of the progress, a device that knows nothing
    await press('#btn-market');
    const b0 = await st();
    await buy('starter');
    await thanks('thanks for the starter pack');
    const b1 = await st();
    if (b1.shine - b0.shine !== 300 || b1.coins - b0.coins < 3000 || !b1.skins.includes('royal')) bad(`the starter pack gave ${JSON.stringify({ shine: b1.shine - b0.shine, coins: b1.coins - b0.coins, skins: b1.skins })}`);
    if (await page.$('.market-starter')) bad('the starter pack is offered again');
    await page.evaluate(() => {
      const g = window.__shine;
      g.resetting = true;
      g.saves.reset(g.data.profile);
      location.reload();
    });
    await page.waitForFunction(() => window.__shine?.state?.restored === 0 && window.__shine.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    const r0 = await st();
    if (!r0.skins.includes('royal') || !r0.own.noAds || r0.shine !== 0) bad(`after a reset: ${JSON.stringify(r0)}`);
    await page.waitForFunction(() => window.__shine.marketState === 'ready');
    await page.evaluate(() => {
      const g = window.__shine;
      Object.assign(g.data.profile.purchases, { noAds: false, starter: false, tx: [] });
      g.state.skinsOwned = ['classic'];
    });
    await press('#btn-market');
    await press('.market-restore');
    await toast('Покупки восстановлены');
    const r1 = await st();
    if (!r1.own.noAds || !r1.own.starter || !r1.skins.includes('royal') || r1.shine !== 0) bad(`«Восстановить покупки»: ${JSON.stringify(r1)}`);
    await page.evaluate(() => window.__shine.debugStore({ empty: true }));
    await page.waitForSelector('.market-note .btn', { visible: true });
    await sleep(300);
    await look('no answer of the store', '#sheet-body .btn, #sheet-body p');
  } finally {
    await context.close();
  }
}

/** A stand-in for Google: installations, Remote Config with a balance, an empty gtag.js (calls stay in `dataLayer`). */
class FakeGoogle {
  constructor(entries = {}) {
    this.entries = entries;
    this.calls = [];
  }
  attach(page) {
    return page.setRequestInterception(true).then(() =>
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (!/(^|\.)(googleapis|googletagmanager|google-analytics|google)\.com$/.test(url.hostname)) return void r.continue();
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, content-type, x-goog-api-key, x-firebase-client, x-goog-firebase-installations-auth, content-encoding, if-none-match', 'access-control-allow-methods': '*' };
        if (r.method() === 'OPTIONS') return void r.respond({ status: 204, headers });
        this.calls.push(url.hostname);
        const json = (o) => void r.respond({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(o) });
        const token = { token: 'e2e', expiresIn: '604800s' };
        if (url.hostname.startsWith('firebaseinstallations')) return json({ name: 'projects/p/installations/f', fid: 'cAAAAAAAAAAAAAAAAAAAAA', refreshToken: 'r', authToken: token, ...token });
        // without an ETag the SDK does not take the values
        if (url.hostname.startsWith('firebaseremoteconfig')) {
          headers.etag = 'etag-e2e';
          headers['access-control-expose-headers'] = 'ETag';
          return json({ entries: this.entries, state: 'UPDATE', templateVersion: 1 });
        }
        if (url.hostname === 'firebase.googleapis.com') return json({ measurementId: 'G-E2E', appId: '1:1:web:1' });
        void r.respond({ status: 200, headers, contentType: 'text/javascript', body: '' });
      }),
    );
  }
}

/**
 * 9.1: statistics — in Berlin nothing is loaded before the answer, «no» holds after a reload, the switch in the profile
 * turns it on (events with their names and player properties, no advertising); in Kyiv there is no question and Remote
 * Config sets the balance before the game; the texts of the window and the switch fit.
 */
async function checkTelemetry(browser, vw, vh, tag, safe) {
  const label = `${tag} telemetry`;
  const bad = (m) => failures.push(`[${label}] ${m}`);
  const open = async (zone, google) => {
    // its own storage: the Firebase SDK keeps the installation and the config in IndexedDB
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(30_000 * T);
    page.on('console', (m) => m.type() === 'error' && errors.push(`[${label}] ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.emulateTimezone(zone);
    await page.evaluateOnNewDocument(() => (window.__shineFirebase = { apiKey: 'e2e', projectId: 'p', appId: '1:1:web:1', measurementId: 'G-E2E' }));
    await google.attach(page);
    return { context, page };
  };
  const go = async (page) => {
    await page.goto(safe ? `${URL_}&safe=${SAFE.top},${SAFE.bottom}` : URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  };
  /** What the game told gtag. */
  const sent = (page) => page.evaluate(() => (window.dataLayer ?? []).map((a) => JSON.parse(JSON.stringify([...a]))));
  const look = async (page, what, sel) => {
    await sleep(350);
    await smallText(page, `${label} ${what}`);
    if (safe) await checkSafeArea(page, `${label} ${what}`);
    const b = await brokenText(page, sel);
    if (b.length) bad(`${what}: ${b.join('; ')}`);
    await shot(page, `${tag}-${what}.png`);
  };
  const eu = new FakeGoogle();
  const { context, page } = await open('Europe/Berlin', eu);
  try {
    await go(page);
    await page.waitForSelector('#consent-no', { visible: true }).catch(() => bad('no question in Berlin'));
    await look(page, 'consent', '.modal-title, .modal-text, .consent-note, #consent-no, #consent-yes');
    const same = await page.$$eval('#consent-no, #consent-yes', (l) => new Set(l.map((e) => getComputedStyle(e).backgroundImage + getComputedStyle(e).color)).size);
    if (same !== 1) bad('the two answers look different');
    await page.keyboard.press('Escape');
    if (await page.$eval('#modal', (e) => e.classList.contains('hidden'))) bad('the question closes without an answer');
    await page.click('#consent-no');
    await page.evaluate(() => window.__shine.logEvent('sell', { coins: 1 }));
    await sleep(500);
    await go(page);
    await sleep(1000);
    if (await page.$('#consent-no')) bad('asked again after «no»');
    if (eu.calls.length) bad(`without a «yes» Google was called: ${[...new Set(eu.calls)].join(', ')}`);
    // the switch
    await page.click('[data-tab="profile"]');
    await page.waitForSelector('[data-action="analytics"][aria-checked="false"]', { visible: true });
    await page.$eval('[data-action="analytics"]', (e) => e.scrollIntoView({ block: 'center' }));
    await look(page, 'analytics-switch', '.stat-switch .lbl, .stat-switch small, .stat-switch b');
    await page.click('[data-action="analytics"]');
    await page.waitForSelector('[data-action="analytics"][aria-checked="true"]');
    await page.evaluate(() => window.__shine.logEvent('sell', { item: 'watch', coins: 5, golden: true }));
    await page.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[0] === 'event' && a[1] === 'sell'), { timeout: 20_000 * T }).catch(() => bad('no event after the switch was turned on'));
    const calls = await sent(page);
    const sell = calls.find((a) => a[0] === 'event' && a[1] === 'sell');
    if (sell && (sell[2].item !== 'watch' || sell[2].coins !== 5 || sell[2].golden !== 1)) bad(`the event lost its data: ${JSON.stringify(sell)}`);
    if (!JSON.stringify(calls).includes('"game_language":"ru"')) bad('no player properties');
    const consent = calls.find((a) => a[0] === 'consent');
    if (consent?.[2].ad_storage !== 'denied' || consent[2].ad_personalization !== 'denied') bad(`advertising is not denied: ${JSON.stringify(consent)}`);
    const id = await page.evaluate(() => window.__shine.data.playerId);
    if (JSON.stringify(calls).includes(id)) bad('the player id went to analytics');
    await page.click('[data-action="analytics"]');
    const before = (await sent(page)).filter((a) => a[0] === 'event').length;
    await page.evaluate(() => window.__shine.logEvent('sell', { coins: 1 }));
    await sleep(300);
    if ((await sent(page)).filter((a) => a[0] === 'event').length !== before) bad('events go on after the switch was turned off');
  } finally {
    await context.close();
  }
  const ua = new FakeGoogle({ tool_cost_brush: '77', golden_every: 'oops' });
  const kyiv = await open('Europe/Kyiv', ua);
  try {
    // the first visit waits for the config 2 s at most: a slow machine may start without it, the second one has it saved
    await go(kyiv.page);
    if (await kyiv.page.$('#consent-no')) bad('the question is asked in Kyiv');
    await kyiv.page.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[1] === 'item_start'), { timeout: 20_000 * T }).catch(() => bad('no events in Kyiv'));
    await sleep(1500);
    await go(kyiv.page);
    const price = await kyiv.page.evaluate(() => {
      window.__shine.ui.openSheet('shop');
      return document.querySelector('#sheet-body [data-id="brush"][data-cost]')?.dataset.cost;
    });
    if (price !== '77') bad(`the price from Remote Config is ${price}, expected 77`);
  } finally {
    await kyiv.context.close();
  }
}

/**
 * 9.2: error reports — without a DSN nothing is loaded; with one an uncaught error comes with the release, the
 * environment, the player's id and nothing else about them, tags, breadcrumbs from the event log and the GPU; a lost
 * WebGL context and a broken shader are reported once each.
 */
async function checkSentry(browser) {
  const bad = (m) => failures.push(`[sentry] ${m}`);
  const HOST = 'o1.ingest.sentry.test';
  const open = async (dsn) => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(30_000 * T);
    // the failures made here on purpose are not failures of the game
    page.on('console', (m) => m.type() === 'error' && !/shader error|CONTEXT_LOST|Context Lost/i.test(m.text()) && errors.push(`[sentry] ${m.text()}`));
    page.on('pageerror', (e) => !/e2e boom/.test(e.message) && errors.push(`[sentry] ${e.message}`));
    await page.emulate({ viewport: { width: 375, height: 667, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 11; E2E Phone) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' });
    if (dsn) await page.evaluateOnNewDocument((d) => (window.__shineSentry = d), dsn);
    const reports = [], files = [];
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (/sentry/i.test(url.pathname) && url.hostname !== HOST) files.push(url.pathname);
      if (url.hostname !== HOST) return void r.continue();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (r.method() === 'OPTIONS') return void r.respond({ status: 204, headers });
      for (const line of (r.postData() ?? '').split('\n')) {
        try {
          const o = JSON.parse(line);
          if (o.event_id && o.platform) reports.push(o);
          else if (o.type && o.type !== 'event') bad(`something but an error is sent: ${o.type}`);
        } catch {
          /* not a line of JSON */
        }
      }
      void r.respond({ status: 200, headers, contentType: 'application/json', body: '{}' });
    });
    await page.goto(URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    return { context, page, reports, files };
  };
  const until = async (f, ms = 15_000 * T) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const v = f();
      if (v) return v;
    }
    return null;
  };

  const off = await open('');
  await sleep(500);
  if (off.files.length) bad(`without a DSN the SDK is loaded: ${off.files.join(', ')}`);
  await off.context.close();

  const { context, page, reports } = await open(`https://e2e@${HOST}/1`);
  try {
    const id = await page.evaluate(() => {
      const g = window.__shine;
      g.data.profile.name = 'Secret Name';
      setTimeout(() => {
        throw new Error('e2e boom for player@example.com at https://x.supabase.co/rest?user_id=eq.77');
      });
      return g.data.playerId;
    });
    const boom = await until(() => reports.find((r) => r.exception?.values?.some((v) => /e2e boom/.test(v.value))));
    if (!boom) bad('an uncaught error is not reported');
    else {
      if (!/^shine-shop@\d+\.\d+\.\d+/.test(boom.release)) bad(`release: ${boom.release}`);
      if (!['web', 'development'].includes(boom.environment)) bad(`environment: ${boom.environment}`);
      if (JSON.stringify(boom.user) !== JSON.stringify({ id })) bad(`user: ${JSON.stringify(boom.user)}, expected only the id`);
      for (const k of ['item', 'tool', 'tab', 'language', 'gpu']) if (!boom.tags?.[k]) bad(`no tag ${k}: ${JSON.stringify(boom.tags)}`);
      const crumbs = [boom.breadcrumbs ?? []].flat().flatMap((c) => (Array.isArray(c.values) ? c.values : c));
      if (!crumbs.some((c) => c.message === 'item_start') || crumbs.some((c) => c.category !== 'game')) bad(`breadcrumbs: ${JSON.stringify(crumbs).slice(0, 300)}`);
      if (/[?#]/.test(boom.request?.url ?? '')) bad(`the address keeps its query: ${boom.request.url}`);
      if (!boom.contexts?.graphics?.gpu) bad(`no graphics context: ${JSON.stringify(boom.contexts)}`);
      const all = JSON.stringify(boom);
      for (const s of ['player@example.com', 'eq.77', 'Secret Name']) if (all.includes(s)) bad(`the report contains «${s}»`);
    }
    await page.evaluate(() => {
      const { renderer } = window.__shine.stage;
      const gl = renderer.getContext();
      const make = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const vs = make(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(0.0); }'), fs = make(gl.FRAGMENT_SHADER, 'void main() { broken; }');
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      for (let i = 0; i < 3; i++) renderer.debug.onShaderError(gl, p, vs, fs);
    });
    if (!(await until(() => reports.find((r) => r.tags?.gl === 'shader')))) bad('a broken shader is not reported');
    await page.evaluate(async () => {
      const ext = window.__shine.stage.renderer.getContext().getExtension('WEBGL_lose_context');
      ext.loseContext();
      await new Promise((r) => setTimeout(r, 300));
      ext.restoreContext();
    });
    const lost = await until(() => reports.find((r) => r.tags?.gl === 'context_lost'));
    if (!lost) bad('a lost WebGL context is not reported');
    else if (lost.tags.hidden === undefined) bad('the lost context does not say if the page was hidden');
    await sleep(500);
    for (const k of ['shader', 'context_lost']) if (reports.filter((r) => r.tags?.gl === k).length > 1) bad(`${k} is reported more than once`);
  } finally {
    await context.close();
  }
}

/**
 * 9.3: the overlay shows live numbers and lets touches through; preparing an item compiles no shader a second time and
 * reads the GPU back at most twice; the benchmark measures five items and the shop and leaves the save as it was.
 */
// the store app (11.1) on a stand-in of its plugins (`__shineShell`): the save in the system storage, vibration, the
// reminder, «Back» of Android; on the site none of its switches is shown
async function checkApp(browser, vw, vh, tag, safe) {
  const bad = (m) => failures.push(`[${tag} app] ${m}`);
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000 * T);
    page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} app] ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`[${tag} app] ${e.message}`));
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    const url = URL_ + (safe ? '&safe=47,34' : '');
    const clean = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 * T });
    await clean();
    await page.evaluate(() => window.__shine.ui.setTab('profile'));
    if (await page.$('[data-action="app-setting"]')) bad('the switches of the app are shown on the site');

    await page.evaluateOnNewDocument(() => {
      const calls = (window.__calls = []), disk = 'app-disk:';
      window.__allow = false;
      window.__shineShell = {
        platform: 'ios',
        admob: {
          requestConsentInfo: async () => ({ status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }),
          showPrivacyOptionsForm: async () => void calls.push('ad options'),
          requestTrackingAuthorization: async () => {}, initialize: async () => {}, prepareRewardVideoAd: async () => {}, prepareInterstitial: async () => {},
          addListener: async () => ({ remove: async () => {} }),
        },
        haptic: (k) => calls.push(k),
        kv: { getItem: (k) => localStorage.getItem(disk + k), setItem: (k, v) => localStorage.setItem(disk + k, v), removeItem: (k) => localStorage.removeItem(disk + k) },
        notifications: {
          checkPermissions: async () => ({ display: window.__allow ? 'granted' : 'prompt' }),
          requestPermissions: async () => (calls.push('ask'), { display: window.__allow ? 'granted' : 'denied' }),
          createChannel: async () => {},
          schedule: async (o) => void calls.push(`set ${Math.round((o.notifications[0].schedule.at - Date.now()) / 3_600_000)}`),
          cancel: async () => void calls.push('cancel'),
        },
        onActive: (cb) => (window.__active = cb),
        onBack: (cb) => (window.__back = cb),
        minimize: () => calls.push('minimize'),
        ready: () => calls.push('ready'),
      };
    });
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 * T });
    await clean();
    const calls = () => page.evaluate(() => window.__calls.splice(0));
    await page.waitForFunction(() => window.__calls.includes('ready')).catch(() => bad('the splash screen never goes'));
    if (await page.evaluate(() => !localStorage.getItem('app-disk:shine-shop/save') && (window.__shine.save(), !localStorage.getItem('app-disk:shine-shop/save')))) bad('the save is not in the system storage');
    await calls();

    // the switches in the profile
    const flip = async (id) => {
      await page.$eval(`[data-action="app-setting"][data-id="${id}"]`, (e) => e.scrollIntoView({ block: 'center' }));
      await sleep(150);
      await page.click(`[data-action="app-setting"][data-id="${id}"]`);
      await sleep(200);
      return page.$eval(`[data-action="app-setting"][data-id="${id}"]`, (e) => e.getAttribute('aria-checked'));
    };
    await page.evaluate(() => window.__shine.ui.setTab('profile'));
    await page.waitForSelector('.app-settings');
    await smallText(page, `${tag} app switches`);
    const broken = await brokenText(page, '.app-settings .btn');
    if (broken.length) bad(`switches: ${broken.join('; ')}`);
    // 11.2: Google's form about ads once more; the policy at its public address
    await page.$eval('[data-action="ad-privacy"]', (e) => (e.scrollIntoView({ block: 'center' }), e.click())).catch(() => bad('no ad settings where the law asks for them'));
    if (!(await calls()).includes('ad options')) bad('«Настройки рекламы» does not open the form');
    const links = await brokenText(page, '.profile-links .btn');
    if (links.length) bad(`links: ${links.join('; ')}`);
    await page.evaluate(() => ((window.open = (u) => ((window.__opened = u), null)), document.querySelector('[data-action="privacy"]').click()));
    const policy = await page.evaluate(() => window.__opened);
    if (!/^https:\/\/.+\/privacy\.html#ru$/.test(policy ?? '')) bad(`the policy in the app: ${policy}`);
    if ((await flip('reminder')) !== 'false') bad('the reminder is on although the system refused');
    if (!(await page.$eval('#toasts', (e) => e.textContent)).includes('уведомления')) bad('nothing tells why the reminder stays off');
    await page.evaluate(() => (window.__allow = true));
    if ((await flip('reminder')) !== 'true') bad('the reminder does not switch on');
    if ((await calls()).filter((c) => c === 'ask').length !== 1) bad('the system must be asked once: when the player switches the reminder on');
    await page.evaluate(() => {
      window.__shine.state.helpers.bench = 1;
      window.__active(false);
    });
    await sleep(100);
    const left = await calls();
    if (!left.some((c) => /^set (\d+)$/.test(c) && Number(c.slice(4)) >= 2)) bad(`leaving the app sets no reminder at the offline cap: ${left.join()}`);
    await page.evaluate(() => window.__active(true));
    await sleep(100);
    if (!(await calls()).includes('cancel')) bad('the reminder stays after the player is back');

    // «Back»: the window → the sheet → the workshop → out
    const back = async () => {
      await page.evaluate(() => window.__back());
      await sleep(200);
      return page.evaluate(() => ({ modal: window.__shine.ui.modalOpen, sheet: !document.querySelector('#sheet').classList.contains('hidden'), tab: window.__shine.debugInfo().tab }));
    };
    if ((await back()).tab !== 'workshop') bad('«Back» on a tab does not lead to the workshop');
    await page.evaluate(() => window.__shine.ui.openSheet('shop'));
    if ((await back()).sheet) bad('«Back» does not close a sheet');
    if ((await calls()).includes('minimize')) bad('«Back» put the app away with something still open');
    await page.click('#btn-settings').catch(() => bad('no settings button'));
    await sleep(300);
    if ((await back()).modal) bad('«Back» does not close a window');
    await back();
    if (!(await calls()).includes('minimize')) bad('«Back» in the workshop does not put the app away');

    // vibration at the finish; nothing with the switch off; the window «до/после» is not lost by «Back»
    const finish = async () => {
      await page.evaluate(() => window.__shine.debugCleanAll());
      await page.waitForSelector('#sell-btn', { visible: true, timeout: 60_000 * T });
      return calls();
    };
    if (!(await finish()).includes('finish')) bad('no vibration at the finish');
    if (!(await back()).modal) bad('«Back» closes the before/after window: the item would be stuck');
    await page.click('#sell-btn');
    await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean' && !window.__shine.state.current.done, { timeout: 60_000 * T });
    await page.evaluate(() => (window.__shine.data.profile.vibration = false));
    if ((await finish()).includes('finish')) bad('it vibrates with the switch off');
  } catch (e) {
    bad(e.message);
  } finally {
    await context.close();
  }
}

async function checkPerf(browser) {
  const bad = (m) => failures.push(`[perf] ${m}`);
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000 * T);
    page.on('console', (m) => m.type() === 'error' && errors.push(`[perf] ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`[perf] ${e.message}`));
    await page.emulate({ viewport: { width: 375, height: 667, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 11; E2E Phone) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' });
    await page.goto(URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    await page.evaluate(() => window.__shine.debugAction('perf'));
    await page.waitForFunction(() => /\d+ fps[\s\S]*draw [1-9]/.test(document.querySelector('#perf-overlay')?.textContent ?? '')).catch(() => bad('no numbers in the overlay'));
    if ((await page.$eval('#perf-overlay', (e) => getComputedStyle(e).pointerEvents).catch(() => '')) !== 'none') bad('the overlay takes touches');
    await page.evaluate(() => window.__shine.debugAction('perf'));
    if (await page.$('#perf-overlay')) bad('the overlay stays after it is turned off');

    const work = await page.evaluate(async () => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push(...g.introIds().map((id) => `intro:${id}`));
      const gl = g.stage.renderer.getContext();
      let links = 0, reads = 0;
      const link = gl.linkProgram, read = gl.readPixels;
      gl.linkProgram = (...a) => (links++, link.apply(gl, a));
      gl.readPixels = (...a) => (reads++, read.apply(gl, a));
      const load = async (id) => {
        g.state.current = { itemId: id, rarity: 'common', golden: false, n: 7, done: false };
        await g.loadCurrent();
      };
      await load('compass');
      await load('watch');
      links = reads = 0;
      await load('compass');
      await load('watch');
      const again = { links, reads };
      links = reads = 0;
      await load('pliers');
      const out = { again, reads };
      delete gl.linkProgram;
      delete gl.readPixels;
      return out;
    });
    // memory (11.1): every item that was on the stand stayed in memory, 1.3 GB for all 60 — phones close such an app
    const kept = await page.evaluate(async () => {
      const g = window.__shine, seen = [];
      for (const id of g.debugItemIds().slice(8, 22)) {
        g.state.current = { itemId: id, rarity: 'common', golden: false, n: 7, done: false };
        await g.loadCurrent();
        seen.push({ ...g.debugKept(), textures: g.stage.renderer.info.memory.textures });
      }
      return seen;
    });
    const last = kept.at(-1);
    if (last.items > 6 || last.models > 14) bad(`${last.items} prepared items and ${last.models} models stay in memory`);
    // 26…37 over 36 items in a row, depending on the six in memory; without the limit it grew by 3 with every item
    if (last.textures > 44) bad(`textures pile up: ${kept.map((k) => k.textures).join(' ')}`);
    if (work.again.links) bad(`${work.again.links} shader programs are compiled again for items that were already on the stand`);
    if (work.again.reads || work.reads > 2) bad(`readbacks from the GPU: ${work.reads} for a new item, ${work.again.reads} for a known one`);

    // while the before/after window is open the next item is prepared: after the sale nothing is compiled or read back
    await page.evaluate(() => {
      const g = window.__shine, gl = g.stage.renderer.getContext();
      window.__work = 0;
      for (const f of ['linkProgram', 'readPixels']) {
        const real = gl[f];
        gl[f] = (...a) => (window.__work++, real.apply(gl, a));
      }
      g.factory.templates.clear(); // whichever item comes next, it is a new one
      const build = g.factory.build.bind(g.factory);
      window.__built = [];
      g.factory.build = (def) => (window.__built.push(def.id), build(def));
      g.debugCleanAll();
    });
    await page.waitForSelector('#sell-btn', { visible: true });
    await page.waitForFunction(() => window.__work > 0).catch(() => bad('the next item is not prepared while the window is open'));
    await sleep(1500 * T);
    await page.evaluate(() => (window.__work = 0));
    await page.click('#sell-btn');
    await page.waitForFunction(() => window.__shine.debugInfo().phase === 'clean');
    const late = await page.evaluate(() => window.__work);
    if (late) bad(`${late} compilations or readbacks after the sale: the next item was not prepared in advance`);
    // sold at once: nothing is prepared while the next item is being cleaned
    await page.evaluate(() => {
      window.__built = [];
      const old = document.querySelector('#sell-btn'); // the closed window keeps its buttons
      const seen = new MutationObserver(() => {
        const b = document.querySelector('#sell-btn');
        if (b && b !== old) (seen.disconnect(), setTimeout(() => b.click(), 50));
      });
      seen.observe(document.querySelector('#app'), { childList: true, subtree: true });
      window.__shine.debugCleanAll();
    });
    await page.waitForFunction(() => window.__built.length > 0 && window.__shine.debugInfo().phase === 'clean');
    await sleep(1500);
    const built = await page.evaluate(() => window.__built);
    if (built.length !== 1) bad(`sold at once: prepared ${built.join(', ')} instead of the next item alone`);

    const saved = () =>
      page.evaluate(() => {
        window.__shine.save();
        const { state: s, profile } = JSON.parse(localStorage.getItem('shine-shop/save'));
        return JSON.stringify([s.tool, s.helpers, s.furniture, s.restored, s.current?.itemId, s.stats.sessions, s.stats.coinsEarned, profile.tipsSeen]);
      });
    const before = await saved();
    const table = await page.evaluate(() => window.__shine.benchmark(0.4));
    const rows = table.split('\n').filter((l) => /^\| (?!Scene|---)/.test(l));
    if (rows.length !== 6 || rows.some((r) => !/\| \d+ fps, p95 [\d.]+, cpu [\d.]+ \| \d+ fps/.test(r) || /\| 0 fps/.test(r))) bad(`the benchmark's table:\n${table}`);
    const after = await saved();
    if (before !== after) bad(`the benchmark changed the save: ${before} → ${after}`);
    console.log(table);
  } finally {
    await context.close();
  }
}

/** A stand-in for the player's Supabase project: Auth with a code from a letter and the `saves` table, in memory. */
class FakeCloud {
  constructor() {
    this.url = 'https://cloud.shine-e2e.test';
    this.code = '482913';
    this.row = null;
    this.letters = 0;
    this.writes = 0;
    this.calls = 0;
    this.down = false;
    this.slowDown = false;
  }
  attach(page) {
    return page.setRequestInterception(true).then(() =>
      page.on('request', (r) => {
        if (!r.url().startsWith(this.url)) return void r.continue();
        this.calls++;
        if (this.down) return void r.abort('internetdisconnected');
        const [status, body] = r.method() === 'OPTIONS' ? [204, null] : this.answer(r.method(), new URL(r.url()), r.postData());
        void r.respond({
          status,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, accept-profile, content-profile, x-supabase-api-version', 'access-control-allow-methods': '*, PATCH, POST, GET', 'access-control-expose-headers': '*' },
          contentType: 'application/json',
          body: body === null ? '' : JSON.stringify(body),
        });
      }),
    );
  }
  answer(method, url, raw) {
    const body = raw ? JSON.parse(raw) : null;
    const user = { id: '11111111-2222-4333-8444-555555555555', aud: 'authenticated', role: 'authenticated', email: 'anya@example.com', identities: [], app_metadata: {}, user_metadata: {} };
    if (url.pathname === '/auth/v1/otp') {
      if (this.slowDown) return [429, { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }];
      this.letters++;
      return [200, {}];
    }
    if (url.pathname === '/auth/v1/verify') {
      if (body.token !== this.code) return [403, { code: 'otp_expired', message: 'Token has expired or is invalid' }];
      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return [200, { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user }];
    }
    if (url.pathname === '/auth/v1/logout') return [204, null];
    if (url.pathname === '/rest/v1/rpc/delete_account') {
      this.row = null;
      this.deleted = true;
      return [204, null];
    }
    if (url.pathname === '/auth/v1/user') return [200, user];
    if (url.pathname === '/rest/v1/saves') {
      if (method === 'GET') return [200, this.row ? [{ rev: this.row.rev, data: this.row.data }] : []];
      if (method === 'POST' && this.row) return [409, { code: '23505', message: 'duplicate key value' }];
      if (method === 'PATCH' && (!this.row || `eq.${this.row.rev}` !== url.searchParams.get('rev'))) return [200, []];
      this.writes++;
      this.row = { ...this.row, ...body };
      return method === 'POST' ? [201, null] : [200, [{ rev: body.rev }]];
    }
    return [404, { message: `not in the fake: ${method} ${url.pathname}` }];
  }
}

/**
 * 8.2: the account — a guest loads nothing from the cloud; the sign-in window with its reasons; the save goes up; a
 * game played on another device is merged at a quiet moment; no network; signing out starts a new game and keeps the
 * cloud; a guest with their own game chooses which one goes on.
 */
async function checkCloud(browser, vw, vh, tag, safe) {
  const page = await browser.newPage();
  const cloud = new FakeCloud();
  const label = `${tag} cloud`;
  const bad = (m) => failures.push(`[${label}] ${m}`);
  page.setDefaultTimeout(30_000 * T);
  // the refused code, the rate limit and the lost connection are answers of the server: Chrome logs each as an error
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`[${label}] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));
  const ready = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  const status = (s) => page.waitForSelector(`.account-card[data-status="${s}"]`, { timeout: 20_000 * T }).catch(async () => bad(`account state «${await page.$eval('.account-card', (e) => e.dataset.status).catch(() => 'no card')}», expected «${s}»`));
  const errorText = async (p) => {
    await page.waitForFunction(() => document.querySelector('#auth-error')?.textContent, { timeout: 10_000 * T }).catch(() => bad(`no reason shown: ${p}`));
    return page.$eval('#auth-error', (e) => e.textContent);
  };
  const look = async (what, sel) => {
    await sleep(250);
    await smallText(page, `${label} ${what}`);
    if (safe) await checkSafeArea(page, `${label} ${what}`);
    const b = await brokenText(page, sel);
    if (b.length) bad(`${what}: ${b.join('; ')}`);
    await shot(page, `${tag}-cloud-${what}.png`);
  };
  const state = () => page.evaluate(() => {
    const g = window.__shine;
    return { name: g.data.profile.name, id: g.data.playerId, restored: g.state.restored, coins: Math.floor(g.state.economy.coins), album: Object.keys(g.state.album).length };
  });
  const play = (name, restored, coins, album) =>
    page.evaluate((name, restored, coins, album) => {
      const g = window.__shine;
      g.data.profile.name = name;
      Object.assign(g.state, { restored });
      g.state.economy.coins = coins;
      g.state.stats.coinsEarned = coins;
      for (const id of album) g.state.album[id] = { count: 1, best: 'common', golden: 0 };
      g.save();
      g.ui.renderScreen(true);
    }, name, restored, coins, album);
  const openProfile = async () => {
    await page.click('[data-tab="profile"]');
    await page.waitForSelector('.account-card', { visible: true });
  };
  const typeCode = async (code) => {
    await page.waitForSelector('#auth-input[inputmode="numeric"]', { visible: true });
    await page.$eval('#auth-input', (e) => (e.value = ''));
    await page.type('#auth-input', code);
    await page.click('#auth-ok');
  };
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument((url) => {
      window.__shineCloud = { url, key: 'e2e-public-key' };
      if (!sessionStorage.getItem('__cloud')) {
        localStorage.clear();
        sessionStorage.setItem('__cloud', '1');
      }
    }, cloud.url);
    await cloud.attach(page);
    await page.goto(safe ? `${URL_}&safe=${SAFE.top},${SAFE.bottom}` : URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await ready();
    await openProfile();
    await play('Аня', 12, 900, ['watch', 'compass']);
    await status('guest');
    if (cloud.calls) bad(`a guest made ${cloud.calls} requests to the cloud`);
    await look('guest', '.account-card .btn, .account-card b, .account-card small');
    // the letter
    await page.click('[data-action="sign-in"]');
    await page.waitForSelector('#auth-input[type="email"]', { visible: true });
    await page.type('#auth-input', 'anya@mail');
    await page.click('#auth-ok');
    if (!/опечатка/.test(await errorText('a typo in the address')) || cloud.calls) bad('an address with a typo was sent');
    await look('email', '#auth-ok, .modal-title, #auth-error');
    cloud.slowDown = true;
    await page.type('#auth-input', '.com');
    await page.click('#auth-ok');
    if (!/Подожди/.test(await errorText('too many letters'))) bad('no word about the rate limit');
    cloud.slowDown = false;
    await page.click('#auth-ok');
    // the code
    await typeCode('000000');
    if (!/не подошёл/.test(await errorText('a wrong code'))) bad('a wrong code is not explained');
    if (!(await page.$eval('#auth-again', (e) => e.disabled))) bad('the letter can be sent again at once');
    await look('code', '#auth-ok, #auth-again, .modal-title, .modal-text, #auth-error');
    await typeCode('482 913');
    await status('synced');
    if (await page.$('#modal:not(.hidden)')) bad('the window stayed after the sign-in');
    if (cloud.letters !== 1 || cloud.writes !== 1 || cloud.row?.data.state.restored !== 12 || cloud.row.data.events) bad(`after the sign-in: letters ${cloud.letters}, writes ${cloud.writes}, row ${JSON.stringify(cloud.row)?.slice(0, 120)}`);
    await look('in', '.account-card .btn, .account-card b, .account-card small');
    const id = (await state()).id;
    // an event: waits its 30 s
    await page.evaluate(() => window.__shine.logEvent('sell', { coins: 1 }));
    await status('waiting');
    await sleep(2500);
    if (cloud.writes !== 1) bad('a second write came sooner than in 30 s');
    // another device played meanwhile: merged on the next start, without a question
    const other = JSON.parse(JSON.stringify(cloud.row.data));
    Object.assign(other.state, { restored: 20 });
    other.state.economy.coins = 300;
    other.state.album.elephant = { count: 2, best: 'rare', golden: 0 };
    cloud.row = { ...cloud.row, rev: 'other-device', data: other };
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(() => location.reload())]);
    await page.waitForFunction(() => window.__shine?.state.restored === 20, { timeout: 60_000 * T }).catch(() => bad('the other device’s progress did not come'));
    await ready();
    let s = await state();
    if (s.coins !== 900 || s.album !== 3 || s.id !== id || s.name !== 'Аня') bad(`merged save: ${JSON.stringify(s)}`);
    if (!(await page.$eval('#toasts', (e) => e.textContent)).includes('обновлён')) bad('no word that the progress was updated');
    await openProfile();
    await status('synced');
    if (cloud.row.data.state.restored !== 20 || cloud.row.data.state.economy.coins !== 900) bad('the merged save did not go to the cloud');
    // no network: still signed in, signing out waits
    cloud.down = true;
    await page.evaluate(() => window.__shine.logEvent('sell', { coins: 1 }));
    const signOut = async () => {
      await page.click('[data-action="sign-out"]');
      await page.waitForSelector('#confirm-ok', { visible: true });
      await page.click('#confirm-ok');
    };
    await signOut();
    await status('offline');
    await page.waitForFunction(() => document.querySelector('#toasts').textContent.includes('Выйди позже'), { timeout: 10_000 * T }).catch(() => bad('signing out without a network is not explained'));
    cloud.down = false;
    // signing out: everything is in the cloud, a new game here
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), signOut()]);
    await ready();
    await status('guest');
    s = await state();
    if (s.restored !== 0 || s.name || s.id === id) bad(`after signing out: ${JSON.stringify(s)}`);
    if (cloud.row.data.state.restored !== 20) bad('signing out changed the cloud save');
    // a guest with their own game: which one goes on
    await play('Гость', 3, 5000, ['pliers']);
    await page.click('[data-action="sign-in"]');
    await page.waitForSelector('#auth-input[type="email"]', { visible: true });
    await page.type('#auth-input', 'Anya@Example.com');
    await page.click('#auth-ok');
    await typeCode(cloud.code);
    await page.waitForSelector('.game-pick', { visible: true });
    await look('choose', '.game-pick small, .game-pick b, .gp-where, .gp-coins, .modal-title');
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.game-pick[data-modal="cloud"]')]);
    await ready();
    s = await state();
    if (s.name !== 'Аня' || s.id !== id || s.restored !== 20 || s.coins !== 5000 || s.album !== 4) bad(`the chosen game: ${JSON.stringify(s)}`);
    await status('synced');
    // deleting the account (11.2): not without a network; then the cloud is empty and the game here goes on as a guest's
    const remove = async () => {
      await page.click('[data-action="delete-account"]');
      await page.waitForSelector('#confirm-ok', { visible: true });
    };
    cloud.down = true;
    await remove();
    await look('delete', '.modal-title, .modal-text, .modal .btn');
    await page.click('#confirm-ok');
    await page.waitForFunction(() => document.querySelector('#toasts').textContent.includes('Нет сети'), { timeout: 10_000 * T }).catch(() => bad('a failed deletion is not explained'));
    if (cloud.deleted || (await page.$eval('.account-card', (e) => e.dataset.status)) === 'guest') bad('without a network the account looks deleted');
    cloud.down = false;
    await remove();
    await page.click('#confirm-ok');
    await status('guest');
    s = await state();
    if (!cloud.deleted || cloud.row || s.restored !== 20 || s.id !== id) bad(`after deleting the account: ${JSON.stringify({ ...s, row: !!cloud.row, deleted: cloud.deleted })}`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(() => location.reload())]);
    await ready();
    if ((await state()).restored !== 20) bad('the game was lost with the account');
    await openProfile();
    await status('guest');
  } finally {
    await page.close();
  }
}

/**
 * 8.1: the profile — name (the filter keeps the window open), 12 portraits, sliders (saved, off with the sound off,
 * a touch turns it back on), the support letter, privacy, the language (the game reopens on the same tab), the debug
 * menu: 5 taps on the version in test builds only, time travel gives an absence and a new day.
 */
async function checkProfile(browser, vw, vh, tag, safe) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} profile] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag} profile] ${e.message}`));
  const label = `${tag} profile`;
  const bad = (m) => failures.push(`[${label}] ${m}`);
  const ready = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  const profile = () => page.evaluate(() => ({ ...window.__shine.data.profile }));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('shine-shop/save')).profile);
  const act = async (sel) => {
    await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
    await sleep(150);
    await page.click(sel);
  };
  /** Taps the slider's track at a share of its width. */
  const slide = async (kind, share) => {
    await page.$eval(`input[data-vol=${kind}]`, (e) => e.scrollIntoView({ block: 'center' }));
    const r = await page.$eval(`input[data-vol=${kind}]`, (e) => {
      const b = e.getBoundingClientRect();
      return { x: b.left + 16, w: b.width - 32, y: b.top + b.height / 2 };
    });
    await page.mouse.click(r.x + r.w * share, r.y);
    await sleep(150);
  };
  const shown = (kind) => page.$eval(`input[data-vol=${kind}]`, (e) => [Number(e.value), e.closest('.vol').querySelector('.vol-val').textContent.replace(/\u00a0/g, ' ')]);
  const look = async (what, sel) => {
    await smallText(page, `${label} ${what}`);
    if (safe) await checkSafeArea(page, `${label} ${what}`);
    const b = await brokenText(page, sel);
    if (b.length) bad(`${what}: ${b.join('; ')}`);
    await shot(page, `${tag}-profile-${what}.png`);
  };
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => {
      if (!sessionStorage.getItem('__profile')) {
        localStorage.clear();
        sessionStorage.setItem('__profile', '1');
      }
    });
    await page.goto(safe ? `${URL_}&safe=${SAFE.top},${SAFE.bottom}` : URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await ready();
    await page.click('[data-tab="profile"]');
    await page.waitForSelector('#screen-body .player-card', { visible: true });
    await look('screen', '#screen-body .btn, #screen-body .pill-tab, #screen-body .vol-name');
    // the name
    await act('[data-action="name"]');
    await page.waitForSelector('#name-input', { visible: true });
    await page.type('#name-input', 'С у к а');
    await page.click('#name-ok');
    await sleep(200);
    if (!(await page.$('#modal:not(.hidden) #name-input')) || !(await page.$eval('#name-error', (e) => e.textContent))) bad('the filter let a swear word through');
    await look('name', '#name-ok, #name-error');
    await page.$eval('#name-input', (e) => (e.value = ''));
    await page.type('#name-input', ' <i>Аня & Ко ');
    await page.keyboard.press('Enter');
    await sleep(300);
    const nm = await page.$eval('.name-btn b', (e) => [e.textContent, e.children.length]);
    if ((await saved()).name !== 'iАня Ко' || nm[0] !== 'iАня Ко' || nm[1]) bad(`name saved as «${(await saved()).name}», shown as ${JSON.stringify(nm)}`);
    // the portrait
    await act('[data-action="avatar"]');
    await page.waitForSelector('.avatar-win .avatar-pick', { visible: true });
    await sleep(250);
    const pics = await page.$$eval('.avatar-pick svg', (l) => new Set(l.map((e) => e.innerHTML)).size);
    if (pics !== 12) bad(`${pics} different portraits, expected 12`);
    await look('avatars', '.modal-title');
    await page.click('.avatar-pick[data-modal="owl"]');
    await sleep(250);
    if ((await saved()).avatar !== 'owl' || !(await page.$eval('.avatar-btn svg', (e) => e.innerHTML.includes('av-owl')))) bad('the portrait was not changed');
    // volumes
    await slide('music', 0.2);
    await slide('sound', 0.6);
    let p = await saved();
    if (Math.abs(p.music - 0.2) > 0.06 || Math.abs(p.sound - 0.6) > 0.06) bad(`sliders at 20 % / 60 % saved music ${p.music}, sound ${p.sound}`);
    const v = await shown('sound');
    if (v[0] !== Math.round(p.sound * 100) || v[1] !== `${v[0]} %`) bad(`the sound slider shows ${JSON.stringify(v)} for ${p.sound}`);
    await page.click('#btn-settings');
    await page.waitForSelector('#set-sound', { visible: true });
    await page.click('#set-sound');
    await page.click('#settings-ok');
    await sleep(300);
    if ((await shown('sound')).join() !== '0,Выкл.' || (await shown('music')).join() !== '0,Выкл.') bad(`with the sound off the sliders show ${await shown('sound')} / ${await shown('music')}`);
    await slide('sound', 0.8);
    p = await profile();
    if (p.muted || Math.abs(p.sound - 0.8) > 0.06 || Math.abs(p.music - 0.2) > 0.06) bad(`moving a slider did not turn the sound on: ${JSON.stringify(p)}`);
    // support and privacy
    const mail = await page.evaluate(() => [decodeURIComponent(window.__shine.debugSupportUrl()), window.__shine.data.playerId]);
    if (!mail[0].startsWith('mailto:') || !mail[0].includes(mail[1]) || !/\d+\.\d+\.\d+/.test(mail[0])) bad(`support letter: ${mail[0].slice(0, 200)}`);
    await page.evaluate(() => (window.open = (u) => ((window.__opened = u), null)));
    await act('[data-action="privacy"]');
    const policy = await page.evaluate(async () => {
      const html = await (await fetch(window.__opened ?? 'nothing')).text();
      return { url: window.__opened, there: html.includes('<section id="ru"') && html.includes('delete-account.html#ru') };
    });
    if (policy.url !== 'privacy.html#ru' || !policy.there) bad(`«Конфиденциальность» opens ${JSON.stringify(policy)}`);
    if (await page.$('[data-action="ad-privacy"]')) bad('ad settings are offered where there are no ads');
    // the language: the game reopens in it, on the same tab
    for (const [lang, title] of [['en', 'Profile'], ['uk', 'Профіль'], ['ru', 'Профиль']]) {
      await page.$eval(`[data-action="lang"][data-id="${lang}"]`, (e) => e.scrollIntoView({ block: 'center' }));
      await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(`[data-action="lang"][data-id="${lang}"]`)]);
      await ready();
      await sleep(300);
      const st = await page.evaluate(() => [document.documentElement.lang, document.querySelector('#screen:not(.hidden) #screen-title')?.textContent, window.__shine.data.profile.name]);
      if (st[0] !== lang || st[1] !== title || st[2] !== 'iАня Ко') bad(`after choosing ${lang}: ${JSON.stringify(st)}`);
    }
    // the debug menu
    const test = await page.evaluate(() => window.__shine.debugInfo().debugMenu);
    await page.$eval('.version-line', (e) => e.scrollIntoView({ block: 'center' }));
    await sleep(150);
    for (let i = 0; i < 5; i++) await page.click('.version-line');
    await sleep(300);
    const open = !!(await page.$('#modal:not(.hidden) .debug-menu'));
    if (open !== test) bad(`5 taps on the version: debug menu ${open ? 'opened in a release build' : 'did not open in a test build'}`);
    if (!open) await page.evaluate(() => void window.__shine.ui.debugMenu());
    await page.waitForSelector('.debug-menu [data-modal="coins"]', { visible: true });
    await look('debug', '.debug-menu .btn');
    const c0 = await page.evaluate(() => window.__shine.state.economy.coins);
    await page.click('.debug-menu [data-modal="coins"]');
    await sleep(300);
    const c1 = await page.evaluate(() => {
      const g = window.__shine;
      g.state.restored = 10;
      g.state.helpers.bench = 1;
      const d = new Date(), p = (n) => String(n).padStart(2, '0');
      g.state.daily = { step: 1, last: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, claims: 1 };
      return g.state.economy.coins;
    });
    if (c1 - c0 < 10_000) bad(`debug «coins» gave ${c1 - c0}`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.debug-menu [data-modal="day"]')]);
    await page.waitForSelector('#collect-btn', { visible: true, timeout: 60_000 * T });
    const day = await page.evaluate(() => [window.__shine.debugInfo().timeShift, window.__shine.state.pendingOffline?.seconds]);
    if (day[0] !== 86_400_000 || day[1] !== 7200) bad(`«+1 day»: clock shift ${day[0]}, offline ${day[1]} s (expected the 2 h cap)`);
    await page.click('#collect-btn');
    await page.waitForFunction(() => !document.querySelector('#btn-daily').classList.contains('hidden'), { timeout: 10_000 * T }).catch(() => bad('no daily reward after «+1 day»'));
    await sleep(500);
    await page.evaluate(() => void window.__shine.ui.debugMenu());
    await page.waitForSelector('.debug-menu [data-modal="now"]', { visible: true });
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.debug-menu [data-modal="now"]')]);
    await ready();
    if (await page.evaluate(() => window.__shine.debugInfo().timeShift)) bad('«Real time» left the clock moved');
  } finally {
    await page.evaluate(() => localStorage.removeItem('shine-shop/time-shift')).catch(() => {});
    await page.close();
  }
}

/**
 * 7.1: the daily reward. The window opens by itself once a day (after the 5th item, then at the start), closing it
 * leaves the gift in the header, «Забрать» pays once, a missed day moves the week one step back, the 7th day gives a
 * skin, the boost doubles the helpers; the header fits with long sums and the gift.
 */
async function checkDaily(browser, vw, vh, tag, safe) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} daily] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag} daily] ${e.message}`));
  const bad = (m) => failures.push(`[${tag} daily] ${m}`);
  const ready = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  const reload = async () => {
    await page.reload({ waitUntil: 'load' });
    await ready();
  };
  const windowUp = () => page.waitForSelector('.modal-card.daily', { visible: true });
  /** days ago → the local day, as the game counts it */
  const setDaily = (step, ago) =>
    page.evaluate(({ step, ago }) => {
      const d = new Date();
      d.setDate(d.getDate() - ago);
      const p = (n) => String(n).padStart(2, '0');
      window.__shine.state.daily = { step, last: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, claims: 1 };
    }, { step, ago });
  const gift = () => page.evaluate(() => !document.querySelector('#btn-daily').classList.contains('hidden'));
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => {
      if (!sessionStorage.getItem('__daily')) {
        localStorage.clear();
        sessionStorage.setItem('__daily', '1');
      }
    });
    const url = URL_.replace('daily=off', 'daily=on');
    await page.goto(safe ? `${url}&safe=${SAFE.top},${SAFE.bottom}` : url, { waitUntil: 'load', timeout: 60_000 * T });
    await ready();
    await sleep(800);
    if ((await gift()) || (await page.$('.modal-card.daily'))) bad('a new player sees the reward before the 5th item');
    // the 5th item sold: the window opens by itself before the next one
    await page.evaluate(() => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push('hand', 'tip:goal', 'tip:helpers', ...g.introIds().map((id) => `intro:${id}`));
      g.state.restored = 4;
      g.debugCleanAll();
    });
    await page.waitForSelector('#sell-btn', { visible: true });
    await sleep(400);
    await page.click('#sell-btn');
    await windowUp();
    await sleep(500);
    await shot(page, `${tag}-daily.png`);
    await smallText(page, `${tag} daily`);
    if (safe) await checkSafeArea(page, `${tag} daily`);
    const week = await page.evaluate(() => ({
      days: document.querySelectorAll('.day').length, today: [...document.querySelectorAll('.day')].findIndex((d) => d.classList.contains('today')),
      wide: [...document.querySelectorAll('.day, .day *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth).map((e) => e.className),
    }));
    if (week.days !== 7 || week.today !== 0 || week.wide.length) bad(`the week: ${JSON.stringify(week)}`);
    // closed without claiming: nothing is lost, the gift waits; the header fits with long sums
    await page.keyboard.press('Escape');
    await ready();
    await page.evaluate(() => {
      const g = window.__shine;
      g.state.economy.coins = 148_300_000;
      g.state.economy.shine = 12_400;
      g.ui.refresh();
    });
    await sleep(900);
    if (!(await gift())) bad('no gift in the header after closing the window');
    const header = () => page.evaluate(() => {
      const r = ['#coins-pill', '#shine-pill', '#btn-daily', '#btn-settings'].map((q) => document.querySelector(q).getBoundingClientRect()).filter((b) => b.width);
      return { gaps: r.slice(1).map((b, i) => Math.round(b.left - r[i].right)), right: Math.round(innerWidth - r[r.length - 1].right) };
    });
    const top = await header();
    if (top.gaps.some((g) => g < 2) || top.right < 4) bad(`the header overlaps with the gift: ${JSON.stringify(top)}`);
    await shot(page, `${tag}-daily-gift.png`);
    // claim from the gift: paid once, also after a reload
    const c0 = await page.evaluate(() => window.__shine.state.stats.coinsFromDaily);
    await page.click('#btn-daily');
    await windowUp();
    await sleep(300);
    await page.click('#daily-claim');
    await sleep(900);
    const c1 = await page.evaluate(() => ({ coins: window.__shine.state.stats.coinsFromDaily, log: window.__shine.log.count('daily_claim'), step: window.__shine.state.daily.step }));
    if (!(c1.coins > c0) || c1.log !== 1 || c1.step !== 1 || (await gift())) bad(`after «Забрать»: ${JSON.stringify(c1)}`);
    await reload();
    await sleep(1200);
    if ((await gift()) || (await page.$('.modal-card.daily'))) bad('the same day is offered again after a reload');
    // the clock moved back: the last claim is «tomorrow»
    await setDaily(1, -1);
    await sleep(900);
    if (await gift()) bad('the clock moved back gives a reward');
    // three days away: one step back, the window says so; it opens at the start
    await setDaily(3, 3);
    await reload();
    await windowUp();
    const back = await page.evaluate(() => ({ today: [...document.querySelectorAll('.day')].findIndex((d) => d.classList.contains('today')), text: document.querySelector('.modal-card.daily').textContent }));
    if (back.today !== 2 || !back.text.includes('сдвинулась')) bad(`after a missed day: ${JSON.stringify(back)}`);
    // day 3 — the boost: the helpers work at ×2, the bubble and the sheet show it
    await page.evaluate(() => (window.__shine.state.helpers.bench = 3));
    await sleep(300);
    await page.click('#daily-claim');
    await sleep(700);
    const boost = await page.evaluate(() => ({ left: window.__shine.state.boost, badge: !document.querySelector('#hw-boost').classList.contains('hidden') }));
    if (!(boost.left > 800 && boost.left <= 900) || !boost.badge) bad(`the boost: ${JSON.stringify(boost)}`);
    await openSheet(page, 'helpers');
    await sleep(400);
    // Б20: a long sum in the sheet's head leaves the title whole; the header without the gift fits too
    const head = await page.evaluate(() => {
      const h = document.querySelector('#sheet-title'), c = document.querySelector('.sheet-coins').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(h);
      return Math.round(c.left - range.getBoundingClientRect().right);
    });
    if (head < 2) bad(`the sheet's coins cover its title (${head} px)`);
    const top2 = await header();
    if (top2.gaps.some((g) => g < 2) || top2.right < 4) bad(`the header overlaps with long sums: ${JSON.stringify(top2)}`);
    if (!(await page.$('#sheet .boost-line'))) bad('the helpers sheet does not show the boost');
    await smallText(page, `${tag} daily boost`);
    await shot(page, `${tag}-daily-boost.png`);
    await page.click('#sheet-close');
    await sleep(300);
    // day 7 — a skin, put on from its window
    await setDaily(6, 1);
    await page.waitForFunction(() => !document.querySelector('#btn-daily').classList.contains('hidden'));
    await page.click('#btn-daily');
    await windowUp();
    await sleep(300);
    await page.click('#daily-claim');
    await page.waitForSelector('#skin-wear', { visible: true });
    await sleep(400);
    await smallText(page, `${tag} daily skin`);
    if (safe) await checkSafeArea(page, `${tag} daily skin`);
    await shot(page, `${tag}-daily-skin.png`);
    await page.click('#skin-wear');
    await sleep(400);
    const skin = await page.evaluate(() => ({ on: window.__shine.state.skin, owned: window.__shine.state.skinsOwned }));
    if (skin.on !== 'moonlight' || !skin.owned.includes('moonlight')) bad(`day 7: ${JSON.stringify(skin)}`);
  } finally {
    await page.close();
  }
}

/**
 * 7.2: the item of the day and the weekly set. The bubble opens the window, «Почистить» puts the item on the stand with
 * every layer (the current one comes back after it), a half-cleaned item is finished first; the sale gives ×3 shine;
 * the last item of the set opens its window once and its decor is free in «Украсить»; decor of other sets is locked.
 */
/**
 * The antiquarian cat (7.3): sits in the workshop and in the shop, blinks; walks through every tip of every screen — each
 * bubble fits, points at its thing, comes once; the first tool and the first order are free; the cat stands on the «Новое»
 * card and points while the hand teaches a layer.
 */
async function checkCat(browser, vw, vh, tag, safe) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} cat] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag} cat] ${e.message}`));
  const bad = (m) => failures.push(`[${tag} cat] ${m}`);
  const ready = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  const seen = [];
  /** Waits for the tip of a step and looks at it. */
  const tip = async (id, look) => {
    await page.waitForFunction((id) => window.__shine.data.profile.tipsSeen.includes(id) && !document.querySelector('#cat-tip').classList.contains('hidden'), {}, `cat:${id}`).catch(() => {
      throw new Error(`the tip ${id} did not come`);
    });
    await sleep(350); // the list has scrolled, the bubble stands
    // the ring is placed by the next frame, which may be late on a loaded machine; never placed → reported below
    await page.waitForFunction(() => document.querySelector('#cat-ring').getBoundingClientRect().width > 20, { timeout: 5_000 * T, polling: 100 }).catch(() => {});
    seen.push(`cat:${id}`);
    const r = await page.evaluate((top, bottom) => {
      const box = document.querySelector('#cat-tip');
      const b = box.getBoundingClientRect();
      const ring = document.querySelector('#cat-ring').getBoundingClientRect();
      const small = [...box.querySelectorAll('.tip-line, .tip-line b, small, .tip-foot b')].filter((e) => e.textContent && parseFloat(getComputedStyle(e).fontSize) < 13).length;
      const cut = [...box.querySelectorAll('.tip-line, .tip-foot b, .tip-foot small')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length;
      const over = Math.min(b.right, ring.right) - Math.max(b.left, ring.left) > 4 && Math.min(b.bottom, ring.bottom) - Math.max(b.top, ring.top) > 4;
      return { out: b.left < 0 || b.right > innerWidth || b.top < top || b.bottom > innerHeight - bottom, small, cut, over: over && box.dataset.side !== 'over', ring: ring.width > 20 && ring.height > 20, face: !!box.querySelector('.cat-face') };
    }, safe ? SAFE.top : 0, safe ? SAFE.bottom : 0);
    if (r.out || r.small || r.cut || r.over || !r.ring || !r.face) bad(`tip ${id}: ${JSON.stringify(r)}`);
    if (look) await shot(page, `${tag}-cat-${id.replace(':', '-')}.png`);
  };
  const next = async () => {
    // gone — or already the next step's words: on a slow machine the pause between two tips is shorter than a frame
    const was = await page.$eval('#cat-tip .tip-line', (e) => e.textContent);
    await page.click('#cat-tip');
    await page.waitForFunction((was) => document.querySelector('#cat-tip').classList.contains('hidden') || document.querySelector('#cat-tip .tip-line').textContent !== was, { polling: 50 }, was);
  };
  const quiet = async (where) => {
    await sleep(1200 * T);
    if (await page.evaluate(() => !document.querySelector('#cat-tip').classList.contains('hidden'))) bad(`a tip came twice: ${where}`);
  };
  const tab = async (id) => {
    await page.click(`[data-tab="${id}"]`);
    await sleep(300);
  };
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => localStorage.clear());
    const url = URL_.replace('&tips=off', '');
    await page.goto(safe ? `${url}&safe=${SAFE.top},${SAFE.bottom}` : url, { waitUntil: 'load', timeout: 60_000 * T });
    await ready();
    // the cat on the bench: on the screen, not on the item's name; it blinks by itself
    const life = await page.evaluate(async (wait) => {
      const cat = document.querySelector('#cat-ws');
      const c = cat.getBoundingClientRect();
      const hit = [...document.querySelectorAll('#item-info > :not(.cat), #goals, #palette button')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width && Math.min(r.right, c.right) - Math.max(r.left, c.left) > 2 && Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 2 && e.textContent.trim();
      }).map((e) => e.id || e.className);
      const moves = new Set();
      const mo = new MutationObserver(() => ['blink', 'tail', 'catch'].forEach((k) => cat.classList.contains(k) && moves.add(k)));
      mo.observe(cat, { attributes: true });
      for (let t = 0; t < wait && !moves.has('blink'); t += 100) await new Promise((r) => setTimeout(r, 100));
      mo.disconnect();
      return { inside: c.width > 40 && c.left >= 0 && c.right <= innerWidth + 8, hit, moves: [...moves] };
    }, 20_000 * T);
    if (!life.inside || life.hit.length) bad(`workshop cat is off the screen or covers the texts: ${JSON.stringify(life)}`);
    if (!life.moves.includes('blink')) bad(`the cat does not blink: ${life.moves.join()}`);
    // the first item, then the shop with enough for the brush: the cat gives it
    await page.evaluate(() => window.__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true });
    await sleep(500);
    await page.click('#sell-btn');
    await page.waitForFunction(() => window.__shine.state.restored === 1 && window.__shine.debugInfo().phase === 'clean');
    await page.evaluate(() => {
      const g = window.__shine;
      g.state.economy.coins = 60;
      g.data.profile.tipsSeen.push('hand', 'tip:goal', 'tip:helpers', 'tour:shop1', 'tour:shop');
      g.ui.refresh();
    });
    // a busy phone: the sheet has not started to slide in yet, the bubble waits for it
    const late = await page.addStyleTag({ content: '#sheet { animation-play-state: paused !important; }' });
    await page.click('#goals .goal');
    await sleep(1200);
    const early = await page.evaluate(() => ({
      shown: !document.querySelector('#cat-tip').classList.contains('hidden'),
      scrolled: [...document.querySelectorAll('#app, #app *')].filter((e) => e.scrollTop && !e.closest('.sheet-body, #sheet-body')).map((e) => e.id || e.className),
    }));
    if (early.shown || early.scrolled.length) bad(`the sheet is still below the screen: ${JSON.stringify(early)}`);
    await late.evaluate((e) => e.remove());
    await tip('tools:1', true);
    await next();
    await tip('tools:2', true);
    // «Дальше» without taking the brush: the last step waits for the purchase
    await next();
    await quiet('shop, the gift not taken');
    await page.click('#sheet [data-action="buy-tool"][data-id="brush"]');
    await page.click('#sheet-close');
    await sleep(400);
    await page.click('#goals .goal');
    await tip('tools:3');
    const gift = await page.evaluate(() => ({ coins: window.__shine.state.economy.coins, tool: window.__shine.state.tool, free: window.__shine.state.freeTool }));
    if (gift.coins !== 60 || gift.tool !== 'brush' || gift.free) bad(`the first tool is not a gift: ${JSON.stringify(gift)}`);
    await next();
    await page.click('#sheet-close');
    await sleep(400);
    await page.click('#goals .goal');
    await quiet('shop');
    await page.click('#sheet-close');
    await sleep(400);
    // the album: sets, the reward, an item that can be turned
    await tab('collection');
    for (const n of [1, 2, 3]) {
      await tip(`collection:${n}`, n === 3);
      await next();
    }
    await tab('profile');
    await tip('profile:1', true);
    // Б25: scrolled away, the ring does not stay over the header; scrolled back, the tip is there again
    const scrolled = await page.evaluate(async () => {
      const list = document.querySelector('#screen-body'), up = () => !document.querySelector('#cat-ring').classList.contains('hidden');
      const until = async (want) => {
        for (let t = 0; t < 50 && up() !== want; t++) await new Promise((r) => setTimeout(r, 100));
        return up() === want;
      };
      list.scrollTop = list.scrollHeight;
      const gone = await until(false);
      list.scrollTop = 0;
      return { gone, back: await until(true) };
    });
    if (!scrolled.gone || !scrolled.back) bad(`the ring when its element is scrolled away: ${JSON.stringify(scrolled)}`);
    // leaving a screen takes its tip away; coming back is quiet
    await tab('collection');
    await quiet('collection');
    await tab('profile');
    await tip('profile:2');
    await next();
    // orders: the first is closed by the cat
    await page.evaluate(() => {
      window.__shine.state.restored = 40;
      window.__shine.state.freeRestore = false;
    });
    await tab('store');
    await page.waitForSelector('#store-orders', { visible: true });
    await sleep(800 * T);
    if (!(await page.$('#cat-store'))) bad('no cat in the shop');
    await shot(page, `${tag}-cat-shop.png`);
    await page.click('#store-orders');
    await tip('orders:1');
    await next();
    await tip('orders:2', true);
    await page.click('#modal .order-give.pulse');
    await tip('orders:3', true);
    const ord = await page.evaluate(() => ({ free: window.__shine.state.freeOrder, done: window.__shine.state.stats.ordersDone, gifts: document.querySelectorAll('#modal .order-give.pulse').length }));
    if (ord.free || ord.done !== 1 || ord.gifts) bad(`the first order is not a gift: ${JSON.stringify(ord)}`);
    await next();
    await page.click('#modal .modal-x');
    await sleep(300);
    // an old save with orders behind it: no gift, so no words about it, but the reputation is still shown
    await page.evaluate(() => {
      const p = window.__shine.data.profile;
      p.tipsSeen = p.tipsSeen.filter((x) => !x.startsWith('cat:orders'));
    });
    await page.click('#store-orders');
    await tip('orders:1');
    await next();
    await tip('orders:3');
    await next();
    if (await page.evaluate(() => window.__shine.data.profile.tipsSeen.includes('cat:orders:2'))) bad('the gift is promised with no gift to give');
    await page.evaluate(() => window.__shine.data.profile.tipsSeen.push('cat:orders:2'));
    await page.click('#modal .modal-x');
    await sleep(300);
    // the item of the day's bubble, in the workshop
    await page.evaluate(() => window.__shine.debugToday('mantelclock', 'rare', 'brass', 2));
    await tab('workshop');
    await tip('today:1', true);
    await next();
    // nothing is left untold
    const left = await page.evaluate(() => window.__shine.debugTips());
    if (left.join() !== '' || new Set(seen).size !== 12) bad(`tips not shown: ${left.join()} (seen ${new Set(seen).size} of 12)`);
    // a new layer: the cat on the card, its paw up while the hand shows the gesture
    await page.evaluate(() => void window.__shine.debugJump(12));
    await page.waitForSelector('#intro-ok', { visible: true });
    if (!(await page.$('#modal .cat-says .cat-face'))) bad('no cat on the «Новое» card');
    await sleep(500);
    await page.click('#intro-ok');
    await page.waitForFunction(() => document.querySelector('#cat-ws').classList.contains('point')).catch(() => bad('the cat does not point while the hand teaches the web'));
  } catch (e) {
    bad(`cat check: ${e.message}`);
    await shot(page, `${tag}-cat-failed.png`).catch(() => {});
  }
  await page.close();
}

async function checkToday(browser, vw, vh, tag, safe) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag} today] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag} today] ${e.message}`));
  const bad = (m) => failures.push(`[${tag} today] ${m}`);
  const ready = () => page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  const bubble = () => page.evaluate(() => { const e = document.querySelector('#today-bubble'); return { on: !e.classList.contains('hidden'), waiting: e.classList.contains('waiting'), text: e.querySelector('small').textContent.trim(), img: !!e.querySelector('img') }; });
  const windowUp = () => page.waitForSelector('.modal-card.today', { visible: true });
  /** The item on the stand is cleaned by code and sold. */
  const cleanAndSell = async (look) => {
    await page.evaluate(() => window.__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true });
    await sleep(500);
    if (look) await look();
    await page.click('#sell-btn');
  };
  try {
    await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await page.goto(safe ? `${URL_}&safe=${SAFE.top},${SAFE.bottom}` : URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await ready();
    await sleep(900);
    if ((await bubble()).on) bad('a new player sees the bubble');
    // № 62 is no intro and no «every 8th» item of the set
    await page.evaluate(async () => {
      const g = window.__shine;
      g.data.profile.tipsSeen.push('hand', 'tip:goal', 'tip:helpers', 'tour:shop1', 'tour:shop', ...g.introIds().map((id) => `intro:${id}`));
      g.state.freeRestore = false;
      g.state.toolsOwned.push('putty');
      for (const id of ['teacup', 'elephant', 'watch', 'goblet']) g.state.album[id] = { count: 1, best: 'common', golden: 0 };
      await g.debugJump(61);
      g.debugToday('teacup', 'epic', 'tea', 2);
    });
    const other = await page.evaluate(() => window.__shine.state.current.itemId);
    await page.waitForFunction(() => document.querySelector('#today-bubble img'));
    const b0 = await bubble();
    if (!b0.on || !b0.waiting || !b0.text.includes('×3')) bad(`the bubble: ${JSON.stringify(b0)}`);
    await page.click('#today-bubble');
    await windowUp();
    await page.waitForFunction(() => document.querySelectorAll('.modal-card.today .today-img img').length === 7);
    await sleep(400);
    const w = await page.evaluate(() => ({ got: document.querySelectorAll('.today-set .got').length, reward: document.querySelector('.today-reward')?.textContent, pic: !!document.querySelector('.today-reward img') }));
    if (w.got !== 2 || !w.pic || !w.reward.includes('Чаепитие')) bad(`the window: ${JSON.stringify(w)}`);
    await smallText(page, `${tag} today`);
    if (safe) await checkSafeArea(page, `${tag} today`);
    await shot(page, `${tag}-today.png`);
    // half-cleaned: the current item is finished first
    await page.evaluate(() => (window.__shine.cleaner.progress = 0.5));
    await page.click('#today-start');
    await sleep(300);
    const half = await page.evaluate(() => { const g = window.__shine; g.cleaner.progress = 0; return { item: g.state.current.itemId, day: !!g.state.current.day, next: g.dayNext }; });
    if (half.day || half.item !== other || !half.next) bad(`a half-cleaned item: ${JSON.stringify(half)}`);
    await page.click('#today-bubble');
    await windowUp();
    await sleep(300);
    if (await page.$('#today-start')) bad('«Почистить» is offered again though the item comes next');
    await page.click('#today-ok');
    await sleep(300);
    // not started yet: it goes on the stand at once, the current one waits
    await page.evaluate(() => (window.__shine.dayNext = false));
    await page.click('#today-bubble');
    await windowUp();
    await sleep(300);
    await page.click('#today-start');
    await page.waitForFunction(() => window.__shine.state.current?.day && window.__shine.debugInfo().phase === 'clean');
    await sleep(500);
    const day = await page.evaluate(() => { const c = window.__shine.state.current; return { item: c.itemId, layers: Object.keys(c.layers).length, ribbon: document.querySelector('#item-badge').textContent, wide: document.querySelector('#item-badge').scrollWidth > document.querySelector('#item-badge').clientWidth }; });
    if (day.item !== 'teacup' || day.layers !== 5 || !day.ribbon.includes('Предмет дня') || day.wide) bad(`on the stand: ${JSON.stringify(day)}`);
    await shot(page, `${tag}-today-item.png`);
    // the bubble changes on another tab: the item is framed as before (its zones were measured on the hidden HUD), and a
    // new tool keeps the item's own layers
    const frame = () => page.evaluate(() => { const g = window.__shine; return { band: Object.values(g.stage.band).map(Math.round).join(), bottom: Math.round(g.stage.itemRect({}).bottom), info: Math.round(document.querySelector('#item-info').getBoundingClientRect().top) }; });
    const f0 = await frame();
    await page.click('[data-tab="profile"]');
    await page.evaluate(() => { const g = window.__shine; g.state.dayItem.done = true; g.ui.updateToday(); g.updateHudZones(); g.state.dayItem.done = false; });
    await sleep(900);
    await page.click('[data-tab="workshop"]');
    await sleep(900);
    const f1 = await frame();
    if (f1.band !== f0.band || f1.bottom > f1.info + 4) bad(`framing after another tab: ${JSON.stringify(f0)} → ${JSON.stringify(f1)}`);
    const own = await page.evaluate(() => { const g = window.__shine; g.syncCaches(); return Object.keys(g.curDef.layers).length; });
    if (own !== 5) bad(`the item of the day lost its layers: ${own}`);
    const shine0 = await page.evaluate(() => window.__shine.state.stats.shineFromItems);
    await cleanAndSell(async () => {
      if (!(await page.$('.day-chip'))) bad('no chip in the before/after window');
      await smallText(page, `${tag} today finish`);
      if (safe) await checkSafeArea(page, `${tag} today finish`);
      await shot(page, `${tag}-today-finish.png`);
    });
    await page.waitForFunction((id) => window.__shine.state.current?.itemId === id && window.__shine.debugInfo().phase === 'clean', {}, other);
    await sleep(900);
    const after = await page.evaluate(() => { const g = window.__shine; return { shine: g.state.stats.shineFromItems, done: g.state.dayItem.done, log: g.log.count('day_item'), have: g.state.weekly.have.length, n: g.state.current.n, restored: g.state.restored }; });
    // epic 4 × 3
    if (after.shine - shine0 < 12 || !after.done || after.log !== 1 || after.n !== after.restored + 1) bad(`after the sale: ${JSON.stringify({ ...after, shine0 })}`);
    const b1 = await bubble();
    if (!b1.on || b1.waiting || !/^\d\/6$/.test(b1.text)) bad(`the bubble after the item of the day: ${JSON.stringify(b1)}`);
    // the last item of the set
    await page.evaluate(async () => {
      const g = window.__shine;
      g.debugToday('teacup', 'rare', 'tea', 5);
      g.state.dayItem.done = true;
      g.state.current = { itemId: g.state.weekly.items[5], rarity: 'common', golden: false, n: g.state.restored + 1, done: false, startedAt: Date.now() };
      await g.loadCurrent();
    });
    await cleanAndSell();
    await page.waitForSelector('#weekly-ok', { visible: true });
    await sleep(500);
    await smallText(page, `${tag} weekly done`);
    if (safe) await checkSafeArea(page, `${tag} weekly done`);
    await shot(page, `${tag}-weekly-done.png`);
    await page.click('#weekly-ok');
    await ready();
    await sleep(900);
    const set = await page.evaluate(() => { const g = window.__shine; return { own: g.state.decor.exclusive, done: g.state.weekly.done, log: g.log.count('weekly_done') }; });
    if (set.own.join() !== 'tearoom' || !set.done || set.log !== 1 || (await bubble()).on) bad(`the set: ${JSON.stringify(set)}`);
    // «Украсить»: the reward goes up for free, another set's decor is locked
    await page.click('[data-tab="store"]');
    await page.waitForSelector('#store-decor', { visible: true });
    await sleep(1200 * T);
    await page.click('#store-decor');
    await sleep(1200 * T);
    await page.click('.decor-slot[data-slot="4"]');
    await sleep(300);
    const tap = (v) => page.$eval(`.decor-tile[data-variant="${v}"]`, (e) => (e.scrollIntoView({ inline: 'center' }), e.click()));
    const tiles = await page.$$eval('.decor-tile', (l) => l.map((e) => `${e.dataset.variant}:${e.className.replace('decor-tile', '').trim()}`));
    if (tiles.length !== 6) bad(`the drawer: ${tiles.join(', ')}`);
    await tap('moon');
    await sleep(200);
    await tap('moon');
    await sleep(200);
    await tap('tearoom');
    await sleep(500);
    await smallText(page, `${tag} weekly decor`);
    await shot(page, `${tag}-weekly-decor.png`);
    const placed = await page.evaluate(() => ({ at: window.__shine.state.decor.placed, own: window.__shine.state.decor.exclusive }));
    if (Object.values(placed.at).join() !== 'tearoom' || placed.own.length !== 1) bad(`the reward in the hall: ${JSON.stringify(placed)}`);
  } catch (e) {
    await shot(page, `${tag}-today-error.png`).catch(() => {});
    throw e;
  } finally {
    await page.close();
  }
}

async function checkV1Save(browser) {
  const v1 = readFileSync(new URL('../tests/fixtures/save-v1-helpers.json', import.meta.url), 'utf8');
  const want = JSON.parse(v1).state;
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[v1 save] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[v1 save] ${e.message}`));
  try {
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument((raw) => {
      if (!sessionStorage.getItem('v1-planted')) {
        sessionStorage.setItem('v1-planted', '1');
        // the fixture was saved long ago: pretend it was a minute ago (no offline window in the way)
        const d = JSON.parse(raw);
        d.lastSeen = Date.now() - 60_000;
        localStorage.setItem('shine-shop/save', JSON.stringify(d));
      }
    }, v1);
    await page.goto(URL_, { waitUntil: 'load', timeout: 60_000 * T });
    await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
    const got = await page.evaluate(() => {
      const g = window.__shine;
      return {
        version: g.data.version, coins: g.state.economy.coins, restored: g.state.restored, helpers: g.state.helpers,
        tools: g.state.toolsOwned, muted: g.data.profile.muted,
        hint: !!document.querySelector('#hint:not(.hidden)'),
      };
    });
    if (got.version !== 2) failures.push(`[v1 save] not migrated to v2 (version ${got.version})`);
    if (got.coins < want.coins || got.restored !== want.restored || Object.entries(want.helpers).some(([k, v]) => got.helpers[k] !== v) || JSON.stringify(got.tools) !== JSON.stringify(want.toolsOwned))
      failures.push(`[v1 save] progress lost: ${JSON.stringify(got)} vs coins ${want.coins}, restored ${want.restored}`);
    if (!got.muted) failures.push('[v1 save] sound was off in v1 but is on after the migration');
    if (got.hint) failures.push('[v1 save] the hand hint shows again for a player who has seen it');
  } finally {
    await page.close();
  }
}

/** Б17: no item may share more than 1 % of its mask texels between distant places of the model. */
async function checkUvMask(page) {
  const rows = await page.evaluate(() => window.__shine.debugUvReport());
  for (const r of rows) if (r.after > 1) failures.push(`UV mask overlap ${r.after}% on ${r.id} (limit 1%)`);
  console.log('UV mask overlap (% of mask texels shared by distant points):');
  console.table(rows.map((r) => ({ item: r.id, texels: r.texels, before: r.before, after: r.after, repacked: r.repacked ? 'yes' : '' })));
  return rows;
}

/**
 * Б18: rubbing the outer side of a thin wall must not clean the inner side behind it. On the teacup, real touches
 * held on one spot of the wall; the texels within the brush that face the other way stay dirty.
 */
async function checkThinWall(page) {
  await page.evaluate(async () => {
    const g = window.__shine;
    const tips = g.data.profile.tipsSeen;
    window.__tipsBackup = [...tips];
    tips.push(...g.introIds().map((id) => `intro:${id}`));
    g.state.current = { itemId: 'teacup', rarity: 'common', golden: false, n: 9, done: false };
    await g.loadCurrent();
    tips.splice(0, tips.length, ...window.__tipsBackup);
  });
  await sleep(600);
  const at = await page.evaluate(() => window.__shine.debugItemPoint());
  if (!at) return failures.push('[thin wall] no point on the teacup');
  const before = await page.evaluate((p) => window.__shine.debugWallSides(p.x, p.y), at);
  if (!before || before.nAway < 20) return failures.push(`[thin wall] the brush does not reach the other side of the teacup wall here: ${JSON.stringify(before)}`);
  await page.touchscreen.touchStart(at.x, at.y);
  await sleep(700 * T); // held still: the game keeps scrubbing the same spot
  await page.touchscreen.touchEnd();
  await sleep(100);
  const after = await page.evaluate((p) => window.__shine.debugWallSides(p.x, p.y), at);
  console.log(`thin wall (teacup): touched side ${(after.facing * 100).toFixed(0)}% clean over ${after.nFacing} texels, other side ${(after.away * 100).toFixed(1)}% over ${after.nAway}`);
  if (after.facing < 0.3) failures.push(`[thin wall] touches did not clean the touched side of the teacup: ${JSON.stringify(after)}`);
  if (after.away > before.away + 0.001) failures.push(`[thin wall] rubbing one side of the teacup wall cleaned the other side: ${JSON.stringify({ before, after })}`);
}

async function run(browser, vw, vh, tag, full, safe = false) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.setDefaultNavigationTimeout(60_000 * T);
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag}] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  await page.emulate({ viewport: { width: vw, height: vh, deviceScaleFactor: DPR, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  // fresh player: wipe the save before any game script runs (a reload would re-save the old state on pagehide)
  await page.evaluateOnNewDocument(() => {
    if (!sessionStorage.getItem('__shots')) {
      localStorage.clear();
      sessionStorage.setItem('__shots', '1');
    }
  });
  // 4.1 lazy loading: at the start only the models of the first 8 items are fetched
  const glbs = new Set();
  page.on('request', (r) => r.url().endsWith('.glb') && glbs.add(r.url().split('/').pop().replace('.glb', '')));
  step(`${tag}: open`);
  await page.goto(safe ? `${URL_}${URL_.includes('?') ? '&' : '?'}safe=${SAFE.top},${SAFE.bottom}` : URL_, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shine?.debugInfo().phase === 'clean', { timeout: 60000 * T });
  step(`${tag}: first item ready`, true);
  await sleep(900);
  {
    const allowed = new Set(await page.evaluate(() => window.__shine.debugPreloadModels()));
    const extra = [...glbs].filter((k) => !allowed.has(k));
    if (allowed.size > 8) failures.push(`[${tag}] ${allowed.size} models to preload at the start (≤ 8)`);
    if (extra.length) failures.push(`[${tag}] models fetched at the start beyond the first 8 items: ${extra.join(', ')}`);
  }
  await smallText(page, `${tag} hud`);
  if (safe) await checkSafeArea(page, `${tag} hud`);
  await shot(page, `${tag}-01-first-run.png`);
  const report = { tag, items: [] };
  const t0 = Date.now();
  // slow software GL (CI): real touch cleaning is checked at 375×667; the 430×932 run is about layout and texts
  if (T > 1 && !full) await page.evaluate(() => window.__shine.debugCleanAll());
  const first = await cleanItem(page, { shotAt: 0.4, shotName: `${tag}-02-cleaning.png` });
  report.items.push({ item: first.item, passes: first.passes });
  report.streak = (await info(page)).streak;
  report.firstItemSeconds = Math.round((Date.now() - t0) / 1000);
  if (first.phase !== 'clean') {
    await page.waitForSelector('#sell-btn', { visible: true, timeout: 20000 * T });
    await sleep(500);
    await shot(page, `${tag}-03-before-after.png`);
    await smallText(page, `${tag} before/after`);
    if (safe) await checkSafeArea(page, `${tag} before/after`);
    const newLine = await page.$('.new-card');
    await checkFinish(page, tag);
    // record every toast that appears from now on (they fade out after ~2.7 s)
    await page.evaluate(() => {
      window.__toastLog = [];
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => window.__toastLog.push(n.textContent)))).observe(document.querySelector('#toasts'), { childList: true });
    });
    if (!CHECK) {
      const imgs = await page.$$eval('.ba-before, .ba-after', (els) => [els.find((e) => e.classList.contains('ba-before')).src, els.find((e) => e.classList.contains('ba-after')).src]);
      for (const [i, name] of ['before', 'after'].entries()) {
        await writeFile(path.join(OUT, `${tag}-${name}.jpg`), Buffer.from(imgs[i].split(',')[1], 'base64'));
      }
    }
    // Р.7: coins fly in an arc to the counter and the counter jumps
    await page.evaluate(() => {
      window.__fly = { ico: 0, bump: 0 };
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains('fly-ico') && window.__fly.ico++))).observe(document.body, { childList: true, subtree: true });
      const pill = document.querySelector('#coins-pill');
      new MutationObserver(() => pill.classList.contains('bump') && window.__fly.bump++).observe(pill, { attributes: true, attributeFilter: ['class'] });
    });
    await page.click('#sell-btn');
    await sleep(1500);
    {
      const fly = await page.evaluate(() => window.__fly);
      if (fly.ico < 3 || !fly.bump) failures.push(`[${tag}] selling: no coins flying to the counter / no jump ${JSON.stringify(fly)}`);
    }
    // Б12: the first item is always a new card — announced once, in the before/after window, no toast after
    const toast = await page.evaluate(() => window.__toastLog.join(' | '));
    if (!newLine) failures.push(`[${tag}] no "new card" line in the before/after window`);
    if (/Новая карточка/.test(toast)) failures.push(`[${tag}] new card announced twice (toast: ${toast})`);
  }
  if (!full) {
    await checkTexts(page, tag, safe);
    await checkShopTour(page, tag, safe);
    await checkTabs(page, tag, safe);
    await checkShop(page, tag, safe);
    await checkShowcase(page, tag, safe);
    step('showcases checked');
    await checkOrders(page, tag, safe);
    await checkDecor(page, tag, safe);
    step('decor checked');
    await checkIntroCards(page, tag, safe);
    await checkModalClose(page, tag);
    await checkOtherWindows(page, tag, safe);
  }
  if (full) {
    await checkWorkshop(page, tag, report.streak);
    // give coins to look at shop / helpers / album states, then items with the brush
    await page.evaluate(() => {
      window.__shine.state.economy.coins += 400;
    });
    await openSheet(page, 'shop');
    await sleep(400);
    await shot(page, `${tag}-04-shop.png`);
    await page.click('[data-action="buy-tool"]');
    await sleep(300);
    await page.click('#sheet-close');
    await page.click('#helper-widget');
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
    step('items cleaned', true); await checkTimeAndSessions(page);
    step('time/sessions checked'); await checkSheetsAndQuality(page);
    step('sheets/quality checked', true); await checkHelpersAndLevels(page, tag);
    step('helpers/levels checked'); report.itemsCheckedForOverlap = await checkWidgetOverlap(page);
    step(`widget overlap checked (${report.itemsCheckedForOverlap} items)`, true); report.uvItems = (await checkUvMask(page)).length;
    step('uv checked'); await checkThinWall(page);
    step('thin wall checked'); await checkLayerIntros(page, tag);
    step('new layers checked (cobweb #12, sticker #20, crack #35)', true); await checkPolish(page, tag);
    step('polishing checked (#50)', true); await checkCollections(page, tag, false);
    step('collections checked', true);
    await page.click('[data-tab="collection"]');
    await sleep(400);
    await shot(page, `${tag}-08-album.png`);
    await page.click('[data-tab="profile"]');
    await sleep(400);
    await shot(page, `${tag}-09-stats.png`);
    await page.click('[data-tab="workshop"]');
    await sleep(300);
    // leave the game (session_end + save), then pretend it happened 3 hours ago
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('shine-shop/save'));
      raw.lastSeen = Date.now() - 3 * 3600 * 1000;
      localStorage.setItem('shine-shop/save', JSON.stringify(raw));
      window.__shine.resetting = true; // do not overwrite on unload
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#collect-btn', { visible: true, timeout: 30000 * T });
    await sleep(400);
    await shot(page, `${tag}-10-offline.png`);
    // Б14: coins are credited on «Забрать» only; closing the window by a reload neither loses nor doubles them
    // helpers keep working while the window is open, so compare coins without their live income
    const snap = () => page.evaluate(() => {
      const s = window.__shine.state;
      return { coins: s.economy.coins, base: s.economy.coins - s.stats.coinsFromHelpers, pending: s.pendingOffline?.coins ?? 0, offline: s.stats.coinsOffline };
    });
    const o1 = await snap();
    if (!o1.pending) failures.push('offline window without a pending reward');
    // 3 hours away, no furniture: capped at 2 h, the helpers restored items (5.3)
    const w3 = await page.evaluate(() => ({ text: document.querySelector('#modal').textContent, p: window.__shine.state.pendingOffline }));
    if (w3.p?.seconds !== 7200 || !(w3.p?.items > 0) || !w3.text.includes('максимум 2 ч') || !w3.text.includes('Восстановили'))
      failures.push(`return window after 3 h: ${JSON.stringify(w3.p)} «${w3.text.slice(0, 160)}»`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#collect-btn', { visible: true, timeout: 30000 * T });
    const o2 = await snap();
    if (o2.base !== o1.base || o2.offline !== o1.offline) failures.push(`offline coins credited before «Забрать» (${o1.base}/${o1.offline} → ${o2.base}/${o2.offline})`);
    // the reload itself adds its own seconds of helper work (more of them on slow software GL: ×T)
    if (o2.pending < o1.pending || o2.pending > o1.pending + 50 * T) failures.push(`offline reward after reload ${o2.pending} (was ${o1.pending})`);
    await page.click('#collect-btn');
    await sleep(2000);
    const o3 = await page.evaluate(() => ({ coins: window.__shine.state.economy.coins, pending: window.__shine.state.pendingOffline, logged: window.__shine.log.count('offline_collect'), offline: window.__shine.state.stats.coinsOffline }));
    // helpers keep earning meanwhile, so the exact check is on the offline counter
    if (o3.offline - o2.offline !== o2.pending) failures.push(`«Забрать» credited ${o3.offline - o2.offline} offline coins, expected ${o2.pending}`);
    if (o3.coins < o2.coins + o2.pending) failures.push(`after «Забрать» coins ${Math.round(o3.coins)} < ${Math.round(o2.coins + o2.pending)}`);
    if (o3.pending) failures.push('offline reward still pending after «Забрать»');
    if (o3.logged !== 1) failures.push(`offline_collect logged ${o3.logged} times`);
    const d = await info(page);
    report.fps = Math.round(d.fps);
    report.debug = d;
    report.events = await page.evaluate(() => window.__shine.log.events.map((e) => e.type));
    step('offline checked', true); await checkContextLoss(page);
    step('context loss checked'); await checkReset(page);
    step('reset checked', true);
  }
  await page.close();
  return report;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  if (!CHECK) await mkdir(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: chromeArgs(GPU_PLATFORM), protocolTimeout: 600_000 });
  let code = 0;
  try {
    const on = (part) => PART === undefined || PART === part;
    const reports = {};
    if (on('play')) {
      reports.play = await run(browser, 375, 667, '375x667', true);
      step('played', true); await checkAds(browser, 375, 667, '375x667', false);
      step('ads checked', true);
    }
    if (on('screens')) {
      reports.screens = await run(browser, 375, 667, '375x667', false);
      step('375x667 screens done', true); await checkDaily(browser, 375, 667, '375x667', false);
      step('daily reward checked', true); await checkToday(browser, 375, 667, '375x667', false);
      step('item of the day checked', true); await checkCat(browser, 375, 667, '375x667', false);
      step('cat checked', true); await checkProfile(browser, 375, 667, '375x667', false);
      step('profile checked', true); await checkCloud(browser, 375, 667, '375x667', false);
      step('account checked', true); await checkMusic(browser, 375, 667, '375x667');
      step('music checked', true); await checkTelemetry(browser, 375, 667, '375x667', false);
      step('statistics checked', true); await checkSentry(browser);
      step('error reports checked'); await checkStore(browser, 375, 667, '375x667', false); await checkApp(browser, 375, 667, '375x667', false);
      step('purchases checked', true);
    }
    if (on('wide')) {
      reports.wide = await run(browser, 430, 932, '430x932', false, true);
      step('430x932 done', true); await checkDaily(browser, 430, 932, '430x932', true);
      step('daily reward checked'); await checkToday(browser, 430, 932, '430x932', true);
      step('item of the day checked'); await checkCat(browser, 430, 932, '430x932', true);
      step('cat checked'); await checkProfile(browser, 430, 932, '430x932', true);
      step('profile checked'); await checkCloud(browser, 430, 932, '430x932', true);
      step('account checked'); await checkTelemetry(browser, 430, 932, '430x932', true);
      step('statistics checked'); await checkNoWebgl();
      step('no-webgl checked'); await checkPerf(browser);
      step('performance tools checked'); await checkAds(browser, 430, 932, '430x932', true);
      step('ads checked'); await checkStore(browser, 430, 932, '430x932', true); await checkApp(browser, 430, 932, '430x932', true);
      step('purchases checked'); await checkV1Save(browser);
      step('v1 save checked'); await checkReducedMotion(browser);
      step('reduced motion checked', true);
    }
    const { play } = reports;
    console.log(JSON.stringify({ ...reports, ...(play && { play: { ...play, events: undefined }, eventTypes: [...new Set(play.events)] }) }, null, 2));
    console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console: no errors');
    if (failures.length) console.log(`FAILURES:\n${failures.join('\n')}`);
    if (CHECK && (errors.length || failures.length)) code = 1;
    if (process.env.GITHUB_ACTIONS) for (const f of [...errors, ...failures].slice(0, 10)) console.log(`::error title=e2e::${f}`);
  } catch (e) {
    console.error(e);
    if (errors.length) console.log(`CONSOLE ERRORS:\n${errors.join('\n')}`);
    if (failures.length) console.log(`FAILURES (before the crash):\n${failures.join('\n')}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=e2e crash::${String(e?.message ?? e).split('\n')[0]} | ${failures.slice(0, 3).join(' | ')}`);
    code = 1;
  } finally {
    await browser.close();
  }
  process.exit(code);
}
