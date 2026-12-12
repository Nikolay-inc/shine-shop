// Safe area (notch, Dynamic Island, home indicator): CSS reads env(safe-area-inset-*) into --safe-t / --safe-b.
// A desktop browser reports zeros, so layout checks fake a phone with ?safe=<top>,<bottom> (e.g. ?safe=47,34).

/** Parses ?safe=top,bottom (CSS px); null if absent or malformed. */
export function parseSafe(search: string): { top: number; bottom: number } | null {
  const v = new URLSearchParams(search).get('safe');
  const m = v?.match(/^(\d{1,3}),(\d{1,3})$/);
  return m ? { top: +m[1], bottom: +m[2] } : null;
}

/** Overrides the safe-area variables on `el` when the URL asks for it. */
export function applySafeOverride(el: HTMLElement, search: string) {
  const s = parseSafe(search);
  if (!s) return;
  el.style.setProperty('--safe-t', `${s.top}px`);
  el.style.setProperty('--safe-b', `${s.bottom}px`);
}
