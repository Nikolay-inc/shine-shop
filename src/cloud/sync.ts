// Keeps the account's cloud save in step while the player is signed in. After a significant event the save goes up,
// at most once in PUSH_EVERY; a write goes through only if the cloud still holds the revision ours grew from, so two
// devices never overwrite each other: the second one gets the cloud save and continues from both (core/cloudSave).
import { newLink, normalizeLink, planSync, toCloudPayload, mergeSaves, uuid, type CloudLink, type CloudPayload, type CloudSave, type KV, type SaveData } from '../core';

export interface CloudStore {
  load(user: string): Promise<CloudSave | null>;
  /** Writes only over the revision `base` (null — only if there is no row yet); false — the cloud holds another one. */
  save(user: string, rev: string, base: string | null, payload: CloudPayload): Promise<boolean>;
}

export interface SyncHost {
  /** The save as it is now. */
  snapshot(): SaveData;
  /** Resolves when the game may be replaced: no window, no half-cleaned item. */
  calm(): Promise<void>;
  /** Which of two different games goes on. */
  choose(local: SaveData, cloud: SaveData): Promise<'local' | 'cloud'>;
  /** Stores the save and opens the game anew with it. */
  replace(data: SaveData): void;
}

export type SyncStatus = 'syncing' | 'synced' | 'waiting' | 'offline' | 'newer';

/** Not more often than once in 30 s (the plan), shortly after the event itself. */
export const PUSH_EVERY = 30_000;
export const PUSH_DELAY = 2_000;
export const LINK_KEY = 'shine-shop/cloud';

export class CloudSync {
  private link: CloudLink | null = null;
  private lastPush = -Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy: Promise<void> = Promise.resolve();
  private fails = 0;
  /** The save was handed over and the game is reopening: nothing of the old one may go up. */
  private replaced = false;
  status: SyncStatus = 'syncing';
  onStatus: (s: SyncStatus) => void = () => {};

  constructor(private store: CloudStore, private host: SyncHost, private kv: KV | null, private now: () => number = () => performance.now()) {}

  private set(s: SyncStatus) {
    if (this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }

  private keep() {
    try {
      if (this.link) this.kv?.setItem(LINK_KEY, JSON.stringify(this.link));
      else this.kv?.removeItem(LINK_KEY);
    } catch {
      /* storage blocked: every start then merges */
    }
  }

  private stored(user: string): CloudLink {
    try {
      const l = normalizeLink(JSON.parse(this.kv?.getItem(LINK_KEY) ?? 'null'));
      if (l?.user === user) return l;
    } catch {
      /* unreadable → a new link */
    }
    return newLink(user);
  }

  /** Signed in (now or on an earlier start): compare with the cloud. */
  start(user: string): Promise<void> {
    if (this.link?.user === user) return this.busy;
    this.link = this.stored(user);
    this.keep();
    return this.run(() => this.pull());
  }

  /** Signed out: the cloud is not touched any more. */
  stop() {
    this.link = null;
    this.keep();
    this.clear();
  }

  /** Something worth saving happened. */
  mark() {
    if (!this.link || this.replaced) return;
    if (!this.link.dirty) {
      this.link.dirty = true;
      this.keep();
    }
    if (this.status === 'newer') return;
    if (this.status === 'synced') this.set('waiting');
    this.plan(PUSH_DELAY);
  }

  /** The game goes to the background: do not wait for the timer, it may never fire (the 30 s still hold). */
  hide() {
    if (!this.link?.dirty || this.status === 'newer' || this.now() - this.lastPush < PUSH_EVERY) return;
    this.clear();
    void this.run(() => (this.fails ? this.pull() : this.push()));
  }

  /** Sends what is not sent yet, at once (before signing out); false — it did not get through. */
  async flush(): Promise<boolean> {
    if (!this.link) return true;
    this.clear();
    await this.run(() => (this.link?.dirty ? this.push() : Promise.resolve()));
    return !this.link?.dirty && this.status !== 'newer';
  }

  /** The connection is back: do not wait for the retry. */
  online() {
    if (this.link && this.status === 'offline') {
      this.clear();
      void this.run(() => this.pull());
    }
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private plan(delay: number) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(() => (this.fails ? this.pull() : this.push()));
    }, Math.max(delay, this.lastPush + PUSH_EVERY - this.now()));
  }

  /** One exchange at a time; a failure means no connection: try again later, less and less often. */
  private run(job: () => Promise<void>): Promise<void> {
    this.busy = this.busy.then(async () => {
      if (!this.link || this.replaced) return;
      try {
        await job();
        this.fails = 0;
      } catch {
        if (!this.link) return;
        this.fails++;
        this.set('offline');
        this.plan(PUSH_EVERY * Math.min(8, 2 ** (this.fails - 1)));
      }
    });
    return this.busy;
  }

  private async pull(): Promise<void> {
    const link = this.link!;
    this.set('syncing');
    const cloud = await this.store.load(link.user);
    if (this.link !== link) return; // signed out meanwhile
    let plan = planSync(this.host.snapshot(), cloud, link);
    if (plan.kind === 'newer') return this.set('newer');
    if (plan.kind === 'push') {
      link.base = cloud ? cloud.rev : null; // no row (any more): the next write creates it
      link.sent = [];
      this.keep();
      if (link.dirty || !cloud) return this.push();
      return this.set('synced');
    }
    // the game goes on from another save: at a quiet moment, and from what the player has by then
    await this.host.calm();
    if (this.link !== link) return;
    plan = planSync(this.host.snapshot(), cloud, link);
    let data: SaveData;
    if (plan.kind === 'choose') {
      const main = await this.host.choose(this.host.snapshot(), plan.cloud);
      if (this.link !== link) return;
      data = mergeSaves(this.host.snapshot(), plan.cloud, main);
    } else if (plan.kind === 'take' || plan.kind === 'merge') data = plan.data;
    else return this.push();
    link.base = cloud!.rev;
    link.sent = [];
    link.dirty = plan.kind !== 'take';
    this.replaced = true;
    this.clear();
    this.host.replace(data);
    this.keep();
  }

  private async push(): Promise<void> {
    const link = this.link!;
    this.set('syncing');
    const payload = toCloudPayload(this.host.snapshot());
    const rev = uuid();
    link.sent = [...link.sent.slice(-3), rev];
    link.dirty = false; // anything from here on is after this revision
    this.keep();
    this.lastPush = this.now();
    let ok = false;
    try {
      ok = await this.store.save(link.user, rev, link.base, payload);
    } catch (e) {
      link.dirty = true;
      if (this.link === link) this.keep();
      throw e;
    }
    if (this.link !== link) return;
    if (!ok) {
      link.dirty = true;
      this.keep();
      return this.pull();
    }
    link.base = rev;
    link.sent = [];
    this.keep();
    this.set(link.dirty ? 'waiting' : 'synced');
  }
}
