// Firebase in the browser: Analytics and Remote Config of the JS SDK (the native plugins come with the app, 11.1).
// This file is loaded only when there are keys and the player agreed (or nobody has to ask). No advertising: ad
// storage, ad user data and personalization are always denied, Google signals are off.
import { initializeApp } from 'firebase/app';
import { initializeAnalytics, isSupported, logEvent, setAnalyticsCollectionEnabled, setConsent, setUserProperties } from 'firebase/analytics';
import { activate, ensureInitialized, fetchAndActivate, fetchConfig, getAll, getRemoteConfig } from 'firebase/remote-config';
import type { FirebaseWebConfig } from './config';
import type { Backend } from './index';

/** Fresh values at most once an hour. */
const FETCH_INTERVAL = 3_600_000;

export async function webBackend(cfg: FirebaseWebConfig): Promise<Backend> {
  const app = initializeApp(cfg);
  setConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
  const analytics = (await isSupported().catch(() => false))
    ? initializeAnalytics(app, { config: { allow_google_signals: false, allow_ad_personalization_signals: false, send_page_view: false } })
    : null;
  return {
    log: (name, params) => void (analytics && logEvent(analytics, name, params)),
    properties: (p) => void (analytics && setUserProperties(analytics, p)),
    enable: (on) => void (analytics && setAnalyticsCollectionEnabled(analytics, on)),
    async remote() {
      const rc = getRemoteConfig(app);
      rc.settings.minimumFetchIntervalMillis = FETCH_INTERVAL;
      rc.settings.fetchTimeoutMillis = 10_000;
      await ensureInitialized(rc);
      // the values of the last visit are used at once, fresh ones are for the next visit; only the first one waits
      if (rc.lastFetchStatus === 'no-fetch-yet') await fetchAndActivate(rc).catch(() => false);
      else {
        await activate(rc);
        void fetchConfig(rc).catch(() => undefined);
      }
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(getAll(rc))) if (v.getSource() === 'remote') out[k] = v.asString();
      return out;
    },
  };
}
