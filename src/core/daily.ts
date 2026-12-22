// Daily reward (7.1): a week of 7 steps, one a day (the player's local day). A missed day — one or many — moves the
// week one step back instead of starting it over. Pure rules; crediting is claimDaily in state.ts.
//
// The clock: a day is claimed once, and only a later day than the last claim opens the next one, so moving the clock
// or the time zone back gives nothing. A last claim more than a day ahead of today can only come from a clock that
// was set forward: it is pulled back to today, so the reward opens tomorrow and not weeks later.
import { addDays, daysBetween, isValidDay } from './calendar';
import { DAILY_REWARDS } from './config';

export interface DailyState {
  /** The step to claim next, 0…6. */
  step: number;
  /** The day of the last claim; '' — never. */
  last: string;
  /** Rewards claimed in all. */
  claims: number;
}

export const emptyDaily = (): DailyState => ({ step: 0, last: '', claims: 0 });

export function normalizeDaily(d: Partial<DailyState> | undefined): DailyState {
  const out = emptyDaily();
  if (!d || typeof d !== 'object') return out;
  if (Number.isInteger(d.step) && d.step! >= 0 && d.step! < DAILY_REWARDS.length) out.step = d.step!;
  if (isValidDay(d.last)) out.last = d.last;
  if (Number.isFinite(d.claims) && d.claims! > 0) out.claims = Math.floor(d.claims!);
  return out;
}

/** A last claim dated in the future (the clock was ahead) becomes today's. */
export function syncDaily(d: DailyState, today: string): void {
  if (d.last && d.last > addDays(today, 1)) d.last = today;
}

export interface DailyStatus {
  /** Today's reward has not been claimed yet. */
  ready: boolean;
  /** The step it gives (the next one when today's is claimed). */
  step: number;
  /** A missed day moved the week one step back. */
  back: boolean;
}

export function dailyStatus(d: DailyState, today: string): DailyStatus {
  const ready = !d.last || today > d.last;
  const back = ready && !!d.last && d.step > 0 && daysBetween(d.last, today) > 1;
  return { ready, step: back ? d.step - 1 : d.step, back };
}
