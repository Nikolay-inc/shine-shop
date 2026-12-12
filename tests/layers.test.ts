import { describe, expect, it } from 'vitest';
import {
  BASE_CLEAN_SECONDS, ITEMS, LAYERS, RUST_WEIGHT, cleanSeconds, createState, introErrors, introItemAt, introSequenceErrors,
  itemById, itemLayers, layerRate, startNextItem, toolById, toolPower, type ItemDef, type LayerDef,
} from '../src/core';

const web: LayerDef = { id: 'web', mask: 1, channel: 0, tools: { sponge: 1 }, gesture: 'swipe', kind: 'spot', weight: 0.15, effort: 0.5, usesPower: false, from: 12 };
const item = (id: string, unlockAt: number, layers: ItemDef['layers'], intro?: ItemDef['intro']): ItemDef =>
  ({ id, price: 10, layers, unlockAt, sizeCm: 10, shape: 'cup', look: 'clay', ...(intro ? { intro } : {}) });

describe('layers', () => {
  it('dust and rust go through the layer framework with the old numbers', () => {
    const sponge = toolById('sponge');
    const brush = toolById('brush');
    expect(layerRate('dust', sponge)).toBe(1);
    expect(layerRate('rust', sponge)).toBeLessThan(0.2);
    expect(layerRate('rust', brush)).toBe(1);
    // the formula before the framework, for every item and tool
    for (const it of ITEMS) for (const t of [sponge, brush, toolById('washer'), toolById('laser')]) {
      const p = toolPower(t);
      const rr = t.id === 'sponge' ? 0.12 : 1;
      const old = (BASE_CLEAN_SECONDS * it.layers.dust) / p + (BASE_CLEAN_SECONDS * (it.layers.rust ?? 0) * RUST_WEIGHT) / (p * rr);
      expect(cleanSeconds(it, t)).toBe(old);
    }
  });

  it('itemLayers lists only the layers an item has', () => {
    expect(itemLayers(itemById('watch')).map((l) => l.id)).toEqual(['dust']);
    expect(itemLayers(itemById('pliers')).map((l) => l.id)).toEqual(['dust', 'rust']);
  });

  it('the real config has no intro problems', () => {
    expect(introErrors()).toEqual([]);
  });

  it('catches a layer shown before its intro item, a missing intro item or tutorial text, a heavy intro', () => {
    const layers = [...LAYERS, web];
    expect(introErrors(ITEMS, layers).some((e) => /needs exactly one intro item/.test(e))).toBe(true);
    const intro = item('goblet2', 11, { dust: 0.6, web: 1 } as ItemDef['layers'], 'web');
    expect(introErrors([...ITEMS, intro], layers)).toEqual([]);
    expect(introErrors([...ITEMS, intro], layers, () => false).some((e) => /no tutorial card text intro\.web/.test(e))).toBe(true);
    const early = item('early', 3, { dust: 1, web: 0.5 } as ItemDef['layers']);
    expect(introErrors([...ITEMS, intro, early], layers).some((e) => /early can appear as #4, before #12/.test(e))).toBe(true);
    const heavy = item('heavy', 11, { dust: 1.4, rust: 0.3, web: 1 } as ItemDef['layers'], 'web');
    const errs = introErrors([...ITEMS, heavy], layers);
    expect(errs.some((e) => /heavy dust/.test(e))).toBe(true);
    expect(errs.some((e) => /also has rust/.test(e))).toBe(true);
    const wrongAt = item('late', 13, { dust: 0.6, web: 1 } as ItemDef['layers'], 'web');
    expect(introErrors([...ITEMS, wrongAt], layers).some((e) => /must be 11/.test(e))).toBe(true);
    // a gesture other than rubbing cannot be taught on the first item
    expect(introErrors(ITEMS, [...LAYERS, { ...web, from: 1 }]).some((e) => /needs its own intro item/.test(e))).toBe(true);
  });

  it('checks real sequences: the first item with a layer must be its intro item', () => {
    const layers = [...LAYERS, web];
    const intro = item('goblet2', 11, { dust: 0.6, web: 1 } as ItemDef['layers'], 'web');
    const later = item('jug2', 15, { dust: 1, web: 0.5 } as ItemDef['layers']);
    const all = [...ITEMS, intro, later];
    const seq = (at: number, id: string) => Array.from({ length: 20 }, (_, i) => (i + 1 === at ? id : 'watch'));
    expect(introSequenceErrors(seq(12, 'goblet2'), all, layers)).toEqual([]);
    expect(introSequenceErrors(seq(12, 'jug2'), all, layers).length).toBeGreaterThan(0);
    expect(introSequenceErrors(seq(5, 'goblet2'), all, layers).length).toBeGreaterThan(0);
  });

  it('no intro items yet: the item sequence is the random pick as before', () => {
    for (let n = 1; n <= 200; n++) expect(introItemAt(n)).toBeNull();
    const s = createState(7);
    for (let i = 0; i < 30; i++) {
      const c = startNextItem(s);
      expect(c.n).toBe(i + 1);
      s.restored++;
    }
  });
});
