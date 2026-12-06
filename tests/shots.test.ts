import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { chromeArgs, findChrome } from '../scripts/shots.mjs';

describe('shots.mjs: Chrome lookup', () => {
  it('prefers env CHROME', () => {
    expect(findChrome({ CHROME: '/x/chrome' }, 'linux', () => false)).toBe('/x/chrome');
  });
  it('finds standard install paths per platform', () => {
    expect(findChrome({}, 'linux', (p: string) => p === '/usr/bin/chromium')).toBe('/usr/bin/chromium');
    expect(findChrome({}, 'darwin', (p: string) => p.includes('Google Chrome.app'))).toContain('Google Chrome.app');
    expect(findChrome({ PROGRAMFILES: 'C:\\PF' }, 'win32', (p: string) => p.includes('chrome.exe'))).toContain('chrome.exe');
  });
  it('fails with a hint when nothing is installed', () => {
    expect(() => findChrome({}, 'linux', () => false)).toThrow(/CHROME=/);
  });
  it('uses Metal only on macOS and SwiftShader on Linux', () => {
    expect(chromeArgs('darwin')).toContain('--use-angle=metal');
    expect(chromeArgs('linux')).toContain('--use-angle=swiftshader');
    expect(chromeArgs('linux')).not.toContain('--use-angle=metal');
    expect(chromeArgs('win32')).not.toContain('--use-angle=metal');
  });
});
