// The local notification «the helpers have earned the maximum» (11.1): off until the player switches it on in the
// profile, only then the system is asked. One notification with a fixed id: set when the app goes to the background,
// taken back when the player returns. While the switch is off the notification service is not touched at all: on iOS a
// service that does not answer holds up every other plugin.
import { t } from '../i18n';

export interface NotificationsPlugin {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  createChannel(o: { id: string; name: string; description: string; importance: 3; visibility: 1 }): Promise<void>;
  schedule(o: { notifications: object[] }): Promise<unknown>;
  cancel(o: { notifications: { id: number }[] }): Promise<void>;
}

export const REMINDER_ID = 1101;
const CHANNEL = 'helpers';

export class Reminder {
  /** Plugin calls go one after another: a quick return must not cancel before the notification is set. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private plugin: NotificationsPlugin | undefined, private android: boolean) {}

  get available() {
    return !!this.plugin;
  }

  private run<T>(f: (p: NotificationsPlugin) => Promise<T>, otherwise: T): Promise<T> {
    if (!this.plugin) return Promise.resolve(otherwise);
    const r = this.chain.then(() => f(this.plugin!)).catch(() => otherwise);
    this.chain = r;
    return r;
  }

  /** Asks the system; true — notifications are allowed. */
  allow(): Promise<boolean> {
    return this.run(async (p) => (await p.checkPermissions()).display === 'granted' || (await p.requestPermissions()).display === 'granted', false);
  }

  set(at: number): Promise<unknown> {
    return this.run(async (p) => {
      if ((await p.checkPermissions()).display !== 'granted') return;
      // made again every time: its name follows the language of the game
      if (this.android) await p.createChannel({ id: CHANNEL, name: t('reminder.channel'), description: t('reminder.switch_text'), importance: 3, visibility: 1 });
      await p.schedule({
        notifications: [{ id: REMINDER_ID, title: t('reminder.title'), body: t('reminder.body'), channelId: CHANNEL, smallIcon: 'ic_stat_shine', iconColor: '#FFD66B', schedule: { at: new Date(at), allowWhileIdle: true } }],
      });
    }, undefined);
  }

  clear(): Promise<unknown> {
    return this.run((p) => p.cancel({ notifications: [{ id: REMINDER_ID }] }), undefined);
  }
}
