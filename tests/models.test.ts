import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEMS, PRELOAD_ITEMS, preloadItems } from '../src/core';

const manifest = JSON.parse(readFileSync(new URL('../public/models/manifest.json', import.meta.url), 'utf8')).models as Record<string, { dimsCm: number[]; tris: number; license: string }>;

describe('items and models (4.1)', () => {
  it('60 items, each with a CC0 model in the manifest, unique ids', () => {
    expect(ITEMS).toHaveLength(60);
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(60);
    for (const it of ITEMS) {
      expect(it.model && manifest[it.model], it.id).toBeTruthy();
      expect(manifest[it.model!].license, it.id).toBe('CC0');
    }
  });
  it('no model is used twice except the sets (tea set, goblets)', () => {
    const uses = new Map<string, number>();
    for (const it of ITEMS) if (!it.nodes) uses.set(it.model!, (uses.get(it.model!) ?? 0) + 1);
    expect([...uses].filter(([, n]) => n > 1)).toEqual([]);
  });
  it('size label matches the model', () => {
    for (const it of ITEMS.slice(26)) expect(it.sizeCm, it.id).toBe(Math.max(...manifest[it.model!].dimsCm));
  });
  it('every single-item model is at most 15k triangles', () => {
    for (const it of ITEMS) if (!it.nodes) expect(manifest[it.model!].tris, it.id).toBeLessThanOrEqual(15000);
  });
});

describe('lazy loading (4.1)', () => {
  const ids = (r: number) => preloadItems(r).map((i) => i.id);
  const byUnlock = [...ITEMS].sort((a, b) => a.unlockAt - b.unlockAt).map((i) => i.id);
  it('at the start only the first 8 items', () => {
    expect(PRELOAD_ITEMS).toBe(8);
    expect(ids(0)).toEqual(byUnlock.slice(0, 8));
  });
  it('later: the newest unlocked and the next to unlock', () => {
    for (const r of [5, 20, 40, 90, 150]) {
      const list = preloadItems(r);
      expect(list).toHaveLength(8);
      const next = ITEMS.filter((i) => i.unlockAt > r).sort((a, b) => a.unlockAt - b.unlockAt)[0];
      if (next) expect(list).toContain(next);
      expect(list.some((i) => i.unlockAt <= r)).toBe(true);
    }
  });
  it('at the end the last 8', () => {
    expect(ids(10000)).toEqual(byUnlock.slice(-8));
  });
});
