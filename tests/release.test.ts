// 11.3: the checks before a build goes to a store — each must notice its own mistake.
import { describe, expect, it } from 'vitest';
import { adProblems, bundleProblems, debugMenuProblems, elfLoadAlign, firebaseProblems, manifestProblems, purchaseProblems, secretsInGit, sentryProblems } from '../scripts/releaseChecks';

const APP = 'ca-app-pub-1111111111111111~2222222222', UNIT = 'ca-app-pub-1111111111111111/3333333333';
const TEST_APP = 'ca-app-pub-3940256099942544~1458002511', TEST_UNIT = 'ca-app-pub-3940256099942544/1712485313';
const LIVE = { VITE_ADMOB_TEST: '0', VITE_ADMOB_IOS_REWARDED: UNIT, VITE_ADMOB_IOS_INTERSTITIAL: UNIT };

describe('release checks (11.3)', () => {
  it('ads: test ones in the beta, real ones in the store, never the other way round', () => {
    expect(adProblems({}, 'ios', false, APP)).toEqual([]);
    expect(adProblems(LIVE, 'ios', true, APP)).toEqual([]);
    expect(adProblems({}, 'ios', true, APP)).toHaveLength(1);
    expect(adProblems(LIVE, 'ios', false, APP)).toHaveLength(1);
    expect(adProblems({ ...LIVE, VITE_ADMOB_IOS_REWARDED: TEST_UNIT }, 'ios', true, APP)).toHaveLength(1);
    expect(adProblems(LIVE, 'android', true, APP)).toHaveLength(2); // the units of iOS are not those of Android
    expect(adProblems({}, 'ios', false, TEST_APP)).toHaveLength(1);
    expect(adProblems({}, 'android', false, '')).toHaveLength(1);
  });

  it('purchases: the key of the right store', () => {
    expect(purchaseProblems({ VITE_REVENUECAT_IOS_KEY: 'appl_AbC123' }, 'ios')).toEqual([]);
    expect(purchaseProblems({ VITE_REVENUECAT_IOS_KEY: 'test_AbC123' }, 'ios')).toHaveLength(1);
    expect(purchaseProblems({ VITE_REVENUECAT_ANDROID_KEY: 'appl_AbC123' }, 'android')).toHaveLength(1);
    expect(purchaseProblems({}, 'android')).toHaveLength(1);
  });

  it('reports of testers and of players go to different environments', () => {
    const VITE_SENTRY_DSN = 'https://key@o1.ingest.sentry.io/42';
    expect(sentryProblems({ VITE_SENTRY_DSN, VITE_SENTRY_ENV: 'production' }, true)).toEqual([]);
    expect(sentryProblems({ VITE_SENTRY_DSN, VITE_SENTRY_ENV: 'closed-test' }, false)).toEqual([]);
    expect(sentryProblems({ VITE_SENTRY_DSN, VITE_SENTRY_ENV: 'closed-test' }, true)).toHaveLength(1);
    expect(sentryProblems({ VITE_SENTRY_DSN, VITE_SENTRY_ENV: 'production' }, false)).toHaveLength(1);
    expect(sentryProblems({ VITE_SENTRY_ENV: 'closed-test' }, false)).toHaveLength(1);
  });

  it('no debug menu in the store', () => {
    expect(debugMenuProblems({ VITE_DEBUG_MENU: '1' }, true)).toHaveLength(1);
    expect(debugMenuProblems({ VITE_DEBUG_MENU: '1' }, false)).toEqual([]);
    expect(debugMenuProblems({}, true)).toEqual([]);
  });

  it('the game inside the app is the app build, with the keys of today', () => {
    const html = '<script src="./assets/index.js"></script>', env = { VITE_REVENUECAT_IOS_KEY: 'appl_new' };
    expect(bundleProblems(html, 'x="appl_new"', env, 'ios')).toEqual([]);
    expect(bundleProblems(html, 'x="appl_old"', env, 'ios')).toHaveLength(1);
    expect(bundleProblems('<script src="/shine-shop/assets/index.js"></script>', 'appl_new', env, 'ios')).toHaveLength(1);
    expect(bundleProblems(null, '', env, 'ios')).toHaveLength(1);
  });

  it('Firebase of another app is noticed, keys do not go to git', () => {
    expect(firebaseProblems('"package_name": "com.severgames.shineshop"', 'f')).toEqual([]);
    expect(firebaseProblems('"package_name": "com.example.other"', 'f')).toHaveLength(1);
    expect(firebaseProblems(null, 'f')).toHaveLength(1);
    expect(secretsInGit(['src/main.ts', 'android/app/google-services.json', '.env.app', 'android/keystore/up.jks', 'src/vite-env.d.ts'])).toHaveLength(3);
    expect(secretsInGit()).toEqual([]);
  });

  it('the manifest of the built app', () => {
    const good = '<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/><uses-permission android:name="com.android.vending.BILLING"/><application android:appCategory="game"><activity android:screenOrientation="portrait"/>';
    expect(manifestProblems(good)).toEqual([]);
    expect(manifestProblems(good.replace('"36"', '"35"').replace('"24"', '"23"'))).toHaveLength(2);
    expect(manifestProblems(`${good}<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM"/>`)).toHaveLength(1);
    expect(manifestProblems('')).toHaveLength(5);
  });

  it('16 KB pages: the smallest alignment of a 64-bit library', () => {
    const elf = (align: number, bits = 2) => {
      const b = new Uint8Array(64 + 56), v = new DataView(b.buffer);
      b.set([0x7f, 0x45, 0x4c, 0x46, bits, 1]);
      v.setBigUint64(0x20, 64n, true); // program headers
      v.setUint16(0x36, 56, true);
      v.setUint16(0x38, 1, true);
      v.setUint32(64, 1, true); // PT_LOAD
      v.setBigUint64(64 + 0x30, BigInt(align), true);
      return b;
    };
    expect(elfLoadAlign(elf(4096))).toBe(4096);
    expect(elfLoadAlign(elf(16384))).toBe(16384);
    expect(elfLoadAlign(elf(4096, 1))).toBeNull();
    expect(elfLoadAlign(new Uint8Array(10))).toBeNull();
  });
});
