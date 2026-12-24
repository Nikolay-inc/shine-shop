// When to say «the helpers have earned the maximum» (11.1): at the offline cap, but never at night. Pure.
import { localParts } from './calendar';
import { displayIncome, helperIncome, offlineCap, type GameState } from './state';

/** Local hours without notifications: from 22:00 to 9:00. */
export const QUIET_FROM = 22;
export const QUIET_TO = 9;

/** The moment of the notification for a player leaving at `now`; null — nobody earns while they are away. */
export function reminderAt(s: GameState, now: number, tz?: string): number | null {
  const shows = displayIncome(s);
  if (helperIncome(s) <= 0 && shows.coins <= 0 && shows.shine <= 0) return null;
  const at = now + offlineCap(s) * 1000;
  const { h, min } = localParts(at, tz);
  if (h < QUIET_FROM && h >= QUIET_TO) return at;
  const wait = ((QUIET_TO - h + 24) % 24) * 60 - min;
  return at + wait * 60_000;
}
