import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  collectionItems, createState, defaultProfile, hasProgress, mergeSaves, newLink, planSync, SAVE_VERSION, toCloudPayload, upgradeSave,
  type CloudPayload, type CloudSave, type KV, type SaveData,
} from '../src/core';
import { CloudSync, LINK_KEY, PUSH_EVERY, type CloudStore, type SyncHost } from '../src/cloud/sync';
import { Account, authProblem, cleanCode, emailLooksRight } from '../src/cloud/account';

function save(playerId: string, change: (d: SaveData) => void = () => {}): SaveData {
  const d: SaveData = { version: SAVE_VERSION, playerId, lastSeen: 1000, createdAt: 500, profile: defaultProfile(), state: createState(7), events: [] };
  change(d);
  return d;
}
const played = (id: string, restored: number, coins = 100, more: (d: SaveData) => void = () => {}) =>
  save(id, (d) => {
    d.state.restored = restored;
    d.state.economy.coins = coins;
    d.state.stats.coinsEarned = coins;
    more(d);
  });
const cloud = (d: SaveData, rev = 'r1'): CloudSave => ({ rev, payload: toCloudPayload(d) });

describe('merging two saves (8.2)', () => {
  it('currencies and progress: the maximum; purchases and album: the union', () => {
    const a = played('p', 40, 500, (d) => {
      const s = d.state;
      s.economy.shine = 3;
      s.toolsOwned.push('putty');
      s.toolLevels = { brush: 4 };
      s.helpers.bench = 5;
      s.furniture = { bench: 2, lamp: 1 };
      s.reputation = 40;
      s.album = { watch: { count: 3, best: 'common', golden: 1 }, compass: { count: 1, best: 'epic', golden: 0 } };
      s.freeTool = false;
    });
    const b = played('p', 25, 900, (d) => {
      const s = d.state;
      s.economy.shine = 70;
      s.toolLevels = { brush: 2 };
      s.helpers.bench = 2;
      s.helpers.bath = 7;
      s.furniture = { bench: 1, shelf: 3 };
      s.reputation = 90;
      s.album = { watch: { count: 1, best: 'rare', golden: 0 }, elephant: { count: 2, best: 'common', golden: 0 } };
      s.decor.owned = ['workshop:0:fern'];
    });
    for (const main of ['local', 'cloud'] as const) {
      const s = mergeSaves(a, b, main).state;
      expect(s.economy).toEqual({ coins: 900, shine: 70 });
      expect(s.restored).toBe(40);
      expect(s.toolLevels.brush).toBe(4);
      expect([s.helpers.bench, s.helpers.bath]).toEqual([5, 7]);
      expect(s.furniture).toEqual({ bench: 2, lamp: 1, shelf: 3 });
      expect(s.reputation).toBe(90);
      expect(s.album).toEqual({ watch: { count: 3, best: 'rare', golden: 1 }, compass: { count: 1, best: 'epic', golden: 0 }, elephant: { count: 2, best: 'common', golden: 0 } });
      expect(s.decor.owned).toEqual(['workshop:0:fern']);
      expect(s.freeTool).toBe(false);
      expect(s.freeOrder).toBe(true);
    }
  });

  it('the chosen game keeps its name, showcases, orders and placed decor; device settings stay', () => {
    const shown = (itemId: string) => ({ itemId, rarity: 'rare' as const, golden: false, price: 10 });
    const a = played('p1', 10, 1, (d) => {
      d.profile = { ...d.profile, name: 'Аня', avatar: 'owl', lang: 'ru', sound: 0.2, tipsSeen: ['x'] };
      d.state.display = [shown('watch'), null];
      d.state.decor.placed = { 'workshop:0': 'fern' };
      d.state.orders.seq = 3;
    });
    const b = played('p2', 90, 1, (d) => {
      d.profile = { ...d.profile, name: 'Оля', avatar: 'fox', lang: 'uk', sound: 0.9, tipsSeen: ['y'] };
      d.state.display = [shown('compass'), shown('elephant')];
      d.state.decor.placed = { 'workshop:0': 'ivy', 'workshop:1': 'palm' };
      d.state.orders.seq = 8;
    });
    const mine = mergeSaves(a, b, 'local'), theirs = mergeSaves(a, b, 'cloud');
    expect([mine.profile.name, mine.profile.avatar]).toEqual(['Аня', 'owl']);
    expect([theirs.profile.name, theirs.profile.avatar]).toEqual(['Оля', 'fox']);
    for (const m of [mine, theirs]) {
      expect([m.profile.lang, m.profile.sound]).toEqual(['ru', 0.2]);
      expect([...m.profile.tipsSeen].sort()).toEqual(['x', 'y']);
      expect(m.playerId).toBe('p2'); // the account's id
      expect(m.state.restored).toBe(90);
    }
    expect(mine.state.display.map((x) => x?.itemId)).toEqual(['watch', 'elephant']); // a free place takes the other's item
    expect(theirs.state.display.map((x) => x?.itemId)).toEqual(['compass', 'elephant']);
    expect(mine.state.decor.placed).toEqual({ 'workshop:0': 'fern', 'workshop:1': 'palm' });
    expect([mine.state.orders.seq, theirs.state.orders.seq]).toEqual([3, 8]);
  });

  it('a collection finished only by both devices together pays its reward once', () => {
    const ids = collectionItems('sea').map((i) => i.id);
    const half = (from: number, to: number) => played('p', 60, 0, (d) => ids.slice(from, to).forEach((id) => (d.state.album[id] = { count: 1, best: 'common', golden: 0 })));
    const m = mergeSaves(half(0, 7), half(5, 12), 'local');
    expect(m.state.collections).toEqual(['sea']);
    expect(m.state.economy.coins).toBeGreaterThan(0);
    const again = mergeSaves(m, half(0, 7), 'local');
    expect(again.state.economy.coins).toBe(m.state.economy.coins);
  });

  it('the same day is not rewarded twice: the later daily claim, a done item of the day stays done', () => {
    const a = played('p', 60, 1, (d) => {
      d.state.daily = { step: 3, last: '2026-12-20', claims: 9 };
      d.state.dayItem = { day: '2026-12-20', itemId: 'watch', rarity: 'rare', done: false };
    });
    const b = played('p', 61, 1, (d) => {
      d.state.daily = { step: 2, last: '2026-12-19', claims: 12 };
      d.state.dayItem = { day: '2026-12-20', itemId: 'watch', rarity: 'rare', done: true };
    });
    const s = mergeSaves(a, b, 'local').state;
    expect(s.daily).toEqual({ step: 3, last: '2026-12-20', claims: 12 });
    expect(s.dayItem!.done).toBe(true);
  });

  it('merging a save with itself changes nothing; the sources are not touched', () => {
    const d = upgradeSave(JSON.parse(readFileSync(new URL('./fixtures/save-v1-helpers.json', import.meta.url), 'utf8')), 1)!;
    const before = JSON.stringify(d);
    const m = mergeSaves(d, upgradeSave({ ...toCloudPayload(d), events: [] }, 1)!, 'local');
    expect(m.state).toEqual({ ...d.state, collections: d.state.collections });
    m.state.album.watch = { count: 99, best: 'epic', golden: 9 };
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('what a sync does (planSync)', () => {
  const link = (over = {}) => ({ ...newLink('u'), ...over });
  it('no merge while the cloud holds our own revision: spent coins do not come back', () => {
    const old = cloud(played('p', 5, 1000));
    const now = played('p', 5, 10);
    expect(planSync(now, old, link({ base: 'r1' })).kind).toBe('push');
    expect(planSync(now, old, link({ base: 'r0', sent: ['r1'] })).kind).toBe('push'); // sent, the answer was lost
    expect(planSync(now, null, link()).kind).toBe('push');
  });
  it('not played here since → the cloud save as it is, device settings kept', () => {
    const p = planSync(played('p', 5, 1000, (d) => (d.profile.lang = 'uk')), cloud(played('p', 6, 20)), link({ base: 'r0', dirty: false }));
    expect(p.kind).toBe('take');
    if (p.kind !== 'take') return;
    expect(p.data.state.economy.coins).toBe(20);
    expect(p.data.profile.lang).toBe('uk');
  });
  it('a new device takes the cloud save, played apart → merge, another game → the player chooses', () => {
    expect(planSync(save('new'), cloud(played('p', 6)), link()).kind).toBe('take');
    expect(planSync(played('p', 5), cloud(played('p', 6)), link({ base: 'r0' })).kind).toBe('merge');
    expect(planSync(played('guest', 5), cloud(played('p', 6)), link()).kind).toBe('choose');
    expect(planSync(played('guest', 5), cloud(save('p')), link()).kind).toBe('merge');
  });
  it('a save from a newer build is left alone, an old one is migrated', () => {
    const c = cloud(played('p', 6));
    expect(planSync(played('p', 5), { ...c, payload: { ...c.payload, version: SAVE_VERSION + 1 } }, link()).kind).toBe('newer');
    const v1 = JSON.parse(readFileSync(new URL('./fixtures/save-v1-10-items.json', import.meta.url), 'utf8'));
    const p = planSync(save('new'), { rev: 'x', payload: v1 as CloudPayload }, link());
    expect(p.kind === 'take' && p.data.state.restored).toBe(v1.state.restored);
  });
  it('the event log and the open session stay on the device', () => {
    const d = played('p', 1, 1, (x) => {
      x.events = [{ t: 1, type: 'sell' }];
      x.state.session = { startedAt: 1, lastActive: 2 };
    });
    const p = toCloudPayload(d) as CloudPayload & { events?: unknown };
    expect(p.events).toBeUndefined();
    expect(p.state.session).toBeNull();
    expect(d.state.session).not.toBeNull();
  });
  it('progress is a restored item, coins or a name', () => {
    expect(hasProgress(save('p'))).toBe(false);
    expect(hasProgress(played('p', 1, 0))).toBe(true);
    expect(hasProgress(save('p', (d) => (d.profile.name = 'Аня')))).toBe(true);
  });
});

class FakeStore implements CloudStore {
  row: CloudSave | null = null;
  saves = 0;
  loads = 0;
  down = false;
  /** The write arrives, the answer does not. */
  mute = false;
  async load() {
    this.loads++;
    if (this.down) throw new Error('offline');
    return this.row && (JSON.parse(JSON.stringify(this.row)) as CloudSave);
  }
  async save(_u: string, rev: string, base: string | null, payload: CloudPayload) {
    if (this.down) throw new Error('offline');
    if ((this.row?.rev ?? null) !== base) return false;
    this.saves++;
    this.row = { rev, payload };
    if (this.mute) throw new Error('timeout');
    return true;
  }
}

/** A device: its save, its storage, its sync; a replaced save "restarts" the game. */
class Device {
  mem = new Map<string, string>();
  kv: KV = { getItem: (k) => this.mem.get(k) ?? null, setItem: (k, v) => void this.mem.set(k, v), removeItem: (k) => void this.mem.delete(k) };
  sync!: CloudSync;
  replaced = 0;
  asked = 0;
  answer: 'local' | 'cloud' = 'local';
  constructor(private store: FakeStore, public data: SaveData) {
    this.boot();
  }
  boot() {
    const host: SyncHost = {
      snapshot: () => this.data,
      calm: async () => {},
      choose: async () => (this.asked++, this.answer),
      replace: (d) => {
        this.replaced++;
        this.data = d;
      },
    };
    this.sync = new CloudSync(this.store, host, this.kv, () => Date.now());
  }
  /** Signs in / starts the game; a replaced save means one more start, as in the game. */
  async start() {
    for (let n = -1; n !== this.replaced; ) {
      n = this.replaced;
      this.boot();
      await this.sync.start('u');
    }
  }
  earn(coins: number, restored = 0) {
    this.data.state.economy.coins += coins;
    this.data.state.restored += restored;
    this.sync.mark();
  }
}

describe('sync with the cloud', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('the first sign-in sends the save; many events — one write in 30 s', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3));
    await a.start();
    expect([st.saves, a.sync.status]).toEqual([1, 'synced']);
    for (let i = 0; i < 20; i++) {
      a.earn(1);
      await wait(1000);
    }
    expect(st.saves).toBe(1);
    expect(a.sync.status).toBe('waiting');
    await wait(PUSH_EVERY);
    expect(st.saves).toBe(2);
    expect(st.row!.payload.state.economy.coins).toBe(120);
    expect(a.sync.status).toBe('synced');
    await wait(10 * PUSH_EVERY);
    expect(st.saves).toBe(2); // nothing happened — nothing is sent
  });

  it('spending right before closing the game does not bring the coins back', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3, 1000));
    await a.start();
    a.earn(-900); // bought something, closed before the write
    a.sync.stop = () => {};
    await a.start();
    expect(a.data.state.economy.coins).toBe(100);
    expect(st.row!.payload.state.economy.coins).toBe(100);
    expect(a.replaced).toBe(0);
  });

  it('two devices in turn: the second continues the first without a merge', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3, 1000)), b = new Device(st, save('b'));
    await a.start();
    await b.start();
    expect([b.data.playerId, b.data.state.economy.coins, b.asked]).toEqual(['a', 1000, 0]);
    b.earn(-400, 2);
    await wait(PUSH_EVERY + 3000);
    await a.start();
    expect([a.data.state.economy.coins, a.data.state.restored]).toEqual([600, 5]);
  });

  it('two devices at once: the second write is refused, both games are merged', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3, 100)), b = new Device(st, save('b'));
    await a.start();
    await b.start();
    b.earn(50, 4);
    await wait(PUSH_EVERY + 3000);
    a.earn(500, 1);
    await wait(PUSH_EVERY + 3000);
    expect(a.replaced).toBe(1);
    await a.start();
    expect(st.row!.payload.state).toMatchObject({ restored: 7, economy: { coins: 600 } });
    expect(a.asked + b.asked).toBe(0);
  });

  it('a guest with their own game chooses; nothing is lost either way', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 30, 100, (d) => (d.profile.name = 'Аня')));
    await a.start();
    const g = new Device(st, played('g', 4, 700, (d) => (d.profile.name = 'Гость')));
    g.answer = 'cloud';
    await g.start();
    expect(g.asked).toBe(1);
    expect(g.data).toMatchObject({ playerId: 'a', profile: { name: 'Аня' }, state: { restored: 30, economy: { coins: 700 } } });
    expect(st.row!.payload.state.economy.coins).toBe(700);
  });

  it('no network: retries, and the lost answer to a write is not a conflict', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3, 100));
    await a.start();
    st.mute = true;
    a.earn(-60);
    await wait(PUSH_EVERY + 3000);
    expect(a.sync.status).toBe('offline');
    st.mute = false;
    a.earn(-10);
    await wait(4 * PUSH_EVERY);
    expect(a.sync.status).toBe('synced');
    expect([a.data.state.economy.coins, st.row!.payload.state.economy.coins, a.replaced]).toEqual([30, 30, 0]);
    st.down = true;
    a.earn(5);
    await wait(PUSH_EVERY + 3000);
    expect(await a.sync.flush()).toBe(false); // signing out now would lose it
    st.down = false;
    a.sync.online();
    expect(await a.sync.flush()).toBe(true);
    expect(st.row!.payload.state.economy.coins).toBe(35);
  });

  it('after a reset the new game goes up, the old one does not return', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 30, 1000));
    await a.start();
    a.sync.mark();
    a.data = save('fresh');
    await a.start();
    expect([a.data.playerId, st.row!.payload.playerId, st.row!.payload.state.restored]).toEqual(['fresh', 'fresh', 0]);
  });

  it('signed out: nothing is sent; the row deleted on the server is created again', async () => {
    const st = new FakeStore(), a = new Device(st, played('a', 3));
    await a.start();
    st.row = null;
    a.earn(1);
    await wait(PUSH_EVERY + 3000);
    expect(st.row).not.toBeNull();
    a.sync.stop();
    expect(a.mem.has(LINK_KEY)).toBe(false);
    const n = st.saves;
    a.earn(1);
    await wait(10 * PUSH_EVERY);
    expect(st.saves).toBe(n);
  });
});

describe('sign-in form', () => {
  it('no keys in the build — no account in the game', () => {
    expect(new Account({} as SyncHost, null).available).toBe(false);
  });
  it('address and code', () => {
    expect(emailLooksRight(' Anya@Mail.ru ')).toBe(true);
    for (const bad of ['', 'anya', 'anya@mail', 'a b@mail.ru', '@mail.ru']) expect(emailLooksRight(bad)).toBe(false);
    expect(cleanCode(' 123 456\n')).toBe('123456');
  });
  it('what went wrong', () => {
    expect(authProblem({ code: 'otp_expired' })).toBe('code');
    expect(authProblem({ code: 'over_email_send_rate_limit', status: 429 })).toBe('rate');
    expect(authProblem(new TypeError('Failed to fetch'))).toBe('network');
    expect(authProblem({ code: 'unexpected_failure', status: 500 })).toBe('other');
  });
});
