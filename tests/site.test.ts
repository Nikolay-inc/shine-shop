// 11.2: the public pages — the same content in every language, and the links the game and the stores rely on.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { appShell } from '../src/app/shell';
import { privacyUrl, SITE_URL, SUPPORT_EMAIL } from '../src/feedback';
import { LANGS, setLocale } from '../src/i18n';

const read = (f: string) => readFileSync(f, 'utf8');
const section = (html: string, lang: string) => html.slice(html.indexOf(`<section id="${lang}"`)).split('</section>')[0];
const text = (lang: string, key: string) => (JSON.parse(read(`src/i18n/${lang}.json`)) as Record<string, string>)[key];

describe('the pages of the site', () => {
  afterEach(() => {
    delete appShell.platform;
    setLocale('ru');
  });

  it.each(['privacy', 'delete-account'])('%s: every language, with the same points', (name) => {
    const html = read(`site/${name}.html`);
    const shape = (lang: string) => (section(html, lang).match(/<(h1|h2|p|li)\b/g) ?? []).join('');
    for (const l of LANGS) {
      expect(html).toContain(`href="#${l}"`);
      expect(shape(l)).toBe(shape('en'));
      expect(section(html, l)).toContain(`mailto:${SUPPORT_EMAIL}`);
      expect(section(html, l)).toContain(text(l, 'account.delete'));
    }
    expect(shape('en').length).toBeGreaterThan(30);
  });

  it('the policy names the switches as the game does', () => {
    for (const l of LANGS) for (const key of ['consent.switch', 'profile.ad_privacy', 'stats.reset'] as const) expect(section(read('site/privacy.html'), l)).toContain(text(l, key));
  });

  it('on the site the page is next to the game, in the app — at its public address, in the player’s language', () => {
    setLocale('uk');
    expect(privacyUrl()).toBe('privacy.html#uk');
    appShell.platform = 'ios';
    expect(privacyUrl()).toBe(`${SITE_URL}privacy.html#uk`);
    expect(SITE_URL).toMatch(/^https:.*\/$/);
  });

  it('a player can delete only themselves', () => {
    const sql = read('supabase/002_delete_account.sql');
    expect(sql).toMatch(/delete from auth\.users where id = \(select auth\.uid\(\)\)/);
    expect(sql).toMatch(/function public\.delete_account\(\)/);
    expect(sql).toMatch(/revoke all on function public\.delete_account\(\) from public, anon/);
    expect(sql).toMatch(/set search_path = ''/);
  });
});
