// npm run i18n-check — translations and layout in any language:
//  1) static (scripts/i18nStatic.ts): the same keys in ru / en / uk, the same placeholders, every plural form,
//     a text for every data id, no unused keys, no Russian text in src/**/*.ts;
//  2) Chrome (puppeteer-core, like e2e) opens the HUD, every sheet and every window — and the "needs WebGL" screen —
//     at 375×667 on the pseudo-locale qps (English +40 %, accents, [brackets]) and on en and uk; fails if any text
//     does not fit its box (scrollWidth > clientWidth) or leaves the screen, or is hard to read: every visible text
//     against the pixels under it (a screenshot with the text hidden) needs contrast ≥ 4.5:1 (≥ 3:1 from 24 px), and
//     its colour must come from the table in docs/design/README.md (Р.3).
// Flags: --static (no browser), --langs qps,en (own list, CI runs one language per machine; ru is covered by npm run e2e), --url http://… (a running
// server; otherwise a Vite dev server on a free port is started and stopped), --shots <dir> (a screenshot of every
// audited state), --inject <css> (extra CSS on every page: to see that the check catches a broken layout).

import { mkdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { createServer } from 'vite';
import { COLLECTIONS, ITEMS, TOOLS } from '../src/core/config';
import { CUSTOMERS, ORDER_LOOKS } from '../src/core/orders';
import { staticErrors } from './i18nStatic';
// @ts-expect-error plain JS module shared with e2e
import { chromeArgs, findChrome } from './shots.mjs';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const errors: string[] = [];
const SHOTS = flag('shots');
const INJECT = flag('inject');

errors.push(...staticErrors());
console.log(errors.length ? `static: ${errors.length} problem(s)` : 'static: OK');

const GPU_PLATFORM: string = process.env.E2E_GPU === 'swiftshader' ? 'linux' : process.platform;
/** Software GL (CI): longer waits, no MSAA / shadows (layout is the same). */
const T = GPU_PLATFORM === 'linux' ? 4 : 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Text colours allowed by docs/design/README.md: every hex in its colour table, plus the text on the signal colour. */
const PALETTE: string[] = (() => {
  const md = readFileSync(new URL('../docs/design/README.md', import.meta.url), 'utf8');
  const table = md.slice(md.indexOf('## Цвета'), md.indexOf('## ', md.indexOf('## Цвета') + 5));
  return [...new Set([...table.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()))];
})();

interface TextRun {
  where: string;
  text: string;
  color: [number, number, number, number];
  size: number;
  rects: { x: number; y: number; w: number; h: number }[];
  /** Index in `window.__cn` (the text nodes, to see whether they moved while the screenshot was taken). */
  el: number;
}

/**
 * Contrast of every visible text with what is drawn under it: the page is shot once with all text made
 * transparent, and each text run's colour (with its opacity) is compared with those pixels; the worst sample counts.
 */
async function contrast(page: Page): Promise<string[]> {
  // tsx keeps function names with an __name helper the page does not have (a string is not transformed)
  await page.evaluate('window.__name = window.__name || ((f) => f)');
  // a window still opening on a busy computer: what ends by itself is taken to its end
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime ?? Infinity))) a.finish();
  });
  // what lies on top of a text is found with elementFromPoint, so every element must take the hit for a moment
  const hits = await page.addStyleTag({ content: '#app, #app *:not(#cat-ring) { pointer-events: auto !important; } #cat-ring { pointer-events: none !important; }' });
  // looping animations (pulses) stop where they are: the boxes and the screenshot must show the same moment
  // a coin on its way to the counter passes over the number for a moment: not a background to read on
  const still = await page.addStyleTag({ content: '#app *, #app *::before, #app *::after { animation-play-state: paused !important; } .fly-ico { visibility: hidden !important; }' });
  let runs: TextRun[] = await page.evaluate(() => {
    const out: TextRun[] = [];
    const nodes: { n: Text; x: number; y: number }[] = [];
    (window as unknown as { __cn: typeof nodes }).__cn = nodes;
    const vw = innerWidth, vh = innerHeight;
    const walker = document.createTreeWalker(document.querySelector('#app')!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !(n as Text).data.trim() || el.closest('#uv-report, .hidden, canvas, [aria-hidden=true]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible') continue;
      const fill = cs.webkitTextFillColor;
      if (fill && /rgba\(.*,\s*0\)$/.test(fill)) continue; // gradient-filled splash text (Unbounded): checked by eye
      let op = 1;
      for (let a: Element | null = el; a; a = a.parentElement) op *= Number(getComputedStyle(a).opacity);
      if (op < 0.05) continue;
      const m = (fill && !/rgba\(.*,\s*0\)$/.test(fill) ? fill : cs.color).match(/[\d.]+/g)!.map(Number);
      const range = document.createRange();
      range.selectNodeContents(n);
      // the visible part: the screen and every scrolling / clipping box around the text
      let cl = 0, ct = 0, cr = vw, cb = vh;
      for (let a = el.parentElement; a; a = a.parentElement) {
        const st = getComputedStyle(a);
        if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
        const b = a.getBoundingClientRect();
        cl = Math.max(cl, b.left); ct = Math.max(ct, b.top); cr = Math.min(cr, b.right); cb = Math.min(cb, b.bottom);
      }
      const rects = [...range.getClientRects()]
        .map((r) => ({ x: Math.max(cl, r.left), y: Math.max(ct, r.top), w: Math.min(cr, r.right) - Math.max(cl, r.left), h: Math.min(cb, r.bottom) - Math.max(ct, r.top) }))
        .filter((r) => r.w > 2 && r.h > 2);
      // a line under a window, a sheet, a tab bar or a flying icon is not seen there: only the uncovered lines count
      // the cat's bubble (7.3) lies over a part of a line, its ring crosses one: such a line is not what is read then
      const tip = document.querySelector('#cat-tip:not(.hidden)'), ring = document.querySelector('#cat-ring:not(.hidden)');
      const tb = tip && !tip.contains(el) ? tip.getBoundingClientRect() : null, rb = ring && !tip?.contains(el) ? ring.getBoundingClientRect() : null;
      // a message (a toast) covers a part of a line for two seconds: the same
      const toasts = [...document.querySelectorAll('.toast')].filter((t) => !t.contains(el)).map((t) => t.getBoundingClientRect());
      const meets = (r: { x: number; y: number; w: number; h: number }, b: DOMRect, d: number) => r.x < b.right + d && r.x + r.w > b.left - d && r.y < b.bottom + d && r.y + r.h > b.top - d;
      const inside = (r: { x: number; y: number; w: number; h: number }, b: DOMRect) => r.x > b.left + 3 && r.x + r.w < b.right - 3 && r.y > b.top + 3 && r.y + r.h < b.bottom - 3;
      const seen = rects.filter((r) => {
        if ((tb && meets(r, tb, 2)) || (rb && meets(r, rb, 8) && !inside(r, rb))) return false;
        if (toasts.some((b) => meets(r, b, 6))) return false; // 6: its border and step
        const hit = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
        if (!hit || hit === el || el.contains(hit) || hit.contains(el)) return true;
        if (hit.closest('img, canvas, svg')) return false;
        for (let a: Element | null = hit; a && !a.contains(el); a = a.parentElement) {
          const st = getComputedStyle(a);
          const bg = st.backgroundColor.match(/[\d.]+/g);
          if ((bg && (bg[3] === undefined || Number(bg[3]) > 0.3)) || st.backgroundImage !== 'none' || st.backdropFilter !== 'none') return false;
        }
        return true;
      });
      if (!seen.length) continue;
      const raw = range.getClientRects()[0];
      const i = nodes.push({ n: n as Text, x: raw.left, y: raw.top }) - 1;
      const where = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? '.' + [...el.classList].join('.') : ''}`;
      out.push({ where, text: (n as Text).data.trim().slice(0, 30), color: [m[0], m[1], m[2], (m[3] ?? 1) * op], size: parseFloat(cs.fontSize), rects: seen, el: i });
    }
    return out;
  });
  await hits.evaluate((n) => n.remove());
  if (!runs.length) {
    // (left in the page, it would stop every later animation, and the next audit waits for them to end)
    await still.evaluate((n) => n.remove());
    return []; // the portraits: pictures under a gradient title
  }
  const hide = await page.addStyleTag({ content: '#app, #app * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }' });
  await sleep(50);
  const png = (await page.screenshot({ encoding: 'base64' })) as string;
  await hide.evaluate((n) => n.remove());
  await still.evaluate((n) => n.remove());
  // labels that follow the 3D scene (shop tags, decor slots) may move while the screenshot is taken: a moved text
  // cannot be matched with the pixels under it, it is checked on the screens where it stands still
  const moved: boolean[] = await page.evaluate(() =>
    (window as unknown as { __cn: { n: Text; x: number; y: number }[] }).__cn.map((c) => {
      const range = document.createRange();
      range.selectNodeContents(c.n);
      const r = range.getClientRects()[0];
      return !r || Math.abs(r.left - c.x) > 1.5 || Math.abs(r.top - c.y) > 1.5;
    }),
  );
  runs = runs.filter((r) => !moved[r.el]);
  return page.evaluate(
    async (png, runs, palette) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const k = img.width / innerWidth;
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const lum = (r: number, gg: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
      const hex = (r: number, gg: number, b: number) => '#' + [r, gg, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      const out: string[] = [];
      for (const r of runs) {
        const [tr, tg, tb, ta] = r.color;
        const col = hex(tr, tg, tb);
        if (!palette.includes(col)) out.push(`${r.where} "${r.text}" colour ${col} is not in docs/design/README.md`);
        let worst = Infinity, bgAt = '';
        for (const q of r.rects) {
          for (const fx of [0.15, 0.5, 0.85]) {
            for (const fy of [0.3, 0.5, 0.7]) {
              const x = Math.min(c.width - 1, Math.round((q.x + q.w * fx) * k));
              const y = Math.min(c.height - 1, Math.round((q.y + q.h * fy) * k));
              const i = (y * c.width + x) * 4;
              const br = px[i], bg = px[i + 1], bb = px[i + 2];
              const l1 = lum(tr * ta + br * (1 - ta), tg * ta + bg * (1 - ta), tb * ta + bb * (1 - ta));
              const l2 = lum(br, bg, bb);
              const cr = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
              if (cr < worst) { worst = cr; bgAt = `${hex(br, bg, bb)} at ${Math.round(x / k)},${Math.round(y / k)}`; }
            }
          }
        }
        const need = r.size >= 24 ? 3 : 4.5;
        if (worst < need) out.push(`${r.where} "${r.text}" contrast ${worst.toFixed(2)} < ${need} (${col} on ${bgAt}, ${r.size}px)`);
      }
      return out;
    },
    png,
    runs,
    PALETTE,
  );
}

/** Texts that do not fit their box, leave the play area or are hard to read; `label` says where. */
async function audit(page: Page, label: string): Promise<string[]> {
  if (INJECT) await page.addStyleTag({ content: INJECT });
  // windows and sheets are measured where they end up, not mid-animation
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  const bad: string[] = await page.evaluate(() => {
    const out: string[] = [];
    const app = document.querySelector('#app')!.getBoundingClientRect();
    const walker = document.createTreeWalker(document.querySelector('#app')!, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let el = n.parentElement;
      if (!el || !(n as Text).data.trim() || el.closest('#uv-report, .hidden, canvas')) continue;
      // inline elements have no box of their own: check the nearest block around them
      while (el && getComputedStyle(el).display === 'inline') el = el.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50);
      const where = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${where} "${text}" ${el.scrollWidth} > ${el.clientWidth}`);
      // (a horizontal scroller — decor kinds and tiles — may run past the screen: its rest is a swipe away)
      else if ((r.left < app.left - 1 || r.right > app.right + 1) && !el.closest('#decor-tabs, #decor-tiles, .col-tabs')) out.push(`${where} "${text}" off screen (${Math.round(r.left)}…${Math.round(r.right)})`);
    }
    return out;
  });
  bad.push(...(await contrast(page)));
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${label.replace(/[^\w-]+/g, '_')}.png` });
  }
  return bad.map((b) => `[${label}] ${b}`);
}

async function openSheet(page: Page, sheet: string) {
  // (Р.4: the shop opens from the goal or a locked tool, helpers from the bubble — e2e checks those taps)
  await page.evaluate((k) => (window as unknown as { __shine: { ui: { openSheet(k: string): void } } }).__shine.ui.openSheet(k), sheet);
  await sleep(400);
}

async function openTab(page: Page, tab: string) {
  // a window still closing (a loaded machine) would take the tap instead of the tab: wait it out, say what stays open
  await page.waitForFunction(() => document.querySelector('#modal')!.classList.contains('hidden'), { timeout: 5000 * T }).catch(async () => {
    throw new Error(`the ${tab} tab is under a window: ${await page.$eval('#modal', (m) => `${m.firstElementChild?.className}: ${m.textContent?.trim().slice(0, 80)}`)}`);
  });
  await page.click(`[data-tab="${tab}"]`);
  await sleep(300);
}

async function closeSheet(page: Page) {
  await page.click('#sheet-close');
  await sleep(250);
}

/**
 * Every name that can stand in a goal, with the counter it gets there: all album items (late ones have a
 * three-digit "have/need") and all tools (coin counters). Once in the game's font and once in a wide one
 * (Verdana; on Linux, where it is missing, DejaVu Sans — the font CI renders with): a long word must fit the line.
 */
async function checkGoalNames(page: Page, lang: string): Promise<string[]> {
  const albumAt = ITEMS.filter((i) => i.unlockAt > 0).map((i) => i.unlockAt - 1);
  const tools = TOOLS.map((t) => t.id);
  const bad: string[] = await page.evaluate(
    async ({ albumAt, tools }) => {
      const g = (window as any).__shine;
      const s = g.state;
      const keep = { restored: s.restored, toolsOwned: s.toolsOwned, coins: s.economy.coins, helpers: s.helpers };
      // Р.4: one goal card — the next purchase first; item names show there once every tool and helper is bought
      const allTools = [...tools, 'putty'];
      const maxed = { bench: 12, bath: 12, polisher: 12, blaster: 12 };
      const out: string[] = [];
      const style = document.createElement('style');
      document.head.append(style);
      // (no named helpers inside: tsx would wrap them in __name, which the page does not have)
      const states: { owned: string[]; restored: number; helpers: Record<string, number> }[] = [
        ...tools.map((_, i) => ({ owned: tools.slice(0, i), restored: albumAt[i % albumAt.length], helpers: keep.helpers })),
        ...albumAt.map((r) => ({ owned: allTools, restored: r, helpers: maxed })),
      ];
      s.economy.coins = 99999;
      for (const font of ['', "Verdana, 'DejaVu Sans', sans-serif"]) {
        style.textContent = font ? `#goals { font-family: ${font} }` : '';
        for (const st of states) {
          s.toolsOwned = st.owned;
          s.restored = st.restored;
          s.helpers = st.helpers;
          g.ui.refresh();
          for (const span of document.querySelectorAll<HTMLElement>('#goals .gt span'))
            if (span.scrollWidth > span.clientWidth + 1) out.push(`${font ? 'wide font ' : ''}"${span.textContent}" ${span.scrollWidth} > ${span.clientWidth}`);
        }
      }
      style.remove();
      s.restored = keep.restored;
      s.toolsOwned = keep.toolsOwned;
      s.helpers = keep.helpers;
      s.economy.coins = keep.coins;
      g.ui.refresh();
      return [...new Set(out)];
    },
    { albumAt, tools },
  );
  return bad.map((b) => `[${lang} goal names] ${b}`);
}

