import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPACE, TYPE, cssVars, sizeAt } from '../src/ui/typo';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

describe('screen base: sizes (2.1)', () => {
  it('thresholds at 360 px, as in Glowtrail', () => {
    expect(TYPE).toEqual({ caption: 13, body: 16, number: 22, title: 26 });
    expect(SPACE).toEqual({ pad: 24, gap: 12, card: 16 });
    for (const v of [...Object.values(TYPE), ...Object.values(SPACE)]) expect(sizeAt(v, 360)).toBe(v);
  });

  it('never below the threshold on narrow screens, capped on wide ones', () => {
    expect(sizeAt(16, 320)).toBe(16);
    expect(sizeAt(16, 375)).toBeCloseTo(16.67, 2);
    expect(sizeAt(16, 430)).toBe(18);
    expect(sizeAt(16, 1000)).toBe(18);
  });

  it('style.css declares every variable with the value typo.ts computes', () => {
    for (const [name, value] of Object.entries(cssVars())) {
      const m = css.match(new RegExp(`${name}:\\s*([^;]+);`));
      expect(m?.[1].trim(), name).toBe(value);
    }
  });

  it('no hard-coded font size below the caption threshold in style.css', () => {
    const small = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => +m[1]).filter((v) => v < TYPE.caption);
    expect(small).toEqual([]);
  });

  it('header and bottom panels respect the safe area', () => {
    expect(css).toMatch(/--safe-t:\s*env\(safe-area-inset-top/);
    expect(css).toMatch(/--safe-b:\s*env\(safe-area-inset-bottom/);
  });
});

describe('?safe= override for layout checks', () => {
  it('parses top,bottom and ignores anything else', async () => {
    const { parseSafe } = await import('../src/ui/safeArea');
    expect(parseSafe('?safe=47,34')).toEqual({ top: 47, bottom: 34 });
    expect(parseSafe('?lang=en&safe=0,21')).toEqual({ top: 0, bottom: 21 });
    expect(parseSafe('?safe=47')).toBeNull();
    expect(parseSafe('?safe=a,b')).toBeNull();
    expect(parseSafe('')).toBeNull();
  });
});
