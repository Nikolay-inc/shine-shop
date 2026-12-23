// Static half of npm run i18n-check (also run by tests/i18n.test.ts): the same keys in every language, the same
// placeholders, every plural form the language needs, a text for every data id, no unused keys, no Russian text in
// the code (src/**/*.ts outside src/i18n; comments do not count).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { COLLECTIONS, DECOR_KINDS, DECOR_VARIANTS, HELPERS, ITEMS, LAYERS, RARITIES, SKINS, SPECIAL_TOOLS, TOOLS, WEEKLY_THEMES, TOUR_IDS, tourLeft, AVATARS, introKey, needsIntro } from '../src/core';
import { CUSTOMERS, ORDER_LOOKS } from '../src/core/orders';
import { LANGS, matchBrace, parseForms, table } from '../src/i18n';

/** Placeholder names of a template, plural ones included (sorted, unique). */
export function vars(s: string): string[] {
  const out = new Set<string>();
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '{') continue;
    const end = matchBrace(s, i);
    if (end < 0) {
      out.add('<unbalanced>');
      break;
    }
    const body = s.slice(i + 1, end);
    const pl = /^\s*(\w+)\s*,\s*plural\s*,(.*)$/s.exec(body);
    if (pl) {
      out.add(pl[1]);
      for (const form of Object.values(parseForms(pl[2]))) for (const v of vars(form)) out.add(v);
    } else if (/^\s*\w+\s*$/.test(body)) out.add(body.trim());
    i = end;
  }
  return [...out].sort();
}

/** Plural categories a language uses for whole numbers 0…10 000. */
export function intCategories(lang: string): string[] {
  const pr = new Intl.PluralRules(lang);
  const out = new Set<string>();
  for (let n = 0; n <= 10000; n++) out.add(pr.select(n));
  return [...out];
}

/** {name, plural, …} blocks of a template with the categories they list. */
export function pluralBlocks(s: string): [string, string[]][] {
  const out: [string, string[]][] = [];
  const re = /\{\s*(\w+)\s*,\s*plural\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const end = matchBrace(s, m.index);
    out.push([m[1], Object.keys(parseForms(s.slice(m.index + m[0].length, end)))]);
  }
  return out;
}

/** Keys every data entry needs. */
export function dataKeys(): string[] {
  return [
    ...ITEMS.map((x) => `item.${x.id}`),
    ...[...TOOLS, ...SPECIAL_TOOLS].flatMap((x) => [`tool.${x.id}`, `tool_short.${x.id}`, `tool_gen.${x.id}`]),
    ...SKINS.map((x) => `skin.${x.id}`),
    ...COLLECTIONS.map((x) => `collection.${x.id}`),
    ...HELPERS.flatMap((x) => [`helper.${x.id}`, `helper_short.${x.id}`]),
    ...RARITIES.map((x) => `rarity.${x.id}`),
    // the «Новое» card of every layer that needs its own tutorial
    ...LAYERS.filter(needsIntro).map((x) => introKey(x.id)),
    introKey('polish'),
    // orders (6.3): every customer and every material an order can name
    ...CUSTOMERS.map((x) => `customer.${x.id}`),
    ...ORDER_LOOKS.map((x) => `look.${x}`),
    // decor (6.4): every kind (drawer tabs) and every variant
    ...DECOR_KINDS.map((k) => `decor.kind.${k}`),
    ...TOUR_IDS.flatMap((id) => tourLeft(id, []).map((n) => `cat.${id}.${n}`)),
    // profile (8.1): portraits (read aloud) and languages
    ...AVATARS.map((id) => `avatar.${id}`),
    ...LANGS.map((l) => `lang.${l}`),
    // account (8.2): sync states and why a sign-in failed
    ...['synced', 'syncing', 'waiting', 'offline', 'newer'].map((x) => `account.status_${x}`),
    ...['email', 'code', 'rate', 'network', 'other'].map((x) => `account.err_${x}`),
    ...WEEKLY_THEMES.flatMap((w) => [`weekly.${w.id}`, `decor.${w.decor}`]),
    ...DECOR_KINDS.flatMap((k) => DECOR_VARIANTS[k].map((v) => `decor.${v}`)),
  ];
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(f) ? [p] : [];
  });
}

/** Code without comments (strings and templates kept), for the "no Russian text" check. */
export function stripComments(code: string): string {
  let out = '';
  let i = 0;
  let q: string | null = null;
  while (i < code.length) {
    const c = code[i];
    if (q) {
      out += c;
      if (c === '\\') out += code[++i] ?? '';
      else if (c === q) q = null;
      i++;
    } else if (c === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && code[i + 1] === '*') {
      i = code.indexOf('*/', i + 2);
      i = i < 0 ? code.length : i + 2;
    } else {
      if (c === '"' || c === "'" || c === '`') q = c;
      out += c;
      i++;
    }
  }
  return out;
}

export function staticErrors(root = '.'): string[] {
  const errors: string[] = [];
  const ru = table('ru');
  const keys = Object.keys(ru);
  for (const lang of LANGS) {
    const tbl = table(lang);
    if (lang !== 'ru') {
      for (const k of keys) if (!(k in tbl)) errors.push(`${lang}: no key ${k}`);
      for (const k of Object.keys(tbl)) if (!(k in ru)) errors.push(`${lang}: extra key ${k}`);
    }
    const need = intCategories(lang);
    for (const [k, v] of Object.entries(tbl)) {
      if (k in ru && vars(v).join(',') !== vars(ru[k]).join(',')) errors.push(`${lang}: ${k} — placeholders {${vars(v)}} instead of {${vars(ru[k])}}`);
      for (const [name, cats] of pluralBlocks(v)) {
        const miss = need.filter((c) => !cats.includes(c));
        if (miss.length) errors.push(`${lang}: ${k} — {${name}, plural} lacks ${miss.join(', ')}`);
      }
      if (!v.trim()) errors.push(`${lang}: ${k} is empty`);
    }
  }
  for (const k of dataKeys()) if (!(k in ru)) errors.push(`no text for data: ${k}`);

  const files = walk(join(root, 'src')).filter((f) => !f.includes(`${join('src', 'i18n')}`));
  const code = files.map((f) => stripComments(readFileSync(f, 'utf8')));
  files.forEach((f, i) => {
    code[i].split('\n').forEach((line, n) => {
      if (/[А-Яа-яЁёІіЇїЄєҐґ]/.test(line)) errors.push(`Russian text in code: ${f}:${n + 1}: ${line.trim().slice(0, 80)}`);
    });
  });
  // used keys: literals in the code and `prefix.${id}` families
  const all = code.join('\n');
  const prefixes = [...all.matchAll(/`([a-z_]+\.)\$\{/g)].map((m) => m[1]);
  const data = new Set(dataKeys());
  for (const k of keys) {
    const literal = all.includes(`'${k}'`) || all.includes(`"${k}"`) || all.includes(`\`${k}\``);
    if (!literal && !data.has(k) && !prefixes.some((p) => k.startsWith(p))) errors.push(`unused key: ${k}`);
  }
  return errors;
}
