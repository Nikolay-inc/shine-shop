// Cloud save (8.2): what goes to the cloud and how two saves of one player come together. Pure rules, no network.
//
// Every cloud save has a revision id, and the device remembers the one its own save grew from (CloudLink), like a
// commit and its parent. So most of the time nothing is merged at all: the cloud still holds our own revision → the
// device is simply newer; the device has not been played since → the cloud is simply newer. Taking the maximum on
// every start would hand spent coins back. Only when both were played apart are they merged: the maximum of the
// currencies and of the progress, the union of the album and of everything bought.
import { mergeAds } from './ads';
import { mergePurchases, paidOnTop, syncPurchased } from './purchases';
import { COLLECTIONS, RARITIES, SKINS, TOOLS } from './config';
import { rewardCollection, type AlbumEntry, type GameState, type PendingOffline, type Stats } from './state';
import { upgradeSave, SAVE_VERSION, type Profile, type SaveData } from './save';

/** One row of the `saves` table: the save without the event log (it stays on the device). */
export interface CloudPayload {
  version: number;
  playerId: string;
  createdAt: number;
  /** Epoch ms the game was last played with this save (offline income counts from here). */
  lastSeen: number;
  profile: Profile;
  state: GameState;
}

export interface CloudSave {
  rev: string;
  payload: CloudPayload;
}

/** What the device remembers about the account's cloud save. */
export interface CloudLink {
  user: string;
  /** The cloud revision this device's save grew from; null — never synced. */
  base: string | null;
  /** Revisions sent without an answer: one of them may have arrived. */
  sent: string[];
  /** Played since `base`. */
  dirty: boolean;
}

export const newLink = (user: string): CloudLink => ({ user, base: null, sent: [], dirty: true });

export function normalizeLink(v: unknown): CloudLink | null {
  const l = v as Partial<CloudLink> | null;
  if (!l || typeof l !== 'object' || typeof l.user !== 'string' || !l.user) return null;
  return {
    user: l.user,
    base: typeof l.base === 'string' ? l.base : null,
    sent: Array.isArray(l.sent) ? l.sent.filter((x): x is string => typeof x === 'string') : [],
    dirty: l.dirty !== false,
  };
}

export function toCloudPayload(d: SaveData): CloudPayload {
  // the open session belongs to this device
  return JSON.parse(JSON.stringify({ version: SAVE_VERSION, playerId: d.playerId, createdAt: d.createdAt, lastSeen: d.lastSeen, profile: d.profile, state: { ...d.state, session: null } }));
}

/** Anything to lose: a restored item, earned coins, shine (bought before the first item) or a name. */
export const hasProgress = (d: Pick<SaveData, 'state' | 'profile'>): boolean => d.state.restored > 0 || d.state.stats.coinsEarned > 0 || d.state.economy.shine > 0 || d.profile.name !== '';

export type SyncPlan =
  /** The cloud has nothing newer: send ours (`dirty`) or do nothing. */
  | { kind: 'push' }
  /** Continue from the cloud save (or from the merged one, which then goes to the cloud). */
  | { kind: 'take' | 'merge'; data: SaveData }
  /** Two different games: the player says which one goes on. */
  | { kind: 'choose'; cloud: SaveData }
  /** Written by a newer build of the game: leave it alone. */
  | { kind: 'newer' };

export function planSync(local: SaveData, cloud: CloudSave | null, link: CloudLink): SyncPlan {
  if (!cloud) return { kind: 'push' };
  if (cloud.rev === link.base || link.sent.includes(cloud.rev)) return { kind: 'push' };
  if (cloud.payload.version > SAVE_VERSION) return { kind: 'newer' };
  const theirs = upgradeSave({ ...cloud.payload, events: [] }, local.lastSeen);
  if (!theirs) return { kind: 'push' }; // unreadable
  if (!hasProgress(local) || (link.base !== null && !link.dirty)) return { kind: 'take', data: takeCloud(local, theirs) };
  if (!hasProgress(theirs)) return { kind: 'merge', data: mergeSaves(local, theirs, 'local') };
  if (theirs.playerId !== local.playerId) return { kind: 'choose', cloud: theirs };
  return { kind: 'merge', data: mergeSaves(local, theirs, local.lastSeen >= theirs.lastSeen ? 'local' : 'cloud') };
}

const union = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];

/** The device keeps its own language, volume, vibration, reminder and answer about statistics; tips seen anywhere are seen, a «no» to
 *  statistics said anywhere holds where nobody has asked yet. */
function mergeProfile(local: Profile, first: Profile, second: Profile): Profile {
  return {
    ...local,
    name: first.name || second.name,
    avatar: first.name || !second.name ? first.avatar : second.avatar,
    analytics: local.analytics || (first.analytics === 'no' || second.analytics === 'no' ? 'no' : ''),
    tipsSeen: union(local.tipsSeen, union(first.tipsSeen, second.tipsSeen)),
    purchases: mergePurchases(local.purchases, first.purchases, second.purchases),
  };
}

/** What was paid for on either device is in the game that goes on. */
function paid(d: SaveData): SaveData {
  d.state.skinsOwned = [...d.state.skinsOwned];
  syncPurchased(d.state, d.profile.purchases);
  return d;
}

/** The cloud save goes on here: progress from the cloud, settings and the event log from the device. */
function takeCloud(local: SaveData, cloud: SaveData): SaveData {
  return paid({ ...cloud, profile: mergeProfile(local.profile, cloud.profile, local.profile), state: { ...cloud.state, session: local.state.session }, events: local.events });
}

