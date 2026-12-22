// Daily reward (7.1): the local day, the week of 7 steps, a missed day, the clock and time zones, the helper boost.
import { describe, expect, it } from 'vitest';
import {
  BOOST_MUL, DAILY_FROM, DAILY_REWARDS, DAILY_SKIN_SHINE, SKINS, addDays, buySkin, claimDaily, createState, dailyPrize, dailyReady, dailyStatus, dayOf, daysBetween,
  emptyDaily, helperIncome, helperIncomeNow, isValidDay, normalizeDaily, syncDaily, tickHelpers, type GameState,
} from '../src/core';

const DAY = '2026-12-22';
const at = (iso: string) => Date.parse(iso);
const open = (seed = 1): GameState => {
  const s = createState(seed);
  s.restored = DAILY_FROM;
  return s;
};

describe('local day', () => {
  it('changes at local midnight', () => {
    expect(dayOf(at('2026-12-22T21:59:59Z'), 'Europe/Kyiv')).toBe('2026-12-22');
    expect(dayOf(at('2026-12-22T22:00:00Z'), 'Europe/Kyiv')).toBe('2026-12-23');
    expect(dayOf(at('2026-12-22T22:00:00Z'), 'America/New_York')).toBe('2026-12-22');
  });

  it('a daylight-saving change neither skips nor doubles a day', () => {
    // Kyiv: 25 hours on 2026-10-25, 23 hours on 2027-03-28
    for (const [from, days] of [['2026-10-24T09:00:00Z', 3], ['2027-03-27T09:00:00Z', 3]] as const) {
      const seen = new Set<string>();
      for (let h = 0; h < days * 24; h++) seen.add(dayOf(at(from) + h * 3_600_000, 'Europe/Kyiv'));
      const list = [...seen];
      for (let i = 1; i < list.length; i++) expect(daysBetween(list[i - 1], list[i])).toBe(1);
    }
  });

  it('goes over months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(isValidDay('2026-02-30')).toBe(false);
  });
});

