// 3D sprites of the interface (Р.3), rendered by npm run sprites (scripts/sprites.mjs from src/game/spriteArt.ts):
// coin, shine crystal, chest, every tool in every skin. Imported as URLs: a file loads when an <img> shows it.
const FILES = import.meta.glob('./sprites/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export function spriteUrl(name: string): string {
  return FILES[`./sprites/${name}.webp`] ?? '';
}

/** <img> of a sprite; the size comes from the CSS of its box (`.spr` fills it, keeps proportions). */
export function spriteImg(name: string, cls = ''): string {
  return `<img class="spr ${cls}" src="${spriteUrl(name)}" alt="" draggable="false">`;
}

/** A tool in a skin ('rag' — the polishing cloth). */
export function toolSprite(tool: string, skin = 'classic', cls = ''): string {
  return spriteImg(`tool-${tool}-${skin}`, cls);
}
