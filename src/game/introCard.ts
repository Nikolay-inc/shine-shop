// Live preview for the «Новое» card: a small tile with the new layer on the real dirt shader (dirtMaterial),
// cleaned in a loop by the layer's gesture. Rendered with the game's WebGL renderer into a render target and
// copied into a 2D canvas — no second WebGL context.
import * as THREE from 'three';
import { layerById, type Gesture, type IntroId } from '../core';
import { createDirtUniforms, patchMaterial } from './dirtMaterial';
import { setStickerUniforms, stickerAtlas } from './stickerArt';

const TEX = 64;
/** One loop: clean for CLEAN_S seconds, hold clean for HOLD_S. */
const CLEAN_S = 2.2;
const HOLD_S = 0.8;
/** A render target is linear (no output colour space or tone mapping): encode to sRGB when copying. */
const SRGB = new Uint8Array(256).map((_, i) => {
  const v = i / 255;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
});
const prevClear = new THREE.Color();

/** Where the hand is along the gesture at t (0..1), in tile uv (0..1, v down). */
export function gesturePoint(g: Gesture, t: number, out = { x: 0, y: 0 }) {
  switch (g) {
    case 'rub': {
      // three zig-zag rows
      const rows = 3;
      const r = Math.min(rows - 1, Math.floor(t * rows));
      const u = t * rows - r;
      out.x = 0.15 + 0.7 * (r % 2 ? 1 - u : u);
      out.y = 0.25 + (0.5 * r) / (rows - 1);
      break;
    }
    case 'swipe':
      out.x = 0.1 + 0.8 * t;
      out.y = 0.55 - 0.15 * Math.sin(t * Math.PI);
      break;
    case 'peel':
      // press on the left edge of the sticker, pull to the right
      out.x = 0.14 + 0.76 * t;
      out.y = 0.5 - 0.04 * Math.sin(t * Math.PI);
      break;
    case 'trace':
      out.x = 0.2 + 0.6 * t;
      out.y = 0.7 - 0.4 * t + 0.06 * Math.sin(t * 9);
      break;
  }
  return out;
}

export class IntroPreview {
  readonly canvas: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  private rt: THREE.WebGLRenderTarget;
  private mesh: THREE.Mesh;
  private mask = document.createElement('canvas');
  private maskCtx: CanvasRenderingContext2D;
  private maskTex: THREE.CanvasTexture;
  private dirt: THREE.DataTexture[];
  private px: Uint8Array;
  private img: ImageData;
  private t = 0;
  private last = { x: 0, y: 0 };
  private p = { x: 0, y: 0 };
  private gesture: Gesture;
  private color: string;
  private atlas: THREE.Texture | null = null;
  /** Frames drawn (e2e checks the animation runs). */
  frames = 0;

