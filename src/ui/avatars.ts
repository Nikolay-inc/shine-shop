// The player's 12 portraits (8.1), drawn in SVG: an animal's head on a coloured disc, in the colours of the evening
// workshop. Every head is built from the same parts (ears, face, eyes, nose), so they read as one set at 44 px too.
import type { AvatarId } from '../core';

const INK = '#10231d', CREAM = '#f5ecd6', PINK = '#e9a9a0', BRASS = '#f5b942';

interface Look {
  /** Disc behind the head, light and dark. */
  bg: [string, string];
  fur: string;
  /** Behind the face: ears, crests. */
  back: string;
  /** Over the face: masks, muzzles, marks. */
  front: string;
  /** Eyes: distance from the middle, height, radius; the default suits most heads. */
  eyes?: [number, number, number];
  nose?: string;
}

const NOSE = `<path d="M45 57 h10 l-5 6 Z" fill="${INK}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M50 63 q0 6 -7 6 M50 63 q0 6 7 6" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
const muzzle = (rx = 17, ry = 13, fill = CREAM) => `<ellipse cx="50" cy="64" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const both = (f: (side: 1 | -1) => string) => f(-1) + f(1);
const roundEars = (fill: string, inner: string, r = 13, dx = 26, y = 28) =>
  both((s) => `<circle cx="${50 + s * dx}" cy="${y}" r="${r}" fill="${fill}"/><circle cx="${50 + s * dx}" cy="${y}" r="${r * 0.55}" fill="${inner}"/>`);
const pointEars = (fill: string, inner: string) =>
  both((s) => `<path d="M${50 + s * 33} 42 L${50 + s * 31} 12 L${50 + s * 9} 28 Z" fill="${fill}" stroke="${fill}" stroke-width="4" stroke-linejoin="round"/><path d="M${50 + s * 28} 33 L${50 + s * 27} 20 L${50 + s * 16} 29 Z" fill="${inner}"/>`);

