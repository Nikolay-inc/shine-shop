// «Написать в поддержку»: a letter in the player's mail app with the player id and the version, nothing else.
import { appShell } from './app/shell';
import { getLocale, t } from './i18n';

/** The studio's public support address (the same as in Glowtrail). */
export const SUPPORT_EMAIL = 'severgamessupport@gmail.com';
/** Where the site lives: the app has no pages of its own, and the stores need a public address. */
export const SITE_URL = 'https://nikolay-inc.github.io/shine-shop/';

/** The policy (site/privacy.html) in the player's language: next to the game on the site, by its full address in the app. */
export const privacyUrl = (): string => `${appShell.platform ? SITE_URL : ''}privacy.html#${getLocale() === 'qps' ? 'en' : getLocale()}`;

export function supportUrl(info: { version: string; build: number; playerId: string }): string {
  const version = info.build ? `${info.version} (${info.build})` : info.version;
  const subject = t('support.subject', { version });
  const body = `${t('support.hello')}\n\n\n\n— — —\n${t('support.version', { version })}\n${t('support.player', { id: info.playerId })}`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
