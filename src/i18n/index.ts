// Interface texts by key from src/i18n/<lang>.json (ported from Glowtrail). Strings are templates with
// placeholders ("Новый инструмент: {tool}"), never glued from pieces; plurals are `{n, plural, one {# монета} few {…}}`
// by Intl.PluralRules, numbers and durations by Intl. Pseudo-locale "qps" (layout check): the English string 40 %
// longer, with accents and in [brackets] — npm run i18n-check.
// No DOM or Three.js here except the guarded <html lang>: the module is also used by scripts (sim) and tests.

import ru from './ru.json';
import en from './en.json';
import uk from './uk.json';

export type StringKey = keyof typeof ru;
export const LANGS = ['ru', 'en', 'uk'] as const;
export type Lang = (typeof LANGS)[number];
export type Locale = Lang | 'qps';
export const isLang = (s: unknown): s is Lang => typeof s === 'string' && (LANGS as readonly string[]).includes(s);
export const isLocale = (s: unknown): s is Locale => s === 'qps' || isLang(s);

const TABLES: Record<Lang, Record<string, string>> = { ru, en, uk };

let locale: Locale = 'ru';
const listeners = new Set<(l: Locale) => void>();

/** First language from the system's preference list that the game has; none — English (no list at all — Russian). */
export function systemLang(langs: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []): Lang {
  for (const raw of langs) {
    const p = raw.toLowerCase().replace('_', '-').split('-')[0];
    const hit = LANGS.find((x) => x === p);
    if (hit) return hit;
    // Belarusian speakers read Russian more often than English
    if (p === 'be') return 'ru';
  }
  return langs.length ? 'en' : 'ru';
}

/** Language at startup: ?lang=xx (ru, en, uk, qps) for checks, then the saved choice, then the system. */
export function pickLocale(search: string, saved?: string | null, system: readonly string[] | undefined = undefined): Locale {
  const q = new URLSearchParams(search).get('lang');
  if (isLocale(q)) return q;
  if (isLang(saved)) return saved;
  return systemLang(system);
}

export function setLocale(l: Locale) {
  if (l === locale) return;
  locale = l;
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = l === 'qps' ? 'en' : l;
  for (const f of listeners) f(l);
}

