// Sticker art drawn in code: one atlas row per design (price tag, «Уценка», lot number), texts from src/i18n.
// The shader maps each sticker's frame onto its row, so the text stays sharp at any zoom.
import * as THREE from 'three';
import { fmt, t } from '../i18n';
import type { DirtUniforms } from './dirtMaterial';
import { STICKER_CELL, STICKER_CORNER, STICKER_DESIGNS, rng, type Sticker } from './layerGen';

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Text that fits `w` px: the font shrinks until it does. */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, px: number, weight = 800) {
  let size = px;
  do {
    g.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    if (g.measureText(text).width <= w) break;
    size -= 2;
  } while (size > 10);
  g.fillText(text, x, y);
}

/** The atlas for one item (numbers on the tags depend on the seed). */
export function stickerAtlas(seed: number): THREE.CanvasTexture {
  const { w: W, h: H } = STICKER_CELL;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H * STICKER_DESIGNS;
  const g = c.getContext('2d')!;
  const rand = rng(seed + 101);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let d = 0; d < STICKER_DESIGNS; d++) {
    const y0 = d * H;
    // paper with an old, uneven tone
    roundRect(g, 1, y0 + 1, W - 2, H - 2, STICKER_CORNER);
    g.fillStyle = ['#f6f0e0', '#f2d75c', '#c9a77a'][d];
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(120, 90, 40, ${0.03 + rand() * 0.05})`;
      g.beginPath();
      g.arc(rand() * W, y0 + rand() * H, 8 + rand() * 30, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    if (d === 0) {
      // price tag: red frame, a small title, a big number
      roundRect(g, 14, y0 + 14, W - 28, H - 28, STICKER_CORNER - 8);
      g.strokeStyle = '#c0392b';
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = '#c0392b';
      fitText(g, t('sticker.price'), W / 2, y0 + 52, W - 70, 34, 700);
      g.fillStyle = '#2b2118';
      fitText(g, fmt(5 + Math.floor(rand() * 95) * 5), W / 2, y0 + 118, W - 70, 76);
    } else if (d === 1) {
      // «Уценка»: diagonal stripes, bold red word
      g.save();
      roundRect(g, 1, y0 + 1, W - 2, H - 2, STICKER_CORNER);
      g.clip();
      g.strokeStyle = 'rgba(200, 120, 20, 0.35)';
      g.lineWidth = 10;
      for (let x = -H; x < W + H; x += 34) {
        g.beginPath();
        g.moveTo(x, y0 + H);
        g.lineTo(x + H, y0);
        g.stroke();
      }
      g.restore();
      g.fillStyle = '#b3261e';
      fitText(g, t('sticker.sale'), W / 2, y0 + H / 2 + 4, W - 50, 66);
    } else {
      // lot number: kraft paper, dashed frame, a string hole
      roundRect(g, 16, y0 + 16, W - 32, H - 32, STICKER_CORNER - 8);
      g.setLineDash([12, 8]);
      g.strokeStyle = '#5a3d1e';
      g.lineWidth = 4;
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#7a5a36';
      g.beginPath();
      g.arc(42, y0 + H / 2, 11, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#3b2814';
      fitText(g, t('sticker.lot', { n: 10 + Math.floor(rand() * 290) }), W / 2 + 18, y0 + H / 2 + 2, W - 110, 52);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Puts the stickers' frames into the dirt uniforms. */
export function setStickerUniforms(u: DirtUniforms, stickers: readonly Sticker[], atlas: THREE.Texture | null) {
  u.uStkTex.value = atlas;
  u.uStkCount.value = stickers.length;
  stickers.forEach((s, i) => {
    u.uStkC.value[i].set(s.c[0], s.c[1], s.c[2]);
    u.uStkU.value[i].set(s.u[0], s.u[1], s.u[2]).divideScalar(s.hw);
    u.uStkV.value[i].set(s.v[0], s.v[1], s.v[2]).divideScalar(s.hh);
    u.uStkN.value[i].set(s.n[0], s.n[1], s.n[2]);
    u.uStkRow.value[i] = s.design;
  });
}
