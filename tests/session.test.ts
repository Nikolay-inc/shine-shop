import { describe, expect, it } from 'vitest';
import { OFFLINE_WINDOW_SECONDS, SESSION_GAP_SECONDS, createState, isCleaningActive, PlayClock, SessionTracker, tickHelpers, type OpenSession } from '../src/core';

/** Runs the game loop for `seconds` at `fps` and returns helper coins. */
function earnAt(fps: number, seconds: number) {
  const s = createState(1);
  s.helpers.bench = 3;
  const clock = new PlayClock();
  clock.start(0);
  let play = 0;
  for (let t = 1000 / fps; t <= seconds * 1000 + 1e-6; t += 1000 / fps) {
    const c = clock.frame(t);
    tickHelpers(s, c.helperSeconds);
    play += c.playSeconds;
  }
  return { coins: s.economy.coins, play };
}

describe('PlayClock: helpers and play time use real time (Б2)', () => {
  it('10 minutes at 17 fps and at 60 fps give the same income and play time', () => {
    const slow = earnAt(17, 600);
    const fast = earnAt(60, 600);
    expect(slow.coins).toBeGreaterThan(0);
    expect(Math.abs(slow.coins - fast.coins)).toBeLessThanOrEqual(slow.coins * 0.01);
    expect(slow.play).toBeCloseTo(600, 0);
    expect(fast.play).toBeCloseTo(600, 0);
  });

  it('animation step stays capped while accounting is real', () => {
    const clock = new PlayClock();
    clock.start(0);
    const c = clock.frame(500);
    expect(c.helperSeconds).toBeCloseTo(0.5);
    expect(c.animDt).toBeCloseTo(0.05);
  });

  it('hiding for 30 s gives helper income for 30 s, but no play time', () => {
    const clock = new PlayClock();
    clock.start(0);
    const a = clock.frame(1000).helperSeconds;
    const h = clock.hide(2000);
    const sh = clock.show(32_000);
    const b = clock.frame(32_016).helperSeconds;
    const helper = a + h.helperSeconds + sh.helperSeconds + b;
    expect(helper).toBeCloseTo(32.016, 3);
    expect(sh.helperSeconds).toBeCloseTo(30);
    expect(sh.playSeconds).toBe(0);
    expect(sh.offlineSeconds).toBe(0);
  });

  it('a long pause goes to the offline window and is not credited twice', () => {
    const clock = new PlayClock();
    clock.start(0);
    clock.hide(1000);
    const sh = clock.show(1000 + OFFLINE_WINDOW_SECONDS * 1000 + 5000);
    expect(sh.offlineSeconds).toBeCloseTo(OFFLINE_WINDOW_SECONDS + 5);
    expect(sh.helperSeconds).toBe(0);
    // the first frame after returning only counts the time since return
    expect(clock.frame(1000 + OFFLINE_WINDOW_SECONDS * 1000 + 5016).helperSeconds).toBeCloseTo(0.016, 3);
  });

  it('a throttled visible gap of 90 s also goes through the offline window', () => {
    const clock = new PlayClock();
    clock.start(0);
    const c = clock.frame(90_000);
    expect(c.offlineSeconds).toBeCloseTo(90);
    expect(c.helperSeconds).toBe(0);
  });

  it('frame() reuses its result object (no allocation per frame)', () => {
    const clock = new PlayClock();
    clock.start(0);
    expect(clock.frame(16)).toBe(clock.frame(32));
  });

  it('frames while hidden and double hide/show credit nothing extra', () => {
    const clock = new PlayClock();
    clock.start(0);
    clock.hide(1000);
    expect(clock.frame(5000).helperSeconds).toBe(0);
    expect(clock.hide(6000).helperSeconds).toBe(0);
    expect(clock.show(11_000).helperSeconds).toBeCloseTo(10);
    expect(clock.show(12_000).helperSeconds).toBe(0);
  });
});

function tracker() {
  let s: OpenSession | null = null;
  const t = new SessionTracker(() => s, (v) => (s = v));
  return { t, get: () => s };
}
const types = (e: { type: string }[]) => e.map((x) => x.type);

describe('SessionTracker: short breaks are one session (Б3)', () => {
  it('a short hide/show does not end the session', () => {
    const { t } = tracker();
    expect(types(t.start(0))).toEqual(['session_start']);
    expect(t.hide(10_000)).toEqual([]);
    expect(t.show(10_000 + (SESSION_GAP_SECONDS - 1) * 1000)).toEqual([]);
  });

  it('a long break ends the session at the hide time and starts a new one', () => {
    const { t } = tracker();
    t.start(0);
    t.hide(60_000);
    const ev = t.show(60_000 + SESSION_GAP_SECONDS * 1000);
    expect(types(ev)).toEqual(['session_end', 'session_start']);
    expect(ev[0]).toMatchObject({ at: 60_000, seconds: 60 });
  });

  it('pagehide ends the session once; starts and ends always pair up', () => {
    const { t, get } = tracker();
    const all = [...t.start(0), ...t.hide(5000), ...t.show(8000), ...t.hide(20_000), ...t.pagehide(21_000), ...t.pagehide(22_000)];
    expect(types(all)).toEqual(['session_start', 'session_end']);
    expect(all[1]).toMatchObject({ at: 20_000, seconds: 20 });
    expect(get()).toBeNull();
  });

  it('a session left open by a killed tab is closed on the next start', () => {
    const { t } = tracker();
    t.start(0);
    t.touch(40_000);
    // tab killed: no pagehide. Next launch:
    const ev = t.start(900_000);
    expect(types(ev)).toEqual(['session_end', 'session_start']);
    expect(ev[0]).toMatchObject({ at: 40_000, seconds: 40 });
  });

  it('bfcache return after pagehide starts a new session', () => {
    const { t } = tracker();
    t.start(0);
    t.pagehide(1000);
    expect(types(t.show(2000))).toEqual(['session_start']);
  });

  it('random hide/show/pagehide sequences keep starts and ends balanced', () => {
    for (let seed = 1; seed < 200; seed++) {
      const { t, get } = tracker();
      let now = 0;
      let x = seed;
      const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
      const ev = [...t.start(now)];
      for (let i = 0; i < 30; i++) {
        now += Math.floor(rnd() * 90_000);
        const r = rnd();
        ev.push(...(r < 0.45 ? t.hide(now) : r < 0.9 ? t.show(now) : t.pagehide(now)));
      }
      ev.push(...t.pagehide(now + 1));
      const starts = ev.filter((e) => e.type === 'session_start').length;
      const ends = ev.filter((e) => e.type === 'session_end').length;
      expect(starts).toBe(ends);
      expect(get()).toBeNull();
      // strictly alternating
      ev.forEach((e, i) => expect(e.type).toBe(i % 2 ? 'session_end' : 'session_start'));
    }
  });
});

describe('active item time (Б4)', () => {
  it('only counts while cleaning with nothing open and the tab visible', () => {
    expect(isCleaningActive('clean', false, false, false)).toBe(true);
    expect(isCleaningActive('clean', true, false, false)).toBe(false);
    expect(isCleaningActive('clean', false, true, false)).toBe(false);
    expect(isCleaningActive('clean', false, false, true)).toBe(false);
    expect(isCleaningActive('finishing', false, false, false)).toBe(false);
    expect(isCleaningActive('loading', false, false, false)).toBe(false);
  });
});
