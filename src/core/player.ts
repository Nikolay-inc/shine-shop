// The player's card (8.1): name rules and the list of portraits. Pure: the window is in src/ui, the pictures in
// src/ui/avatars.ts, the words the filter knows — badWords.json (data, never shown).
import bad from './badWords.json';

export const NAME_MAX = 16;

/** Portraits drawn in code; the first is everyone's until they choose. */
export const AVATARS = ['cat', 'fox', 'bear', 'rabbit', 'panda', 'owl', 'mouse', 'hedgehog', 'frog', 'penguin', 'koala', 'raccoon'] as const;
export type AvatarId = (typeof AVATARS)[number];
export const isAvatar = (s: unknown): s is AvatarId => typeof s === 'string' && (AVATARS as readonly string[]).includes(s);

/** Trimmed, one space between words, no control / invisible / direction characters, at most NAME_MAX letters. */
export function sanitizeName(raw: string): string {
  const clean = raw.replace(/\s/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}<>&"`]/gu, '').replace(/ +/g, ' ').trim();
  return [...clean].slice(0, NAME_MAX).join('').trim();
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };
const mapChars = (s: string, m: Record<string, string>) => [...s].map((c) => m[c] ?? c).join('');

/** The spellings a filter word is looked up in: as written, digits read as letters, look-alike letters read as Cyrillic. */
function spellings(raw: string): string[] {
  const base = raw
    .toLowerCase()
    .replace(/[\u00c0-\u024f]/g, (c) => c.normalize('NFD')[0])
    .replace(/\u0451/g, '\u0435')
    .replace(/(.)\1{2,}/gu, '$1');
  const out = [base, mapChars(base, LEET)];
  if (/[\u0400-\u04ff]/.test(base) || /\d/.test(base)) out.push(mapChars(mapChars(base, bad.cyrDigits), bad.cyrLookalikes));
  return out;
}

/** False for a name with a swear word, also when it is split by dots or written with digits. */
export function nameAllowed(raw: string): boolean {
  for (const s of spellings(raw)) {
    const joined = s.replace(/[^\p{L}]/gu, '');
    if (bad.roots.some((r) => joined.includes(r))) return false;
    // a whole word, or the whole name with its letters spaced out
    if (bad.words.includes(joined) || s.split(/[^\p{L}]+/u).some((w) => bad.words.includes(w))) return false;
  }
  return true;
}