export const getLocale = () => locale;
export const onLocaleChange = (f: (l: Locale) => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** Language for Intl (the pseudo-locale formats as English). */
const intlLang = () => (locale === 'qps' ? 'en' : locale);

const nfCache = new Map<string, Intl.NumberFormat>();
function nf(key: string, opts: Intl.NumberFormatOptions) {
  const id = `${intlLang()}|${key}`;
  let f = nfCache.get(id);
  if (!f) nfCache.set(id, (f = new Intl.NumberFormat(intlLang(), opts)));
  return f;
}

/** Whole number by the language's rules: 1 234 / 1,234. */
export function fmt(n: number): string {
  return nf('int', { maximumFractionDigits: 0 }).format(Math.floor(n));
}

/** Any number: whole ones grouped (1 234), fractions with up to 2 digits (1,5 / 1.5). */
export function fmtNum(n: number): string {
  return Number.isInteger(n) ? fmt(n) : nf('num', { maximumFractionDigits: 2 }).format(n);
}

/** Short number for counters and prices: up to 9999 as is, then compact (12,3 тыс. / 12.3K). */
export function fmtShort(n: number): string {
  n = Math.floor(n);
  if (n < 10000) return nf('plain', { useGrouping: false, maximumFractionDigits: 0 }).format(n);
  return nf('compact', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/** Number with one decimal (income per second, tool strength). */
export function fmtDec(n: number, digits = 1): string {
  return nf(`dec${digits}`, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

/** Duration in the language's short units: «2 ч 5 мин», «2 hr 5 min», «45 с». */
export function fmtDuration(sec: number): string {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const unit = (u: 'hour' | 'minute' | 'second', v: number) => nf(`u-${u}`, { style: 'unit', unit: u, unitDisplay: 'short' }).format(v);
  if (h) return m ? `${unit('hour', h)} ${unit('minute', m)}` : unit('hour', h);
  if (m) return s ? `${unit('minute', m)} ${unit('second', s)}` : unit('minute', m);
  return unit('second', s);
}

const prCache = new Map<string, Intl.PluralRules>();
function pluralCat(n: number): string {
  const l = intlLang();
  let r = prCache.get(l);
  if (!r) prCache.set(l, (r = new Intl.PluralRules(l)));
  return r.select(n);
}

export type Params = Record<string, string | number>;

/** Fills a template: {name}, {n, plural, one {...} other {...}} (# — the number). Numbers are formatted. */
export function format(tpl: string, params: Params = {}): string {
  let out = '';
  let i = 0;
  while (i < tpl.length) {
    const ch = tpl[i];
    if (ch !== '{') {
      out += ch;
      i++;
      continue;
    }
    const end = matchBrace(tpl, i);
    if (end < 0) {
      out += tpl.slice(i);
      break;
    }
    const body = tpl.slice(i + 1, end);
    i = end + 1;
    const m = /^\s*(\w+)\s*(?:,\s*plural\s*,(.*))?$/s.exec(body);
    if (!m) {
      out += `{${body}}`;
      continue;
    }
    const [, name, forms] = m;
    if (forms === undefined) {
      if (!(name in params)) out += `{${name}}`;
      else out += typeof params[name] === 'number' ? fmtNum(params[name] as number) : String(params[name]);
      continue;
    }
    const n = Number(params[name] ?? 0);
    const options = parseForms(forms);
    const chosen = options[`=${n}`] ?? options[pluralCat(n)] ?? options.other ?? '';
    out += format(chosen, params).replace(/#/g, fmt(n));
  }
  return out;
}

export function matchBrace(s: string, start: number): number {
  let depth = 0;
  for (let j = start; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return j;
  }
  return -1;
}

export function parseForms(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < s.length) {
    const m = /^\s*(=?\w+)\s*\{/.exec(s.slice(i));
    if (!m) break;
    const open = i + m[0].length - 1;
    const close = matchBrace(s, open);
    if (close < 0) break;
    out[m[1]] = s.slice(open + 1, close);
    i = close + 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pseudo-locale

const ACCENTS: Record<string, string> = {
  a: 'á', b: 'ƀ', c: 'ç', d: 'ď', e: 'é', f: 'ƒ', g: 'ğ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ĺ', m: 'ɱ', n: 'ñ', o: 'ó', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Á', B: 'Ɓ', C: 'Ç', D: 'Ď', E: 'É', F: 'Ƒ', G: 'Ğ', H: 'Ĥ', I: 'Í', J: 'Ĵ', K: 'Ķ', L: 'Ĺ', M: 'Ṁ', N: 'Ñ', O: 'Ó', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Ú', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};
const PAD = 'ļőŕéɱ íþšúɱ ďőĺőŕ šíţ áɱéţ çőñšéçţéţúŕ';

/** «Settings» → «[Šéţţíñğš ļőŕé]»: accents, +40 % length, brackets. HTML tags and entities are kept as they are. */
export function pseudo(s: string): string {
  const parts = s.split(/(<[^>]*>|&\w+;)/);
  let letters = 0;
  const body = parts
    .map((p) => {
      if (p.startsWith('<') || /^&\w+;$/.test(p)) return p;
      letters += p.length;
      return [...p].map((c) => ACCENTS[c] ?? c).join('');
    })
    .join('');
  const extra = Math.ceil(letters * 0.4);
  const pad = extra > 1 ? ' ' + PAD.repeat(Math.ceil(extra / PAD.length)).slice(0, extra - 1) : '';
  return `[${body}${pad}]`;
}

// ---------------------------------------------------------------------------
// Lookup

/** Keys missing in every language (the key itself was shown) — for i18n-check and tests. */
export const missingKeys = new Set<string>();

/** Text by key with placeholders filled in. */
export function t(key: StringKey, params: Params = {}): string {
  return tk(key, params);
}

/** Same for keys built from data (`item.${id}`): no key — the key itself (tests catch it). */
export function tk(key: string, params: Params = {}): string {
  const lang: Lang = locale === 'qps' ? 'en' : locale;
  const found = TABLES[lang][key] ?? TABLES.en[key] ?? TABLES.ru[key];
  if (found === undefined) missingKeys.add(key);
  const out = format(found ?? key, params);
  return locale === 'qps' ? pseudo(out) : out;
}

export function hasKey(key: string): boolean {
  return key in ru;
}

/** All keys (tests, i18n-check). */
export function allKeys(): StringKey[] {
  return Object.keys(ru) as StringKey[];
}

export function table(lang: Lang): Record<string, string> {
  return TABLES[lang];
}
