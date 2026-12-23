// The Firebase web config comes from the environment of the build (repository variables in CI, .env.local on the
// developer's machine) — see docs/ANALYTICS.md. Without it nothing of Firebase is loaded, the consent window and the
// switch in the profile do not exist. `__shineFirebase` is the e2e substitute (fake servers).
export interface FirebaseWebConfig {
  apiKey: string;
  projectId: string;
  appId: string;
  measurementId: string;
  authDomain?: string;
}

type Env = Record<string, unknown>;

export function firebaseConfig(env: Env = import.meta.env, test = (globalThis as { __shineFirebase?: FirebaseWebConfig }).__shineFirebase): FirebaseWebConfig | null {
  if (test) return test;
  // the dev server must not mix its events with the players'
  if (env.DEV && env.VITE_FIREBASE_DEV !== '1') return null;
  const s = (k: string) => (typeof env[k] === 'string' ? (env[k] as string).trim() : '');
  const cfg = {
    apiKey: s('VITE_FIREBASE_API_KEY'),
    projectId: s('VITE_FIREBASE_PROJECT_ID'),
    appId: s('VITE_FIREBASE_APP_ID'),
    measurementId: s('VITE_FIREBASE_MEASUREMENT_ID'),
    authDomain: s('VITE_FIREBASE_AUTH_DOMAIN') || undefined,
  };
  return cfg.apiKey && cfg.projectId && cfg.appId && cfg.measurementId ? cfg : null;
}
