import { describe, expect, it } from 'vitest';
import {
  BASE_CLEAN_SECONDS, ITEMS, LAYERS, RUST_WEIGHT, cleanSeconds, createState, introErrors, introItemAt, introSequenceErrors,
  itemById, itemLayers, layerRate, startNextItem, toolById, toolPower, type ItemDef, type LayerDef,
} from '../src/core';

// the real crack layer, minus its intro item — for checking the intro rules on it
const crack: LayerDef = LAYERS.find((l) => l.id === 'crack')!;
const ITEMS_NO_CRACK_INTRO = ITEMS.filter((i) => i.intro !== 'crack');
const item = (id: string, unlockAt: number, layers: ItemDef['layers'], intro?: ItemDef['intro']): ItemDef =>
  ({ id, price: 10, layers, unlockAt, sizeCm: 10, shape: 'cup', look: 'clay', collection: 'tea', ...(intro ? { intro } : {}) });

describe('layers', () => {
  it('dust and rust go through the layer framework with the old numbers', () => {
    const sponge = toolById('sponge');
    const brush = toolById('brush');
    expect(layerRate('dust', sponge)).toBe(1);
    expect(layerRate('rust', sponge)).toBeLessThan(0.2);
    expect(layerRate('rust', brush)).toBe(1);
    // the formula before the framework, for every item and tool; cobwebs, stickers and cracks add their own time
    // that does not depend on the tool (a sweep, a pull or a putty stroke takes the same with any)
    for (const it of ITEMS) for (const t of [sponge, brush, toolById('washer'), toolById('laser')]) {
      const p = toolPower(t);
      const rr = t.id === 'sponge' ? 0.12 : 1;
      const old = (BASE_CLEAN_SECONDS * it.layers.dust) / p + (BASE_CLEAN_SECONDS * (it.layers.rust ?? 0) * RUST_WEIGHT) / (p * rr);
      const spot = ['web', 'sticker', 'crack'].reduce((a, id) => a + BASE_CLEAN_SECONDS * (it.layers[id as 'web'] ?? 0) * LAYERS.find((l) => l.id === id)!.effort, 0);
      expect(cleanSeconds(it, t)).toBeCloseTo(old + spot, 9);
      if (!spot) expect(cleanSeconds(it, t)).toBe(old);
      // cracks without the putty brush do not count (they never block the item)
      const noCrack = spot - BASE_CLEAN_SECONDS * (it.layers.crack ?? 0) * crack.effort;
      expect(cleanSeconds(it, t, [])).toBeCloseTo(old + noCrack, 9);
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
    const base = ITEMS_NO_CRACK_INTRO;
    expect(introErrors(base).some((e) => /layer crack: needs exactly one intro item/.test(e))).toBe(true);
    const intro = item('urn', 34, { dust: 0.6, crack: 1 }, 'crack');
    expect(introErrors([...base, intro])).toEqual([]);
    expect(introErrors([...base, intro], LAYERS, () => false).some((e) => /no tutorial card text intro\.crack/.test(e))).toBe(true);
    const early = item('early', 3, { dust: 1, crack: 1 });
    expect(introErrors([...base, intro, early]).some((e) => /early can appear as #4, before #35/.test(e))).toBe(true);
    const heavy = item('heavy', 34, { dust: 1.4, rust: 0.3, crack: 1 }, 'crack');
    const errs = introErrors([...base, heavy]);
    expect(errs.some((e) => /heavy dust/.test(e))).toBe(true);
    expect(errs.some((e) => /also has rust/.test(e))).toBe(true);
    const wrongAt = item('late', 36, { dust: 0.6, crack: 1 }, 'crack');
    expect(introErrors([...base, wrongAt]).some((e) => /must be 34/.test(e))).toBe(true);
    // a gesture other than rubbing cannot be taught on the first item
    expect(introErrors(ITEMS, LAYERS.map((l) => (l.id === 'crack' ? { ...l, from: 1 } : l))).some((e) => /needs its own intro item/.test(e))).toBe(true);
    // the real web layer without its intro item / shown too early
    expect(introErrors(ITEMS.filter((i) => i.id !== 'goblet')).some((e) => /layer web: needs exactly one intro item/.test(e))).toBe(true);
    expect(introErrors([...ITEMS, item('cup2', 5, { dust: 1, web: 0.2 })]).some((e) => /cup2 can appear as #6, before #12/.test(e))).toBe(true);
  });

  it('checks real sequences: the first item with a layer must be its intro item', () => {
    const seq = (pairs: [number, string][]) => Array.from({ length: 30 }, (_, i) => pairs.find(([n]) => n === i + 1)?.[1] ?? 'watch');
    expect(introSequenceErrors(seq([[12, 'goblet'], [20, 'oilcan']]))).toEqual([]);
    expect(introSequenceErrors(seq([[12, 'jug'], [20, 'oilcan']])).some((e) => /web first appeared on jug/.test(e))).toBe(true);
    expect(introSequenceErrors(seq([[5, 'goblet'], [20, 'oilcan']])).some((e) => /web first appeared on item #5/.test(e))).toBe(true);
    expect(introSequenceErrors(seq([[12, 'goblet'], [20, 'teapot']])).some((e) => /sticker first appeared on teapot/.test(e))).toBe(true);
    const seq40 = (pairs: [number, string][]) => Array.from({ length: 40 }, (_, i) => pairs.find(([n]) => n === i + 1)?.[1] ?? 'watch');
    expect(introSequenceErrors(seq40([[12, 'goblet'], [20, 'oilcan'], [35, 'metaljug']]))).toEqual([]);
    expect(introSequenceErrors(seq40([[12, 'goblet'], [20, 'oilcan'], [35, 'horse']])).some((e) => /crack first appeared on horse/.test(e))).toBe(true);
  });

  it('intro items come exactly at their numbers: cobwebs on #12, stickers on #20, cracks on #35, polishing on #50', () => {
    expect(introItemAt(12)?.id).toBe('goblet');
    expect(introItemAt(20)?.id).toBe('oilcan');
    expect(introItemAt(35)?.id).toBe('metaljug');
    expect(introItemAt(50)?.id).toBe('vase');
    for (let n = 1; n <= 200; n++) if (![12, 20, 35, 50].includes(n)) expect(introItemAt(n)).toBeNull();
    for (const seed of [1, 7, 42]) {
      const s = createState(seed);
      for (let i = 0; i < 55; i++) {
        const c = startNextItem(s);
        expect(c.n).toBe(i + 1);
        if (c.n === 12) expect(c.itemId).toBe('goblet');
        if (c.n === 20) expect(c.itemId).toBe('oilcan');
        if (c.n === 35) expect(c.itemId).toBe('metaljug');
        if (c.n === 50) expect(c.itemId).toBe('vase');
        // nothing with a layer shows up before its item number
        const it = itemById(c.itemId);
        if (c.n < 12) expect(it.layers.web ?? 0).toBe(0);
        if (c.n < 20) expect(it.layers.sticker ?? 0).toBe(0);
        if (c.n < 35) expect(it.layers.crack ?? 0).toBe(0);
        s.restored++;
      }
    }
  });
});
