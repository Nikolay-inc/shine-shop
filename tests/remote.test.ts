// 9.1: Remote Config — the defaults are the numbers of config.ts, wrong values are not taken, right ones reach the rules.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyRemote, buyTool, createState, DEFAULT_BALANCE, drawGolden, furnitureCost, HELPERS, helperIncome, itemById, itemPrice, ITEMS,
  offlineCapSeconds, OFFLINE_CAP_SECONDS, parseRemote, REMOTE_ADS, REMOTE_NUMBERS, remoteValues, simulateEconomy, PLAYER_PROFILES, toBalance, toolById, toolLevelCost, toolPrice,
} from '../src/core';

const numbers = () => JSON.stringify([ITEMS, HELPERS, ['sponge', 'brush', 'washer', 'laser', 'putty'].map(toolById), furnitureCost('bench', 3), OFFLINE_CAP_SECONDS]);
const written = numbers();
afterEach(() => void applyRemote({}));

describe('Remote Config', () => {
  it('without values nothing changes; going back to the defaults restores every number', () => {
    expect(toBalance(parseRemote({}).balance)).toEqual(DEFAULT_BALANCE);
    applyRemote({});
    expect(numbers()).toBe(written);
    applyRemote({ item_price_mul: 2, tool_cost_brush: '70', helper_income_mul: 3, furniture_cost_mul: 0.5, tool_level_cost_mul: 2 });
    applyRemote({ item_price_mul: 2 }); // multipliers do not pile up
    expect(itemById('watch').price).toBe(2 * JSON.parse(written)[0].find((i: { id: string }) => i.id === 'watch').price);
    applyRemote({});
    expect(numbers()).toBe(written);
  });

  it('takes strings from the console and drops what is wrong or out of limits', () => {
    const v = parseRemote({ golden_every: '10', golden_mul: 'many', order_shine: '-4', tool_cost_laser: '0', offline_cap_hours: '100', helper_income_mul: 'NaN', no_such_key: '5', ads_enabled: 'false', interstitial_enabled: 'maybe', rewarded_boost_daily: '2', interstitial_gap_sec: '-1' });
    expect(v.taken.sort()).toEqual(['ads_enabled', 'golden_every', 'rewarded_boost_daily']);
    expect(v.balance.golden_every).toBe(10);
    expect(v.balance.tool_cost_laser).toBe(DEFAULT_BALANCE.toolCost.laser);
    expect(v.ads).toEqual({ ...REMOTE_ADS, ads_enabled: false, rewarded_boost_daily: 2 });
    for (const [k, d] of Object.entries(REMOTE_NUMBERS)) expect(d.def >= d.min && d.def <= d.max, k).toBe(true);
    for (const k of [...Object.keys(REMOTE_NUMBERS), ...Object.keys(REMOTE_ADS)]) expect(k).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });

  it('docs/ANALYTICS.md lists every key with its default', () => {
    const doc = readFileSync(new URL('../docs/ANALYTICS.md', import.meta.url), 'utf8');
    for (const [k, d] of Object.entries(REMOTE_NUMBERS)) expect(doc).toContain(`| \`${k}\` | ${String(d.def).replace('.', ',')} |`);
    for (const [k, d] of Object.entries(REMOTE_ADS)) expect(doc).toContain(`| \`${k}\` | ${d} |`);
  });

  it('the values reach the rules of the game', () => {
    const s = createState(1);
    s.freeTool = false;
    s.helpers.bench = 1;
    const rate = helperIncome(s), chair = furnitureCost('bench', 1).shine, level = toolLevelCost(toolById('brush'), 1), price = itemPrice(itemById('vase'), 'common', true);
    applyRemote({ tool_cost_brush: 80, helper_income_mul: 2, furniture_cost_mul: 2, tool_level_cost_mul: 0.5, golden_every: 6, golden_mul: 10, offline_cap_hours: 4, offline_cap_max_hours: 5, offline_cap_furniture_hours: 2 });
    expect(toolPrice(s, toolById('brush'))).toBe(80);
    s.economy.coins = 79;
    expect(buyTool(s, 'brush').ok).toBe(false);
    s.economy.coins = 80;
    expect(buyTool(s, 'brush')).toMatchObject({ ok: true, cost: 80 });
    expect(helperIncome(s)).toBeCloseTo(rate * 2);
    expect(furnitureCost('bench', 1).shine).toBe(chair * 2);
    expect(toolLevelCost(toolById('brush'), 1)).toBe(level / 2);
    expect(itemPrice(itemById('vase'), 'common', true)).toBe(price * 2);
    expect(offlineCapSeconds(0)).toBe(4 * 3600);
    expect(offlineCapSeconds(1)).toBe(5 * 3600);
    let golden = 0;
    for (let i = 0; i < 60 * 20; i++) if (drawGolden(s)) golden++;
    expect(golden).toBeGreaterThanOrEqual(199); // one in 6, a bag of the old size may lose its own
    expect(golden).toBeLessThanOrEqual(201);
    expect(remoteValues().taken).toHaveLength(9);
  });

  it('a generous balance opens the album faster in the model — the whole economy reads it', () => {
    const cards = () => simulateEconomy(PLAYER_PROFILES[1], 1, 3).days.at(-1)!.cards;
    const before = cards();
    applyRemote({ item_price_mul: 3, tool_level_cost_mul: 0.3 });
    expect(cards()).toBeGreaterThanOrEqual(before);
  });
});
