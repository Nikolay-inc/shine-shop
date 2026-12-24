// SaveService: versioned save in key-value storage, stable playerId (UUID), exit time for offline income.
// v1 → v2: coins moved to state.economy {coins, shine}; muted / tutorialDone moved to the player's profile
// (name, language, sound and music volume, tips seen). Old saves are migrated on load without losing progress.
import { AVATARS, isAvatar, sanitizeName, type AvatarId } from './player';
import { normalizeDecor } from './decor';
import { normalizeAds } from './ads';
import { emptyPurchases, normalizePurchases, syncPurchased, type Purchases } from './purchases';
import { normalizeDaily } from './daily';
import { normalizeDayItem, normalizeWeekly } from './today';
import { DISPLAY_PLACES_MAX, furnitureById, shopBonuses, tierOf } from './shop';
import { ITEMS, RARITIES, TOOLS } from './config';
import { createState, type GameState } from './state';
import { ORDER_SLOTS, type Order } from './orders';
import type { GameEvent } from './events';
import { randomSeed } from './rng';

export const SAVE_VERSION = 2;

/** The first-item hand hint (was GameState.tutorialDone in v1). */
export const TIP_HAND = 'hand';
/** The shop tour (6.4): its first card was shown / the whole tour is over. */
export const TIP_SHOP_START = 'tour:shop1';
export const TIP_SHOP = 'tour:shop';
/** Р.4: the hand showed the goal card (it opens the shop) and the helper bubble (it opens the helpers). */
export const TIP_GOAL = 'tip:goal';
export const TIP_HELPERS = 'tip:helpers';
/** The «Новое» card of a layer was shown (profile.tipsSeen). */
export const introTip = (id: string) => `intro:${id}`;

/** The player, not the progress: kept apart so a future cloud merge can treat it differently. */
export interface Profile {
  /** Shown in the profile; empty until the player names themselves. */
  name: string;
  /** Portrait (8.1). */
  avatar: AvatarId;
  /** Chosen language (ru / en / uk); null — follow the system. Validated by src/i18n when used. */
  lang: string | null;
  /** Volumes 0..1. */
  sound: number;
  music: number;
  /** The sound button in the header: off without losing the volume. */
  muted: boolean;
  /** Tips and tutorials already shown (ids). */
  tipsSeen: string[];
  /** Anonymous statistics (9.1): the player's own answer; '' — not asked yet or never needed. */
  analytics: AnalyticsChoice;
  /** The app only (11.1): vibration, and the notification «the helpers have earned the maximum» — off by default. */
  vibration: boolean;
  reminder: boolean;
  /** What was paid for (10.2): outlives a reset of the progress. */
  purchases: Purchases;
}

export type AnalyticsChoice = '' | 'yes' | 'no';

export function defaultProfile(): Profile {
  return { name: '', avatar: AVATARS[0], lang: null, sound: 1, music: 0.5, muted: false, tipsSeen: [], analytics: '', vibration: true, reminder: false, purchases: emptyPurchases() };
}

const vol = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);

export function normalizeProfile(p: Partial<Profile> | undefined): Profile {
  const d = defaultProfile();
  if (!p || typeof p !== 'object') return d;
  return {
    name: typeof p.name === 'string' ? sanitizeName(p.name) : d.name,
    avatar: isAvatar(p.avatar) ? p.avatar : d.avatar,
    lang: typeof p.lang === 'string' && p.lang ? p.lang : null,
    sound: vol(p.sound, d.sound),
    // a save from before the slider (no portrait yet): its music volume was never the player's choice
    music: p.avatar === undefined ? d.music : vol(p.music, d.music),
    muted: typeof p.muted === 'boolean' ? p.muted : d.muted,
    tipsSeen: Array.isArray(p.tipsSeen) ? [...new Set(p.tipsSeen.filter((x): x is string => typeof x === 'string'))] : [],
    analytics: p.analytics === 'yes' || p.analytics === 'no' ? p.analytics : '',
    vibration: p.vibration !== false,
    reminder: p.reminder === true,
    purchases: normalizePurchases(p.purchases),
  };
}

