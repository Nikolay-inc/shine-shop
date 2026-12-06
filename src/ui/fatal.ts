// Full-screen messages for when the game cannot run (no WebGL, lost GPU context, startup error).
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
        <button class="btn primary big" id="fatal-reload">Обновить</button>
      </div>
    </div>`,
  );
  root.querySelector('#fatal-reload')!.addEventListener('click', () => location.reload());
}

export function showWebglScreen(root: HTMLElement) {
  screen(root, 'webgl', 'Игре нужен WebGL', 'Браузер не может показать 3D. Обновите страницу или откройте игру в Chrome или Safari; если не помогает — включите аппаратное ускорение в настройках браузера.');
}

export function showFatal(root: HTMLElement, e: unknown) {
  console.error(e);
  screen(root, 'error', 'Не удалось запустить игру', 'Что-то пошло не так при загрузке. Обновите страницу — прогресс сохранён.');
}

/** three.js throws this when it cannot create a WebGL context. */
export const isWebglError = (e: unknown) => /WebGL/i.test(String((e as Error)?.message ?? e));
