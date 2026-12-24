// Ads behind one interface (10.1, after src/monetization/ads.ts of Glowtrail): AdMob in the store app, nothing in the
// browser, a 2-second stand-in on the dev server (?ads=off — without it, ?ads=fail — a video that never loads).
// When to show anything is decided by the rules in src/core/ads.ts.
import { adsTestMode, adUnits, type AdUnits, type AppPlatform } from './config';
import { appShell } from '../app/shell';

/** rewarded — watched to the end; dismissed — closed earlier; failed — did not load or did not start. */
export type RewardedResult = 'rewarded' | 'dismissed' | 'failed';

export interface AdsProvider {
  readonly supported: boolean;
  /** The law here lets the player change the answer about ads: the profile shows a button (known after start()). */
  readonly privacyOptions?: boolean;
  /** Google's consent form once more. Never throws. */
  openPrivacy?(): Promise<void>;
  /** Consent where the law needs it, then the SDK and the first loads. Never throws. */
  start(): Promise<void>;
  /** Waits for the video to load (up to AD_LOAD_TIMEOUT_MS), shows it and resolves when it is closed. */
  rewarded(): Promise<RewardedResult>;
  /** Shows an interstitial if one is ready; false — none was shown. */
  interstitial(): Promise<boolean>;
}

export const noAds: AdsProvider = { supported: false, start: async () => undefined, rewarded: async () => 'failed', interstitial: async () => false };

/** How long the player waits for a video after pressing the button. */
export const AD_LOAD_TIMEOUT_MS = 8000;
/** A load that failed is repeated in the background after this. */
export const AD_RELOAD_MS = 45_000;
const REWARD_LATE_MS = 300;
/** The answer about consent may hang without a network: ads go on without the form (it is asked for again next time). */
export const CONSENT_TIMEOUT_MS = 10_000;

const timeout = <T>(p: Promise<T>, ms: number, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const id = setTimeout(() => resolve(otherwise), ms);
    p.then(resolve, () => resolve(otherwise)).finally(() => clearTimeout(id));
  });

// ---------- the stand-in ----------

export interface FakeAds {
  /** What a video ends with. */
  result?: RewardedResult;
  ms?: number;
}

export function fakeAds(opts: FakeAds = {}): AdsProvider {
  const show = (label: string) =>
    new Promise<void>((resolve) => {
      const el = document.createElement('div');
      el.id = 'test-ad';
      el.dataset.kind = label;
      el.textContent = `Test ad · ${label}`;
      document.body.appendChild(el);
      setTimeout(() => {
        el.remove();
        resolve();
      }, opts.ms ?? 2000);
    });
  return {
    supported: true,
    start: async () => undefined,
    async rewarded() {
      const r = opts.result ?? 'rewarded';
      if (r === 'failed') await new Promise((next) => setTimeout(next, opts.ms ?? 1000));
      else await show('rewarded');
      return r;
    },
    async interstitial() {
      if (opts.result === 'failed') return false;
      await show('interstitial');
      return true;
    },
  };
}

// ---------- AdMob ----------

type Handle = { remove(): Promise<void> };
/** The part of @capacitor-community/admob (7.x) the game uses; the shell passes the plugin itself. */
export interface AdMobPlugin {
  requestConsentInfo(o?: object): Promise<{ status: string; isConsentFormAvailable?: boolean; canRequestAds: boolean; privacyOptionsRequirementStatus?: string }>;
  showPrivacyOptionsForm(): Promise<void>;
  showConsentForm(): Promise<{ canRequestAds: boolean }>;
  requestTrackingAuthorization(): Promise<void>;
  initialize(o: object): Promise<void>;
  prepareRewardVideoAd(o: { adId: string }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
  prepareInterstitial(o: { adId: string }): Promise<unknown>;
  showInterstitial(): Promise<void>;
  addListener(event: string, cb: () => void): Promise<Handle>;
}

/** Loads an ad ahead of time and repeats a failed load in the background. */
class Slot {
  ready = false;
  private loading: Promise<boolean> | null = null;
  private again: ReturnType<typeof setTimeout> | undefined;

  constructor(private prepare: () => Promise<unknown>) {}

  load(): Promise<boolean> {
    if (this.ready) return Promise.resolve(true);
    clearTimeout(this.again);
    return (this.loading ??= this.prepare().then(
      () => {
        this.loading = null;
        return (this.ready = true);
      },
      () => {
        this.loading = null;
        this.again = setTimeout(() => void this.load(), AD_RELOAD_MS);
        return false;
      },
    ));
  }

