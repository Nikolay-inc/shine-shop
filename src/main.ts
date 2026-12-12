import './style.css';
import { Game, safeStorage } from './game/game';
import { hasWebGL, isWebglError, showFatal, showWebglScreen } from './ui/fatal';
import { applySafeOverride } from './ui/safeArea';
import { pickLocale, setLocale } from './i18n';
import { SaveService } from './core/save';

const root = document.getElementById('app')!;
applySafeOverride(document.documentElement, location.search);
// language: ?lang=xx (checks), else the one saved in the profile, else the system's
setLocale(pickLocale(location.search, new SaveService(safeStorage()).savedLang()));
if (!hasWebGL()) showWebglScreen(root);
else
  new Game(root).start().catch((e) => {
    if (isWebglError(e)) showWebglScreen(root);
    else showFatal(root, e);
  });
