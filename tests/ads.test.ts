import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays, boostsLeft, createState, currentPrice, currentShine, emptyAds, interstitialDecision, mergeAds, mergeStates, normalizeAds, recordInterstitial, recordRewarded, REMOTE_ADS, rewardedOffered,
  SELL_AD_MUL, sellCurrent, type AdState, type InterstitialCtx,
} from '../src/core';
import { AD_LOAD_TIMEOUT_MS, AD_RELOAD_MS, admobAds, CONSENT_TIMEOUT_MS, createAds, type AdMobPlugin } from '../src/monetization/ads';
import { adUnits, TEST_UNITS } from '../src/monetization/config';
import { appShell } from '../src/app/shell';

const C = REMOTE_ADS;
const DAY = '2026-12-23';
const T0 = Date.UTC(2026, 11, 23, 12);

describe('videos with a reward (10.1)', () => {
  const at = (o: Partial<Parameters<typeof rewardedOffered>[1]> = {}) => ({ ads: emptyAds(), today: DAY, supported: true, config: C, ...o });
  it('every place has its own switch, and there is one for all', () => {
    for (const [place, key] of [['sell', 'rewarded_sell_enabled'], ['offline', 'rewarded_offline_enabled'], ['boost', 'rewarded_boost_enabled']] as const) {
      expect(rewardedOffered(place, at())).toBe(true);
      expect(rewardedOffered(place, at({ config: { ...C, [key]: false } }))).toBe(false);
      expect(rewardedOffered(place, at({ config: { ...C, ads_enabled: false } }))).toBe(false);
      expect(rewardedOffered(place, at({ supported: false }))).toBe(false);
    }
    expect(rewardedOffered('boost', at({ config: { ...C, rewarded_boost_minutes: 0 } }))).toBe(false);
  });

  it('the boost: 4 a day, again the next day; other places do not use it up', () => {
    const ads = emptyAds();
    for (let i = 0; i < 6; i++) recordRewarded(ads, 'sell', DAY, T0, C);
    expect(boostsLeft(ads, DAY, C)).toBe(4);
    for (let i = 4; i > 0; i--) {
      expect(rewardedOffered('boost', at({ ads }))).toBe(true);
      recordRewarded(ads, 'boost', DAY, T0, C);
      expect(boostsLeft(ads, DAY, C)).toBe(i - 1);
    }
    expect(rewardedOffered('boost', at({ ads }))).toBe(false);
    expect(rewardedOffered('sell', at({ ads }))).toBe(true);
    expect(boostsLeft(ads, addDays(DAY, 1), C)).toBe(4);
    expect(boostsLeft(ads, DAY, { ...C, rewarded_boost_daily: 6 })).toBe(2);
    expect(boostsLeft(ads, DAY, { ...C, rewarded_boost_daily: 2 })).toBe(0);
  });

  it('a clock turned back a day gives no boosts and does not reset the day; a date from the far future is dropped', () => {
    const ads = emptyAds();
    for (let i = 0; i < 3; i++) recordRewarded(ads, 'boost', DAY, T0, C);
    const yesterday = addDays(DAY, -1);
    expect(boostsLeft(ads, yesterday, C)).toBe(1);
    recordRewarded(ads, 'boost', yesterday, T0, C);
    expect(ads).toMatchObject({ day: DAY, boosts: 4 });
    expect(boostsLeft(ads, DAY, C)).toBe(0);
    expect(boostsLeft({ ...ads, day: addDays(DAY, 400) }, DAY, C)).toBe(4);
  });

  it('a sale for a video: coins ×2, shine as it was, once', () => {
    const s = createState(3);
    s.current = { itemId: 'teacup', rarity: 'rare', golden: false, n: 1, done: true };
    const price = currentPrice(s), shine = currentShine(s);
    expect(sellCurrent(s, SELL_AD_MUL)).toBe(price * 2);
    expect(s.economy).toEqual({ coins: price * 2, shine });
    expect(sellCurrent(s, SELL_AD_MUL)).toBe(0);
  });
});

