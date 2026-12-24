// Opens scripts/icon.html in Chrome and gives its pictures as PNG buffers (make-icons.ts, store-shots.ts).
import net from 'node:net';
import puppeteer, { type Browser } from 'puppeteer-core';

export const freePort = () =>
  new Promise<number>((res) => {
    const s = net.createServer();
    s.listen(0, () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => res(port));
    });
  });

export async function withChrome<T>(run: (browser: Browser, url: string) => Promise<T>): Promise<T> {
  // imported here: both are ES modules only, and tsx runs the scripts as CommonJS
  const { createServer } = await import('vite');
  // @ts-expect-error plain JS module shared with e2e
  const { chromeArgs, findChrome } = await import('./shots.mjs');
  const port = await freePort();
  const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
  await server.listen();
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: chromeArgs() });
  try {
    return await run(browser, `http://localhost:${port}`);
  } finally {
    await browser.close();
    await server.close();
  }
}

export async function artist(browser: Browser, url: string) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', (e as Error).message));
  await page.goto(`${url}/scripts/icon.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true, { timeout: 120_000 });
  return async (kind: string, w: number, h = w) => {
    const data = await page.evaluate((k, a, b) => (window as unknown as { art: (k: string, w: number, h: number) => string }).art(k, a, b), kind, w, h);
    return Buffer.from(data.split(',')[1], 'base64');
  };
}
