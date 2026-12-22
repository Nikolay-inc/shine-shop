// npm run e2e: serves the built dist/ with `vite preview` on a free port, runs `shots.mjs --check`, stops the server.
// `npm run e2e -- --part=play|screens|wide` runs one part (see shots.mjs). Needs a build first (npm run build). Works with any base: it is read from dist/index.html.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { preview } from 'vite';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const indexHtml = path.join(root, 'dist', 'index.html');
if (!existsSync(indexHtml)) {
  console.error('dist/ not found — run `npm run build` first');
  process.exit(1);
}
// base the build was made with: "/shine-shop/assets/…" → "/shine-shop/", "./assets/…" → "/"
const m = readFileSync(indexHtml, 'utf8').match(/src="([^"]*?)assets\//);
const base = m && m[1].startsWith('/') ? m[1] : '/';

const port = await new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});

const server = await preview({ root, base, logLevel: 'warn', preview: { port, strictPort: true, host: '127.0.0.1', open: false } });
const url = `http://127.0.0.1:${port}${base}`;
console.log(`e2e: serving dist at ${url}`);

const code = await new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'shots.mjs'), '--check', ...process.argv.slice(2), url], { stdio: 'inherit', env: process.env });
  child.on('exit', (c) => resolve(c ?? 1));
});

await new Promise((resolve) => server.httpServer.close(() => resolve()));
console.log(code === 0 ? 'e2e: OK' : `e2e: FAILED (exit ${code})`);
process.exit(code);
