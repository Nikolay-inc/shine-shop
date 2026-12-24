// npm run store-shots — pictures for the App Store and Google Play in every language, and the cover of Google Play.
// The game itself opens with a prepared save (storeSaves.ts), cleans with real strokes and is photographed; around it
// a caption in the game's font on the icon's background (iconPage.ts). Nothing on the screens is drawn over.
//   --lang ru,en,uk   --device phone,iphone   --only clean,shop   --raw (also without the caption)
// Result: artifacts/store/<device>/<lang>/NN-<shot>.png (not in git). One device per process: `--device` with several
// runs them two at a time.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Browser, Page } from 'puppeteer-core';
import sharp from 'sharp';
import { artist, withChrome } from './artPage';
import { saveFor, type Shot } from './storeSaves';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]?.split(',') : undefined;
};
const LANGS = ['ru', 'en', 'uk'] as const;
type Lang = (typeof LANGS)[number];

/** Size of the picture for the store; the game's screen in CSS pixels; where the notch and the home bar are. */
const DEVICES = {
  /** Google Play: 9:16. */
  phone: { w: 1080, h: 1920, view: [412, 780], safe: '' },
  /** App Store: 6.9" (the smaller sizes are made from it). No iPad: the app is for iPhone only. */
  iphone: { w: 1320, h: 2868, view: [430, 932], safe: '47,24' },
} as const;
type Device = keyof typeof DEVICES;