/** v1 → v2: progress stays, coins go to economy, sound and the hint flag go to the profile. */
export function migrateV1(d: Record<string, unknown>): Record<string, unknown> {
  const { coins, muted, tutorialDone, ...rest } = (d.state ?? {}) as Record<string, unknown>;
  const profile = defaultProfile();
  profile.muted = muted === true;
  if (tutorialDone === true) profile.tipsSeen.push(TIP_HAND);
  return { ...d, version: 2, profile, state: { ...rest, economy: { coins: num(coins), shine: 0 } } };
}
export const SAVE_KEY = 'shine-shop/save';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface SaveData {
  version: number;
  playerId: string;
  /** Epoch ms when the game was last seen running (for offline income). */
  lastSeen: number;
  createdAt: number;
  profile: Profile;
  state: GameState;
  events: GameEvent[];
}

export function uuid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0;
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function validOrder(o: Order | null | undefined, known: Set<string>): o is Order {
  if (!o || typeof o !== 'object' || !Array.isArray(o.got) || !(o.need >= 1)) return false;
  if (o.item && !known.has(o.item)) return false;
  return o.got.every((p) => p && known.has(p.itemId) && RARITIES.some((r) => r.id === p.rarity));
}

/** Fills fields added in later builds so old saves keep working. */
function normalize(state: GameState): GameState {
  const fresh = createState(state.rng ?? randomSeed());
  const known = new Set(ITEMS.map((i) => i.id));
  const out: GameState = {
    ...fresh,
    ...state,
    economy: { coins: num(state.economy?.coins), shine: num(state.economy?.shine) },
    helpers: { ...fresh.helpers, ...state.helpers },
    toolLevels: { ...(state.toolLevels ?? {}) },
    // shop furniture (6.1): known pieces only, tiers 0–3; the offline hours follow the furniture
    furniture: Object.fromEntries(Object.entries(state.furniture ?? {}).filter(([id, t]) => furnitureById(id) && typeof t === 'number').map(([id, t]) => [id, tierOf({ [id]: t }, id)])),
    // showcases (6.2): known items with a rarity and a price; anything else is a free place
    display: Array.isArray(state.display)
      ? state.display.slice(0, DISPLAY_PLACES_MAX).map((d) =>
          d && known.has(d.itemId) && RARITIES.some((r) => r.id === d.rarity) && Number.isFinite(d.price) && d.price >= 0
            ? { itemId: d.itemId, rarity: d.rarity, golden: !!d.golden, polish: Number.isFinite(d.polish) ? d.polish : undefined, price: Math.round(d.price) }
            : null,
        )
      : [],
    displayAcc: { coins: num(state.displayAcc?.coins), shine: num(state.displayAcc?.shine) },
    // orders (6.3): an order with an unknown item (catalog changed) is dropped, its slot gets a new customer
    orders: {
      slots: Array.isArray(state.orders?.slots) ? state.orders.slots.slice(0, ORDER_SLOTS).map((o) => (validOrder(o, known) ? o : null)) : [],
      wait: Array.isArray(state.orders?.wait) ? state.orders.wait.slice(0, ORDER_SLOTS).map((w) => num(w)) : [],
      seq: num(state.orders?.seq),
      rng: Number.isFinite(state.orders?.rng) ? state.orders.rng >>> 0 : fresh.orders.rng,
    },
    reputation: num(state.reputation),
    repTierPaid: num(state.repTierPaid),
    decor: normalizeDecor(state.decor),
    // a player who already restored furniture before 6.4 has had their first restore
    freeRestore: typeof state.freeRestore === 'boolean' ? state.freeRestore : !Object.values(state.furniture ?? {}).some((t) => Number(t) > 0),
    // the cat's gifts (7.3) are for the first tool and the first order
    freeTool: typeof state.freeTool === 'boolean' ? state.freeTool : !(Array.isArray(state.toolsOwned) && TOOLS.some((x) => x.tier > 1 && state.toolsOwned.includes(x.id))),
    freeOrder: typeof state.freeOrder === 'boolean' ? state.freeOrder : !(num(state.stats?.ordersDone) > 0),
    daily: normalizeDaily(state.daily),
    boost: num(state.boost),
    ads: normalizeAds(state.ads),
    dayItem: normalizeDayItem(state.dayItem),
    weekly: normalizeWeekly(state.weekly),
    helperProgress: { ...fresh.helperProgress, ...state.helperProgress },
    stats: { ...fresh.stats, ...state.stats },
    // items removed from the catalog in later builds disappear from the album / queue
    album: Object.fromEntries(Object.entries(state.album ?? {}).filter(([id]) => known.has(id))),
    recent: (state.recent ?? []).filter((id) => known.has(id)),
  };
  out.workshopFurniture = shopBonuses(out.furniture).offlineHours;
  if (out.current && !known.has(out.current.itemId)) out.current = null;
  if (!out.aside || !known.has(out.aside.itemId)) out.aside = null;
  delete (out as GameState & { lastItem?: string }).lastItem;
  return out;
}

