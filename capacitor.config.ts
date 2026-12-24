import type { CapacitorConfig } from '@capacitor/cli';
import { existsSync, readFileSync } from 'node:fs';

/**
 * A variable of the app's build, read like Vite does in the mode `app`: the environment, then .env.app.local, .env.app,
 * .env.local, .env. `cap sync` writes what the native code needs into capacitor.config.json of the app.
 */
function appEnv(key: string): string {
  if (process.env[key]) return String(process.env[key]).trim();
  for (const f of ['.env.app.local', '.env.app', '.env.local', '.env']) {
    if (!existsSync(f)) continue;
    const m = new RegExp(`^${key}=(.*)$`, 'm').exec(readFileSync(f, 'utf8'));
    if (m && m[1].trim()) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const json = (f: string) => (existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>) : {});
const pkg = json('package.json');
const dsn = appEnv('VITE_SENTRY_DSN');
/** --bg of the game (docs/design/README.md): what is seen before the first frame and under the system bars. */
const BG = '#06140f';

// The appId belongs to the app in both stores for good (docs/PLAN.md, «Решения перед стартом»).
const config: CapacitorConfig = {
  appId: 'com.severgames.shineshop',
  appName: 'Shine Shop',
  webDir: 'dist-app',
  backgroundColor: BG,
  ios: { contentInset: 'never', backgroundColor: BG, scrollEnabled: false }, // the game keeps clear of the notch itself (env(safe-area-inset-*))
  android: {
    backgroundColor: BG,
    // status-bar calls setters Android 15 has deprecated; MainActivity sets the bars itself
    includePlugins: Object.keys((pkg.dependencies ?? {}) as object).filter((p) => p !== '@capacitor/status-bar'),
    adjustMarginsForEdgeToEdge: 'disable',
  },
  plugins: {
    // not a plugin: read by AppDelegate and MainActivity, which start Sentry before the web view (crashes of the start)
    ShineShopNative: {
      sentryDsn: /^https:\/\/[^@/]+@[^/]+\/\d+$/.test(dsn) ? dsn : '',
      release: `shine-shop@${String(pkg.version)}`,
      dist: String(json('app-build.json').build ?? ''),
      environment: appEnv('VITE_SENTRY_ENV'),
    },
    SplashScreen: { launchShowDuration: 1200, launchAutoHide: false, backgroundColor: BG, showSpinner: false }, // hidden by the game (src/app/shell.ts)
    LocalNotifications: { smallIcon: 'ic_stat_shine', iconColor: '#ffd66b' },
    StatusBar: { style: 'DARK', backgroundColor: BG, overlaysWebView: true }, // iOS only
  },
};

export default config;