/** Every restored card of the album: a long name must not be wider than its card (Б24), on a small phone too. */
async function checkAlbumNames(page: Page, lang: string): Promise<string[]> {
  const size = page.viewport()!;
  await openTab(page, 'collection');
  const out: string[] = [];
  for (const width of [360, 412]) {
    await page.setViewport({ ...size, width });
    const bad: string[] = await page.evaluate(async (ids) => {
      const g = (window as any).__shine, out: string[] = [], keep = g.state.album;
      g.state.album = Object.fromEntries(ids.map((id) => [id, { count: 12, best: 'epic', golden: 0 }]));
      g.ui.renderScreen(true);
      for (const id of ['clocks', 'tea', 'workshop', 'sea', 'living']) {
        document.querySelector<HTMLElement>(`.col-tab[data-id="${id}"]`)!.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        for (const card of document.querySelectorAll<HTMLElement>('.acard')) {
          const text = document.createRange(), box = card.getBoundingClientRect();
          text.selectNodeContents(card.querySelector('b')!);
          const r = text.getBoundingClientRect();
          if (r.left < box.left + 1 || r.right > box.right - 1) out.push(`"${text}" ${Math.round(r.width)} > ${Math.round(box.width)}`);
        }
      }
      g.state.album = keep;
      g.ui.renderScreen(true);
      return out;
    }, ITEMS.map((i) => i.id));
    out.push(...bad.map((b) => `[${lang} album names ${width}] ${b}`));
  }
  await page.setViewport(size);
  await openTab(page, 'workshop');
  return out;
}