describe('interstitials (10.1)', () => {
  const ctx = (o: Partial<InterstitialCtx> = {}): InterstitialCtx => ({ ads: emptyAds(), config: C, supported: true, noAds: false, restored: 20, now: T0, lastBuyAt: 0, between: true, ...o });
  it('from item 20, then after every 6th', () => {
    const ads = emptyAds(), shown: number[] = [];
    for (let n = 1; n <= 45; n++) {
      const now = T0 + n * 60_000; // an item a minute
      if (interstitialDecision(ctx({ ads, restored: n, now })) !== 'ok') continue;
      recordInterstitial(ads, n, now);
      shown.push(n);
    }
    expect(shown).toEqual([20, 26, 32, 38, 44]);
  });
  it('not more often than once in 3 minutes, a watched video counts too; it waits for the next item', () => {
    const ads = emptyAds();
    recordInterstitial(ads, 20, T0);
    expect(interstitialDecision(ctx({ ads, restored: 26, now: T0 + 179_000 }))).toBe('gap');
    expect(interstitialDecision(ctx({ ads, restored: 27, now: T0 + 180_000 }))).toBe('ok');
    recordRewarded(ads, 'sell', DAY, T0 + 180_000, C);
    expect(interstitialDecision(ctx({ ads, restored: 27, now: T0 + 181_000 }))).toBe('gap');
  });
  it('never while cleaning, right after a purchase, with «Без рекламы», where there are no ads', () => {
    expect(interstitialDecision(ctx({ between: false }))).toBe('busy');
    expect(interstitialDecision(ctx({ lastBuyAt: T0 - 59_000 }))).toBe('after_buy');
    expect(interstitialDecision(ctx({ lastBuyAt: T0 - 60_000 }))).toBe('ok');
    expect(interstitialDecision(ctx({ noAds: true }))).toBe('no_ads');
    expect(interstitialDecision(ctx({ supported: false }))).toBe('unsupported');
    expect(interstitialDecision(ctx({ config: { ...C, interstitial_enabled: false } }))).toBe('off');
    expect(interstitialDecision(ctx({ config: { ...C, ads_enabled: false } }))).toBe('off');
    expect(interstitialDecision(ctx({ restored: 19 }))).toBe('early');
  });
  it('a clock moved back does not switch them off until that date', () => {
    expect(interstitialDecision(ctx({ ads: { ...emptyAds(), lastAt: T0 + 9e9, lastItem: 10 }, lastBuyAt: T0 + 9e9 }))).toBe('ok');
  });
  it('the frequencies come from Remote Config', () => {
    const config = { ...C, interstitial_from_item: 3, interstitial_every_items: 2, interstitial_gap_sec: 10, interstitial_after_buy_sec: 5 };
    const ads: AdState = { ...emptyAds(), lastItem: 3, lastAt: T0 };
    expect(interstitialDecision(ctx({ config, ads, restored: 4, now: T0 + 20_000 }))).toBe('every');
    expect(interstitialDecision(ctx({ config, ads, restored: 5, now: T0 + 9_000 }))).toBe('gap');
    expect(interstitialDecision(ctx({ config, ads, restored: 5, now: T0 + 20_000, lastBuyAt: T0 + 16_000 }))).toBe('after_buy');
    expect(interstitialDecision(ctx({ config, ads, restored: 5, now: T0 + 20_000 }))).toBe('ok');
  });
});

describe('ad counters in the save', () => {
  it('an old or damaged save starts from zero', () => {
    expect(normalizeAds(undefined)).toEqual(emptyAds());
    expect(normalizeAds({ day: 'soon', boosts: -3, lastAt: NaN, lastItem: 4.7 })).toEqual({ day: '', boosts: 0, lastAt: 0, lastItem: 4 });
  });
  it('two devices: boosts of one day are not given twice', () => {
    const a = { day: DAY, boosts: 3, lastAt: 5, lastItem: 20 }, b = { day: DAY, boosts: 1, lastAt: 9, lastItem: 26 };
    expect(mergeAds(a, b)).toEqual({ day: DAY, boosts: 3, lastAt: 9, lastItem: 26 });
    expect(mergeAds(a, { ...b, day: addDays(DAY, 1) })).toMatchObject({ day: addDays(DAY, 1), boosts: 1 });
    const x = createState(1), y = createState(2);
    x.ads = a;
    y.ads = b;
    expect(mergeStates(x, y).ads).toEqual(mergeAds(a, b));
  });
});

