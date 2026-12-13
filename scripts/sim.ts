// Simulation of the first 2 hours of play: when the player gets each tool, helper and album card.
// npm run sim            — timeline for one seed + summary over many seeds
// npm run sim -- --check — exit 1 if a pacing target fails: a purchase every 1–3 min in the first 15 min,
//                          a new album card at least every 4 min in the first hour (4.3)
import {
  HELPERS, ITEMS, ITEM_OVERHEAD_SECONDS, TURN_SECONDS, POLISH_FROM, POLISH_SECONDS, POLISH_SIM_ITEMS, POLISH_SIM_SHARE, SPECIAL_TOOLS, canPolish, setPolish, TOOLS, buyHelper, specialAvailable, buyTool, cleanSeconds, completeItem, createState,
  helperCost, introErrors, introSequenceErrors, itemById, sellCurrent, startNextItem, tickHelpers, toolById,
  totalHelperRate, type GameState,
} from '../src/core';
import { hasKey, tk } from '../src/i18n';

/** Names in Russian (the default locale): the sim report is for the developer. */
const name = (kind: 'tool' | 'helper', id: string) => tk(`${kind}.${id}`);

const DURATION = 2 * 3600;
const TARGET_WINDOW = 15 * 60;
/** New album cards: no gap longer than this in the first CARD_WINDOW seconds (4.3). */
const CARD_WINDOW = 3600;
const CARD_MAX_GAP = 240;
const MIN_GAP = 60;
const MAX_GAP = 180;

interface Purchase {
  t: number;
  what: string;
  cost: number;
  kind: 'tool' | 'helper';
}

interface Option {
  what: string;
  kind: 'tool' | 'helper';
  cost: number;
  buy: () => boolean;
}

