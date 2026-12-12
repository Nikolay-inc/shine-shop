// Full-screen messages for when the game cannot run (no WebGL, lost GPU context, startup error).
import { t } from '../i18n';

export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function screen(root: HTMLElement, id: string, title: string, text: string) {
  root.querySelector('#fatal-screen')?.remove();
  root.insertAdjacentHTML(
    'beforeend',
    `<div id="fatal-screen" class="fatal-screen" data-kind="${id}" role="alert">
      <div class="fatal-card">
        <div class="fatal-title">${title}</div>
        <p>${text}</p>
        <button class="btn primary big" id="fatal-reload">${t('fatal.reload')}</button>
      </div>
    </div>`,
  );
  root.querySelector('#fatal-reload')!.addEventListener('click', () => location.reload());
}

export function showWebglScreen(root: HTMLElement) {
  screen(root, 'webgl', t('fatal.webgl_title'), t('fatal.webgl_text'));
}

export function showFatal(root: HTMLElement, e: unknown) {
  console.error(e);
  screen(root, 'error', t('fatal.error_title'), t('fatal.error_text'));
}

/** three.js throws this when it cannot create a WebGL context. */
export const isWebglError = (e: unknown) => /WebGL/i.test(String((e as Error)?.message ?? e));