/** AdMob as the game sees it: a test decides what every load and show ends with. */
class FakePlugin implements AdMobPlugin {
  calls: string[] = [];
  consent: { status: string; isConsentFormAvailable?: boolean; canRequestAds: boolean; privacyOptionsRequirementStatus?: string } = { status: 'NOT_REQUIRED', canRequestAds: true };
  afterForm = true;
  loads = true;
  hang = false;
  onShow: () => void = () => {};
  listeners = new Map<string, Set<() => void>>();
  fire(ev: string) {
    for (const cb of [...(this.listeners.get(ev) ?? [])]) cb();
  }
  private prepare(what: string) {
    this.calls.push(what);
    return this.hang ? new Promise(() => {}) : this.loads ? Promise.resolve() : Promise.reject(new Error('no fill'));
  }
  requestConsentInfo = async () => (this.calls.push('consent'), this.consent);
  showConsentForm = async () => (this.calls.push('form'), { canRequestAds: this.afterForm });
  showPrivacyOptionsForm = async () => void this.calls.push('options');
  requestTrackingAuthorization = async () => void this.calls.push('att');
  initialize = async () => void this.calls.push('init');
  prepareRewardVideoAd = (o: { adId: string }) => this.prepare(`video ${o.adId}`);
  prepareInterstitial = (o: { adId: string }) => this.prepare(`page ${o.adId}`);
  reward: (() => void) | null = null;
  showRewardVideoAd = () => new Promise((resolve) => ((this.reward = () => resolve({})), this.onShow()));
  showInterstitial = async () => this.onShow();
  addListener = async (ev: string, cb: () => void) => {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev)!.add(cb);
    return { remove: async () => void this.listeners.get(ev)!.delete(cb) };
  };
}