  constructor(private renderer: THREE.WebGLRenderer, readonly layer: IntroId, readonly size = 256) {
    // polishing is not a layer: the rag rubs mask 0 B on a clean, dull tile
    const polish = layer === 'polish';
    const l = polish ? { id: 'polish', mask: 0, channel: 2, gesture: 'rub' as Gesture } : layerById(layer);
    this.gesture = l.gesture;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.img = this.canvas.getContext('2d')!.createImageData(size, size);
    this.px = new Uint8Array(size * size * 4);
    this.rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    // the mask: the layer's channel of the layer's mask is "removed"
    this.mask.width = this.mask.height = TEX;
    this.maskCtx = this.mask.getContext('2d')!;
    this.maskTex = new THREE.CanvasTexture(this.mask);
    this.maskTex.colorSpace = THREE.NoColorSpace;
    this.maskTex.flipY = false; // canvas row y ↔ mask v, like the item masks and the dirt data (the hand is drawn there)
    this.color = ['rgb(255,0,0)', 'rgb(0,255,0)', 'rgb(0,0,255)'][l.channel];
    // dirt: only this layer, everywhere on the tile
    const data = [new Uint8Array(TEX * TEX * 4), new Uint8Array(TEX * TEX * 4)];
    // (a crack is a thin line where the hand will trace)
    const line: { x: number; y: number }[] = [];
    if (l.id === 'crack') for (let i = 0; i <= 40; i++) line.push(gesturePoint('trace', i / 40, { x: 0, y: 0 }));
    for (let k = 0; k < TEX * TEX; k++) {
      data[0][k * 4 + 3] = data[1][k * 4 + 3] = 255;
      let v = l.id === 'dust' ? 235 : 255;
      if (line.length) {
        const x = ((k % TEX) + 0.5) / TEX, y = (Math.floor(k / TEX) + 0.5) / TEX;
        const d = Math.min(...line.map((p) => Math.hypot(p.x - x, p.y - y)));
        v = Math.round(255 * Math.max(0, Math.min(1, (0.03 - d) / 0.015)));
      }
      if (!polish) data[l.mask][k * 4 + l.channel] = v;
    }
    this.dirt = data.map((d) => {
      const t = new THREE.DataTexture(d, TEX, TEX, THREE.RGBAFormat);
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    });
    const u = createDirtUniforms();
    u.uDirt.value = this.dirt[0];
    u.uDirt2.value = this.dirt[1];
    // the other mask stays "nothing removed"; the animated one is ours
    const blank = new THREE.DataTexture(new Uint8Array(4).fill(0), 1, 1, THREE.RGBAFormat);
    blank.needsUpdate = true;
    this.dirt.push(blank);
    u.uMask.value = l.mask === 0 ? this.maskTex : blank;
    u.uMask2.value = l.mask === 1 ? this.maskTex : blank;
    u.uSeed.value = 3.1;
    u.uDull.value = polish ? 1 : 0;
    if (layer === 'sticker') {
      // one sticker in the middle of the tile (the tile is a dome up to z = 0.12)
      this.atlas = stickerAtlas(7);
      const hw = 0.36;
      setStickerUniforms(u, [{ c: [0, 0, 0.12], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], hw, hh: hw * 0.6, design: 0, texels: new Int32Array(0) }], this.atlas);
    }
    const geo = new THREE.PlaneGeometry(1, 1, 24, 24);
    // a slightly domed tile so the light plays on it
    const pos = geo.getAttribute('position');
    // (polishing: a rounder dome, so the highlights stay small glints instead of one big sheen)
    const dome = polish ? 0.3 : 0.12;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, dome * (1 - (pos.getX(i) ** 2 + pos.getY(i) ** 2) * 2));
    geo.computeVertexNormals();
    // mask uv: canvas row y ↔ v down (like the item masks)
    const uv = geo.getAttribute('uv');
    const muv = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) {
      muv[i * 2] = uv.getX(i);
      muv[i * 2 + 1] = 1 - uv.getY(i);
    }
    geo.setAttribute('maskUv', new THREE.BufferAttribute(muv, 2));
    // polishing: a glazed tile (dull → glossy shows best without an environment map); layers: brass
    const base = polish
      ? new THREE.MeshStandardMaterial({ color: 0x5f8fc4, roughness: 0.4, metalness: 0 })
      : new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.35, metalness: 0.6 });
    this.mesh = new THREE.Mesh(geo, patchMaterial(base, u));
    base.dispose();
    this.mesh.rotation.x = -0.35;
    this.scene.add(this.mesh);
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x0b2a20, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(1, 2, 2);
    this.scene.add(sun);
    this.camera.position.set(0, 0, 2.35);
    this.camera.lookAt(0, 0, 0);
    this.restart();
  }

  private restart() {
    this.t = 0;
    this.maskCtx.fillStyle = '#000';
    this.maskCtx.fillRect(0, 0, TEX, TEX);
    gesturePoint(this.gesture, 0, this.last);
    this.maskTex.needsUpdate = true;
  }

  /** Hand position in canvas pixels (for the overlay), after the last step(). */
  handAt(out = { x: 0, y: 0 }) {
    // approximate projection of the tile's uv to the picture (the tile fills ~0.8 of the frame)
    out.x = (0.1 + this.last.x * 0.8) * this.size;
    out.y = (0.12 + this.last.y * 0.76) * this.size;
    return out;
  }

  /** Advances the loop by dt seconds and draws one frame into `canvas`. */
  step(dt: number) {
    this.t += dt;
    if (this.t > CLEAN_S + HOLD_S) this.restart();
    const k = Math.min(1, this.t / CLEAN_S);
    if (k < 1 || this.t - dt < CLEAN_S) {
      gesturePoint(this.gesture, k, this.p);
      const c = this.maskCtx;
      c.strokeStyle = this.color;
      c.lineCap = 'round';
      c.lineWidth = TEX * (this.gesture === 'trace' ? 0.1 : this.gesture === 'rub' ? 0.32 : 0.5);
      c.beginPath();
      c.moveTo(this.last.x * TEX, this.last.y * TEX);
      c.lineTo(this.p.x * TEX, this.p.y * TEX);
      c.stroke();
      if (this.gesture === 'peel') {
        // the paper comes off as one piece behind the finger
        c.fillStyle = this.color;
        c.fillRect(0, 0, this.p.x * TEX, TEX);
      }
      this.last.x = this.p.x;
      this.last.y = this.p.y;
      this.maskTex.needsUpdate = true;
    }
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    r.getClearColor(prevClear);
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    r.readRenderTargetPixels(this.rt, 0, 0, this.size, this.size, this.px);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    const S = this.size, px = this.px, out = this.img.data;
    for (let y = 0; y < S; y++) {
      const src = (S - 1 - y) * S * 4; // GL rows are bottom-up
      const dst = y * S * 4;
      for (let i = 0; i < S * 4; i += 4) {
        out[dst + i] = SRGB[px[src + i]];
        out[dst + i + 1] = SRGB[px[src + i + 1]];
        out[dst + i + 2] = SRGB[px[src + i + 2]];
        out[dst + i + 3] = px[src + i + 3];
      }
    }
    this.canvas.getContext('2d')!.putImageData(this.img, 0, 0);
    this.frames++;
  }

  dispose() {
    this.rt.dispose();
    this.maskTex.dispose();
    this.atlas?.dispose();
    for (const d of this.dirt) d.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
