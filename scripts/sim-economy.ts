// Economy over 14 days (5.1): three players (weak 10 min / 2 sessions a day, average 25 / 3, strong 60 / 4) with
// offline income between sessions — see src/core/economyModel.ts.
// npm run sim-economy             — report for seed 42 (markdown tables for docs/REPORT.md) + summary over many seeds
// npm run sim-economy -- --check  — exit 1 if a target fails (ECON_TARGETS: first-hour waits, cards by day 14, the wall)
import {
  COLLECTIONS, ECON_DAYS, ECON_TARGETS, HALLS, hallFurniture, ITEMS, PLAYER_PROFILES, SPECIAL_TOOLS, TOOLS, TOOL_MAX_LEVEL, HELPERS, checkTargets, simulateEconomy,
  type EconEvent, type EconRun, type TargetCheck,
} from '../src/core';
import { REP_MAX_TIER } from '../src/core/orders';
import { tk } from '../src/i18n';

const check = process.argv.includes('--check');
const SEED = 42;
const SEEDS = 100;
const PNAME = { weak: 'Слабый', average: 'Средний', strong: 'Сильный' } as const;

const mm = (sec: number) => `${Math.round(sec / 60)} мин`;
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const hours = (sec: number) => `${(sec / 3600).toFixed(1)} ч`;
const num = (n: number) => Math.round(n).toLocaleString('ru-RU');
/** "день 3 · 41 мин игры" */
const when = (e: EconEvent | undefined) => (e ? `д. ${e.day} · ${mm(e.play)}` : '—');

const runs = PLAYER_PROFILES.map((p) => simulateEconomy(p, SEED));

console.log(`\nShine Shop — экономика на ${ECON_DAYS} дней (seed ${SEED})\n`);
for (const r of runs) {
  const p = PLAYER_PROFILES.find((x) => x.id === r.profile)!;
  const last = r.days[r.days.length - 1];
  const buys = r.events.filter((e) => e.kind !== 'card' && e.kind !== 'collection');
  const lastBuy = buys[buys.length - 1];
  console.log(
    `${PNAME[r.profile]} (${p.minutesPerDay} мин в день, ${p.sessions.length} сессии): ${last.items} предметов, карточек ${r.cards}/${ITEMS.length}, ` +
      `блеска ${num(last.shine)}, монет заработано ${num(last.coinsEarned)} (офлайн ${num(last.coinsOffline)}); ` +
      `пауза в первый час ${mmss(r.firstHourGap)}, самая долгая без нового ${hours(r.wall.seconds)}; ` +
      `покупок ${buys.length}, последняя — ${when(lastBuy)}`,
  );
}

// when each thing becomes available
const first = (r: EconRun, f: (e: EconEvent) => boolean) => r.events.find(f);
const rows: [string, (r: EconRun) => EconEvent | undefined][] = [];
for (const t of TOOLS.slice(1)) rows.push([tk(`tool.${t.id}`), (r) => first(r, (e) => e.kind === 'tool' && e.id === t.id)]);
for (const t of TOOLS) rows.push([`${tk(`tool.${t.id}`)}, ур. ${TOOL_MAX_LEVEL}`, (r) => first(r, (e) => e.kind === 'level' && e.id === t.id && e.level === TOOL_MAX_LEVEL)]);
for (const t of SPECIAL_TOOLS) rows.push([tk(`tool.${t.id}`), (r) => first(r, (e) => e.kind === 'tool' && e.id === t.id)]);
for (const h of HELPERS) {
  rows.push([tk(`helper.${h.id}`), (r) => first(r, (e) => e.kind === 'helper' && e.id === h.id)]);
  rows.push([`${tk(`helper.${h.id}`)}, ур. ${h.maxLevel}`, (r) => first(r, (e) => e.kind === 'helper' && e.id === h.id && e.level === h.maxLevel)]);
}
for (const it of ITEMS.filter((i) => i.intro)) rows.push([`Новое: ${tk(`intro.${it.intro}`).replace(/<[^>]+>/g, '').slice(0, 40)} (${tk(`item.${it.id}`)})`, (r) => first(r, (e) => e.kind === 'card' && e.id === it.id)]);
// shop furniture (6.1): first piece, each hall restored (every piece at tier 1+), each hall at «Работа мастера»
rows.push(['Мебель: первая ступень', (r) => first(r, (e) => e.kind === 'furniture')]);
rows.push(['Витрины: первый предмет', (r) => first(r, (e) => e.kind === 'display')]);
rows.push(['Заказы: первый выполнен', (r) => first(r, (e) => e.kind === 'order')]);
for (let t = 1; t <= REP_MAX_TIER; t++) rows.push([`Репутация: ступень ${t + 1}`, (r) => first(r, (e) => e.kind === 'rep' && e.id === String(t))]);
for (const h of HALLS) {
  const ids = hallFurniture(h.id).map((f) => f.id);
  const allAt = (tier: number) => (r: EconRun) => {
    const got = new Set<string>();
    return r.events.find((e) => e.kind === 'furniture' && e.level! >= tier && ids.includes(e.id) && (got.add(e.id), got.size === ids.length));
  };
  rows.push([`Зал «${tk(`hall.${h.id}`)}»: всё восстановлено`, allAt(1)]);
  rows.push([`Зал «${tk(`hall.${h.id}`)}»: всё «Работа мастера»`, allAt(3)]);
}
for (const n of [10, 20, 30, 40, 45, 50, 55, 60]) rows.push([`${n}-я карточка`, (r) => r.events.filter((e) => e.kind === 'card')[n - 1]]);
for (const c of COLLECTIONS) rows.push([`Коллекция «${tk(`collection.${c.id}`)}»`, (r) => first(r, (e) => e.kind === 'collection' && e.id === c.id)]);