const SHOTS: Shot[] = ['clean', 'finish', 'shop', 'album', 'helpers'];
const CAPTIONS: Record<Lang, Record<Shot, string>> = {
  ru: { clean: 'Сотри вековую пыль', finish: 'Верни вещам блеск', shop: 'Обустрой свою лавку', album: 'Собери 60 находок', helpers: 'Помощники работают без тебя' },
  en: { clean: 'Wipe away the years', finish: 'Bring back the shine', shop: 'Restore your own shop', album: 'Collect 60 old treasures', helpers: 'Helpers work while you rest' },
  uk: { clean: 'Зітри віковий пил', finish: 'Поверни речам блиск', shop: 'Облаштуй свою крамницю', album: 'Збери 60 знахідок', helpers: 'Помічники працюють без тебе' },
};
const TAGLINE: Record<Lang, string> = { ru: 'Реставрируй и отдыхай', en: 'Restore & Relax', uk: 'Реставруй і відпочивай' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const url64 = (buf: Buffer, mime: string) => `data:${mime};base64,${buf.toString('base64')}`;
const font = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:${family};font-weight:${weight};unicode-range:${range};src:url(${url64(readFileSync(`src/fonts/${file}`), 'font/woff2')})}`;
const CYR = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', LAT = 'U+0000-00FF,U+2000-206F';
const FONTS = font('Unbounded', 'unbounded-latin-800-normal.woff2', '800', LAT) + font('Unbounded', 'unbounded-cyrillic-800-normal.woff2', '800', CYR) + font('Rubik', 'rubik-latin-wght-normal.woff2', '300 900', LAT) + font('Rubik', 'rubik-cyrillic-wght-normal.woff2', '300 900', CYR);

/* eslint-disable @typescript-eslint/no-explicit-any */
const ready = (page: Page) => page.waitForFunction(() => (window as any).__shine?.debugInfo().phase === 'clean', { timeout: 120_000 });

async function openGame(page: Page, url: string, lang: Lang, device: Device, shot: Shot) {
  const { safe } = DEVICES[device];
  await page.goto(`${url}/privacy.html`); // the same origin without the game: the save is not overwritten
  await page.evaluate((save) => localStorage.setItem('shine-shop/save', save), JSON.stringify(saveFor(shot, Date.now())));
  await page.goto(`${url}/?lang=${lang}&daily=off&tips=off&ads=off&store=off${safe && `&safe=${safe}`}`, { waitUntil: 'load' });
  await ready(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Album pictures are the player's own snapshots: every item of the save is restored once and photographed by the game. */
async function fillAlbum(page: Page) {
  await page.evaluate(`(async () => {
    const g = window.__shine, own = g.state.current;
    const { ITEMS } = await import('/src/core/index.ts');
    const { thumbFrom } = await import('/src/game/thumbs.ts');
    for (const it of ITEMS) {
      const card = g.state.album[it.id];
      if (!card || g.thumbs.get(it.id)) continue;
      g.state.current = { ...own, itemId: it.id };
      await g.loadCurrent();
      g.cleaner.fillAll(1);
      g.cleaner.flush();
      const blob = await thumbFrom(g.stage.snapshot(256));
      if (blob) await g.thumbs.put(it.id, ['common', 'rare', 'epic'].indexOf(card.best), blob);
    }
    g.state.current = own;
    await g.loadCurrent();
  })()`);
}

/** One long stroke to and fro over the left part of the item (the streak grows); the finger is still down at the end. */
async function rub(page: Page) {
  const p: { x: number; y: number; r: number } = await page.evaluate(() => (window as any).__shine.debugInfo());
  const edge = (y: number) => p.x + p.r * (0.06 + 0.09 * Math.sin(((y - p.y) / p.r) * 3.2));
  await page.mouse.move(p.x - p.r * 0.2, p.y);
  await page.mouse.down();
  for (let pass = 0; pass < 4; pass++)
    for (let k = -0.95; k < 0.96; k += 0.13) {
      const y = p.y + p.r * k;
      await page.mouse.move(p.x - p.r * 0.97, y, { steps: 7 });
      await page.mouse.move(edge(y), y + p.r * 0.06, { steps: 7 });
    }
  // the last strokes keep the streak's word and the spray in the picture
  for (let i = 0; i < 40; i++) {
    const y = p.y + p.r * (0.05 + 0.02 * (i % 3));
    await page.mouse.move(edge(y) - p.r * 0.35, y, { steps: 4 });
    await page.mouse.move(edge(y) + p.r * 0.05, y, { steps: 4 });
    if (await page.$eval('#streak', (e) => e.childElementCount > 0 && getComputedStyle(e).opacity !== '0' && !!e.textContent)) break;
  }
}

const STAGE: Record<Shot, (page: Page) => Promise<void>> = {
  clean: rub,
  finish: async (page) => {
    await page.evaluate(() => (window as any).__shine.debugCleanAll());
    await page.waitForSelector('#sell-btn', { visible: true });
    await sleep(900);
  },
  shop: async (page) => {
    await page.evaluate(() => (window as any).__shine.ui.setTab('store'));
    await page.waitForSelector('#store-bar', { visible: true });
    await page.evaluate(() => (window as any).__shine.ui.a.shopHall(1));
    await page.waitForFunction(() => (window as any).__shine.debugInfo().shopDisplayed > 0, { timeout: 30_000 });
    await sleep(2500);
  },
  album: async (page) => {
    await page.evaluate(() => (window as any).__shine.ui.setTab('collection'));
    await page.waitForSelector('.album .acard', { visible: true });
    await page.click('.col-tab[data-id="tea"]');
    await sleep(700);
  },
  helpers: async (page) => {
    await page.evaluate(() => (window as any).__shine.ui.openSheet('helpers'));
    await sleep(1200);
  },
};

async function frame(browser: Browser, shot: Buffer, art: Buffer, caption: string, device: Device, file: string) {
  const { w, h, view } = DEVICES[device];
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h });
  const top = Math.round(h * (device === 'iphone' ? 0.17 : 0.155)), bottom = Math.round(h * 0.03);
  const ph = h - top - bottom, pw = Math.round((ph * view[0]) / view[1]), r = Math.round(pw * 0.075), b = Math.round(w * 0.009);
  await page.setContent(`<style>${FONTS}*{box-sizing:border-box}body{margin:0;width:${w}px;height:${h}px;background:url(${url64(art, 'image/png')});overflow:hidden}
    h1{position:absolute;inset:0 ${w * 0.05}px auto;height:${top}px;margin:0;display:grid;place-items:center;text-align:center;text-wrap:balance;font:800 ${w * 0.072}px/1.18 Unbounded;color:#ffe08a;text-shadow:0 ${w * 0.004}px 0 #6b4a0c,0 ${w * 0.012}px ${w * 0.03}px rgba(0,0,0,.55)}
    img{position:absolute;left:${(w - pw) / 2}px;top:${top}px;width:${pw}px;height:${ph}px;border-radius:${r}px;outline:${b}px solid #d8a640;box-shadow:0 0 0 ${b * 1.6}px #5c430f,0 ${w * 0.02}px ${w * 0.06}px rgba(0,0,0,.6)}</style>
    <h1><span>${caption}</span></h1><img src="${url64(shot, 'image/png')}">`, { waitUntil: 'load' });
  // the longest word must fit: the caption shrinks until nothing sticks out
  const fits = await page.evaluate(async () => {
    await document.fonts.ready;
    const box = document.querySelector('h1')!, text = box.querySelector('span')!;
    let size = parseFloat(getComputedStyle(box).fontSize);
    for (let i = 0; i < 40; i++) {
      const r = text.getBoundingClientRect();
      if (text.scrollWidth <= box.clientWidth && r.width <= box.clientWidth && r.height <= box.clientHeight * 0.9) return document.fonts.check('800 20px Unbounded', text.textContent!);
      box.style.fontSize = `${(size *= 0.96)}px`;
    }
    return false;
  });
  if (!fits) throw new Error(`the caption does not fit: ${caption}`);
  await save(Buffer.from(await page.screenshot({ type: 'png' })), file, w, h);
  await page.close();
}

/** The stores refuse transparency and any other size. */
async function save(png: Buffer, file: string, w: number, h: number) {
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  const out = await sharp(png).flatten({ background: '#06140f' }).removeAlpha().png().toBuffer();
  const m = await sharp(out).metadata();
  if (m.width !== w || m.height !== h || m.hasAlpha) throw new Error(`${file}: ${m.width}×${m.height}, alpha ${m.hasAlpha}`);
  writeFileSync(file, out);
  console.log(`${file} ${(out.length / 1024 / 1024).toFixed(1)} MB`);
}

/** Google Play's cover, 1024×500: the watch of the icon, the name, one line. */
async function cover(browser: Browser, hero: Buffer, art: Buffer, lang: Lang) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 500 });
  await page.setContent(`<style>${FONTS}body{margin:0;height:500px;background:url(${url64(art, 'image/png')}) center/cover;overflow:hidden;font-family:Rubik}
    img{position:absolute;left:30px;top:8px;width:484px;filter:drop-shadow(0 14px 22px rgba(0,0,0,.5))}div{position:absolute;left:505px;right:30px;top:0;bottom:0;display:grid;align-content:center;gap:16px}
    b{font:800 74px/1.04 Unbounded;color:#ffe08a;text-shadow:0 4px 0 #6b4a0c,0 12px 28px rgba(0,0,0,.55)}span{font-size:33px;font-weight:600;color:#fff6df;text-shadow:0 3px 12px rgba(0,0,0,.6)}</style>
    <img src="${url64(hero, 'image/png')}"><div><b>Shine<br>Shop</b><span>${TAGLINE[lang]}</span></div>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await save(Buffer.from(await page.screenshot({ type: 'png' })), `artifacts/store/cover-${lang}.png`, 1024, 500);
  await page.close();
}

async function run(device: Device, langs: readonly Lang[], shots: Shot[]) {
  const { w, h, view } = DEVICES[device];
  await withChrome(async (browser, url) => {
    const art = await artist(browser, url);
    const back = await art('backdrop', w, h);
    if (device === 'phone' && !arg('only')) {
      const [hero, wide] = [await art('hero', 968), await art('backdrop', 1024, 500)];
      for (const l of langs) await cover(browser, hero, wide, l);
    }
    const page = await browser.newPage();
    page.setDefaultTimeout(120_000); // a busy computer
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push((e as Error).message));
    await page.setViewport({ width: view[0], height: view[1], deviceScaleFactor: Math.min(3, Math.ceil((h * 0.82 * 2) / view[1]) / 2) });
    if (shots.some((s) => s === 'shop' || s === 'album')) {
      await openGame(page, url, langs[0], device, 'album');
      await fillAlbum(page);
    }
    for (const lang of langs)
      for (const shot of shots) {
        await openGame(page, url, lang, device, shot);
        await STAGE[shot](page);
        const png = Buffer.from(await page.screenshot({ type: 'png' }));
        if (shot === 'clean') await page.mouse.up();
        const name = `artifacts/store/${device}/${lang}/${SHOTS.indexOf(shot) + 1}-${shot}`;
        if (process.argv.includes('--raw')) await save(png, `${name}-raw.png`, ...(await sharp(png).metadata().then((m) => [m.width!, m.height!] as const)));
        await frame(browser, png, back, CAPTIONS[lang][shot], device, `${name}.png`);
      }
    if (errors.length) throw new Error(`errors in the game: ${errors.join('; ')}`);
  });
}

const devices = (arg('device') ?? Object.keys(DEVICES)) as Device[];
const langs = (arg('lang') ?? LANGS) as Lang[];
const shots = (arg('only') ?? SHOTS) as Shot[];
if (devices.some((d) => !DEVICES[d]) || langs.some((l) => !CAPTIONS[l]) || shots.some((s) => !STAGE[s])) throw new Error('unknown --device, --lang or --only');
void (async () => {
  if (devices.length === 1) return run(devices[0], langs, shots);
  const rest = process.argv.slice(2).filter((a, i, all) => a !== '--device' && all[i - 1] !== '--device');
  const queue = [...devices];
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const code = await new Promise<number | null>((done) => spawn(process.execPath, [...process.execArgv, process.argv[1], '--device', d!, ...rest], { stdio: 'inherit' }).on('exit', done));
      if (code !== 0) process.exitCode = 1;
    }
  };
  await Promise.all([worker(), worker()]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