async function checkLocale(browser: Browser, url: string, lang: string): Promise<string[]> {
  const out: string[] = [];
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000 * T);
  page.on('pageerror', (e) => errors.push(`[${lang}] page error: ${e.message}`)); // kept even if a later step throws
  page.on('console', (m) => m.type() === 'error' && out.push(`[${lang}] console: ${m.text()}`));
  await page.emulate({ viewport: { width: 375, height: 667, deviceScaleFactor: T > 1 ? 1 : 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  await page.evaluateOnNewDocument(() => localStorage.clear());
  // the app (11.1): its switches in the profile, texts of the reminder
  // (a string: tsx would add its own helper to a named function, and the page does not have it)
  await page.evaluateOnNewDocument(`{
    const no = async () => ({ display: 'denied' });
    window.__shineShell = { haptic() {}, notifications: { checkPermissions: no, requestPermissions: no, createChannel: no, schedule: no, cancel: no } };
  }`);
  const q = `lang=${lang}&daily=off&tips=off&ads=off&store=off${T > 1 ? '&quality=low' : ''}`;
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'load', timeout: 60_000 * T });
  await page.waitForFunction(() => (window as any).__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
  await sleep(600);
  out.push(...(await audit(page, `${lang} hud`)));

  // a state where every kind of card shows up: owned / locked / affordable tools, a helper, album cards
  await page.evaluate(() => {
    const g = (window as any).__shine;
    const s = g.state;
    s.economy.coins = 1234;
    s.toolsOwned = ['sponge', 'brush'];
    s.helpers = { bench: 3 };
    s.restored = 12;
    s.album = { watch: { count: 3, best: 'rare', golden: 1 }, compass: { count: 1, best: 'common', golden: 0 }, teacup: { count: 2, best: 'epic', golden: 0 } };
    g.ui.refresh();
  });
  await sleep(300);
  out.push(...(await audit(page, `${lang} hud (helper, goals)`)));
  for (const sheet of ['shop', 'helpers']) {
    await openSheet(page, sheet);
    out.push(...(await audit(page, `${lang} ${sheet}`)));
    // the shop's second tab: skins (Р.5)
    if (sheet === 'shop') {
      await page.click('[data-action="shop-tab"][data-id="skins"]');
      await sleep(200);
      out.push(...(await audit(page, `${lang} shop skins`)));
      await page.click('[data-action="shop-tab"][data-id="tools"]');
      await sleep(200);
    }
    await closeSheet(page);
  }
  // item #35: the putty brush in the goal and in the shop
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.state.restored = 34;
    g.ui.refresh();
  });
  await sleep(300);
  out.push(...(await audit(page, `${lang} hud (putty goal)`)));
  out.push(...(await checkGoalNames(page, lang)));
  out.push(...(await checkAlbumNames(page, lang)));
  await openSheet(page, 'shop');
  out.push(...(await audit(page, `${lang} shop (putty)`)));
  await closeSheet(page);
  // tabs: store and profile placeholders, the collection, statistics in the profile
  for (const tab of ['store', 'collection', 'profile']) {
    await openTab(page, tab);
    // 6.4: the first visit to the shop starts its tour: the first card, then the hand on the bench; the last card
    if (tab === 'store') {
      await page.waitForSelector('.modal-card.tour', { visible: true, timeout: 10_000 * T });
      await sleep(400);
      out.push(...(await audit(page, `${lang} shop tour 1`)));
      await page.click('#tour-ok');
      await sleep(1200 * T);
      out.push(...(await audit(page, `${lang} shop tour hand`)));
      await page.evaluate(() => void (window as any).__shine.shopTourDone());
      await page.waitForSelector('.modal-card.tour', { visible: true, timeout: 10_000 * T });
      await sleep(400);
      out.push(...(await audit(page, `${lang} shop tour done`)));
      await page.click('#tour-ok');
      await sleep(300);
    }
    out.push(...(await audit(page, `${lang} ${tab}`)));
  }
  // 6.1: the shop — every hall (a closed one shows its lock), every furniture window at the widest price («Работа
  // мастера»: shine and coins) and short of both currencies
  await page.evaluate(() => {
    const s = (window as any).__shine.state;
    s.restored = 30;
  });
  await openTab(page, 'store');
  for (let i = 0; i < 3; i++) {
    await sleep(1200 * T);
    out.push(...(await audit(page, `${lang} shop hall ${i}`)));
    await page.click('#store-next').catch(() => {});
  }
  const furniture = await page.evaluate(() => {
    const g = (window as any).__shine;
    g.state.restored = 70;
    for (const id of g.debugFurnitureIds()) g.state.furniture[id] = 2;
    return g.debugFurnitureIds() as string[];
  });
  for (const [k, id] of furniture.entries()) {
    const short = k % 6 === 0;
    await page.evaluate((short) => {
      const e = (window as any).__shine.state.economy;
      e.shine = short ? 0 : 1e6;
      e.coins = short ? 0 : 1e9;
    }, short);
    await page.evaluate((id) => void (window as any).__shine.openFurniture(id), id);
    await page.waitForSelector('.modal-card.furniture', { visible: true, timeout: 10_000 * T });
    await sleep(250);
    out.push(...(await audit(page, `${lang} furniture ${id}${short ? ' (short)' : ''}`)));
    await page.keyboard.press('Escape');
    await sleep(250);
  }
  // 6.2: the showcase sheet («На витрину») and the manager with the longest item names on every place
  {
    const dict = JSON.parse(readFileSync(new URL(`../src/i18n/${lang === 'qps' ? 'en' : lang}.json`, import.meta.url), 'utf8'));
    const longest = ITEMS.map((i) => i.id).sort((a, b) => String(dict[`item.${b}`] ?? '').length - String(dict[`item.${a}`] ?? '').length);
    await page.evaluate((ids: string[]) => {
      const s = (window as any).__shine.state;
      s.economy.coins = 1e9;
      s.display = Array.from({ length: 11 }, (_, k) => ({ itemId: ids[k % ids.length], rarity: ['common', 'rare', 'epic'][k % 3], golden: k === 4, price: 123456 + k }));
    }, longest);
    for (const id of longest.slice(0, 3)) {
      await page.evaluate((id: string) => void (window as any).__shine.ui.showShowcase({ itemId: id, rarity: 'epic', golden: false, price: 987654 }, '', 11), id);
      await page.waitForSelector('.modal-card.showcase', { visible: true, timeout: 10_000 * T });
      await sleep(300);
      out.push(...(await audit(page, `${lang} showcase ${id}`)));
      await page.keyboard.press('Escape');
      await sleep(300);
    }
    await page.evaluate(() => void (window as any).__shine.openShowcases());
    await page.waitForSelector('.modal-card.manage', { visible: true, timeout: 10_000 * T });
    await sleep(300);
    out.push(...(await audit(page, `${lang} showcase manager`)));
    await page.keyboard.press('Escape');
    await sleep(300);
  }
  // 6.3: the orders sheet — every customer and kind of order, the longest item and collection names, big rewards,
  // a piece caption, «got / need», the timer of an empty slot; the hall with the bubble, the badge and reputation
  {
    const dict = JSON.parse(readFileSync(new URL(`../src/i18n/${lang === 'qps' ? 'en' : lang}.json`, import.meta.url), 'utf8'));
    const len = (k: string) => String(dict[k] ?? '').length;
    const items = ITEMS.map((i) => i.id).sort((a, b) => len(`item.${b}`) - len(`item.${a}`));
    const cols = COLLECTIONS.map((c) => c.id).sort((a, b) => len(`collection.${b}`) - len(`collection.${a}`));
    const looks = [...ORDER_LOOKS].sort((a, b) => len(`look.${b}`) - len(`look.${a}`));
    const boards = [
      [
        { kind: 'item', item: items[0], need: 1, got: [{ itemId: items[0], rarity: 'epic', golden: true }] },
        { kind: 'set', collection: cols[0], need: 3, got: [{ itemId: items[1], rarity: 'common', golden: false }] },
        null,
      ],
      [
        { kind: 'look', look: looks[0], rarity: 'epic', need: 1, got: [] },
        { kind: 'polish', collection: cols[0], polish: 0.5, need: 1, got: [] },
        { kind: 'set', collection: cols[1], need: 2, got: [] },
      ],
    ];
    await page.evaluate(() => {
      const s = (window as any).__shine.state;
      s.restored = Math.max(s.restored, 60);
      s.reputation = 40;
    });
    for (const [b, board] of boards.entries()) {
      for (const [k, customers] of [CUSTOMERS.slice(0, 3), CUSTOMERS.slice(3)].entries()) {
        await page.evaluate((board: any[], customers: string[], b: number) => {
          const s = (window as any).__shine.state;
          s.orders.slots = board.map((o, i) => (o ? { id: 990 + i, customer: customers[i], coins: 1234567, shine: 1234, rep: 99, ...o } : null));
          s.orders.wait = [3599, 3599, 3599];
          s.reputation = b ? 40 : 500;
        }, board, customers.map((c) => c.id), b);
        await page.evaluate(() => void (window as any).__shine.openOrders());
        await page.waitForSelector('.modal-card.orders', { visible: true, timeout: 10_000 * T });
        await sleep(300);
        out.push(...(await audit(page, `${lang} orders ${b}.${k}`)));
        await page.keyboard.press('Escape');
        await sleep(300);
      }
    }
  }
  // 6.4: «Украсить» — every kind's drawer in the attic (the biggest prices), placed / owned / price tiles
  {
    await page.evaluate(() => {
      const s = (window as any).__shine.state;
      s.restored = 70;
      s.economy.coins = 0;
      s.economy.shine = 0;
      s.decor = { owned: ['attic:0:ficus', 'attic:4:landscape'], placed: { 'attic:0': 'ficus' }, exclusive: [] };
    });
    await openTab(page, 'workshop');
    await openTab(page, 'store');
    for (let i = 0; i < 2; i++) {
      await page.click('#store-next').catch(() => {});
      await sleep(900 * T);
    }
    await page.click('#store-decor');
    await sleep(1200 * T);
    for (const slot of [0, 4, 7, 8, 10]) {
      await page.click(`.decor-slot[data-slot="${slot}"]`);
      await sleep(400);
      out.push(...(await audit(page, `${lang} decor slot ${slot}`)));
    }
    await page.click('#decor-done');
    await sleep(500);
  }
  await page.evaluate(() => {
    const s = (window as any).__shine.state;
    s.furniture = {};
    s.display = [];
    s.orders.slots = [];
    s.decor = { owned: [], placed: {}, exclusive: [] };
    s.restored = 12;
  });
  // 4.2: every album tab (collection names, the reward line), the 3D view of a card, the collection reward window
  await openTab(page, 'collection');
  for (const id of await page.$$eval('#screen-body .col-tab', (l) => l.map((e) => (e as HTMLElement).dataset.id!))) {
    await page.click(`#screen-body .col-tab[data-id="${id}"]`);
    await sleep(200);
    out.push(...(await audit(page, `${lang} album ${id}`)));
  }
  await page.evaluate(() => void (window as any).__shine.viewItem('teacup'));
  await page.waitForSelector('#modal .viewer-box canvas', { visible: true, timeout: 30_000 * T });
  await sleep(400);
  out.push(...(await audit(page, `${lang} album 3D`)));
  await page.click('#viewer-ok');
  await sleep(300);
  await page.evaluate(() => void (window as any).__shine.ui.showCollectionDone({ id: 'workshop', coins: 123456, shine: 1234, skin: 'clockwork' }));
  await page.waitForSelector('#collection-ok', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} collection done`)));
  await page.click('#collection-ok');
  await sleep(300);
  // «Новое» cards of the layers that have one
  await openTab(page, 'workshop');
  for (const id of await page.evaluate(() => (window as any).__shine.introIds() as string[])) {
    await page.evaluate((id) => void (window as any).__shine.showIntro(id), id);
    await page.waitForSelector('#intro-ok', { visible: true });
    await sleep(500);
    out.push(...(await audit(page, `${lang} intro ${id}`)));
    await page.click('#intro-ok');
    await sleep(300);
  }
  // every card is checked: none may open later over the windows and the polish buttons below
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.data.profile.tipsSeen.push(...g.introIds().map((id: string) => `intro:${id}`));
  });
  await openTab(page, 'profile');
  // profile (8.1): scrolled to the language and the links, a long name, the name window with its error, the portraits
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.data.profile.name = 'Максимиліана Щу';
    g.ui.renderScreen(true);
  });
  for (const sel of ['.player-card', '.langs', '.app-settings', '.version-line']) {
    await page.$eval(`#screen-body ${sel}`, (e) => e.scrollIntoView({ block: 'center' }));
    await sleep(200);
    out.push(...(await audit(page, `${lang} profile ${sel}`)));
  }
  await page.$eval('[data-action="app-setting"][data-id="reminder"]', (e) => (e as HTMLElement).click());
  await page.waitForSelector('#toasts > *', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} reminder denied`)));
  await page.evaluate(() => void (window as any).__shine.ui.askName());
  await page.waitForSelector('#name-input', { visible: true });
  await page.$eval('#name-input', (e) => {
    (e as HTMLInputElement).value = 'fuck';
    e.dispatchEvent(new Event('input'));
  });
  await page.click('#name-ok');
  await sleep(300);
  out.push(...(await audit(page, `${lang} profile name`)));
  await page.keyboard.press('Escape');
  await page.evaluate(() => void (window as any).__shine.ui.askAvatar());
  await page.waitForSelector('.avatar-pick', { visible: true });
  await sleep(400);
  out.push(...(await audit(page, `${lang} profile avatars`)));
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    (window as any).__shine.data.profile.name = '';
    document.querySelector('#screen-body')!.scrollTop = 0;
  });
  // account (8.2): the card in every state, sign-in with the app's buttons, the code, the choice between two games
  const account = (email: string | null, status: string) =>
    page.evaluate((email, status) => {
      const ui = (window as any).__shine.ui;
      ui.a.account = () => ({ email, status, providers: ['apple', 'google'] });
      ui.renderScreen(true);
      document.querySelector('.account-card')!.scrollIntoView({ block: 'center' });
    }, email, status);
  for (const st of ['guest', 'synced', 'syncing', 'waiting', 'offline', 'newer']) {
    await account(st === 'guest' ? null : 'maksymiliana.shchur@example.com', st);
    await sleep(100);
    out.push(...(await audit(page, `${lang} account ${st}`)));
  }
  // deleting the account and the ad settings of the app (11.2)
  await page.evaluate(() => {
    const ui = (window as any).__shine.ui;
    ui.a.adPrivacy = () => true;
    ui.renderScreen(true);
    document.querySelector('[data-action="ad-privacy"]')!.scrollIntoView({ block: 'center' });
  });
  await sleep(100);
  out.push(...(await audit(page, `${lang} ad settings`)));
  await page.evaluate(() => void (window as any).__shine.ui.askDeleteAccount());
  await page.waitForSelector('#confirm-ok', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} delete account`)));
  await page.keyboard.press('Escape');
  for (const [name, code] of [['email', false], ['code', true]] as const) {
    await page.evaluate((code) => {
      const ui = (window as any).__shine.ui;
      ui.codeEmail = 'maksymiliana.shchur@example.com';
      ui.codeSentAt = Date.now();
      void (code ? ui.askCode() : ui.askEmail());
    }, code);
    await page.waitForSelector('#auth-input', { visible: true });
    await page.$eval('#auth-input', (e) => ((e as HTMLInputElement).value = '1'));
    await page.click('#auth-ok');
    await sleep(300);
    out.push(...(await audit(page, `${lang} account ${name}`)));
    await page.keyboard.press('Escape');
  }
  await page.evaluate(() => void (window as any).__shine.ui.askGame({ avatar: 'owl', name: 'Максимиліана Щу', restored: 1234, cards: 58, coins: 148_300_000 }, { avatar: 'fox', name: '', restored: 1, cards: 1, coins: 9999 }));
  await page.waitForSelector('.game-pick', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} account choose`)));
  await page.click('.game-pick');
  // statistics (9.1): the question and the switch in both states
  for (const on of [true, false]) {
    await page.evaluate((on) => {
      const ui = (window as any).__shine.ui;
      ui.a.analyticsOn = () => on;
      ui.renderScreen(true);
      document.querySelector('.stat-switch')!.scrollIntoView({ block: 'center' });
    }, on);
    await sleep(100);
    out.push(...(await audit(page, `${lang} statistics ${on ? 'on' : 'off'}`)));
  }
  await page.evaluate(() => void (window as any).__shine.ui.askConsent());
  await page.waitForSelector('#consent-no', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} consent`)));
  await page.click('#consent-no');
  // reset confirmation (from the profile)
  await page.click('[data-action="reset"]');
  await sleep(400);
  out.push(...(await audit(page, `${lang} confirm`)));
  await page.click('#confirm-cancel');
  await sleep(200);
  await openTab(page, 'workshop');
  // settings (Р.4: the gear in the header)
  await page.click('#btn-settings');
  await sleep(400);
  out.push(...(await audit(page, `${lang} settings`)));
  await page.click('#settings-ok');
  await sleep(200);
  // daily reward (7.1): the gift with long sums, the week after a missed day, day 7, its skin, the boost in the helpers sheet
  await page.evaluate(() => {
    const g = (window as any).__shine;
    (window as any).__keep = { coins: g.state.economy.coins, shine: g.state.economy.shine, restored: g.state.restored, daily: g.state.daily, helpers: { ...g.state.helpers } };
    Object.assign(g.state.economy, { coins: 148_300_000, shine: 12_400 });
    g.state.restored = Math.max(g.state.restored, 300);
    Object.assign(g.state.helpers, { bench: 12, bath: 12, polisher: 12, blaster: 12 });
    g.state.daily = { step: 3, last: '2026-01-01', claims: 3 };
    g.ui.refresh();
    g.ui.setDaily(true);
  });
  await sleep(300);
  out.push(...(await audit(page, `${lang} hud (gift)`)));
  for (const [step, back] of [[2, true], [6, false]] as const) {
    await page.evaluate((step, back) => void (window as any).__shine.ui.showDaily({ ready: true, step, back }), step, back);
    await page.waitForSelector('.modal-card.daily', { visible: true });
    await sleep(300);
    out.push(...(await audit(page, `${lang} daily ${step + 1}`)));
    await page.keyboard.press('Escape');
    await sleep(300);
  }
  await page.evaluate(() => void (window as any).__shine.ui.showDailySkin('moonlight'));
  await page.waitForSelector('#skin-wear', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} daily skin`)));
  await page.keyboard.press('Escape');
  await sleep(300);
  // the boost for a video (10.1): offered, used up for today
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.state.boost = 2700;
    g.debugAds({ ms: 50 });
  });
  await openSheet(page, 'helpers');
  out.push(...(await audit(page, `${lang} helpers (boost)`)));
  await closeSheet(page);
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.keepAds = { ...g.state.ads };
    const d = new Date();
    Object.assign(g.state.ads, { day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, boosts: 4 });
    g.ui.setAdWait(true);
  });
  await sleep(200);
  out.push(...(await audit(page, `${lang} video loading`)));
  await page.evaluate(() => (window as any).__shine.ui.setAdWait(false));
  await openSheet(page, 'helpers');
  out.push(...(await audit(page, `${lang} helpers (no boosts left)`)));
  await closeSheet(page);
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.state.ads = g.keepAds;
    g.debugAds('off');
  });
  await page.evaluate(() => {
    const g = (window as any).__shine, k = (window as any).__keep;
    Object.assign(g.state.economy, { coins: k.coins, shine: k.shine });
    Object.assign(g.state, { restored: k.restored, daily: k.daily, helpers: k.helpers, boost: 0 });
    g.ui.refresh();
  });
  // item of the day and weekly set (7.2): the bubble with each content, the window (waiting / next / done), the set's window, the drawer
  await page.evaluate(() => {
    const g = (window as any).__shine;
    (window as any).__keep = { restored: g.state.restored, dayItem: g.state.dayItem, weekly: g.state.weekly, exclusive: g.state.decor.exclusive };
    g.state.restored = Math.max(g.state.restored, 300);
    g.debugToday('mantelclock', 'epic', 'brass', 0);
  });
  await sleep(700);
  out.push(...(await audit(page, `${lang} hud (item of the day)`)));
  for (const theme of await page.evaluate(() => (window as any).__shine.debugThemes() as string[])) {
    await page.evaluate((theme) => {
      const g = (window as any).__shine;
      g.debugToday('mantelclock', 'epic', theme, 3);
      void g.ui.showToday(theme === 'tea');
    }, theme);
    await page.waitForSelector('.modal-card.today', { visible: true });
    await sleep(900);
    out.push(...(await audit(page, `${lang} today ${theme}`)));
    await page.keyboard.press('Escape');
    await sleep(300);
    await page.evaluate((theme) => {
      const g = (window as any).__shine;
      void g.ui.showWeeklyDone({ theme, decor: g.debugThemeDecor(theme), isNew: theme !== 'tea', shine: 40 });
    }, theme);
    await page.waitForSelector('#weekly-ok', { visible: true });
    await sleep(300);
    out.push(...(await audit(page, `${lang} weekly done ${theme}`)));
    await page.click('#weekly-ok');
    await sleep(300);
  }
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.state.dayItem.done = true;
    g.state.weekly.done = true;
    void g.ui.showToday(false);
  });
  await page.waitForSelector('.modal-card.today', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} today done`)));
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const g = (window as any).__shine, k = (window as any).__keep;
    Object.assign(g.state, { restored: k.restored, dayItem: k.dayItem, weekly: k.weekly });
    g.state.decor.exclusive = k.exclusive;
  });
  await sleep(700);
  // the cat (7.3): every tip on its screen, with the gifts it talks about
  {
    const tip = async (id: string) => {
      const [tour, n] = id.split(':');
      await page.evaluate((tour, n) => void (window as any).__shine.ui.catStep(tour, n, () => {}), tour, Number(n));
      await page.waitForSelector('#cat-tip:not(.hidden)', { visible: true });
      await sleep(350);
      out.push(...(await audit(page, `${lang} cat ${id}`)));
      await page.click('#cat-tip');
      await sleep(150);
    };
    await page.evaluate(() => {
      const g = (window as any).__shine, s = g.state;
      (window as any).__keep = { restored: s.restored, toolsOwned: s.toolsOwned, tool: s.tool, coins: s.economy.coins, orders: s.orders, freeRestore: s.freeRestore, album: s.album };
      Object.assign(s, { freeTool: true, freeOrder: true, freeRestore: false, toolsOwned: ['sponge'], tool: 'sponge', restored: 40 });
      s.economy.coins = 60;
      s.orders = { ...s.orders, slots: [], wait: [0, 0, 0] }; // the board of the orders step above still waited for customers
      g.ui.refresh();
    });
    await openSheet(page, 'shop');
    await tip('tools:1');
    await tip('tools:2');
    await page.evaluate(() => {
      const g = (window as any).__shine;
      Object.assign(g.state, { toolsOwned: ['sponge', 'brush'], tool: 'brush', freeTool: false });
      g.ui.refresh();
    });
    await sleep(300);
    await tip('tools:3');
    await closeSheet(page);
    await openTab(page, 'store');
    await page.waitForSelector('#store-orders', { visible: true });
    await sleep(600);
    await page.click('#store-orders');
    await page.waitForSelector('#modal .order-give.pulse', { visible: true });
    await sleep(400);
    for (const n of [1, 2, 3]) await tip(`orders:${n}`);
    await page.keyboard.press('Escape');
    await sleep(300);
    await openTab(page, 'collection');
    for (const n of [1, 2, 3]) await tip(`collection:${n}`);
    await openTab(page, 'profile');
    for (const n of [1, 2]) await tip(`profile:${n}`);
    await openTab(page, 'workshop');
    await page.evaluate(() => (window as any).__shine.debugToday('mantelclock', 'epic', 'brass', 0));
    await sleep(700);
    await tip('today:1');
    await page.evaluate(() => {
      const g = (window as any).__shine, k = (window as any).__keep;
      const { coins, ...rest } = k;
      Object.assign(g.state, rest, { freeOrder: false, dayItem: null, weekly: null });
      g.state.economy.coins = coins;
      g.ui.refresh();
    });
    await sleep(300);
  }
  // purchases (10.2): prices of the longest kind, the sheet from top to bottom, no answer, the two windows
  await page.evaluate(() => (window as any).__shine.debugStore({ price: '1 299,99 ₴' }));
  await sleep(200);
  out.push(...(await audit(page, `${lang} header with purchases`)));
  await openSheet(page, 'market');
  out.push(...(await audit(page, `${lang} purchases`)));
  await page.evaluate(() => ((document.querySelector('#sheet-body') as HTMLElement).scrollTop = 1e5));
  await sleep(200);
  out.push(...(await audit(page, `${lang} purchases (end)`)));
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.data.profile.purchases.noAds = true;
    g.ui.marketChanged();
    (document.querySelector('#sheet-body') as HTMLElement).scrollTop = 1e5;
  });
  await sleep(200);
  out.push(...(await audit(page, `${lang} purchases (no ads bought)`)));
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.data.profile.purchases.noAds = false;
    return g.debugStore({ empty: true });
  });
  await sleep(300);
  out.push(...(await audit(page, `${lang} purchases (no answer)`)));
  await closeSheet(page);
  for (const [name, open] of [['starter pack', `offerStarter('1 299,99 ₴')`], ['thanks', `showPurchased({ coins: 3000, shine: 300, skin: 'royal' })`], ['thanks (no ads)', 'showPurchased({ noAds: true })']]) {
    await page.evaluate(`void window.__shine.ui.${open}`);
    await page.waitForSelector('#modal .modal-card', { visible: true });
    await sleep(400);
    out.push(...(await audit(page, `${lang} ${name}`)));
    await page.keyboard.press('Escape');
    await sleep(300);
  }
  for (const key of ['cancelled', 'pending', 'error', 'restored', 'restore_failed', 'restore_none']) {
    // the page's own texts (the pseudo-language is made on the fly)
    await page.evaluate(`import('/src/i18n/index.ts').then(({ t }) => window.__shine.ui.toast(t('market.${key}')))`);
    await sleep(250);
    out.push(...(await audit(page, `${lang} toast market.${key}`)));
    await page.evaluate(() => (document.querySelector('#toasts')!.innerHTML = ''));
  }
  await page.evaluate(() => (window as any).__shine.debugStore('off'));
  // offline window
  // (5.3: items found and the capped time; 10.1: «×2 за ролик», then the note of a video that did not load)
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.debugAds({ ms: 50, result: 'failed' });
    g.state.pendingOffline = { coins: 123456, seconds: 28800, items: 12345, cap: 28800, displayCoins: 23456, shine: 120 };
    void g.offerOffline();
  });
  await page.waitForSelector('#collect-btn', { visible: true });
  out.push(...(await audit(page, `${lang} offline`)));
  await page.click('#double-btn');
  await page.waitForSelector('#modal .ad-note', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} offline (no video)`)));
  await page.click('#collect-btn');
  await sleep(800);
  // before / after window (golden look has the longest title)
  await page.evaluate(() => (window as any).__shine.debugCleanAll());
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 30_000 * T });
  await sleep(300);
  out.push(...(await audit(page, `${lang} before/after`)));
  await page.evaluate(() => (window as any).__shine.debugAds({ ms: 50, result: 'dismissed' }));
  await page.click('#double-btn');
  await page.waitForSelector('#modal .ad-note', { visible: true });
  await sleep(300);
  out.push(...(await audit(page, `${lang} before/after (video closed)`)));
  await page.evaluate(() => (window as any).__shine.debugAds('off'));
  await page.click('#sell-btn');
  await sleep(800);
  // polishing from item #50 (the card was checked above): the choice, then the rag with a long price
  await page.evaluate(() => {
    const g = (window as any).__shine;
    g.debugAds({ ms: 50 });
    void g.debugJump(50);
  });
  await page.waitForFunction(() => (window as any).__shine.state.current?.n === 50 && (window as any).__shine.debugInfo().phase === 'clean', { timeout: 30_000 * T });
  await page.evaluate(() => (window as any).__shine.debugCleanAll());
  await page.waitForSelector('#modal #polish-btn', { visible: true, timeout: 30_000 * T });
  await sleep(300);
  out.push(...(await audit(page, `${lang} polish choice`)));
  await page.evaluate(() => (window as any).__shine.debugAds('off'));
  // the curtain of the before/after window, with its «До» / «После» buttons
  await page.click('#ba-open');
  await sleep(200);
  out.push(...(await audit(page, `${lang} before/after curtain`)));
  await page.click('#polish-btn');
  await sleep(300);
  await page.evaluate(() => (window as any).__shine.ui.setPolish(0.87, 123456));
  out.push(...(await audit(page, `${lang} polishing`)));
  await page.click('#polish-done');
  await page.waitForSelector('#sell-btn', { visible: true, timeout: 30_000 * T });
  await sleep(300);
  await page.click('#sell-btn');
  await sleep(800);
  await page.close();
  return out;
}

/** "The game needs WebGL" screen in a browser without WebGL. */
async function checkNoWebgl(url: string, lang: string): Promise<string[]> {
  const b = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: [...chromeArgs(GPU_PLATFORM).filter((a: string) => !a.startsWith('--use-angle')), '--disable-webgl', '--disable-3d-apis'] });
  try {
    const page = await b.newPage();
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await page.goto(`${url}${url.includes('?') ? '&' : '?'}lang=${lang}`, { waitUntil: 'load' });
    await page.waitForSelector('#fatal-screen', { timeout: 15_000 * T });
    return await audit(page, `${lang} no-webgl`);
  } finally {
    await b.close();
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

if (!args.includes('--static')) {
  const langs = (flag('langs') ?? 'qps,en,uk').split(',');
  let url = flag('url');
  const server = url ? null : await createServer({ logLevel: 'warn', server: { port: await freePort(), strictPort: true, host: '127.0.0.1' } });
  if (server) {
    await server.listen();
    url = `http://127.0.0.1:${server.config.server.port}/`;
  }
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: chromeArgs(GPU_PLATFORM), protocolTimeout: 600_000 });
  try {
    for (const lang of langs) {
      const t0 = Date.now();
      const bad = [...(await checkLocale(browser, url!, lang)), ...(await checkNoWebgl(url!, lang))];
      console.log(`${lang}: ${bad.length ? `${bad.length} problem(s)` : 'OK'} (${Math.round((Date.now() - t0) / 1000)} s)`);
      errors.push(...bad);
    }
    // the full layout pass in Russian is npm run e2e; goal names are checked here in every language
    if (!langs.includes('ru')) {
      const page = await browser.newPage();
      await page.emulate({ viewport: { width: 375, height: 667, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
      await page.evaluateOnNewDocument(() => localStorage.clear());
      await page.goto(`${url}${url!.includes('?') ? '&' : '?'}lang=ru${T > 1 ? '&quality=low' : ''}`, { waitUntil: 'load', timeout: 60_000 * T });
      await page.waitForFunction(() => (window as any).__shine?.debugInfo().phase === 'clean', { timeout: 60_000 * T });
      const bad = [...(await checkGoalNames(page, 'ru')), ...(await checkAlbumNames(page, 'ru'))];
      console.log(`ru goal and album names: ${bad.length ? `${bad.length} problem(s)` : 'OK'}`);
      errors.push(...bad);
      await page.close();
    }
  } catch (e) {
    errors.push(`run failed: ${(e as Error).message}`);
  } finally {
    await browser.close();
    await server?.close();
  }
}

if (errors.length) {
  console.log(`\nFAILURES:\n${errors.join('\n')}`);
  if (process.env.GITHUB_ACTIONS) for (const f of errors.slice(0, 10)) console.log(`::error title=i18n-check::${f}`);
  console.log('i18n-check: FAILED');
  process.exit(1);
}
console.log('i18n-check: OK');