console.log('\n### Когда что доступно (день · минут игры всего)\n');
console.log(`| Что | ${runs.map((r) => PNAME[r.profile]).join(' | ')} |`);
console.log(`|---|${runs.map(() => '---').join('|')}|`);
for (const [what, f] of rows) console.log(`| ${what} | ${runs.map((r) => when(f(r))).join(' | ')} |`);

for (const r of runs) {
  console.log(`\n### ${PNAME[r.profile]}: по дням\n`);
  console.log('| День | Игра, мин | Предметов | Карточек | Покупок | Монет заработано | из них офлайн | Блеск | Мебель, ступеней | Витрины: предметов, блеск/ч | Заказов, репутация | Помощники, мон/с |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const d of r.days) {
    console.log(`| ${d.day} | ${Math.round(d.playMinutes)} | ${d.items} | ${d.cards} | ${d.purchases} | ${num(d.coinsEarned)} | ${num(d.coinsOffline)} | ${num(d.shine)} | ${d.furniture}/72 | ${d.displayed}, ${d.displayShine.toFixed(1)} | ${d.orders}, ст. ${d.repTier + 1} | ${d.helperRate.toFixed(1)} |`);
  }
}

// many seeds: rarity, golden finds and the random item order change income
const fails: TargetCheck[] = runs.flatMap(checkTargets).filter((c) => !c.ok);
console.log(`\n### По ${SEEDS} сидам\n`);
for (const p of PLAYER_PROFILES) {
  const res = Array.from({ length: SEEDS }, (_, i) => simulateEconomy(p, 1000 + i));
  const checks = res.flatMap(checkTargets);
  const cards = res.map((r) => r.cards).sort((a, b) => a - b);
  const gaps = res.map((r) => r.firstHourGap).sort((a, b) => a - b);
  const walls = res.map((r) => r.wall.seconds).sort((a, b) => a - b);
  const parts = [`карточек к ${ECON_DAYS}-му дню ${cards[0]}…${cards[SEEDS - 1]} (медиана ${cards[SEEDS >> 1]})`, `худшая пауза в первый час ${mmss(gaps[SEEDS - 1])}`, `самая долгая без нового ${hours(walls[SEEDS - 1])}`];
  for (const what of ['firstHourGap', 'cardsDay14', 'wall'] as const) {
    const cs = checks.filter((c) => c.what === what);
    if (!cs.length) continue;
    const pass = cs.filter((c) => c.ok).length;
    parts.push(`${what}: ${pass}/${cs.length}`);
    if (pass / cs.length < ECON_TARGETS.seedShare) fails.push({ profile: p.id, what, ok: false, value: pass / cs.length });
  }
  console.log(`- ${PNAME[p.id]}: ${parts.join('; ')}`);
}

console.log(
  `\nЦели: пауза до покупки или карточки в первый час ≤ ${mmss(ECON_TARGETS.firstHourGap)} (слабый, средний); средний к ${ECON_DAYS}-му дню — ` +
    `${ECON_TARGETS.cardsDay14[0]}–${ECON_TARGETS.cardsDay14[1]} карточек; слабый без нового не дольше ${hours(ECON_TARGETS.wall)}; ` +
    `на ${ECON_TARGETS.seedShare * 100} % сидов.`,
);
console.log(fails.length ? `НЕ ВЫПОЛНЕНО: ${fails.map((f) => `${f.profile} ${f.what} (${f.value})`).join(', ')}` : 'Все цели выполнены');
if (check && fails.length) process.exit(1);