describe('AdMob in the store app', () => {
  let p: FakePlugin;
  const units = { rewarded: 'R', interstitial: 'I' };
  const ads = (platform: 'ios' | 'android' = 'android') => admobAds(p, platform, units, true);
  beforeEach(() => {
    vi.useFakeTimers();
    p = new FakePlugin();
  });
  afterEach(() => void vi.useRealTimers());
  const done = async <T>(x: Promise<T>, ms = 1000) => {
    await vi.advanceTimersByTimeAsync(ms);
    return x;
  };

  it('consent first, tracking only on iOS, then the SDK and both loads', async () => {
    await done(ads('ios').start());
    expect(p.calls).toEqual(['consent', 'att', 'init', 'video R', 'page I']);
    p = new FakePlugin();
    p.consent = { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false };
    await done(ads().start());
    expect(p.calls).toEqual(['consent', 'form', 'init', 'video R', 'page I']);
  });
  it('without consent nothing is requested and a video says «failed»', async () => {
    p.consent = { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false };
    p.afterForm = false;
    expect(await done(ads().rewarded())).toBe('failed');
    expect(p.calls).toEqual(['consent', 'form']);
  });
  it('the answer about ads can be changed later — only where Google asks for the button', async () => {
    const a = ads();
    expect(a.privacyOptions).toBe(false);
    await done(a.start());
    expect(a.privacyOptions).toBe(false);
    p.consent = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' };
    const b = ads();
    await done(b.start());
    expect(b.privacyOptions).toBe(true);
    await b.openPrivacy!();
    expect(p.calls.at(-1)).toBe('options');
    p.showPrivacyOptionsForm = () => Promise.reject(new Error('no form'));
    await expect(b.openPrivacy!()).resolves.toBeUndefined();
  });
  it('no answer about consent (no network): goes on after a while', async () => {
    p.requestConsentInfo = () => new Promise(() => {});
    await done(ads().start(), CONSENT_TIMEOUT_MS + 10);
    expect(p.calls).toContain('init');
  });
  it('a reward only for a video watched to the end, also when it is reported late', async () => {
    const a = ads();
    p.onShow = () => (p.fire('onRewardedVideoAdReward'), p.fire('onRewardedVideoAdDismissed'));
    expect(await done(a.rewarded())).toBe('rewarded');
    p.onShow = () => (p.fire('onRewardedVideoAdDismissed'), setTimeout(() => p.reward!(), 100));
    expect(await done(a.rewarded())).toBe('rewarded');
    p.onShow = () => p.fire('onRewardedVideoAdDismissed');
    expect(await done(a.rewarded())).toBe('dismissed');
    p.onShow = () => p.fire('onRewardedVideoAdFailedToShow');
    expect(await done(a.rewarded())).toBe('failed');
    expect([...p.listeners.values()].every((s) => s.size === 0)).toBe(true);
    // every show asks for the next video
    expect(p.calls.filter((c) => c === 'video R').length).toBe(5);
  });
  it('a video that does not load: «failed» at once or after 8 s, then a repeat in the background', async () => {
    p.loads = false;
    const a = ads();
    expect(await done(a.rewarded(), 100)).toBe('failed');
    const before = p.calls.filter((c) => c === 'video R').length;
    p.loads = true;
    await vi.advanceTimersByTimeAsync(AD_RELOAD_MS);
    expect(p.calls.filter((c) => c === 'video R').length).toBe(before + 1);
    p = new FakePlugin();
    p.hang = true;
    let r = '';
    void ads().rewarded().then((x) => (r = x));
    await vi.advanceTimersByTimeAsync(AD_LOAD_TIMEOUT_MS - 100);
    expect(r).toBe('');
    await vi.advanceTimersByTimeAsync(200);
    expect(r).toBe('failed');
  });
  it('an interstitial never makes the player wait: not loaded — not shown', async () => {
    p.loads = false;
    const a = ads();
    expect(await a.interstitial()).toBe(false);
    await done(a.start());
    expect(await a.interstitial()).toBe(false);
    p.loads = true;
    await vi.advanceTimersByTimeAsync(AD_RELOAD_MS);
    p.onShow = () => p.fire('interstitialAdDismissed');
    expect(await a.interstitial()).toBe(true);
  });
});

describe('which ads the build has', () => {
  afterEach(() => {
    delete (globalThis as { __shineAds?: unknown }).__shineAds;
    delete appShell.platform;
    delete appShell.admob;
    vi.unstubAllEnvs();
  });
  it('none on the site; a stand-in on the dev server and in e2e; AdMob in the app', () => {
    vi.stubEnv('DEV', false);
    expect(createAds().supported).toBe(false);
    (globalThis as { __shineAds?: unknown }).__shineAds = {};
    expect(createAds().supported).toBe(true);
    (globalThis as { __shineAds?: unknown }).__shineAds = 'off';
    expect(createAds().supported).toBe(false);
    delete (globalThis as { __shineAds?: unknown }).__shineAds;
    appShell.platform = 'ios';
    appShell.admob = new FakePlugin();
    expect(createAds().supported).toBe(true);
    vi.stubEnv('VITE_ADMOB_TEST', '0'); // a store build without its own units: no ads rather than test ones
    expect(createAds().supported).toBe(false);
  });
  it('real units only from the environment', () => {
    expect(adUnits('ios', {})).toEqual(TEST_UNITS.ios);
    const env = { VITE_ADMOB_TEST: '0', VITE_ADMOB_IOS_REWARDED: 'ca-app-pub-1/2', VITE_ADMOB_IOS_INTERSTITIAL: 'ca-app-pub-1/3' };
    expect(adUnits('ios', env)).toEqual({ rewarded: 'ca-app-pub-1/2', interstitial: 'ca-app-pub-1/3' });
    expect(adUnits('android', env)).toBeNull();
  });
});
