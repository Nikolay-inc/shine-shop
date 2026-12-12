import './style.css';
import { Game } from './game/game';
import { hasWebGL, isWebglError, showFatal, showWebglScreen } from './ui/fatal';
import { applySafeOverride } from './ui/safeArea';
import { pickLocale, setLocale } from './i18n';

const root = document.getElementById('app')!;
applySafeOverride(document.documentElement, location.search);
// language: ?lang=xx (checks), else the system's; the switch in the profile comes with step 2.4
setLocale(pickLocale(location.search));
if (!hasWebGL()) showWebglScreen(root);
else
  new Game(root).start().catch((e) => {
    if (isWebglError(e)) showWebglScreen(root);
    else showFatal(root, e);
  });
