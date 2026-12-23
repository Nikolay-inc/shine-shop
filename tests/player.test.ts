import { describe, expect, it } from 'vitest';
import { AVATARS, NAME_MAX, nameAllowed, sanitizeName, SaveService, defaultProfile } from '../src/core';
import { avatarSvg } from '../src/ui/avatars';
import { SUPPORT_EMAIL, supportUrl } from '../src/feedback';

describe('player name (8.1)', () => {
  it('trims, joins spaces, drops control and markup characters, keeps emoji whole', () => {
    expect(sanitizeName('  Аня \n  Петрова ')).toBe('Аня Петрова');
    expect(sanitizeName('a\u200b\u202eb\u0007c')).toBe('abc');
    expect(sanitizeName('<b>Tom</b>')).toBe('bTom/b');
    expect(sanitizeName('   ')).toBe('');
    expect([...sanitizeName('🦊'.repeat(30))]).toHaveLength(NAME_MAX);
  });

  it('stops swear words, also split, with digits or look-alike letters', () => {
    for (const bad of ['fuck', 'F.u.c.k', 'fuuuuck you', 'sh1t', 'сука', 'С у к а', 'xуй', 'xyй', 'Пи3дец', 'ебанько', 'Гівно']) expect(nameAllowed(bad), bad).toBe(false);
  });

  it('lets ordinary names through', () => {
    for (const ok of ['', 'Аня', 'Себастьян', 'Барсукова', 'Yoshito', 'Scunthorpe', 'Nigeria', 'Мандарин', 'Їжак 2000', 'Олексій', 'Dickens', 'Cassandra', 'Лохматый', 'Херсон', 'Игорь', 'Любовь']) expect(nameAllowed(ok), ok).toBe(true);
  });
});

describe('profile fields (8.1)', () => {
  const load = (profile: object) => {
    const raw = JSON.stringify({ version: 2, playerId: 'p', lastSeen: 1, state: {}, profile });
    return new SaveService({ getItem: () => raw, setItem() {}, removeItem() {} }).load().data.profile;
  };

  it('a save from before the sliders gets the music default, later ones keep the choice', () => {
    expect(load({ music: 0.8 })).toMatchObject({ avatar: 'cat', music: 0.5 });
    expect(load({ music: 0.8, avatar: 'owl' })).toMatchObject({ avatar: 'owl', music: 0.8 });
    expect(load({ avatar: 'dragon', name: ' <i>Том ' })).toMatchObject({ avatar: defaultProfile().avatar, name: 'iТом' });
  });

  it('12 different portraits', () => {
    expect(AVATARS).toHaveLength(12);
    expect(new Set(AVATARS.map((id) => avatarSvg(id).replaceAll(id, ''))).size).toBe(12);
  });
});

describe('support letter (8.1)', () => {
  it('goes to the support address with the version and the player id, properly escaped', () => {
    const u = new URL(supportUrl({ version: '1.2.3', build: 45, playerId: 'abc-def' }));
    expect(u.protocol + u.pathname).toBe(`mailto:${SUPPORT_EMAIL}`);
    expect(u.searchParams.get('subject')).toContain('1.2.3 (45)');
    expect(u.searchParams.get('body')).toContain('abc-def');
  });
});
