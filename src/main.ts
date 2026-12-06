import './style.css';
import { Game } from './game/game';
import { hasWebGL, isWebglError, showFatal, showWebglScreen } from './ui/fatal';

const root = document.getElementById('app')!;
if (!hasWebGL()) showWebglScreen(root);
else
  new Game(root).start().catch((e) => {
    if (isWebglError(e)) showWebglScreen(root);
    else showFatal(root, e);
  });
