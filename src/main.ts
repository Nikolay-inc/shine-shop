import './style.css';
import { Game, safeStorage } from './game/game';
import { hasWebGL, isWebglError, showFatal, showWebglScreen } from './ui/fatal';
import { applySafeOverride } from './ui/safeArea';
import { pickLocale, setLocale } from './i18n';
import { SaveService } from './core/save';
import { createTelemetry } from './analytics';

/** The game waits this long for the balance from Remote Config, ms — only on the first visit, later it is cached. */
const REMOTE_WAIT = 2000;

const root = document.getElementById('app')!;
const saves = new SaveService(safeStorage());
applySafeOverride(document.documentElement, location.search);
// language: ?lang=xx (checks), else the one saved in the profile, else the system's
setLocale(pickLocale(location.search, saves.savedLang()));

async function boot() {
  if (!hasWebGL()) return showWebglScreen(root);
  const telemetry = createTelemetry(saves.savedAnalytics());
  await telemetry.begin(REMOTE_WAIT); // the balance is set before the game reads it
  await new Game(root, telemetry).start();
}
boot().catch((e) => {
  if (isWebglError(e)) showWebglScreen(root);
  else showFatal(root, e);
});