/** A save of any known version in today's format, every field checked; null — not a save, or one from a newer build. */
export function upgradeSave(raw: Partial<SaveData>, now: number): SaveData | null {
  if (!raw || typeof raw !== 'object' || !raw.state || typeof raw.version !== 'number') return null;
  if (raw.version > SAVE_VERSION) return null;
  let d = raw;
  if (d.version! < 2) d = migrateV1(d as Record<string, unknown>) as Partial<SaveData>;
  // next format: if (d.version < 3) d = migrateV2(d);
  const profile = normalizeProfile(d.profile), state = normalize(d.state as GameState);
  syncPurchased(state, profile.purchases);
  return {
    version: SAVE_VERSION,
    playerId: typeof d.playerId === 'string' && d.playerId ? d.playerId : uuid(),
    lastSeen: typeof d.lastSeen === 'number' ? d.lastSeen : now,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : now,
    profile,
    state,
    events: Array.isArray(d.events) ? d.events : [],
  };
}

export class SaveService {
  constructor(private kv: KV | null, private now: () => number = Date.now, private key = SAVE_KEY) {}

  /** Returns the existing save or a new one. `isNew` = first launch. */
  load(): { data: SaveData; isNew: boolean } {
    const raw = this.read();
    if (raw) {
      try {
        const d = JSON.parse(raw) as Partial<SaveData>;
        const migrated = upgradeSave(d, this.now());
        if (migrated) return { data: migrated, isNew: false };
      } catch {
        /* corrupted save → start over */
      }
    }
    const t = this.now();
    return {
      data: { version: SAVE_VERSION, playerId: uuid(), lastSeen: t, createdAt: t, profile: defaultProfile(), state: createState(randomSeed()), events: [] },
      isNew: true,
    };
  }

  /** Writes the save and stamps lastSeen = now. */
  save(data: SaveData): void {
    data.lastSeen = this.now();
    data.version = SAVE_VERSION;
    try {
      this.kv?.setItem(this.key, JSON.stringify(data));
    } catch {
      /* storage full or blocked — keep playing */
    }
  }

  /** Writes a save as it is (from the cloud): its own lastSeen stays, the next start counts the absence from it. */
  replace(data: SaveData): void {
    try {
      this.kv?.setItem(this.key, JSON.stringify(data));
    } catch {
      /* storage full or blocked */
    }
  }

  /** Seconds since the last save, for offline income. */
  secondsAway(data: SaveData): number {
    return Math.max(0, (this.now() - data.lastSeen) / 1000);
  }

  /** «Сбросить прогресс»: progress and playerId start over, the profile (name, language, volume, tips) stays. */
  reset(profile?: Profile): void {
    try {
      this.kv?.removeItem(this.key);
    } catch {
      /* ignore */
    }
    if (!profile) return;
    const fresh = this.load().data;
    fresh.profile = normalizeProfile(profile);
    this.save(fresh);
  }

  /** The saved language without loading the whole game (main.ts picks the locale before the game starts). */
  savedLang(): string | null {
    try {
      const d = JSON.parse(this.read() ?? 'null') as { profile?: { lang?: unknown } } | null;
      return typeof d?.profile?.lang === 'string' ? d.profile.lang : null;
    } catch {
      return null;
    }
  }

  /** The saved answer about statistics: Remote Config is asked for before the game starts (9.1). */
  savedAnalytics(): AnalyticsChoice {
    try {
      const d = JSON.parse(this.read() ?? 'null') as { profile?: Partial<Profile> } | null;
      return normalizeProfile(d?.profile).analytics;
    } catch {
      return '';
    }
  }

  private read(): string | null {
    try {
      return this.kv?.getItem(this.key) ?? null;
    } catch {
      return null;
    }
  }
}