  /** The ad is being shown: the next one is needed. */
  used() {
    this.ready = false;
  }
}

export function admobAds(plugin: AdMobPlugin, platform: AppPlatform, units: AdUnits, test: boolean): AdsProvider {
  const video = new Slot(() => plugin.prepareRewardVideoAd({ adId: units.rewarded }));
  const page = new Slot(() => plugin.prepareInterstitial({ adId: units.interstitial }));
  let started: Promise<boolean> | null = null;
  let options = false;

  /** May ads be requested at all? The form of Google (UMP) appears only where the law needs it. */
  const consent = async (): Promise<boolean> => {
    const info = await timeout(plugin.requestConsentInfo(), CONSENT_TIMEOUT_MS, null);
    options = info?.privacyOptionsRequirementStatus === 'REQUIRED';
    if (!info) return true; // no answer: Google itself serves only what is allowed without consent
    if (info.isConsentFormAvailable && info.status === 'REQUIRED') return (await plugin.showConsentForm()).canRequestAds; // the player reads it as long as needed
    return info.canRequestAds;
  };
  const start = () =>
    (started ??= (async () => {
      if (!(await consent())) return false;
      if (platform === 'ios') await plugin.requestTrackingAuthorization().catch(() => undefined);
      await plugin.initialize({ initializeForTesting: test, maxAdContentRating: 'ParentalGuidance', tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false });
      void video.load();
      void page.load();
      return true;
    })().catch(() => {
      started = null; // the next press tries again
      return false;
    }));

  /** Listens to `events` while `show` runs; the first of them that returns a value ends it. */
  const run = async <T>(show: () => Promise<unknown>, events: Record<string, () => T | Promise<T> | undefined>, failed: T): Promise<T> => {
    const handles: Handle[] = [];
    try {
      return await new Promise<T>((resolve) => {
        const on = Object.entries(events).map(([ev, cb]) =>
          plugin.addListener(ev, () => {
            const r = cb();
            if (r !== undefined) resolve(r);
          }),
        );
        Promise.all(on)
          .then((h) => {
            handles.push(...h);
            return show();
          })
          .catch(() => resolve(failed));
      });
    } finally {
      for (const h of handles) void h.remove().catch(() => undefined);
    }
  };

  return {
    supported: true,
    get privacyOptions() {
      return options;
    },
    openPrivacy: () => plugin.showPrivacyOptionsForm().catch(() => undefined),
    start: () => start().then(() => undefined),
    async rewarded() {
      if (!(await start()) || !(await timeout(video.load(), AD_LOAD_TIMEOUT_MS, false))) return 'failed';
      video.used();
      let earned = false;
      const r = await run<RewardedResult>(
        () => plugin.showRewardVideoAd().then(() => (earned = true)), // resolves only with the reward
        {
          onRewardedVideoAdReward: () => void (earned = true),
          // the reward may be reported a moment after the video is closed
          onRewardedVideoAdDismissed: () => new Promise((next) => setTimeout(() => next(earned ? 'rewarded' : 'dismissed'), REWARD_LATE_MS)),
          onRewardedVideoAdFailedToShow: () => 'failed',
        },
        'failed',
      );
      void video.load();
      // an error after the reward was given must not take it back
      return earned ? 'rewarded' : r;
    },
    async interstitial() {
      if (!started || !page.ready || !(await started)) return false; // never makes the player wait
      page.used();
      const shown = await run<boolean>(() => plugin.showInterstitial(), { interstitialAdDismissed: () => true, interstitialAdFailedToShow: () => false }, false);
      void page.load();
      return shown;
    },
  };
}

/** `__shineAds` is the e2e substitute, like `__shineCloud`: 'off' or a stand-in with its own result. */
export function createAds(): AdsProvider {
  const test = (globalThis as { __shineAds?: 'off' | FakeAds }).__shineAds;
  if (test) return test === 'off' ? noAds : fakeAds(test);
  const { platform, admob } = appShell;
  if (platform && admob) {
    const units = adUnits(platform);
    return units ? admobAds(admob, platform, units, adsTestMode()) : noAds;
  }
  if (!import.meta.env.DEV) return noAds;
  const q = new URLSearchParams(location.search).get('ads');
  return q === 'off' ? noAds : fakeAds(q === 'fail' ? { result: 'failed' } : {});
}
