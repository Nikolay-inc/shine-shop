// «Написать в поддержку»: a letter in the player's mail app with the player id and the version, nothing else.
import { t } from './i18n';

/** The studio's public support address (the same as in Glowtrail). */
export const SUPPORT_EMAIL = 'severgamessupport@gmail.com';
/** The policy page appears at step 11.2 (FLAGS.privacyPage); it lies next to the game. */
export const PRIVACY_URL = 'privacy.html';

export function supportUrl(info: { version: string; build: number; playerId: string }): string {
  const version = info.build ? `${info.version} (${info.build})` : info.version;
  const subject = t('support.subject', { version });
  const body = `${t('support.hello')}\n\n\n\n— — —\n${t('support.version', { version })}\n${t('support.player', { id: info.playerId })}`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
