import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const json = (f: string) => {
  const url = new URL(f, import.meta.url);
  return existsSync(url) ? (JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>) : {};
};

// Two builds: the site (base is overridden in CI: vite build --base=/<repo>/) and the store app (--mode app, 11.1):
// relative paths, its own folder for `cap sync`, the build number of app-build.json.
export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  return {
    base: './',
    build: { target: 'es2020', chunkSizeWarningLimit: 900, outDir: app ? 'dist-app' : 'dist' },
    // the version line of the profile and the support letter (src/version.ts)
    define: {
      __APP_VERSION__: JSON.stringify(json('./package.json').version),
      // Firebase of the app is on only with its config file: on Android the plugin says nothing about a missing one
      __APP_FIREBASE__: JSON.stringify({ ios: existsSync('ios/App/App/GoogleService-Info.plist'), android: existsSync('android/app/google-services.json') }),
      __APP_BUILD__: Number(app ? json('./app-build.json').build : process.env.GITHUB_RUN_NUMBER) || 0,
    },
    test: { include: ['tests/**/*.test.ts'], environment: 'node' },
  } as never;
});