describe('daily reward', () => {
  it('opens after the first items and is claimed once a day', () => {
    const s = createState(1);
    expect(dailyReady(s, DAY)).toBe(false);
    expect(claimDaily(s, DAY)).toBeNull();
    s.restored = DAILY_FROM;
    expect(claimDaily(s, DAY)?.step).toBe(0);
    const coins = s.economy.coins;
    expect(coins).toBeGreaterThan(0);
    expect(s.stats.coinsFromDaily).toBe(coins);
    expect(claimDaily(s, DAY)).toBeNull();
    expect(s.economy.coins).toBe(coins);
  });

  it('seven days in a row give the week, the last day a skin, then the week starts again', () => {
    const s = open();
    const steps = Array.from({ length: 8 }, (_, i) => claimDaily(s, addDays(DAY, i))!);
    expect(steps.map((r) => r.step)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    expect(steps[6].skin).toBe(SKINS.find((k) => k.daily)!.id);
    expect(s.skinsOwned).toContain(steps[6].skin);
    expect(s.stats.shineFromDaily).toBe(DAILY_REWARDS.reduce((a, r) => a + (r.shine ?? 0), 0));
    expect(s.boost).toBe(DAILY_REWARDS.reduce((a, r) => a + (r.boost ?? 0), 0) * 60);
    expect(s.daily.claims).toBe(8);
  });

  it('a missed day moves the week one step back, however many were missed', () => {
    for (const missed of [1, 2, 30]) {
      const s = open();
      for (let i = 0; i < 4; i++) claimDaily(s, addDays(DAY, i));
      const back = addDays(DAY, 3 + missed + 1);
      expect(dailyStatus(s.daily, back)).toEqual({ ready: true, step: 3, back: true });
      expect(claimDaily(s, back)?.step).toBe(3);
      expect(claimDaily(s, addDays(back, 1))?.step).toBe(4);
    }
  });

  it('missing a day at the start of a week costs nothing', () => {
    const s = open();
    for (let i = 0; i < 7; i++) claimDaily(s, addDays(DAY, i));
    expect(dailyStatus(s.daily, addDays(DAY, 12))).toEqual({ ready: true, step: 0, back: false });
  });

  it('the clock moved back gives nothing', () => {
    const s = open();
    claimDaily(s, DAY);
    for (const d of [-1, -7, -400]) {
      expect(dailyReady(s, addDays(DAY, d))).toBe(false);
      expect(claimDaily(s, addDays(DAY, d))).toBeNull();
    }
    expect(claimDaily(s, addDays(DAY, 1))?.step).toBe(1);
  });

  it('flying west over midnight does not give the same day twice, flying on does not lose a step', () => {
    const s = open();
    const t = at('2026-12-22T23:00:00Z'); // the 23rd in Kyiv, still the 22nd in New York
    expect(claimDaily(s, dayOf(t, 'Europe/Kyiv'))?.step).toBe(0);
    expect(claimDaily(s, dayOf(t + 3_600_000, 'America/New_York'))).toBeNull();
    expect(claimDaily(s, dayOf(t + 12 * 3_600_000, 'America/New_York'))).toBeNull(); // the 23rd there: claimed already
    expect(claimDaily(s, dayOf(t + 36 * 3_600_000, 'America/New_York'))?.step).toBe(1);
  });

  it('a claim made with the clock far ahead does not lock the calendar for weeks', () => {
    const s = open();
    claimDaily(s, addDays(DAY, 60));
    syncDaily(s.daily, DAY);
    expect(dailyReady(s, DAY)).toBe(false);
    expect(claimDaily(s, addDays(DAY, 1))?.step).toBe(1);
    // one day ahead is a time zone, not a wrong clock: it stays
    const z = { ...emptyDaily(), last: addDays(DAY, 1) };
    syncDaily(z, DAY);
    expect(z.last).toBe(addDays(DAY, 1));
  });

  it('coins grow with the items and the helper income; with all daily skins owned day 7 gives shine', () => {
    const s = open();
    const small = dailyPrize(s, 0).coins;
    s.restored = 300;
    const big = dailyPrize(s, 0).coins;
    expect(big).toBeGreaterThan(small * 5);
    s.helpers.blaster = 12;
    expect(dailyPrize(s, 0).coins).toBe(Math.round(DAILY_REWARDS[0].coins!.minutes * 60 * helperIncome(s)));
    expect(dailyPrize(s, 6)).toMatchObject({ skin: 'moonlight', shine: 0 });
    s.skinsOwned.push(...SKINS.filter((k) => k.daily).map((k) => k.id));
    expect(dailyPrize(s, 6)).toMatchObject({ skin: null, shine: DAILY_SKIN_SHINE });
  });

  it('daily skins are not sold', () => {
    const s = open();
    s.economy.coins = 1e9;
    for (const k of SKINS.filter((x) => x.daily)) expect(buySkin(s, k.id)).toEqual({ ok: false, reason: 'locked' });
  });

  it('a broken save falls back to a clean calendar', () => {
    expect(normalizeDaily(undefined)).toEqual(emptyDaily());
    expect(normalizeDaily({ step: 9, last: 'yesterday', claims: -2 })).toEqual(emptyDaily());
    expect(normalizeDaily({ step: 3, last: DAY, claims: 10 })).toEqual({ step: 3, last: DAY, claims: 10 });
  });
});

describe('helper boost', () => {
  const run = (dt: number, seconds: number, boost: number) => {
    const s = createState(2);
    s.helpers.bench = 3;
    s.helpers.bath = 1;
    s.boost = boost;
    for (let i = 0; i < Math.round(seconds / dt); i++) tickHelpers(s, dt);
    return s;
  };

  it('doubles the helper work while it lasts, whatever the frame length', () => {
    const plain = run(1, 1200, 0).stats.coinsFromHelpers;
    const long = run(1, 600, 600);
    expect(long.boost).toBe(0);
    expect(long.stats.coinsFromHelpers).toBe(plain); // 600 s at ×2
    for (const dt of [0.25, 60, 600]) expect(run(dt, 600, 600).stats.coinsFromHelpers).toBe(plain);
    // it ends in the middle of a step
    expect(run(100, 1000, 250).stats.coinsFromHelpers).toBe(run(1, 1250, 0).stats.coinsFromHelpers);
  });

  it('waits until a helper works and shows in the income', () => {
    const s = createState(2);
    s.boost = 60;
    tickHelpers(s, 30);
    expect(s.boost).toBe(60);
    s.helpers.bench = 1;
    expect(helperIncomeNow(s)).toBeCloseTo(helperIncome(s) * BOOST_MUL);
    tickHelpers(s, 90);
    expect(s.boost).toBe(0);
    expect(helperIncomeNow(s)).toBe(helperIncome(s));
  });
});
