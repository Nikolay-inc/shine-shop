// What must be right before a build goes to TestFlight or Google Play (11.3): pure functions, tests/release.test.ts.
// `ios:check` and `android:check` print the results. Two levels: the closed beta (test ads, the environment «testflight» or «closed-test»)
// and the store (`-- --store`: real ads, the environment «production», no debug menu).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

export const APP_ID = 'com.severgames.shineshop';
const GOOGLE_TEST = 'ca-app-pub-3940256099942544';

export type Env = Record<string, string | undefined>;
export type Platform = 'ios' | 'android';

/** The variables of the app's build, as Vite reads them in the mode `app`: the environment wins, then the files in this order. */
export function appEnv(root = '.'): Env {
  const out: Env = {};
  for (const f of ['.env', '.env.local', '.env.app', '.env.app.local']) {
    if (!existsSync(`${root}/${f}`)) continue;
    for (const m of readFileSync(`${root}/${f}`, 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  for (const k of Object.keys(process.env)) if (/^(VITE_|ADMOB_|SENTRY_)/.test(k)) out[k] = process.env[k]!.trim();
  return out;
}

const real = (id: string, sep: '/' | '~') => new RegExp(`^ca-app-pub-\\d+${sep}\\d+$`).test(id) && !id.startsWith(GOOGLE_TEST);

/** Ads: the app's own id always, real units only in the store build — testers who tap real ads get the account closed. */
export function adProblems(env: Env, platform: Platform, store: boolean, appId: string): string[] {
  const out: string[] = [];
  const where = platform === 'ios' ? 'GADApplicationIdentifier in ios/App/App/Info.plist' : 'ADMOB_ANDROID_APP_ID';
  if (!real(appId, '~')) out.push(`${where}: the app's own AdMob id is needed (now ${appId.startsWith(GOOGLE_TEST) ? "Google's test one" : 'none'})`);
  const live = env.VITE_ADMOB_TEST === '0';
  if (store && !live) out.push('VITE_ADMOB_TEST=0 is not set: the store build would show test ads');
  if (!store && live) out.push('VITE_ADMOB_TEST=0 in a beta build: testers would see real ads, AdMob closes accounts for that');
  if (live)
    for (const kind of ['REWARDED', 'INTERSTITIAL']) {
      const k = `VITE_ADMOB_${platform.toUpperCase()}_${kind}`;
      if (!real(env[k] ?? '', '/')) out.push(`${k}: a real ad unit is needed`);
    }
  return out;
}

/** RevenueCat: the public key of the right store; the key of its test store never goes out. */
export function purchaseProblems(env: Env, platform: Platform): string[] {
  const k = `VITE_REVENUECAT_${platform.toUpperCase()}_KEY`, prefix = platform === 'ios' ? 'appl_' : 'goog_';
  const key = env[k] ?? '';
  if (new RegExp(`^${prefix}[A-Za-z0-9]+$`).test(key)) return [];
  return [`${k}: the public key ${prefix}… is needed (now ${key ? `«${key.slice(0, 5)}…»` : 'none: the game has no purchases'})`];
}

/** Sentry: reports arrive, and those of testers do not mix with those of players. */
export function sentryProblems(env: Env, store: boolean): string[] {
  const out: string[] = [];
  if (!/^https:\/\/[^@/]+@[^/]+\/\d+$/.test(env.VITE_SENTRY_DSN ?? '')) out.push('VITE_SENTRY_DSN: nobody would learn about crashes');
  const e = env.VITE_SENTRY_ENV ?? '';
  if (store && e !== 'production') out.push(`VITE_SENTRY_ENV must be «production» in the store build (now «${e}»)`);
  if (!store && (!e || e === 'production')) out.push(`VITE_SENTRY_ENV must be «testflight» or «closed-test» in a beta build (now «${e}»)`);
  return out;
}

/** The debug menu gives coins for nothing. */
export const debugMenuProblems = (env: Env, store: boolean): string[] => (store && env.VITE_DEBUG_MENU === '1' ? ['VITE_DEBUG_MENU=1: the store build would have the debug menu'] : []);

/** The web part inside the app: made by the app build, with the keys that are set now (null — not built). */
export function bundleProblems(html: string | null, js: string, env: Env, platform: Platform): string[] {
  if (html === null) return ['the web part is not built: npm run cap:sync'];
  const out: string[] = [];
  if (!/(src|href)="\.\/assets\//.test(html)) out.push('index.html is not from the app build (paths must start with ./assets/)');
  const P = platform.toUpperCase();
  const keys = ['VITE_SENTRY_DSN', `VITE_REVENUECAT_${P}_KEY`, ...(env.VITE_ADMOB_TEST === '0' ? [`VITE_ADMOB_${P}_REWARDED`, `VITE_ADMOB_${P}_INTERSTITIAL`] : [])];
  for (const k of keys) if (env[k] && !js.includes(env[k]!)) out.push(`built without ${k}: npm run cap:sync again`);
  return out;
}

export function readBundle(dir: string): { html: string | null; js: string } {
  if (!existsSync(`${dir}/index.html`)) return { html: null, js: '' };
  const js = readdirSync(`${dir}/assets`).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`${dir}/assets/${f}`, 'utf8'));
  return { html: readFileSync(`${dir}/index.html`, 'utf8'), js: js.join('\n') };
}

/** Firebase: the file is of this app (null — there is none, the game goes out without statistics). */
export function firebaseProblems(file: string | null, name: string): string[] {
  if (file === null) return [`no ${name}: the game goes out without statistics and Remote Config`];
  return file.includes(APP_ID) ? [] : [`${name} is of another app, not ${APP_ID}`];
}

/** Files with keys that got into git. */
export function secretsInGit(files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n')): string[] {
  return files.filter((f) => /(^|\/)(\.env(\..+)?|keystore\.properties|google-services\.json|GoogleService-Info\.plist)$|\.(jks|keystore|p12|p8|mobileprovision)$/.test(f)).map((f) => `${f} is in git`);
}

/** The manifest of the built app, after the plugins have added theirs. */
export function manifestProblems(xml: string): string[] {
  const out: string[] = [];
  const sdk = (k: string) => Number(new RegExp(`android:${k}SdkVersion="(\\d+)"`).exec(xml)?.[1] ?? 0);
  if (sdk('min') < 24) out.push(`minSdkVersion ${sdk('min')}, Play takes 24 and up`);
  if (sdk('target') < 36) out.push(`targetSdkVersion ${sdk('target')}, Play takes new apps from 36`);
  if (!/android:appCategory="game"/.test(xml)) out.push('no appCategory="game"');
  if (!/android:screenOrientation="portrait"/.test(xml)) out.push('the screen is not locked to portrait');
  if (/android\.permission\.(SCHEDULE|USE)_EXACT_ALARM/.test(xml)) out.push('the permission for exact alarms: Play asks why, the game does not need it');
  if (!/com\.android\.vending\.BILLING"/.test(xml)) out.push('no BILLING permission: Play does not let products be made');
  if (/android:debuggable="true"/.test(xml)) out.push('debuggable');
  return out;
}

/**
 * The smallest alignment of the LOAD segments of a native library. Play demands 16 KB for 64-bit ones: phones with
 * 16 KB pages do not load others. null — not an ELF or a 32-bit one.
 */
export function elfLoadAlign(buf: Uint8Array): number | null {
  if (buf.length < 64 || buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46 || buf[4] !== 2) return null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), le = buf[5] === 1;
  const at0 = Number(v.getBigUint64(0x20, le)), size = v.getUint16(0x36, le), n = v.getUint16(0x38, le);
  let min = Infinity;
  for (let i = 0, at = at0; i < n && at + 0x38 <= buf.length; i++, at += size) if (v.getUint32(at, le) === 1) min = Math.min(min, Number(v.getBigUint64(at + 0x30, le)));
  return Number.isFinite(min) ? min : null;
}

/** Prints one line per check; `done` ends the script: 1 when something is not ready. */
export function report(title: string) {
  const bad: string[] = [];
  return {
    check(name: string, problems: string[]) {
      if (problems.length) bad.push(...problems.map((p) => `${name}: ${p}`));
      else console.log(`✓ ${name}`);
    },
    is(name: string, ok: boolean) {
      this.check(name, ok ? [] : ['no']);
    },
    done(): never {
      if (bad.length) console.error(`\n✗ ${title}: not ready\n${bad.map((b) => `  - ${b}`).join('\n')}`);
      else console.log(`\n✓ ${title}: ready`);
      process.exit(bad.length ? 1 : 0);
    },
  };
}
