// The player's account on Supabase Auth (8.2): sign in with a code from an e-mail; in the store app also with Apple and
// Google. The game never needs it: without an account (or without keys in the build) everything is saved on the device.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { KV } from '../core';
import { cloudConfig } from './config';
import { supabaseStore } from './store';
import { CloudSync, type SyncHost, type SyncStatus } from './sync';

const AUTH_KEY = 'shine-shop/auth';

export type AuthProblem = 'email' | 'code' | 'rate' | 'network' | 'other';
export type AppProvider = 'apple' | 'google';

/** Why Supabase refused, in the few cases the player can do something about. */
export function authProblem(err: unknown): AuthProblem {
  const e = (err ?? {}) as { code?: string; name?: string; status?: number; message?: string };
  const msg = (e.message ?? '').toLowerCase();
  if (e.code === 'otp_expired' || e.code === 'validation_failed' || msg.includes('token has expired')) return 'code';
  if (e.code === 'email_address_invalid' || e.code === 'email_address_not_authorized') return 'email';
  if (e.code === 'over_email_send_rate_limit' || e.code === 'over_request_rate_limit' || e.status === 429) return 'rate';
  if (e.name === 'AuthRetryableFetchError' || msg.includes('fetch') || msg.includes('network')) return 'network';
  return 'other';
}

export const normalizeEmail = (raw: string): string => raw.trim().toLowerCase();
export const emailLooksRight = (raw: string): boolean => raw.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(raw));
/** Digits only; the project may be set to codes of 6 to 10 digits. */
export const cleanCode = (raw: string): string => raw.replace(/\D/g, '').slice(0, 10);

/**
 * Native sign-in of the store app (stage 11): the app shell puts its Apple / Google dialogs here, they return the id
 * token. In the browser the list is empty and the window has no such buttons.
 */
export const appSignIn: Partial<Record<AppProvider, () => Promise<{ token: string; nonce?: string } | null>>> = {};

export class Account {
  private client: SupabaseClient | null = null;
  private sync: CloudSync | null = null;
  /** Signed in as; null — a guest. */
  user: { id: string; email: string } | null = null;
  onChange: () => void = () => {};

  constructor(private host: SyncHost, private kv: KV | null) {}

  /** The build has a cloud. */
  readonly available = cloudConfig() !== null;

  get status(): SyncStatus {
    return this.sync?.status ?? 'syncing';
  }

  /** On start: continue the earlier sign-in. The client is not even downloaded for a guest. */
  async resume(): Promise<void> {
    if (!this.available || !this.storedUser()) return;
    const { data } = await (await this.api()).auth.getSession();
    // offline with an old token there is no session yet, but the player is still signed in: the sync waits for the net
    const user = data.session?.user ?? this.storedUser();
    if (user) this.enter(user);
  }

  /** The sign-in kept by the client; it erases it itself when the server refuses it. */
  private storedUser(): { id: string; email?: string } | null {
    try {
      const u = (JSON.parse(this.kv?.getItem(AUTH_KEY) ?? 'null') as { user?: { id?: unknown; email?: string } } | null)?.user;
      return typeof u?.id === 'string' ? { id: u.id, email: u.email } : null;
    } catch {
      return null;
    }
  }

  private async api(): Promise<SupabaseClient> {
    if (this.client) return this.client;
    const c = cloudConfig()!;
    const { createClient } = await import('@supabase/supabase-js');
    // codes are typed in, no link ever comes back to the page's address
    if (this.client) return this.client; // a second caller was faster
    this.client = createClient(c.url, c.key, { auth: { storage: this.kv ?? undefined, storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    this.client.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT' || !this.user) return; // the server ended the session (or the account is gone)
      this.user = null;
      this.sync?.stop();
      this.onChange();
    });
    return this.client;
  }

  private enter(u: { id: string; email?: string }) {
    this.user = { id: u.id, email: u.email ?? '' };
    if (!this.sync) {
      this.sync = new CloudSync(supabaseStore(this.client!), this.host, this.kv);
      this.sync.onStatus = () => this.onChange();
      window.addEventListener('online', () => this.sync!.online());
    }
    void this.sync.start(u.id);
    this.onChange();
  }

  /** Sends the letter with the code; null — sent. */
  async sendCode(email: string): Promise<AuthProblem | null> {
    try {
      const { error } = await (await this.api()).auth.signInWithOtp({ email: normalizeEmail(email), options: { shouldCreateUser: true } });
      return error ? authProblem(error) : null;
    } catch (e) {
      return authProblem(e);
    }
  }

  async verify(email: string, code: string): Promise<AuthProblem | null> {
    try {
      const { data, error } = await (await this.api()).auth.verifyOtp({ email: normalizeEmail(email), token: cleanCode(code), type: 'email' });
      if (error) return authProblem(error);
      if (!data.user) return 'other';
      this.enter(data.user);
      return null;
    } catch (e) {
      return authProblem(e);
    }
  }

  /** Apple / Google in the store app; 'closed' — the player closed the system dialog. */
  async signInWith(provider: AppProvider): Promise<AuthProblem | 'closed' | null> {
    try {
      const r = await appSignIn[provider]!();
      if (!r) return 'closed';
      const { data, error } = await (await this.api()).auth.signInWithIdToken({ provider, token: r.token, nonce: r.nonce });
      if (error) return authProblem(error);
      this.enter(data.user);
      return null;
    } catch (e) {
      return authProblem(e);
    }
  }

  /** Something worth saving happened in the game. */
  mark() {
    if (this.user) this.sync?.mark();
  }

  hide() {
    if (this.user) this.sync?.hide();
  }

  /** Deletes the account with its cloud save (supabase/002_delete_account.sql); null — done, else why not (still signed in). */
  async remove(): Promise<AuthProblem | null> {
    try {
      const { error } = await (await this.api()).rpc('delete_account');
      if (error) return authProblem(error);
    } catch (e) {
      return authProblem(e);
    }
    this.sync?.stop();
    this.user = null;
    await this.client!.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.onChange();
    return null;
  }

  /** Everything goes to the cloud first; false — no connection, still signed in (or the progress would be lost). */
  async signOut(): Promise<boolean> {
    if (!(await this.sync?.flush())) return false;
    this.sync!.stop();
    await this.client!.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.user = null;
    return true;
  }
}