const LOOKS: Record<AvatarId, Look> = {
  cat: { bg: ['#2a7259', '#113a2d'], fur: '#54707c', back: pointEars('#54707c', PINK), front: `<path d="M50 22 v10 M42 24 l2 8 M58 24 l-2 8" stroke="#3d545f" stroke-width="4" stroke-linecap="round"/>${muzzle()}<circle cx="64" cy="48" r="11" fill="none" stroke="${BRASS}" stroke-width="3.4"/>` },
  fox: { bg: ['#4d8fe0', '#274b7a'], fur: '#f08a4b', back: pointEars('#f08a4b', INK), front: `<path d="M17 50 Q32 52 50 78 Q68 52 83 50 Q80 84 50 86 Q20 84 17 50 Z" fill="${CREAM}"/>` },
  bear: { bg: ['#b07ef0', '#5b3a94'], fur: '#e8b45c', back: roundEars('#e8b45c', CREAM), front: muzzle(18, 14) },
  rabbit: { bg: ['#3fd3a0', '#157a58'], fur: '#f3eee2', back: both((s) => `<ellipse cx="${50 + s * 14}" cy="20" rx="9" ry="21" fill="#f3eee2" transform="rotate(${s * 9} ${50 + s * 14} 30)"/><ellipse cx="${50 + s * 14}" cy="21" rx="4.5" ry="14" fill="${PINK}" transform="rotate(${s * 9} ${50 + s * 14} 30)"/>`), front: both((s) => `<circle cx="${50 + s * 22}" cy="64" r="6" fill="${PINK}" opacity="0.7"/>`), nose: NOSE.replace(INK, '#d9776c').replace(INK, '#d9776c') },
  panda: { bg: ['#ffb0a4', '#c2564a'], fur: '#fbf8ef', back: roundEars('#243b36', '#243b36', 12), front: both((s) => `<ellipse cx="${50 + s * 15}" cy="50" rx="10" ry="12" fill="#243b36" transform="rotate(${s * 24} ${50 + s * 15} 50)"/>`), eyes: [15, 49, 5] },
  owl: {
    bg: ['#274b7a', '#101f3a'],
    fur: '#a676ea',
    back: both((s) => `<path d="M${50 + s * 32} 40 L${50 + s * 30} 14 L${50 + s * 10} 28 Z" fill="#a676ea" stroke="#a676ea" stroke-width="4" stroke-linejoin="round"/>`),
    front: both((s) => `<circle cx="${50 + s * 15}" cy="48" r="15" fill="${CREAM}"/>`) + `<path d="M36 74 q4 5 8 0 M46 76 q4 5 8 0 M56 74 q4 5 8 0" fill="none" stroke="#e7d2ff" stroke-width="3" stroke-linecap="round"/>`,
    eyes: [15, 48, 8],
    nose: `<path d="M44 56 h12 l-6 11 Z" fill="${BRASS}" stroke="${BRASS}" stroke-width="2" stroke-linejoin="round"/>`,
  },
  mouse: { bg: ['#ffe9a0', '#d18a26'], fur: '#9fb0b6', back: roundEars('#9fb0b6', PINK, 19, 28, 28), front: `${muzzle(14, 11)}<path d="M30 63 l-16 -3 M30 67 l-15 4 M70 63 l16 -3 M70 67 l15 4" stroke="#3d545f" stroke-width="2" stroke-linecap="round"/>`, nose: NOSE.replace(INK, '#d9776c').replace(INK, '#d9776c') },
  hedgehog: {
    bg: ['#9ff5d4', '#25a37a'],
    fur: CREAM,
    back: `<path d="M50 4 l8 10 10 -7 3 12 13 -2 -2 13 13 3 -6 11 11 7 -10 8 6 12 -13 2 -3 12 -60 0 -3 -12 -13 -2 6 -12 -10 -8 11 -7 -6 -11 13 -3 -2 -13 13 2 3 -12 10 7 Z" fill="#51606e" stroke="#51606e" stroke-width="3" stroke-linejoin="round"/>`,
    front: both((s) => `<circle cx="${50 + s * 22}" cy="66" r="5.5" fill="${PINK}" opacity="0.7"/>`),
  },
  frog: {
    bg: ['#f5b942', '#a8631a'],
    fur: '#5fc46c',
    back: both((s) => `<circle cx="${50 + s * 19}" cy="28" r="15" fill="#5fc46c"/><circle cx="${50 + s * 19}" cy="27" r="10" fill="${CREAM}"/>`),
    front: both((s) => `<circle cx="${50 + s * 25}" cy="62" r="6" fill="${PINK}" opacity="0.8"/>`),
    eyes: [19, 27, 6],
    nose: `<path d="M32 62 q18 16 36 0" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><circle cx="46" cy="53" r="1.8" fill="${INK}"/><circle cx="54" cy="53" r="1.8" fill="${INK}"/>`,
  },
  penguin: {
    bg: ['#8fc6ff', '#3b6fb5'],
    fur: '#22343f',
    back: '',
    front: `<path d="M50 40 Q40 30 30 38 Q20 50 28 66 Q36 82 50 82 Q64 82 72 66 Q80 50 70 38 Q60 30 50 40 Z" fill="#fbf8ef"/>`,
    eyes: [12, 50, 4.6],
    nose: `<path d="M41 57 h18 l-9 10 Z" fill="${BRASS}" stroke="${BRASS}" stroke-width="3" stroke-linejoin="round"/>`,
  },
  koala: { bg: ['#ff9d8f', '#a8453a'], fur: '#8fa3ad', back: roundEars('#8fa3ad', '#f1d9d5', 18, 32, 38), front: '', nose: `<ellipse cx="50" cy="60" rx="8" ry="11" fill="${INK}"/><path d="M42 75 q8 6 16 0" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`, eyes: [19, 48, 4.6] },
  raccoon: { bg: ['#d9b8ff', '#7a4fc0'], fur: '#a9b5b8', back: pointEars('#a9b5b8', INK), front: `<path d="M16 50 Q30 36 50 48 Q70 36 84 50 Q76 64 60 58 L50 54 L40 58 Q24 64 16 50 Z" fill="#33454c"/>${muzzle(15, 12)}`, eyes: [16, 50, 5] },
};

function eye(x: number, y: number, r: number, dark: boolean): string {
  // on a dark mask the eye needs its own white
  return `${dark ? `<circle cx="${x}" cy="${y}" r="${r + 1.6}" fill="#fff"/>` : ''}<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.4}" r="${r * 0.34}" fill="#fff"/>`;
}

export function avatarSvg(id: AvatarId): string {
  const l = LOOKS[id];
  const [dx, y, r] = l.eyes ?? [14, 48, 5];
  const dark = id === 'panda' || id === 'raccoon';
  return `<svg viewBox="0 0 100 100" aria-hidden="true" class="avatar-svg"><defs><radialGradient id="av-${id}" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="${l.bg[0]}"/><stop offset="1" stop-color="${l.bg[1]}"/></radialGradient></defs>
    <circle cx="50" cy="50" r="50" fill="url(#av-${id})"/><g transform="translate(4 6) scale(0.92)">${l.back}<ellipse cx="50" cy="54" rx="35" ry="32" fill="${l.fur}"/>${l.front}${eye(50 - dx, y, r, dark)}${eye(50 + dx, y, r, dark)}${l.nose ?? NOSE}</g></svg>`;
}
