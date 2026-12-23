// Ads (10.1): when a video may be offered and when an interstitial may be shown. Pure rules without an SDK; every
// number comes from Remote Config (REMOTE_ADS in remote.ts). The SDK is behind src/monetization/ads.ts.
import { daysBetween } from './calendar';
import type { AdsConfig } from './remote';

/** Where a video with a reward is offered; always the player's own choice. */
export type AdPlace = 'sell' | 'offline' | 'boost';

/** The reward for a sale is multiplied by this (OFFLINE_AD_MUL — for the offline income). */
export const SELL_AD_MUL = 2;

export interface AdState {
  /** Local day `boosts` belongs to. */
  day: string;
  /** Helper boosts taken for a video that day. */
  boosts: number;
  /** Epoch ms of the last ad of any kind watched. */
  lastAt: number;
  /** The item number after which the last interstitial was shown (0 — never). */
  lastItem: number;
}

export const emptyAds = (): AdState => ({ day: '', boosts: 0, lastAt: 0, lastItem: 0 });

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function normalizeAds(v: Partial<AdState> | undefined): AdState {
  if (!v || typeof v !== 'object') return emptyAds();
  return { day: typeof v.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.day) ? v.day : '', boosts: count(v.boosts), lastAt: count(v.lastAt), lastItem: count(v.lastItem) };
}

/** Two devices: what was used on either is used; the counters of the later day. */
export function mergeAds(a: AdState, b: AdState): AdState {
  const [late, other] = a.day >= b.day ? [a, b] : [b, a];
  return {
    day: late.day,
    boosts: late.day === other.day ? Math.max(late.boosts, other.boosts) : late.boosts,
    lastAt: Math.max(a.lastAt, b.lastAt),
    lastItem: Math.max(a.lastItem, b.lastItem),
  };
}

/**
 * Boosts still available today. A clock turned back gives nothing: yesterday relative to the counter is the same day.
 * A counter from the far future (the clock was wrong) is dropped, or there would be no boosts until that date.
 */
export function boostsLeft(s: AdState, today: string, c: AdsConfig): number {
  const ahead = s.day ? daysBetween(today, s.day) : -1;
  const used = ahead === 0 || ahead === 1 ? s.boosts : 0;
  return Math.max(0, Math.floor(c.rewarded_boost_daily) - used);
}

/** May the video be offered in this place (the platform has ads, Remote Config allows it, the limit is not used up)? */
export function rewardedOffered(place: AdPlace, x: { ads: AdState; today: string; supported: boolean; config: AdsConfig }): boolean {
  const c = x.config;
  if (!x.supported || !c.ads_enabled) return false;
  if (place === 'sell') return c.rewarded_sell_enabled;
  if (place === 'offline') return c.rewarded_offline_enabled;
  return c.rewarded_boost_enabled && c.rewarded_boost_minutes > 0 && boostsLeft(x.ads, x.today, c) > 0;
}

/** The video was watched to the end. */
export function recordRewarded(s: AdState, place: AdPlace, today: string, now: number, c: AdsConfig): void {
  if (place === 'boost') {
    const used = Math.max(0, Math.floor(c.rewarded_boost_daily) - boostsLeft(s, today, c));
    // a clock turned back by a day keeps the later day, so that the day cannot be played twice
    if (!s.day || daysBetween(today, s.day) !== 1) s.day = today;
    s.boosts = used + 1;
  }
  s.lastAt = now;
}

export interface InterstitialCtx {
  ads: AdState;
  config: AdsConfig;
  supported: boolean;
  /** «Без рекламы» is bought (10.2). */
  noAds: boolean;
  /** Items restored, the one just finished included. */
  restored: number;
  now: number;
  /** Epoch ms of the last purchase in the game or in the store. */
  lastBuyAt: number;
  /** The player is between two items: this one is sold, the next one is not on the stand, nothing is open. */
  between: boolean;
}

export type InterstitialReason = 'ok' | 'off' | 'unsupported' | 'no_ads' | 'busy' | 'early' | 'every' | 'gap' | 'after_buy';

/** Within `sec` after `at`; a moment from the future (the clock was moved back) does not count. */
const within = (now: number, at: number, sec: number) => at > 0 && now >= at && now - at < sec * 1000;

/** Show an interstitial now, and if not — why. */
export function interstitialDecision(x: InterstitialCtx): InterstitialReason {
  const c = x.config;
  if (!c.ads_enabled || !c.interstitial_enabled) return 'off';
  if (!x.supported) return 'unsupported';
  if (x.noAds) return 'no_ads';
  if (!x.between) return 'busy';
  if (x.restored < c.interstitial_from_item) return 'early';
  if (x.ads.lastItem > 0 && x.restored - x.ads.lastItem < Math.max(1, c.interstitial_every_items)) return 'every';
  if (within(x.now, x.ads.lastAt, c.interstitial_gap_sec)) return 'gap';
  if (within(x.now, x.lastBuyAt, c.interstitial_after_buy_sec)) return 'after_buy';
  return 'ok';
}

export function recordInterstitial(s: AdState, restored: number, now: number): void {
  s.lastItem = restored;
  s.lastAt = now;
}
