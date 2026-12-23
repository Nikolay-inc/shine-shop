// The Supabase project's address and public key come from the environment of the build (.env.local on the developer's
// machine, repository variables in CI) — see supabase/README.md. Without them there is no account in the game at all.
// `__shineCloud` is the e2e substitute: the checks run the real client against their own fake server.
interface CloudConfig {
  url: string;
  key: string;
}

export function cloudConfig(): CloudConfig | null {
  const test = (globalThis as { __shineCloud?: CloudConfig }).__shineCloud;
  const url = test?.url ?? import.meta.env.VITE_SUPABASE_URL ?? '';
  const key = test?.key ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';
  return url.startsWith('https://') && key ? { url, key } : null;
}
