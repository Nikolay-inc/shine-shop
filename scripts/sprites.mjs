// npm run sprites — renders the interface sprites (coin, shine crystal, tools in every skin, chest) from src/game/spriteArt.ts
// into src/ui/sprites/*.webp (`npm run sprites -- gift,moonlight` — only names with these parts): Vite dev server on a free port → scripts/sprites.html in Chrome → webp files.
import { writeFileSync } from 'node:fs';
import net from 'node:net';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { chromeArgs, findChrome } from './shots.mjs';

/** name → render size (px): about 2× the largest size on screen. */
const SKIN_IDS = ['classic', 'mint', 'gold', 'clockwork', 'porcelain', 'oak', 'marine', 'velvet', 'moonlight', 'amber', 'emerald', 'royal'];
const SPRITES = { coin: 128, gem: 128, chest: 320, gift: 160, boost: 160 };
const only = process.argv[2]?.split(',');
for (const tool of ['sponge', 'brush', 'washer', 'laser', 'putty', 'rag']) for (const skin of SKIN_IDS) SPRITES[`tool-${tool}-${skin}`] = 160;

const port = await new Promise((res) => {
  const s = net.createServer();
  s.listen(0, () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});
const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: chromeArgs() });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`http://localhost:${port}/scripts/sprites.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.ready === true, { timeout: 60000 });
  for (const [name, size] of Object.entries(SPRITES)) {
    if (only && !only.some((o) => name.includes(o))) continue;
    const url = await page.evaluate((n, s) => window.shot(n, s), name, size);
    const buf = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(new URL(`../src/ui/sprites/${name}.webp`, import.meta.url), buf);
    console.log(`${name}.webp ${(buf.length / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}
