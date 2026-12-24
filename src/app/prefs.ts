// The save in the app lies in the system's settings storage (@capacitor/preferences: UserDefaults, SharedPreferences).
// The game reads and writes synchronously, so everything is read into memory at the start and every change goes to the
// system at once: the bridge keeps the order, a reload right after a write does not lose it.
import type { KV } from '../core';

/** The part of Preferences used here (a stand-in in the tests). */
export interface PrefsPlugin {
  keys(): Promise<{ keys: string[] }>;
  get(o: { key: string }): Promise<{ value: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
}

export async function prefsStorage(prefs: PrefsPlugin): Promise<KV> {
  const mem = new Map<string, string>();
  for (const key of (await prefs.keys()).keys) {
    const { value } = await prefs.get({ key });
    if (value !== null) mem.set(key, value);
  }
  const quiet = (p: Promise<void>) => void p.catch(() => undefined);
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem(k, v) {
      if (mem.get(k) === v) return;
      mem.set(k, v);
      quiet(prefs.set({ key: k, value: v }));
    },
    removeItem(k) {
      if (mem.delete(k)) quiet(prefs.remove({ key: k }));
    },
  };
}
