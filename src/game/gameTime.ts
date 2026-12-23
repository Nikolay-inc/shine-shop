// The game's wall clock. The debug menu (8.1) moves it forward to check offline income and the daily reward: the shift
// is kept in localStorage, apart from the save, and every date the game reads goes through gameNow().
const KEY = 'shine-shop/time-shift';

function read(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

let shift = read();

export const gameNow = () => Date.now() + shift;
export const timeShift = () => shift;

/** Moves the clock by `ms`; null puts the real time back. */
export function moveTime(ms: number | null) {
  shift = ms === null ? 0 : shift + ms;
  try {
    if (shift) localStorage.setItem(KEY, String(shift));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the shift lives until the reload */
  }
}
