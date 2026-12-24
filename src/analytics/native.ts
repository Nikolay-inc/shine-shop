// Firebase in the app (11.1): the native plugins, set up by GoogleService-Info.plist / google-services.json. The same
// rules as in the browser (firebase.ts): no advertising storage, no ad data, nothing before the player's «yes».
import { ConsentStatus, ConsentType, FirebaseAnalytics } from '@capacitor-firebase/analytics';
import { FirebaseRemoteConfig, GetValueSource } from '@capacitor-firebase/remote-config';
import { REMOTE_KEYS } from '../core';
import type { Backend } from './index';

const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);

/** Without the config file of Firebase the plugins answer with an error: then the app has no statistics at all. */
export const firebaseReady = (): Promise<boolean> => FirebaseAnalytics.setEnabled({ enabled: false }).then(() => true, () => false);

export async function nativeBackend(): Promise<Backend> {
  for (const type of [ConsentType.AdStorage, ConsentType.AdUserData, ConsentType.AdPersonalization]) await FirebaseAnalytics.setConsent({ type, status: ConsentStatus.Denied });
  await FirebaseAnalytics.setConsent({ type: ConsentType.AnalyticsStorage, status: ConsentStatus.Granted });
  return {
    log: (name, params) => quiet(FirebaseAnalytics.logEvent({ name, params })),
    properties(p) {
      for (const [key, value] of Object.entries(p)) quiet(FirebaseAnalytics.setUserProperty({ key, value }));
    },
    enable: (enabled) => quiet(FirebaseAnalytics.setEnabled({ enabled })),
    async remote() {
      const read = async () => {
        const out: Record<string, string> = {};
        const all = await Promise.all(REMOTE_KEYS.map(async (key) => ({ key, v: await FirebaseRemoteConfig.getString({ key }) })));
        for (const { key, v } of all) if (v.source === GetValueSource.Remote) out[key] = v.value;
        return out;
      };
      // the values of the last visit are used at once, fresh ones are for the next visit; only the first one waits
      await FirebaseRemoteConfig.activate();
      const saved = await read();
      const fresh = FirebaseRemoteConfig.fetchConfig({ minimumFetchIntervalInSeconds: 3600 });
      if (Object.keys(saved).length) {
        quiet(fresh);
        return saved;
      }
      await fresh.catch(() => undefined);
      await FirebaseRemoteConfig.activate();
      return read();
    },
  };
}
