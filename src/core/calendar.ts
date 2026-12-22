// The player's local calendar (7.1, after Glowtrail's core/calendar.ts): a new day starts at local midnight.
// Days are YYYY-MM-DD strings compared as text; day arithmetic goes over dates (UTC midnight of the date), so a
// daylight-saving change neither shifts nor doubles a day. The time zone can be passed in (tests); by default it is
// the device's.

const formatters = new Map<string, Intl.DateTimeFormat>();
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Local date and time of a moment, in zone `tz` or the device's. */
export function localParts(t: number, tz?: string): { y: number; m: number; d: number; h: number; min: number } {
  const date = new Date(t);
  if (!tz) return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), min: date.getMinutes() };
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    formatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(date)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute };
}

/** The local day, YYYY-MM-DD. */
export function dayOf(t: number, tz?: string): string {
  const p = localParts(t, tz);
  return fmtDay(p.y, p.m, p.d);
}

/** Days since 1970-01-01 — for arithmetic. */
export function dayNum(day: string): number {
  return Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000);
}

export function dayFromNum(n: number): string {
  const d = new Date(n * 86_400_000);
  return fmtDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export const addDays = (day: string, n: number) => dayFromNum(dayNum(day) + n);
export const daysBetween = (a: string, b: string) => dayNum(b) - dayNum(a);
export const isValidDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dayFromNum(dayNum(s)) === s;