/**
 * Two saves played apart become one. `main` — whose game goes on: the name, the showcases, the placed decor and the
 * orders are its own; currencies, progress and purchases never go down whichever it is. The account's player id stays.
 */
export function mergeSaves(local: SaveData, cloud: SaveData, main: 'local' | 'cloud'): SaveData {
  const [a, b] = main === 'local' ? [local, cloud] : [cloud, local];
  const state = mergeStates(a.state, b.state);
  const extra = paidOnTop({ economy: a.state.economy, paid: a.profile.purchases.paid }, { economy: b.state.economy, paid: b.profile.purchases.paid });
  return paid({
    version: SAVE_VERSION,
    playerId: cloud.playerId,
    createdAt: Math.min(local.createdAt, cloud.createdAt),
    lastSeen: Math.max(local.lastSeen, cloud.lastSeen),
    profile: mergeProfile(local.profile, a.profile, b.profile),
    state: { ...state, economy: { coins: state.economy.coins + extra.coins, shine: state.economy.shine + extra.shine }, session: local.state.session },
    events: local.events,
  });
}

function maxRecord(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...b };
  for (const [k, v] of Object.entries(a)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
}

const rank = (id: string) => RARITIES.findIndex((r) => r.id === id);

function mergeAlbum(a: Record<string, AlbumEntry>, b: Record<string, AlbumEntry>): Record<string, AlbumEntry> {
  const out: Record<string, AlbumEntry> = {};
  for (const id of union(Object.keys(a), Object.keys(b))) {
    const x = a[id], y = b[id];
    out[id] = x && y ? { count: Math.max(x.count, y.count), best: rank(x.best) >= rank(y.best) ? x.best : y.best, golden: Math.max(x.golden, y.golden) } : { ...(x ?? y) };
  }
  return out;
}

/** The same absence may be waiting on both devices: the better reward, not the sum. */
const mergeOffline = (a: PendingOffline | null, b: PendingOffline | null) => (!a || !b ? (a ?? b) : a.coins >= b.coins ? a : b);

export function mergeStates(a: GameState, b: GameState): GameState {
  // the item on the stand, the golden bag and the random stream go with the item number
  const far = a.restored >= b.restored ? a : b;
  const daily = a.daily.last >= b.daily.last ? a.daily : b.daily;
  const day = !a.dayItem || !b.dayItem ? (a.dayItem ?? b.dayItem) : a.dayItem.day === b.dayItem.day ? { ...a.dayItem, done: a.dayItem.done || b.dayItem.done } : a.dayItem.day > b.dayItem.day ? a.dayItem : b.dayItem;
  const week = !a.weekly || !b.weekly ? (a.weekly ?? b.weekly) : a.weekly.week !== b.weekly.week ? (a.weekly.week > b.weekly.week ? a.weekly : b.weekly) : b.weekly.have.length > a.weekly.have.length ? b.weekly : a.weekly;
  const tools = union(a.toolsOwned, b.toolsOwned);
  const skins = union(a.skinsOwned, b.skinsOwned);
  const places = Math.max(a.display.length, b.display.length);
  const s: GameState = {
    ...a,
    economy: { coins: Math.max(a.economy.coins, b.economy.coins), shine: Math.max(a.economy.shine, b.economy.shine) },
    restored: far.restored,
    toolsOwned: [...TOOLS.map((t) => t.id).filter((id) => tools.includes(id)), ...tools.filter((id) => !TOOLS.some((t) => t.id === id))],
    toolLevels: maxRecord(a.toolLevels, b.toolLevels),
    skinsOwned: [...SKINS.map((k) => k.id).filter((id) => skins.includes(id))],
    helpers: maxRecord(a.helpers, b.helpers),
    album: mergeAlbum(a.album, b.album),
    collections: union(a.collections, b.collections),
    bag: far.bag,
    rng: far.rng,
    current: far.current,
    aside: far.aside,
    recent: far.recent,
    stats: maxRecord(a.stats as unknown as Record<string, number>, b.stats as unknown as Record<string, number>) as unknown as Stats,
    pendingOffline: mergeOffline(a.pendingOffline, b.pendingOffline),
    furniture: maxRecord(a.furniture, b.furniture),
    workshopFurniture: Math.max(a.workshopFurniture, b.workshopFurniture),
    display: Array.from({ length: places }, (_, i) => a.display[i] ?? b.display[i] ?? null),
    reputation: Math.max(a.reputation, b.reputation),
    repTierPaid: Math.max(a.repTierPaid, b.repTierPaid),
    decor: { owned: union(a.decor.owned, b.decor.owned), placed: { ...b.decor.placed, ...a.decor.placed }, exclusive: union(a.decor.exclusive, b.decor.exclusive) },
    // a gift used on either device is used
    freeRestore: a.freeRestore && b.freeRestore,
    freeTool: a.freeTool && b.freeTool,
    freeOrder: a.freeOrder && b.freeOrder,
    daily: { ...daily, claims: Math.max(a.daily.claims, b.daily.claims) },
    boost: Math.max(a.boost, b.boost),
    ads: mergeAds(a.ads, b.ads),
    dayItem: day,
    weekly: week,
  };
  // copies: the result must not share objects with the saves it came from
  const out = JSON.parse(JSON.stringify(s)) as GameState;
  // cards from both devices may complete a collection neither had
  for (const c of COLLECTIONS) rewardCollection(out, c.id);
  return out;
}
