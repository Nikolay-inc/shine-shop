// Time accounting and sessions. Pure: every method takes `now` (ms), no DOM / timers.
import { MAX_ANIM_DT, OFFLINE_WINDOW_SECONDS, SESSION_GAP_SECONDS } from './config';
import type { OpenSession } from './state';

export interface Credit {
  /** Seconds the helpers worked (credited quietly through tickHelpers). */
  helperSeconds: number;
  /** Seconds of visible play (stats.playSeconds, active item time). */
  playSeconds: number;
  /** A long pause that goes through the offline window instead. */
  offlineSeconds: number;
  /** Capped step for animations. */
  animDt: number;
}

const ZERO: Credit = { helperSeconds: 0, playSeconds: 0, offlineSeconds: 0, animDt: 0 };

/**
 * Splits real time between frames. Every millisecond since start() is credited exactly once:
 * frames and short pauses → helpers (and play time while visible), pauses ≥ OFFLINE_WINDOW_SECONDS → offline window.
 */
export class PlayClock {
  private last: number | null = null;
  private hiddenAt: number | null = null;
  /** frame() result, reused every frame (no allocation in the game loop). Read it before the next call. */
  private out: Credit = { ...ZERO };

  start(now: number) {
    this.last = now;
    this.hiddenAt = null;
  }

  get hidden() {
    return this.hiddenAt !== null;
  }

  /** A rendered frame while the tab is visible (also covers throttled, slow frames). The result object is reused. */
  frame(now: number): Readonly<Credit> {
    if (this.last === null) this.start(now);
    const o = this.out;
    o.helperSeconds = o.playSeconds = o.offlineSeconds = o.animDt = 0;
    if (this.hiddenAt !== null) return o;
    const gap = Math.max(0, (now - this.last!) / 1000);
    this.last = now;
    if (gap >= OFFLINE_WINDOW_SECONDS) o.offlineSeconds = gap;
    else {
      o.helperSeconds = o.playSeconds = gap;
      o.animDt = Math.min(gap, MAX_ANIM_DT);
    }
    return o;
  }

  /** The tab is hidden: credit up to now as play, then stop the clock. */
  hide(now: number): Credit {
    if (this.hiddenAt !== null) return ZERO;
    const c = { ...this.frame(now), animDt: 0 };
    this.hiddenAt = now;
    return c;
  }

  /** The tab is back: the hidden span is helper work if short, the offline window if long. Never play time. */
  show(now: number): Credit {
    if (this.hiddenAt === null) return ZERO;
    const gap = Math.max(0, (now - this.hiddenAt) / 1000);
    this.hiddenAt = null;
    this.last = now;
    if (gap >= OFFLINE_WINDOW_SECONDS) return { ...ZERO, offlineSeconds: gap };
    return { ...ZERO, helperSeconds: gap };
  }
}

export type SessionEvent =
  | { type: 'session_start'; at: number }
  | { type: 'session_end'; at: number; seconds: number };

/**
 * Sessions = continuous play with breaks shorter than SESSION_GAP_SECONDS.
 * The open session lives in the save (`state.session`), so an end is always written — on pagehide, on a long
 * break when the player returns, or on the next start if the tab was killed.
 */
export class SessionTracker {
  private hiddenAt: number | null = null;

  constructor(private get: () => OpenSession | null, private set: (s: OpenSession | null) => void) {}

  /** Game start. Closes a session left open by a killed tab (ended at its last activity), opens a new one. */
  start(now: number): SessionEvent[] {
    const out: SessionEvent[] = [];
    const prev = this.get();
    if (prev) out.push(end(prev, prev.lastActive));
    this.set({ startedAt: now, lastActive: now });
    this.hiddenAt = null;
    out.push({ type: 'session_start', at: now });
    return out;
  }

  /** Tab hidden: nothing is logged yet — a short break continues the same session. */
  hide(now: number): SessionEvent[] {
    const s = this.get();
    if (!s || this.hiddenAt !== null) return [];
    this.hiddenAt = now;
    this.set({ ...s, lastActive: now });
    return [];
  }

  /** Tab visible again: a long break ends the old session (dated to when the player left) and starts a new one. */
  show(now: number): SessionEvent[] {
    const s = this.get();
    const hiddenAt = this.hiddenAt;
    this.hiddenAt = null;
    if (!s) return this.start(now);
    if (hiddenAt === null) return [];
    if ((now - hiddenAt) / 1000 < SESSION_GAP_SECONDS) {
      this.set({ ...s, lastActive: now });
      return [];
    }
    this.set({ startedAt: now, lastActive: now });
    return [end(s, hiddenAt), { type: 'session_start', at: now }];
  }

  /** Page is going away (closed, navigated, bfcache): end the session at the moment the player left. */
  pagehide(now: number): SessionEvent[] {
    const s = this.get();
    if (!s) return [];
    const at = this.hiddenAt ?? now;
    this.set(null);
    this.hiddenAt = null;
    return [end(s, at)];
  }

  /** Keeps lastActive fresh while visible (called on autosave). */
  touch(now: number) {
    const s = this.get();
    if (s && this.hiddenAt === null) this.set({ ...s, lastActive: now });
  }
}

function end(s: OpenSession, at: number): SessionEvent {
  return { type: 'session_end', at, seconds: Math.max(0, Math.round((at - s.startedAt) / 1000)) };
}

/** Active cleaning time only counts while the player can actually clean. */
export function isCleaningActive(phase: string, sheetOpen: boolean, modalOpen: boolean, hidden: boolean): boolean {
  return phase === 'clean' && !sheetOpen && !modalOpen && !hidden;
}
