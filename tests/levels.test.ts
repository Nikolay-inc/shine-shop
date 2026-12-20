// 5.2: tool levels and four helpers — the next tool stays the big step, the widget shows the strongest helper.
import { describe, expect, it } from 'vitest';
import {
  HELPERS, TOOLS, TOOL_MAX_LEVEL, activeTool, buyTool, createState, helperRate, leveledTool, newestTool,
  strongestHelper, toolById, toolLevel, toolLevelCost, toolPower, upgradeOptions, upgradeTool,
} from '../src/core';
import { SaveService } from '../src/core/save';

describe('tool levels (5.2)', () => {
  it('every chain tool has 5 levels; radius and strength grow, the cost grows', () => {
    expect(TOOL_MAX_LEVEL).toBe(5);
    for (const t of TOOLS) {
      for (let l = 2; l <= TOOL_MAX_LEVEL; l++) {
        const a = leveledTool(t, l - 1), b = leveledTool(t, l);
        expect(b.radius).toBeGreaterThan(a.radius);
        expect(b.strength).toBeGreaterThan(a.strength);
        expect(toolLevelCost(t, l)).toBeGreaterThan(toolLevelCost(t, l - 1));
      }
      expect(toolLevelCost(t, TOOL_MAX_LEVEL)).toBe(Infinity);
      expect(leveledTool(t, 1)).toBe(t);
    }
  });
  it('the next tool at level 1 beats the previous one at its top level (buying it stays a milestone)', () => {
    for (let i = 1; i < TOOLS.length; i++)
      expect(toolPower(TOOLS[i])).toBeGreaterThan(toolPower(leveledTool(TOOLS[i - 1], TOOL_MAX_LEVEL)));
  });
  it('the putty brush has no levels', () => {
    expect(toolLevelCost(toolById('putty'), 1)).toBe(Infinity);
  });
  it('only the newest owned tool goes up; coins are spent; the tool in hand is not changed', () => {
    const s = createState(1);
    s.economy.coins = 1e6;
    expect(upgradeTool(s, 'brush')).toEqual({ ok: false, reason: 'locked' });
    expect(upgradeTool(s, 'sponge')).toMatchObject({ ok: true, level: 2, cost: TOOLS[0].levelCost });
    expect(toolLevel(s, 'sponge')).toBe(2);
    expect(activeTool(s).strength).toBeGreaterThan(TOOLS[0].strength);
    buyTool(s, 'brush');
    expect(newestTool(s).id).toBe('brush');
    expect(upgradeTool(s, 'sponge')).toEqual({ ok: false, reason: 'locked' });
    s.tool = 'sponge';
    expect(upgradeTool(s, 'brush').ok).toBe(true);
    expect(s.tool).toBe('sponge');
    expect(activeTool(s).strength).toBe(leveledTool(TOOLS[0], 2).strength);
    for (let l = 3; l <= TOOL_MAX_LEVEL; l++) expect(upgradeTool(s, 'brush').ok).toBe(true);
    expect(upgradeTool(s, 'brush')).toEqual({ ok: false, reason: 'max' });
  });
  it('not enough coins → nothing changes', () => {
    const s = createState(1);
    s.economy.coins = TOOLS[0].levelCost - 1;
    expect(upgradeTool(s, 'sponge')).toEqual({ ok: false, reason: 'coins' });
    expect(toolLevel(s, 'sponge')).toBe(1);
    expect(s.economy.coins).toBe(TOOLS[0].levelCost - 1);
  });
  it('the sim offers the next level of the newest tool only', () => {
    const s = createState(1);
    s.toolsOwned = ['sponge', 'brush'];
    const lv = upgradeOptions(s).filter((u) => u.kind === 'level');
    expect(lv).toEqual([{ kind: 'level', id: 'brush', level: 2, cost: TOOLS[1].levelCost }]);
  });
  it('levels survive a save and a load', () => {
    const kv = new Map<string, string>();
    const store = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) };
    const svc = new SaveService(store);
    const { data } = svc.load();
    data.state.toolLevels.sponge = 3;
    svc.save(data);
    expect(new SaveService(store).load().data.state.toolLevels).toEqual({ sponge: 3 });
  });
});

describe('four helpers (5.2)', () => {
  it('bench, ultrasonic bath, robot polisher, sandblast cabinet — each dearer and stronger', () => {
    expect(HELPERS.map((h) => h.id)).toEqual(['bench', 'bath', 'polisher', 'blaster']);
    for (let i = 1; i < HELPERS.length; i++) {
      expect(HELPERS[i].unlockCost).toBeGreaterThan(HELPERS[i - 1].unlockCost);
      expect(HELPERS[i].baseRate).toBeGreaterThan(HELPERS[i - 1].baseRate);
    }
  });
  it('the widget shows the helper that earns the most now, not the last one bought', () => {
    expect(strongestHelper({})).toBeNull();
    expect(strongestHelper({ bench: 1 })!.id).toBe('bench');
    expect(strongestHelper({ bench: 1, bath: 1 })!.id).toBe('bath');
    // a high-level bench beats a fresh bath
    const lv = { bench: 12, bath: 1 };
    expect(helperRate(HELPERS[0], 12)).toBeGreaterThan(helperRate(HELPERS[1], 1));
    expect(strongestHelper(lv)!.id).toBe('bench');
  });
});
