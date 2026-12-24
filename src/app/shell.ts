// What the store app gives to the game (stage 11): src/app/native.ts fills it before the game starts. On the site it
// stays empty — no ads, purchases, vibration or reminder there, and not a line of Capacitor in the build.
// `__shineShell` is the e2e substitute, like `__shineAds`.
import type { Backend } from '../analytics';
import type { KV } from '../core';
import type { AdMobPlugin } from '../monetization/ads';
import type { AppPlatform } from '../monetization/config';
import type { PurchasesPlugin } from '../monetization/store';
import type { NotificationsPlugin } from './reminder';

/** peel — a sticker gives way under the finger; off — it came off; finish — the item is restored. */
export type Haptic = 'peel' | 'off' | 'finish';

export interface AppShell {
  platform?: AppPlatform;
  /** A debug build of the app (Xcode «Run», debug APK). */
  debug?: boolean;
  admob?: AdMobPlugin;
  purchases?: PurchasesPlugin;
  /** The system's own storage: the web view's localStorage may be cleared when the phone runs out of space. */
  kv?: KV;
  haptic?: (kind: Haptic) => void;
  notifications?: NotificationsPlugin;
  /** Firebase of the app; absent when the build has no config file of Firebase. */
  firebase?: () => Promise<Backend>;
  /** The game is on the screen: the splash screen may go. */
  ready?: () => void;
  /** The app goes to the background and comes back; «Back» of Android. */
  onActive?: (cb: (active: boolean) => void) => void;
  onBack?: (cb: () => void) => void;
  /** Android: put the app away, like «Back» on any first screen. */
  minimize?: () => void;
  /** Resolves when the app is in front: iOS silently refuses the tracking question otherwise. */
  whenActive?: () => Promise<void>;
}

export const appShell: AppShell = {};

export function applyShellOverride() {
  Object.assign(appShell, (globalThis as { __shineShell?: AppShell }).__shineShell);
}
