import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// base is overridden in CI: vite build --base=/<repo>/
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
  // the version line of the profile and the support letter (src/version.ts)
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_BUILD__: Number(process.env.GITHUB_RUN_NUMBER) || 0 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as never);
