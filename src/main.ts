import './style.css';
import { Game } from './game/game';
import { hasWebGL, isWebglError, showFatal, showWebglScreen } from './ui/fatal';
import { applySafeOverride } from './ui/safeArea';

const root = document.getElementById('app')!;
applySafeOverride(document.documentElement, location.search);
if (!hasWebGL()) showWebglScreen(root);
else
  new Game(root).start().catch((e) => {
    if (isWebglError(e)) showWebglScreen(root);
    else showFatal(root, e);
  });
