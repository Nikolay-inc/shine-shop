import { afterEach, describe, expect, it } from 'vitest';
import { HELPERS, TOOLS } from '../src/core';
import { LANGS, fmtDuration, fmtShort, format, missingKeys, pickLocale, pseudo, setLocale, systemLang, t, table, tk } from '../src/i18n';
import { staticErrors, stripComments, vars } from '../scripts/i18nStatic';

afterEach(() => setLocale('ru'));

describe('i18n tables (2.2)', () => {
  it('static check passes: keys, placeholders, plurals, data texts, no Russian in code, no unused keys', () => {
    expect(staticErrors()).toEqual([]);
  });

  it('short tool and helper names fit the goal chip in every language (≤ 8 letters)', () => {
    for (const l of LANGS)
      for (const id of [...TOOLS.map((x) => `tool_short.${x.id}`), ...HELPERS.map((x) => `helper_short.${x.id}`)])
        expect(table(l)[id].length, `${l} ${id}`).toBeLessThanOrEqual(8);
  });

  it('placeholder parser sees plain and plural ones', () => {
    expect(vars('{a} и {n, plural, one {# {b}} other {#}}')).toEqual(['a', 'b', 'n']);
  });

  it('comments do not count as Russian text, strings do', () => {
    expect(stripComments("// Привет\nconst a = 1; /* мир */")).not.toMatch(/[А-я]/);
    expect(stripComments("const a = 'Привет'; // x")).toMatch(/Привет/);
    expect(stripComments('const u = "http://x"; const b = `Да`;')).toMatch(/http:\/\/x.*Да/s);
  });
});

describe('plurals and numbers', () => {
  it('Russian, Ukrainian and English plural forms', () => {
    setLocale('ru');
    expect([1, 2, 5, 21].map((n) => t('album.next_in', { n }))).toEqual(['через 1 предмет', 'через 2 предмета', 'через 5 предметов', 'через 21 предмет']);
    expect(t('album.next_in', { n: 3 })).toBe('через 3 предмета');
    setLocale('uk');
    expect([1, 2, 5].map((n) => t('album.next_in', { n }))).toEqual(['через 1 річ', 'через 2 речі', 'через 5 речей']);
    setLocale('en');
    expect([1, 2].map((n) => t('album.next_in', { n }))).toEqual(['in 1 item', 'in 2 items']);
  });

  it('numbers and durations follow the language', () => {
    setLocale('en');
    expect(fmtShort(1234)).toBe('1234');
    expect(fmtShort(12345)).toBe('12.3K');
    expect(fmtDuration(7260)).toBe('2 hr 1 min');
    expect(fmtDuration(8 * 3600)).toBe('8 hr');
    setLocale('ru');
    expect(fmtShort(12345)).toMatch(/^12,3\sтыс\.$/);
    expect(fmtDuration(65)).toBe('1 мин 5 с');
    expect(fmtDuration(900)).toBe('15 мин');
    expect(format('{name} ×{mul}', { name: 'Редкий', mul: 1.5 })).toBe('Редкий ×1,5');
  });

  it('a key that does not exist shows itself and is recorded', () => {
    expect(tk('item.nope')).toBe('item.nope');
    expect(missingKeys.has('item.nope')).toBe(true);
  });
});

describe('language choice and pseudo-locale', () => {
  it('?lang= wins, then the saved one, then the system; unknown systems get English', () => {
    expect(pickLocale('?lang=uk', 'en', ['ru'])).toBe('uk');
    expect(pickLocale('?lang=qps')).toBe('qps');
    expect(pickLocale('?lang=xx', 'en', ['ru'])).toBe('en');
    expect(pickLocale('', null, ['uk-UA', 'en'])).toBe('uk');
    expect(systemLang(['de-DE', 'fr'])).toBe('en');
    expect(systemLang(['be-BY'])).toBe('ru');
    expect(systemLang([])).toBe('ru');
  });

  it('qps: English, accented, 40 % longer, in brackets; HTML tags untouched', () => {
    setLocale('qps');
    const s = t('finish.sell');
    expect(s.startsWith('[') && s.endsWith(']')).toBe(true);
    expect(s.length).toBeGreaterThanOrEqual(Math.round('Sell'.length * 1.4) + 2);
    expect(pseudo('New <b>tool</b>')).toMatch(/^\[Ñéŵ <b>ţóóĺ<\/b> /);
  });
});
