import { describe, expect, it } from 'vitest';
import {
  ECON_DAYS, ECON_TARGETS, PLAYER_PROFILES, SIM_PLAYER, buyCheapest, checkTargets, createState, maxGap, playItem, simulateEconomy, upgradeOptions,
} from '../src/core';

const profile = (id: string) => PLAYER_PROFILES.find((p) => p.id === id)!;

describe('economy model (5.1)', () => {
  it('three players: 10 / 25 / 60 minutes a day in 2 / 3 / 4 sessions', () => {
    expect(PLAYER_PROFILES.map((p) => [p.id, p.minutesPerDay, p.sessions.length])).toEqual([
      ['weak', 10, 2],
      ['average', 25, 3],
      ['strong', 60, 4],
    ]);
    for (const p of PLAYER_PROFILES) expect([...p.sessions].sort((a, b) => a - b)).toEqual(p.sessions);
  });

  it('a run plays every day the profile minutes (an item started is finished) and is the same for the same seed', () => {
    const weak = simulateEconomy(profile('weak'), 7);
    expect(weak.days).toHaveLength(ECON_DAYS);
    for (const d of weak.days) expect(d.playMinutes).toBeGreaterThanOrEqual(d.day * 10);
    expect(weak.days[ECON_DAYS - 1].playMinutes).toBeLessThan(ECON_DAYS * 10 + 10);
    expect(simulateEconomy(profile('weak'), 7).events).toEqual(weak.events);
  });

  it('offline income comes between sessions once helpers work, capped like in the game', () => {
    const r = simulateEconomy(profile('average'), 3, 2);
    expect(r.state.stats.coinsOffline).toBeGreaterThan(0);
    expect(r.days[0].coinsOffline).toBeLessThan(r.days[1].coinsOffline);
  });

  it('shine grows with every item sold', () => {
    const r = simulateEconomy(profile('weak'), 5, 3);
    expect(r.days.map((d) => d.shine)).toEqual([...r.days.map((d) => d.shine)].sort((a, b) => a - b));
    // shine is spent on the shop (6.1): what was earned covers at least one per item
    expect(r.state.stats.shineEarned).toBeGreaterThanOrEqual(r.state.restored);
    expect(r.state.economy.shine).toBe(r.state.stats.shineEarned - r.state.stats.shineSpent);
  });

  it('playItem: cleans, sells and reports the item; a slower player takes longer', () => {
    const a = createState(9);
    const b = createState(9);
    const ra = playItem(a, SIM_PLAYER);
    const rb = playItem(b, { ...SIM_PLAYER, speed: 1.5 });
    expect(ra.itemId).toBe(rb.itemId);
    expect(rb.seconds).toBeCloseTo(ra.seconds * 1.5, 6);
    expect(a.restored).toBe(1);
    expect(a.economy.coins).toBe(ra.coins);
    expect(a.economy.shine).toBe(ra.shine);
    expect(ra.isNew).toBe(true);
  });

  it('greedy purchases: the cheapest first, only what is affordable', () => {
    const s = createState(1);
    s.freeTool = false; // the cat's gift (7.3) has its own test
    const opts = upgradeOptions(s);
    expect(opts.map((o) => o.cost)).toEqual([...opts.map((o) => o.cost)].sort((a, b) => a - b));
    expect(buyCheapest(s)).toEqual([]);
    s.economy.coins = opts[0].cost;
    expect(buyCheapest(s)).toEqual([opts[0]]);
    expect(s.economy.coins).toBe(0);
  });

  it('maxGap counts from the start and up to the end', () => {
    expect(maxGap([], 0, 10)).toBe(10);
    expect(maxGap([2, 9], 0, 10)).toBe(7);
  });

  it('the targets hold for seed 42 (npm run sim-economy checks many seeds)', () => {
    for (const p of PLAYER_PROFILES) {
      const r = simulateEconomy(p, 42);
      for (const c of checkTargets(r)) expect(c.ok, `${p.id} ${c.what} = ${c.value}`).toBe(true);
    }
    expect(ECON_TARGETS.firstHourGap).toBe(300);
  });
});
