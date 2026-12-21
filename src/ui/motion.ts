// Motion (stage Р.7, docs/design/README.md «Движение и звук»): the player's «reduce motion» setting. Everything that
// moves by itself (rays, pulses, sways, glints, the helper's scene, flying coins) stops when it is on; CSS does the
// same with @media (prefers-reduced-motion: reduce).

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduced = !!query?.matches;
query?.addEventListener?.('change', (e) => {
  reduced = e.matches;
});

/** True when the system asks for less motion. */
export function reducedMotion(): boolean {
  return reduced;
}
