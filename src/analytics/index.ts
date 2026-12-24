// Analytics of the game (9.1): every entry of the event log goes to Firebase under the same name, with the player's
// properties; Remote Config is read once, before the game is created. Nothing is loaded without keys or before the
// player's «yes» where the law asks for it (EU / EEA, UK, Switzerland); entries made while the window waits for the
// answer are kept in memory and go away with a «no». Setup and the list of keys — docs/ANALYTICS.md.
import { applyRemote, type AnalyticsChoice, type GameEvent } from '../core';
import { appShell } from '../app/shell';
import { firebaseConfig } from './config';
import { analyticsAllowed, consentDue, consentRegion, firebaseEvent, type EventParams } from './events';

export { playerProperties } from './events';

export interface Backend {
  log(name: string, params: EventParams): void;
  properties(p: Record<string, string>): void;
  enable(on: boolean): void;
  /** Values set in the console (as strings), the defaults are not among them. */
  remote(): Promise<Record<string, unknown>>;
}

const MAX_QUEUE = 100;

export class Telemetry {
  private backend: Backend | null = null;
  private loading: Promise<Backend | null> | null = null;
  private queue: { name: string; params: EventParams }[] = [];
  private props: Record<string, string> = {};

  /** `load` — null when there are no keys: then everything here does nothing. */
  constructor(private load: (() => Promise<Backend>) | null, private needsConsent: boolean, private choice: AnalyticsChoice) {}

  /** Is there anything to agree to (the switch in the profile)? */
  get available(): boolean {
    return this.load !== null;
  }
  get on(): boolean {
    return this.available && analyticsAllowed(this.choice, this.needsConsent);
  }
  /** Time to show the window. */
  get askConsent(): boolean {
    return this.available && consentDue(this.choice, this.needsConsent);
  }

  private start(): Promise<Backend | null> {
    this.loading ??= this.load!()
      .then((b) => {
        this.backend = b;
        b.enable(this.on);
        this.flush();
        return b;
      })
      .catch(() => {
        this.loading = null; // no network: the next event tries again
        return null;
      });
    return this.loading;
  }

  /** Before the game: Firebase and the balance from the console; the game does not wait longer than `ms`. */
  async begin(ms: number): Promise<void> {
    if (!this.on) return;
    let late = false;
    const values = this.start().then((b) => b?.remote()).catch(() => undefined);
    const raw = await Promise.race([values, new Promise<undefined>((r) => setTimeout(() => ((late = true), r(undefined)), ms))]);
    if (raw && !late) applyRemote(raw);
  }

  event(e: GameEvent, props: Record<string, string>) {
    if (!this.on && !this.askConsent) return;
    this.setProps(props);
    const ev = firebaseEvent(e);
    if (this.on && this.backend) return this.backend.log(ev.name, ev.params);
    if (this.queue.length < MAX_QUEUE) this.queue.push(ev);
    if (this.on) void this.start();
  }

  private setProps(next: Record<string, string>) {
    const changed = Object.entries(next).filter(([k, v]) => this.props[k] !== v);
    if (!changed.length) return;
    this.props = { ...this.props, ...next };
    if (this.on) this.backend?.properties(Object.fromEntries(changed));
  }

  private flush() {
    if (!this.on || !this.backend) return;
    if (Object.keys(this.props).length) this.backend.properties(this.props);
    for (const e of this.queue.splice(0)) this.backend.log(e.name, e.params);
  }

  /** The player's answer: the window or the switch in the profile. */
  choose(choice: 'yes' | 'no') {
    this.choice = choice;
    if (!this.available) return;
    if (choice === 'no') this.queue = [];
    if (this.backend) {
      this.backend.enable(this.on);
      this.flush();
    } else if (this.on) void this.start();
  }
}

export function createTelemetry(choice: AnalyticsChoice): Telemetry {
  const cfg = appShell.platform ? null : firebaseConfig();
  const load = appShell.firebase ?? (cfg && (() => import('./firebase').then((m) => m.webBackend(cfg))));
  let zone: string | undefined;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* hidden: the languages decide */
  }
  return new Telemetry(load, consentRegion(zone, navigator.languages ?? [navigator.language]), choice);
}
