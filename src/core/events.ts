// Event log for analytics / the "Статистика" screen.
export type EventType =
  | 'item_start' | 'item_done' | 'sell' | 'buy_tool' | 'buy_skin' | 'buy_helper'
  | 'offline_collect' | 'session_start' | 'session_end' | 'polish_done' | 'collection_done'
  | 'earn_shine' | 'spend_shine' | 'upgrade_tool' | 'furniture_up' | 'display_put' | 'display_sell' | 'order_take' | 'order_done' | 'decor_place'
  | 'daily_claim'
  | 'day_item'
  | 'weekly_done'
  | 'ad_reward'
  | 'ad_interstitial'
  | 'ad_failed'
  | 'purchase'
  | 'purchase_fail';

export interface GameEvent {
  t: number; // epoch ms
  type: EventType;
  data?: Record<string, string | number | boolean>;
}

export const MAX_EVENTS = 400;

export class EventLog {
  events: GameEvent[];
  /** Every new entry goes on: to analytics and the error reports (stage 9). */
  onLog?: (e: GameEvent) => void;
  constructor(initial: GameEvent[] = [], private now: () => number = Date.now) {
    this.events = initial.slice(-MAX_EVENTS);
  }
  /** `at` overrides the timestamp (e.g. session_end logged on return but dated to when the player left). */
  log(type: EventType, data?: GameEvent['data'], at?: number): GameEvent {
    const e: GameEvent = { t: at ?? this.now(), type, ...(data ? { data } : {}) };
    this.events.push(e);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.onLog?.(e);
    return e;
  }
  count(type: EventType): number {
    return this.events.filter((e) => e.type === type).length;
  }
}
