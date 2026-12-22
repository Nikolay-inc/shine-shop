// CI splits the browser checks over machines (deploy.yml): every part and language must be run by some job,
// and the deploy must wait for all of them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { PARTS } from '../scripts/shots.mjs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim().replace(/'/g, ''));

describe('CI workflow', () => {
  const yml = read('.github/workflows/deploy.yml');

  it('runs every part of e2e', () => {
    expect(list(yml.match(/part: \[(.*)\]/)?.[1])).toEqual(PARTS);
    expect(yml).toContain('npm run e2e -- --part=${{ matrix.part }}');
  });

  it('checks every language that i18n-check covers by default', () => {
    const langs = read('scripts/i18n-check.ts').match(/flag\('langs'\) \?\? '([^']+)'/)?.[1];
    expect(langs).toBeTruthy();
    expect(list(yml.match(/lang: \[(.*)\]/)?.[1])).toEqual(list(langs));
    expect(yml).toContain('npm run i18n-check -- --langs ${{ matrix.lang }}');
  });

  it('deploys only after all jobs', () => {
    expect(list(yml.match(/needs: \[(.*)\]/)?.[1])).toEqual(['build', 'i18n', 'e2e']);
  });
});
