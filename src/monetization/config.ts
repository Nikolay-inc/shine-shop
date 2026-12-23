// Ads and purchases of the store app. Ad units: By default — Google's own test units («Test Ad», no money): the real ones are taken only
// when the build says VITE_ADMOB_TEST=0. The ids come from the environment of the build, never from the code.

export type AppPlatform = 'ios' | 'android';

type Env = Record<string, string | boolean | undefined>;
const text = (e: Env, k: string) => (typeof e[k] === 'string' ? (e[k] as string).trim() : '');

/** Google's public test units: https://developers.google.com/admob/android/test-ads, …/ios/test-ads. */
export const TEST_UNITS = {
  ios: { rewarded: 'ca-app-pub-3940256099942544/1712485313', interstitial: 'ca-app-pub-3940256099942544/4411468910' },
  android: { rewarded: 'ca-app-pub-3940256099942544/5224354917', interstitial: 'ca-app-pub-3940256099942544/1033173712' },
} as const;

export interface AdUnits {
  rewarded: string;
  interstitial: string;
}

export const adsTestMode = (e: Env = import.meta.env): boolean => text(e, 'VITE_ADMOB_TEST') !== '0';

/** null — a store build without its own units: it has no ads rather than test ones. */
export function adUnits(platform: AppPlatform, e: Env = import.meta.env): AdUnits | null {
  if (adsTestMode(e)) return TEST_UNITS[platform];
  const P = platform.toUpperCase();
  const u = { rewarded: text(e, `VITE_ADMOB_${P}_REWARDED`), interstitial: text(e, `VITE_ADMOB_${P}_INTERSTITIAL`) };
  return u.rewarded && u.interstitial ? u : null;
}

// ---------- purchases (10.2) ----------

/** The id of the app in both stores: the prefix of its products (docs/PLAN.md, «Решения перед стартом»). */
export const APP_ID = 'com.severgames.shineshop';

export const productId = (key: string): string => `${APP_ID}.${key}`;

/** The right given by the product `noads`, set up in RevenueCat. */
export const NO_ADS_ENTITLEMENT = 'no_ads';

/** The public key of RevenueCat for the platform; '' — the app has no purchases. */
export const revenueCatKey = (platform: AppPlatform, e: Env = import.meta.env): string => text(e, `VITE_REVENUECAT_${platform.toUpperCase()}_KEY`);
