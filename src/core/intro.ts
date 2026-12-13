// Rules for introducing new things to the player (docs/PLAN.md, «Новые слои реставрации и обучение новичка»):
// each layer appears no earlier than its intro item, and anything beyond rubbing has a tutorial (card + hand).
// Checked statically here and on real sim runs (scripts/sim.ts --check = npm run verify).
import { ITEMS, LAYERS, POLISH_FROM, SPECIAL_TOOLS, TOOLS, type IntroId, type ItemDef, type LayerDef } from './config';

/** On the intro item only light dust may come with the new layer. */
export const INTRO_MAX_DUST = 0.8;

/** Tutorial card text key for a layer (src/i18n): one line, one highlighted word. */
export const introKey = (id: IntroId) => `intro.${id}`;

/** Layers that need a tutorial of their own: everything that is not rubbed (the first item's hand teaches rubbing). */
export const needsIntro = (l: LayerDef) => l.from > 1 || l.gesture !== 'rub';

/**
 * Static problems with the intro setup. `hasText(key)` — whether the card text exists (src/i18n).
 * Items appear by `unlockAt` (restored count), so item number n = unlockAt + 1 is the first one it can be.
 */
export function introErrors(items: readonly ItemDef[] = ITEMS, layers: readonly LayerDef[] = LAYERS, hasText: (key: string) => boolean = () => true): string[] {
  const errors: string[] = [];
  const toolIds = new Set([...TOOLS, ...SPECIAL_TOOLS].map((t) => t.id));
  for (const l of layers) {
    for (const id of Object.keys(l.tools)) if (!toolIds.has(id)) errors.push(`layer ${l.id}: unknown tool ${id}`);
    if (!Object.values(l.tools).some((v) => v > 0)) errors.push(`layer ${l.id}: no tool removes it`);
    if (l.from < 1) errors.push(`layer ${l.id}: from must be ≥ 1`);
    if (l.gesture !== 'rub' && l.from <= 1) errors.push(`layer ${l.id}: gesture ${l.gesture} needs its own intro item (from > 1)`);
    const intros = items.filter((i) => i.intro === l.id);
    if (!needsIntro(l)) {
      if (intros.length) errors.push(`layer ${l.id}: taught on the first item, no intro item expected (${intros.map((i) => i.id)})`);
    } else {
      if (intros.length !== 1) errors.push(`layer ${l.id}: needs exactly one intro item, has ${intros.length}`);
      if (!hasText(introKey(l.id))) errors.push(`layer ${l.id}: no tutorial card text ${introKey(l.id)}`);
      const intro = intros[0];
      if (intro) {
        if (intro.unlockAt !== l.from - 1) errors.push(`layer ${l.id}: intro item ${intro.id} unlocks at ${intro.unlockAt}, must be ${l.from - 1} (item #${l.from})`);
        if (!(intro.layers[l.id] ?? 0)) errors.push(`layer ${l.id}: intro item ${intro.id} does not have the layer`);
        if (intro.layers.dust > INTRO_MAX_DUST) errors.push(`layer ${l.id}: intro item ${intro.id} has heavy dust ${intro.layers.dust} (max ${INTRO_MAX_DUST})`);
        for (const other of layers) if (other.id !== 'dust' && other.id !== l.id && (intro.layers[other.id] ?? 0) > 0) errors.push(`layer ${l.id}: intro item ${intro.id} also has ${other.id}`);
      }
    }
    // no item shows the layer before item number `from`
    for (const it of items) if ((it.layers[l.id] ?? 0) > 0 && it.unlockAt + 1 < l.from) errors.push(`layer ${l.id}: item ${it.id} can appear as #${it.unlockAt + 1}, before #${l.from}`);
  }
  for (const it of items) if (it.intro && it.intro !== 'polish' && !layers.some((l) => l.id === it.intro)) errors.push(`item ${it.id}: intro of unknown ${it.intro}`);
  // polishing (not a layer): one light intro item at number POLISH_FROM, with its card
  const pol = items.filter((i) => i.intro === 'polish');
  if (pol.length !== 1) errors.push(`polish: needs exactly one intro item, has ${pol.length}`);
  if (!hasText(introKey('polish'))) errors.push(`polish: no tutorial card text ${introKey('polish')}`);
  for (const p of pol) {
    if (p.unlockAt !== POLISH_FROM - 1) errors.push(`polish: intro item ${p.id} unlocks at ${p.unlockAt}, must be ${POLISH_FROM - 1} (item #${POLISH_FROM})`);
    if (p.layers.dust > INTRO_MAX_DUST) errors.push(`polish: intro item ${p.id} has heavy dust ${p.layers.dust} (max ${INTRO_MAX_DUST})`);
    for (const l of layers) if (l.id !== 'dust' && (p.layers[l.id] ?? 0) > 0) errors.push(`polish: intro item ${p.id} also has ${l.id}`);
  }
  // two intros on the same item number cannot both be forced
  const nums = items.filter((i) => i.intro).map((i) => i.unlockAt + 1);
  if (new Set(nums).size !== nums.length) errors.push('two intro items share an item number');
  return errors;
}

/**
 * Checks a real sequence of items (item ids in the order the player got them): each layer first shows up on its
 * intro item at item number `from` (or, for rubbed layers taught on item 1, never before `from`).
 */
export function introSequenceErrors(sequence: readonly string[], items: readonly ItemDef[] = ITEMS, layers: readonly LayerDef[] = LAYERS): string[] {
  const errors: string[] = [];
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const l of layers) {
    const n = sequence.findIndex((id) => (byId.get(id)?.layers[l.id] ?? 0) > 0) + 1;
    if (!n) continue;
    if (n < l.from) errors.push(`layer ${l.id} first appeared on item #${n} (${sequence[n - 1]}), before #${l.from}`);
    if (needsIntro(l) && byId.get(sequence[n - 1])?.intro !== l.id) errors.push(`layer ${l.id} first appeared on ${sequence[n - 1]}, not on its intro item`);
  }
  // polishing is first offered on item POLISH_FROM: that must be its intro item
  const at = sequence[POLISH_FROM - 1];
  if (at && byId.get(at)?.intro !== 'polish') errors.push(`polishing first offered on ${at} (#${POLISH_FROM}), not on its intro item`);
  return errors;
}
