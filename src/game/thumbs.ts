// Album snapshots (4.2): the "after" picture of the best specimen of each item, 128², kept in IndexedDB.
// Saved on the first restoration and replaced when a better rarity comes. Without IndexedDB (private mode, old
// browsers) the pictures live for the session only.

export const THUMB_SIZE = 128;
const DB = 'shine-shop';
const STORE = 'thumbs';

interface Rec {
  id: string;
  /** Rarity rank of the specimen in the picture (0 common, 1 rare, 2 epic); golden adds 3. */
  rank: number;
  blob: Blob;
}

export class ThumbStore {
  private urls = new Map<string, string>();
  private ranks = new Map<string, number>();
  private db: IDBDatabase | null = null;
  /** Bumped on every change (the album re-renders when it differs). */
  version = 0;

  constructor(private idb: IDBFactory | undefined = globalThis.indexedDB) {}

  /** Opens the store and loads every saved picture. Never throws: without IndexedDB it stays in memory. */
  async init(): Promise<void> {
    try {
      if (!this.idb) return;
      this.db = await new Promise<IDBDatabase>((res, rej) => {
        const r = this.idb!.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const all = await this.tx<Rec[]>('readonly', (s) => s.getAll());
      for (const rec of all) this.set(rec);
      this.version++;
    } catch (e) {
      console.warn('album pictures: IndexedDB unavailable, keeping them for this session', e);
      this.db = null;
    }
  }

  /** Object URL of the item's picture, or null. */
  get(id: string): string | null {
    return this.urls.get(id) ?? null;
  }

  /** Would a specimen of this rank replace the saved picture? */
  wants(id: string, rank: number): boolean {
    const r = this.ranks.get(id);
    return r === undefined || rank > r;
  }

  /** Saves the picture if there is none for the item or this specimen is better. */
  async put(id: string, rank: number, blob: Blob): Promise<void> {
    if (!this.wants(id, rank)) return;
    const rec: Rec = { id, rank, blob };
    this.set(rec);
    this.version++;
    if (this.db) await this.tx('readwrite', (s) => s.put(rec)).catch((e) => console.warn('album picture not saved', e));
  }

  /** Progress reset: the album starts empty again. */
  async clear(): Promise<void> {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.ranks.clear();
    this.version++;
    if (this.db) await this.tx('readwrite', (s) => s.clear()).catch(() => {});
  }

  private set(rec: Rec) {
    const old = this.urls.get(rec.id);
    if (old) URL.revokeObjectURL(old);
    this.urls.set(rec.id, URL.createObjectURL(rec.blob));
    this.ranks.set(rec.id, rec.rank);
  }

  private tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    return new Promise((res, rej) => {
      const r = fn(this.db!.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => res(r.result as T);
      r.onerror = () => rej(r.error);
    });
  }
}

/** A 128² picture from the "after" snapshot (a square data URL), as a WebP blob (JPEG where WebP is not encoded). */
export async function thumbFrom(dataUrl: string): Promise<Blob | null> {
  if (!dataUrl) return null;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = THUMB_SIZE;
  c.getContext('2d')!.drawImage(img, 0, 0, THUMB_SIZE, THUMB_SIZE);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.85));
  return blob && blob.type === 'image/webp' ? blob : new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
}
