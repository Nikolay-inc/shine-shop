// What the store app gives to the game (stage 11): its shell puts the native plugins here before the game starts.
// In the browser it stays empty — no ads and no purchases there.
import type { AdMobPlugin } from './ads';
import type { AppPlatform } from './config';
import type { PurchasesPlugin } from './store';

export const appShell: { platform?: AppPlatform; admob?: AdMobPlugin; purchases?: PurchasesPlugin } = {};
