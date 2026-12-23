// Service icons — flat, filled, one set (arrows, lock, check, cross, tabs, stars, helpers): inline SVG. Cut-outs use
// --cut (the colour of what is behind: dark card by default, brass on the active tab). Coin and shine are 3D sprites
// (src/ui/sprites.ts), not SVG (Р.3).
import { spriteImg } from './sprites';

const svg = (body: string, vb = '0 0 48 48') => `<svg viewBox="${vb}" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  coin: spriteImg('coin'),
  soundOn: svg('<path d="M8 19h8l10-8v26l-10-8H8z" fill="currentColor"/><path d="M32 17c3 4 3 10 0 14M37 12c6 7 6 17 0 24" stroke="currentColor" stroke-width="3.5" fill="none" stroke-linecap="round"/>'),
  soundOff: svg('<path d="M8 19h8l10-8v26l-10-8H8z" fill="currentColor"/><path d="M32 18l10 12M42 18L32 30" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>'),
  gear: svg(`<g fill="currentColor"><circle cx="24" cy="24" r="13"/>${[0, 45, 90, 135].map((a) => `<rect x="20" y="5" width="8" height="38" rx="2" transform="rotate(${a} 24 24)"/>`).join('')}</g><circle cx="24" cy="24" r="5.5" style="fill:var(--cut)"/>`),
  stats: svg('<rect x="8" y="26" width="7" height="14" rx="2" fill="currentColor"/><rect x="20" y="16" width="7" height="24" rx="2" fill="currentColor"/><rect x="32" y="8" width="7" height="32" rx="2" fill="currentColor"/>'),
  shop: svg('<path d="M8 18l4-9h24l4 9" stroke="currentColor" stroke-width="3.5" fill="none" stroke-linejoin="round"/><rect x="9" y="18" width="30" height="21" rx="3" fill="currentColor"/><rect x="20" y="26" width="8" height="13" rx="1.5" style="fill:var(--cut)"/>'),
  helper: svg('<rect x="6" y="30" width="36" height="9" rx="2" fill="currentColor"/><path d="M14 30V22l12-8 8 6" stroke="currentColor" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14" cy="22" r="3.5" style="fill:var(--cut)" stroke="currentColor" stroke-width="2.5"/><path d="M34 20l4 5" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'),
  helper_bath: svg('<path d="M8 18h32v18a5 5 0 01-5 5H13a5 5 0 01-5-5z" fill="currentColor"/><path d="M12 24c3-2 6 2 9 0s6 2 9 0 6 2 6 0" style="stroke:var(--cut)" stroke-width="2.5" fill="none" stroke-linecap="round"/><circle cx="18" cy="11" r="3" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="28" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="31" cy="14" r="1.8" fill="currentColor"/>'),
  helper_polisher: svg('<rect x="13" y="8" width="16" height="12" rx="3" fill="currentColor"/><rect x="10" y="20" width="22" height="16" rx="3" fill="currentColor"/><circle cx="18" cy="14" r="2" style="fill:var(--cut)"/><circle cx="24" cy="14" r="2" style="fill:var(--cut)"/><circle cx="15" cy="39" r="3.5" fill="currentColor"/><circle cx="27" cy="39" r="3.5" fill="currentColor"/><path d="M32 25l7-5" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><ellipse cx="40" cy="19" rx="5" ry="2.2" fill="currentColor"/>'),
  helper_blaster: svg('<rect x="6" y="9" width="36" height="30" rx="3" fill="currentColor"/><rect x="11" y="14" width="26" height="18" rx="2" style="fill:var(--cut)"/><path d="M14 17l5 4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="23" cy="24" r="1.3" fill="currentColor"/><circle cx="27" cy="22" r="1.3" fill="currentColor"/><circle cx="26" cy="27" r="1.3" fill="currentColor"/><circle cx="31" cy="25" r="3.5" fill="currentColor"/><rect x="12" y="39" width="6" height="4" fill="currentColor"/><rect x="30" y="39" width="6" height="4" fill="currentColor"/>'),
  album: svg('<path d="M10 8h22a6 6 0 016 6v26H16a6 6 0 01-6-6z" fill="currentColor"/><path d="M10 34a6 6 0 016-6h22" style="stroke:var(--cut)" stroke-width="2.5" fill="none"/><path d="M21 14l2 4 4.5.6-3.3 3 .8 4.4-4-2.1-4 2.1.8-4.4-3.3-3 4.5-.6z" style="fill:var(--cut)"/>'),
  lock: svg('<rect x="12" y="21" width="24" height="18" rx="3" fill="currentColor"/><path d="M17 21v-5a7 7 0 0114 0v5" stroke="currentColor" stroke-width="4" fill="none"/>'),
  close: svg('<path d="M14 14l20 20M34 14L14 34" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'),
  check: svg('<path d="M10 25l9 9 19-20" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'),
  showcase: svg('<rect x="10" y="6" width="28" height="36" rx="3" stroke="currentColor" stroke-width="4" fill="none"/><path d="M10 24h28" stroke="currentColor" stroke-width="4"/>'),
  hourglass: svg('<path d="M14 6h20M14 42h20M16 6c0 10 16 12 16 18S16 32 16 42M32 6c0 10-16 12-16 18s16 8 16 18" stroke="currentColor" stroke-width="4" fill="none" stroke-linecap="round"/>'),
  orders: svg('<rect x="10" y="6" width="28" height="36" rx="3" stroke="currentColor" stroke-width="4" fill="none"/><path d="M17 17h14M17 25h14M17 33h8" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'),
  decor: svg('<path d="M24 42V24M24 24c-8 0-12-6-12-12 8 0 12 6 12 12zM24 28c6 0 10-5 10-10-6 0-10 5-10 10z" stroke="currentColor" stroke-width="4" fill="none" stroke-linejoin="round"/>'),
  /** A video with a reward (10.1). */
  video: svg('<rect x="5" y="9" width="38" height="30" rx="7" fill="currentColor"/><path d="M20 17l12 7-12 7z" style="fill:var(--cut)"/>'),
  /** «Без рекламы» (10.2). */
  no_ads: svg('<rect x="5" y="9" width="38" height="30" rx="7" fill="currentColor"/><path d="M20 17l12 7-12 7z" style="fill:var(--cut)"/><path d="M8 42L40 6" style="stroke:var(--cut)" stroke-width="9"/><path d="M8 42L40 6" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'),
  sparkle: svg('<path d="M24 4l4 16 16 4-16 4-4 16-4-16-16-4 16-4z" fill="currentColor"/>'),
  /** Shine (the second currency): the mint crystal. */
  shine: spriteImg('gem'),
  /** Tabs: workshop (brush), antique store (awning), profile (person). */
  workshop: svg('<rect x="21" y="5" width="6" height="20" rx="3" fill="currentColor"/><path d="M14 25h20v6H14z" fill="currentColor"/><path d="M15 31h18l-2 12H17z" fill="currentColor"/><path d="M20 34v7M24 34v7M28 34v7" style="stroke:var(--cut)" stroke-width="2"/>'),
  store: svg('<path d="M6 18l4-10h28l4 10z" fill="currentColor"/><path d="M6 18a4.5 4.5 0 009 0 4.5 4.5 0 009 0 4.5 4.5 0 009 0 4.5 4.5 0 009 0" fill="currentColor" style="stroke:var(--cut)" stroke-width="2"/><rect x="9" y="24" width="30" height="17" rx="2" fill="currentColor"/><rect x="14" y="29" width="8" height="12" rx="1" style="fill:var(--cut)"/><rect x="26" y="29" width="9" height="7" rx="1" style="fill:var(--cut)"/>'),
  profile: svg('<circle cx="24" cy="16" r="9" fill="currentColor"/><path d="M7 42c1-9 8-14 17-14s16 5 17 14z" fill="currentColor"/>'),
  /** Profile (8.1): rename, support letter, privacy. */
  pencil: svg('<path d="M9 39l2.5-10L31 9.5a4 4 0 015.7 0l1.8 1.8a4 4 0 010 5.7L19 36.5z" fill="currentColor"/>'),
  mail: svg('<rect x="5" y="10" width="38" height="28" rx="4" fill="currentColor"/><path d="M9 15l15 12 15-12" fill="none" style="stroke:var(--cut)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>'),
  cloud: svg('<path d="M7 19a5 5 0 0 1-.6-9.96A6.5 6.5 0 0 1 18.9 10.6 4.3 4.3 0 0 1 18 19z" fill="currentColor"/>', '0 0 24 24'),
  shield: svg('<path d="M24 4l16 6v12c0 11-7 18-16 22C15 40 8 33 8 22V10z" fill="currentColor"/><path d="M16 24l6 6 11-12" fill="none" style="stroke:var(--cut)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
  hand: svg(
    '<path d="M26 58c-6 0-10-3-13-8l-8-13c-1.5-2.5 1-5 3.5-4l6 4V12a4 4 0 018 0v16-4a4 4 0 018 0v4-2a4 4 0 018 0v3a4 4 0 018 0v13c0 10-7 18-17 18z" fill="#fff8e6" stroke="#0b2a20" stroke-width="3" stroke-linejoin="round"/>',
    '0 0 64 64',
  ),
};