function options(s: GameState): Option[] {
  const out: Option[] = [];
  const nextTool = TOOLS.find((t) => !s.toolsOwned.includes(t.id));
  if (nextTool) out.push({ what: name('tool', nextTool.id), kind: 'tool', cost: nextTool.cost, buy: () => buyTool(s, nextTool.id).ok });
  for (const sp of SPECIAL_TOOLS) {
    if (s.toolsOwned.includes(sp.id) || !specialAvailable(sp, s.restored)) continue;
    out.push({ what: name('tool', sp.id), kind: 'tool', cost: sp.cost, buy: () => buyTool(s, sp.id).ok });
  }
  for (const h of HELPERS) {
    const lvl = s.helpers[h.id] ?? 0;
    const cost = helperCost(h, lvl);
    if (!isFinite(cost)) continue;
    out.push({ what: lvl === 0 ? name('helper', h.id) : `${name('helper', h.id)} ур.${lvl + 1}`, kind: 'helper', cost, buy: () => buyHelper(s, h.id).ok });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

export interface Card {
  t: number;
  id: string;
  /** Restored count when the card came. */
  n: number;
}

export function simulate(seed: number, duration = DURATION) {
  const s = createState(seed);
  const purchases: Purchase[] = [];
  let t = 0;
  let items = 0;
  let golden = 0;
  let polished = 0;
  const sequence: string[] = [];
  const cards: Card[] = [];
  /** Every 10 minutes: restored items, cards, coins earned, helper income. */
  const timeline: { t: number; items: number; cards: number; purchases: number; earned: number; rate: number }[] = [];
  while (t < duration) {
    const cur = startNextItem(s);
    sequence.push(cur.itemId);
    if (cur.golden) golden++;
    // cracks take time only once the putty brush is bought (before that they do not count)
    const dur = cleanSeconds(itemById(cur.itemId), toolById(s.tool), s.toolsOwned) + ITEM_OVERHEAD_SECONDS + TURN_SECONDS;
    // time over the item's layers (cleanSeconds sums them); helpers work while the player cleans
    for (let left = dur; left > 0; left -= 1) tickHelpers(s, Math.min(1, left));
    const { isNew } = completeItem(s);
    // polishing (from item POLISH_FROM): the average player polishes every other item, almost fully
    let polishT = 0;
    if (canPolish(cur.n) && polished < (items + 1 - (POLISH_FROM - 1)) * POLISH_SIM_ITEMS) {
      setPolish(s, POLISH_SIM_SHARE);
      polishT = POLISH_SECONDS * POLISH_SIM_SHARE;
      for (let left = polishT; left > 0; left -= 1) tickHelpers(s, Math.min(1, left));
      polished++;
    }
    t += dur + polishT;
    if (isNew) cards.push({ t, id: cur.itemId, n: s.restored });
    sellCurrent(s);
    items++;
    // greedy: buy the cheapest available upgrade while affordable
    for (;;) {
      const opt = options(s)[0];
      if (!opt || opt.cost > s.economy.coins || !opt.buy()) break;
      purchases.push({ t, what: opt.what, cost: opt.cost, kind: opt.kind });
    }
    while (timeline.length < Math.floor(t / 600)) {
      timeline.push({ t: (timeline.length + 1) * 600, items, cards: cards.length, purchases: purchases.length, earned: s.stats.coinsEarned, rate: totalHelperRate(s.helpers) });
    }
  }
  return { purchases, items, golden, state: s, sequence, polished, cards, timeline };
}

/** New album cards in the first hour: the longest wait (from the start, between cards, until the end of the hour). */
export function cardGaps(cards: Card[], window = CARD_WINDOW): { ok: boolean; max: number; count: number } {
  const times = [0, ...cards.filter((c) => c.t <= window).map((c) => c.t), window];
  const max = Math.max(...times.slice(1).map((x, i) => x - times[i]));
  return { ok: max <= CARD_MAX_GAP, max, count: times.length - 2 };
}

const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function gapsIn(purchases: Purchase[], window: number): number[] {
  const times = [0, ...purchases.filter((p) => p.t <= window).map((p) => p.t)];
  const gaps = times.slice(1).map((x, i) => x - times[i]);
  const lastT = times[times.length - 1];
  if (window - lastT > 0) gaps.push(window - lastT); // open gap until the end of the window
  return gaps;
}

function meetsTarget(purchases: Purchase[]): { ok: boolean; gaps: number[]; mean: number } {
  const gaps = gapsIn(purchases.filter((p) => p.t <= TARGET_WINDOW), TARGET_WINDOW);
  const closed = gaps.slice(0, -1);
  const mean = closed.reduce((a, b) => a + b, 0) / Math.max(1, closed.length);
  // no wait longer than 3 min, and on average one purchase per 1–3 min
  const ok = gaps.every((g) => g <= MAX_GAP) && mean >= MIN_GAP && mean <= MAX_GAP;
  return { ok, gaps, mean };
}

const isMain = process.argv[1]?.endsWith('sim.ts');
if (isMain) {
  const check = process.argv.includes('--check');
  const seed = 42;
  const run = simulate(seed);
  console.log(`\nShine Shop — симуляция 2 часов игры (seed ${seed}); покупки первых 30 минут\n`);
  console.log(' время  | покупка                      |  цена | доход помощников');
  console.log('--------+------------------------------+-------+-----------------');
  const s2 = createState(seed);
  for (const p of run.purchases.filter((x) => x.t <= 1800)) {
    // recompute helper rate after this purchase for display
    if (p.kind === 'helper') {
      const h = HELPERS.find((x) => p.what.startsWith(name('helper', x.id)))!;
      s2.helpers[h.id] = (s2.helpers[h.id] ?? 0) + 1;
    }
    console.log(` ${mmss(p.t)}  | ${p.what.padEnd(28)} | ${String(p.cost).padStart(5)} | ${totalHelperRate(s2.helpers).toFixed(1)} мон/с`);
  }
  const first = (name: string) => run.purchases.find((p) => p.what === name && p.t <= 1800);
  console.log('\nКогда игрок получает:');
  for (const tool of TOOLS.slice(1)) {
    const n = name('tool', tool.id);
    console.log(`  ${n.padEnd(26)} ${first(n) ? mmss(first(n)!.t) : 'позже 30:00'}`);
  }
  for (const h of HELPERS) {
    const n = name('helper', h.id);
    console.log(`  ${n.padEnd(26)} ${first(n) ? mmss(first(n)!.t) : 'позже 30:00'}`);
  }
  const { ok, gaps, mean } = meetsTarget(run.purchases);
  const in15 = run.purchases.filter((p) => p.t <= TARGET_WINDOW).length;
  console.log(`\nПредметов восстановлено: ${run.items}, золотых находок: ${run.golden}, отполировано: ${run.polished}`);
  console.log(`Монет в конце: ${Math.floor(run.state.economy.coins)}, доход помощников: ${totalHelperRate(run.state.helpers).toFixed(1)} мон/с`);
  console.log(`Первые 15 минут: ${in15} покупок, интервалы (с): ${gaps.map((g) => Math.round(g)).join(', ')}`);
  console.log(`Средний интервал: ${Math.round(mean)} с, максимальный: ${Math.round(Math.max(...gaps))} с`);
  console.log(`Цель «покупка каждые 1–3 мин»: ${ok ? 'ВЫПОЛНЕНА' : 'НЕ ВЫПОЛНЕНА'}`);
  const cg = cardGaps(run.cards);
  console.log(`\nКарточки альбома за 2 часа: ${run.cards.length} из ${ITEMS.length}; в первый час ${cg.count}, самая долгая пауза ${mmss(cg.max)}`);
  console.log(`Цель «новая карточка не реже раза в 4 мин в первый час»: ${cg.ok ? 'ВЫПОЛНЕНА' : 'НЕ ВЫПОЛНЕНА'}`);
  console.log('\n| Время | Восстановлено | Карточки | Покупки | Заработано монет | Помощники, мон/с |');
  console.log('|---|---|---|---|---|---|');
  for (const r of run.timeline) console.log(`| ${r.t / 60} мин | ${r.items} | ${r.cards} | ${r.purchases} | ${Math.round(r.earned)} | ${r.rate.toFixed(1)} |`);
  console.log('\nКогда приходят карточки (мин:с — предмет, № восстановленного):');
  const line: string[] = [];
  for (const c of run.cards) line.push(`${mmss(c.t)} ${tk(`item.${c.id}`)} (${c.n})`);
  console.log('  ' + line.join(' · '));

  // robustness over many seeds (rarity / golden luck changes income)
  const N = 200;
  let pass = 0;
  let maxGapWorst = 0;
  let cardPass = 0;
  let cardWorst = 0;
  const cardCounts: number[] = [];
  // new layers: never before their intro item, and each has a tutorial (static rules + real runs)
  const introProblems = new Set(introErrors(undefined, undefined, hasKey));
  for (const e of introSequenceErrors(run.sequence)) introProblems.add(`seed ${seed}: ${e}`);
  for (let i = 0; i < N; i++) {
    const sim = simulate(1000 + i);
    const r = meetsTarget(sim.purchases);
    if (r.ok) pass++;
    maxGapWorst = Math.max(maxGapWorst, ...r.gaps);
    const c = cardGaps(sim.cards);
    if (c.ok) cardPass++;
    cardWorst = Math.max(cardWorst, c.max);
    cardCounts.push(sim.cards.length);
    for (const e of introSequenceErrors(sim.sequence)) introProblems.add(e);
  }
  console.log(`По ${N} сидам: цель выполнена в ${pass}/${N}, худший интервал ${Math.round(maxGapWorst)} с`);
  cardCounts.sort((a, b) => a - b);
  console.log(`По ${N} сидам: карточки — цель выполнена в ${cardPass}/${N}, худшая пауза в первый час ${mmss(cardWorst)}; за 2 часа ${cardCounts[0]}…${cardCounts[N - 1]} (медиана ${cardCounts[N >> 1]})`);
  console.log(introProblems.size ? `Знакомство со слоями — ошибки:\n  ${[...introProblems].join('\n  ')}\n` : 'Знакомство со слоями: OK\n');
  if (check && (!ok || !cg.ok || pass / N < 0.9 || cardPass / N < 0.9 || introProblems.size)) {
    console.error(introProblems.size ? 'Layer intro check failed' : !cg.ok || cardPass / N < 0.9 ? 'Album card pacing check failed' : 'Pacing check failed');
    process.exit(1);
  }
}
