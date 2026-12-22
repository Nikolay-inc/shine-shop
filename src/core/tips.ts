// The antiquarian cat's introductions (7.3): which steps a screen has and which one comes next. Pure rules; the
// bubble is in src/ui/catTip.ts, the order of windows in Game.runTour.
//
// Every step is shown once in the whole game (`profile.tipsSeen`, key `cat:<tour>:<n>`); a tour left half-way goes on
// from the next step on the following visit. Texts — i18n `cat.<tour>.<n>`.

/** Steps per tour. `shop` (the furniture of 6.4) has its own cards; here are the screens without them. */
export const TOURS = {
  /** The tools sheet, when the first tool is affordable: what it is, the gift, the tool in hand. */
  tools: 3,
  /** The orders sheet: what a card says, the first order as a gift, the reputation. */
  orders: 3,
  collection: 3,
  profile: 2,
  /** The item of the day's bubble. */
  today: 1,
} as const;
export type TourId = keyof typeof TOURS;
export const TOUR_IDS = Object.keys(TOURS) as TourId[];

export const tourTip = (tour: TourId, step: number) => `cat:${tour}:${step}`;

/** The steps of a tour the player has not seen yet, in order (from 1). */
export function tourLeft(tour: TourId, seen: readonly string[]): number[] {
  return Array.from({ length: TOURS[tour] }, (_, i) => i + 1).filter((n) => !seen.includes(tourTip(tour, n)));
}
