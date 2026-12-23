// Pure rules of analytics (9.1, after src/analytics/events.ts of Glowtrail): a log entry → a Firebase event, player
// properties, where consent is needed and whether statistics may be collected. Tests — tests/analytics.test.ts.
import type { AnalyticsChoice, EventType, GameEvent, GameState } from '../core';

export type EventParams = Record<string, string | number>;

/** Every log entry keeps its name, except this one: Firebase writes a `session_start` of its own. */
const EVENT_NAMES: Partial<Record<EventType, string>> = { session_start: 'game_session_start', session_end: 'game_session_end' };

/** Names Google Analytics gives its own meaning: `items` is a shopping list, `source` — where the visitor came from. */
const PARAM_NAMES: Record<string, string> = { items: 'items_count', source: 'earned_from', id: 'object_id' };

/** `purchase` is an event of Google Analytics itself: it counts the revenue from `value` and `currency`. */
const PURCHASE_NAMES: Record<string, string> = { price: 'value' };

/** Firebase limits: 25 parameters, a string of 100 characters. */
const MAX_PARAMS = 25;
const MAX_TEXT = 100;

export function firebaseEvent(e: GameEvent): { name: string; params: EventParams } {
  const params: EventParams = {};
  for (const [k, v] of Object.entries(e.data ?? {}).slice(0, MAX_PARAMS)) {
    const key = (e.type === 'purchase' ? PURCHASE_NAMES[k] : undefined) ?? PARAM_NAMES[k] ?? k;
    if (typeof v === 'boolean') params[key] = v ? 1 : 0;
    else if (typeof v === 'number') {
      if (Number.isFinite(v)) params[key] = Math.round(v * 1000) / 1000;
    } else if (typeof v === 'string' && v) params[key] = v.slice(0, MAX_TEXT);
  }
  return { name: EVENT_NAMES[e.type] ?? e.type, params };
}

/** Player properties: strings up to 36 characters. No id, no name. */
export function playerProperties(s: GameState, language: string, version: string): Record<string, string> {
  return {
    items_restored: String(s.restored),
    tool: s.tool,
    helpers: String(Object.values(s.helpers).filter((n) => n > 0).length),
    game_language: language.slice(0, 36),
    game_version: version.slice(0, 36),
  };
}

// ---------- consent ----------

const eu = (area: string, cities: string) => cities.split(' ').map((c) => `${area}/${c}`);
/** Time zones of the EU / EEA with their overseas territories, the UK with its islands, Switzerland. */
const CONSENT_ZONES = new Set([
  ...eu('Europe', 'Amsterdam Andorra Athens Belfast Berlin Bratislava Brussels Bucharest Budapest Busingen Copenhagen Dublin Gibraltar Guernsey Helsinki Isle_of_Man Jersey Lisbon Ljubljana London Luxembourg Madrid Malta Mariehamn Monaco Nicosia Oslo Paris Prague Riga Rome San_Marino Sofia Stockholm Tallinn Vaduz Vatican Vienna Vilnius Warsaw Zagreb Zurich'),
  ...eu('Atlantic', 'Azores Canary Faeroe Faroe Jan_Mayen Madeira Reykjavik'),
  ...eu('America', 'Cayenne Guadeloupe Marigot Martinique Miquelon St_Barthelemy'),
  ...eu('Indian', 'Mayotte Reunion'),
  ...eu('Asia', 'Famagusta Nicosia'),
  'Africa/Ceuta', 'Arctic/Longyearbyen', 'CET', 'EET', 'MET', 'WET', 'GB', 'GB-Eire', 'Eire', 'Iceland', 'Poland', 'Portugal',
]);
const CONSENT_COUNTRIES = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' '));

/**
 * Is the player where statistics need a «yes» first? By the time zone; when the browser hides it (none, UTC) — by the
 * countries of the system's languages; nothing to go by — ask, that is the safe side.
 */
export function consentRegion(timeZone: string | undefined, languages: readonly string[]): boolean {
  if (timeZone && !/^(UTC|GMT|Etc\/.*)$/.test(timeZone)) return CONSENT_ZONES.has(timeZone);
  const countries = languages.map((l) => /[-_]([A-Za-z]{2})\b/.exec(l)?.[1].toUpperCase()).filter((c) => c !== undefined);
  return !countries.length || countries.some((c) => CONSENT_COUNTRIES.has(c));
}

/** The player said yes, or nobody has to ask here. */
export const analyticsAllowed = (choice: AnalyticsChoice, needsConsent: boolean) => choice === 'yes' || (choice === '' && !needsConsent);

/** The window is shown once: where it is needed and until the answer. */
export const consentDue = (choice: AnalyticsChoice, needsConsent: boolean) => choice === '' && needsConsent;
