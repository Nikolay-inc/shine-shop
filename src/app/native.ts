// The native half of the app (stage 11): the only file with Capacitor's plugins, in the build only with
// `vite build --mode app` (src/main.ts). It fills `appShell` before the game reads anything.
import { AdMob } from '@capacitor-community/admob';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import { SplashScreen } from '@capacitor/splash-screen';
import { Purchases } from '@revenuecat/purchases-capacitor';
import type { AdMobPlugin } from '../monetization/ads';
import type { PurchasesPlugin } from '../monetization/store';
import { firebaseReady, nativeBackend } from '../analytics/native';
import type { NotificationsPlugin } from './reminder';
import { prefsStorage } from './prefs';
import { appShell, type Haptic } from './shell';

/** The splash screen goes even if the game did not start: the message about it must be seen. */
const SPLASH_MAX_MS = 8000;
/** Whether Firebase is set up is asked of the plugin; the start does not wait longer. */
const FIREBASE_CHECK_MS = 1500;

declare const __APP_FIREBASE__: Record<'ios' | 'android', boolean>;

const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);

function haptic(kind: Haptic) {
  if (kind === 'peel') return quiet(Haptics.impact({ style: ImpactStyle.Light }));
  if (kind === 'off') return quiet(Haptics.impact({ style: ImpactStyle.Medium }));
  quiet(Haptics.notification({ type: NotificationType.Success }));
}

/** Resolves when the app is in front. */
async function whenActive(): Promise<void> {
  if ((await App.getState().catch(() => ({ isActive: true }))).isActive) return;
  await new Promise<void>((resolve) => {
    const h = App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      resolve();
      void h.then((x) => x.remove());
    });
  });
}

export async function startNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return; // the app's build opened in a browser
  let shown = false;
  const ready = () => {
    if (shown) return;
    shown = true;
    quiet(SplashScreen.hide());
  };
  setTimeout(ready, SPLASH_MAX_MS);
  const platform = Capacitor.getPlatform() as 'ios' | 'android';
  const firebase = __APP_FIREBASE__[platform] && await Promise.race([firebaseReady(), new Promise<false>((r) => setTimeout(() => r(false), FIREBASE_CHECK_MS))]);
  Object.assign(appShell, {
    platform,
    debug: !!(globalThis as { Capacitor?: { DEBUG?: boolean } }).Capacitor?.DEBUG,
    admob: AdMob as unknown as AdMobPlugin,
    purchases: Purchases as unknown as PurchasesPlugin,
    kv: await prefsStorage(Preferences),
    haptic,
    notifications: LocalNotifications as unknown as NotificationsPlugin,
    ...(firebase && { firebase: nativeBackend }),
    ready,
    onActive: (cb: (active: boolean) => void) => void App.addListener('appStateChange', ({ isActive }) => cb(isActive)),
    onBack: (cb: () => void) => void App.addListener('backButton', cb),
    minimize: () => quiet(App.minimizeApp()),
    whenActive,
  } satisfies typeof appShell);
}
