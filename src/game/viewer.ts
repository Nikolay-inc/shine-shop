// The album's 3D view (4.2): a restored item turning on its own, the finger turns it. Drawn by the shared renderer
// into a render target and copied to a 2D canvas (no second WebGL context), like the «Новое» card.
import * as THREE from 'three';
import { ENV_INTENSITY, KEY_COLOR } from './stage';

const prevClear = new THREE.Color();
/** Linear → sRGB bytes (the render target holds linear colour). */
const SRGB = new Uint8Array(256).map((_, i) => {
  const c = i / 255;
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
});

export class ItemViewer {
  readonly canvas: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  private pivot = new THREE.Group();
  private rt: THREE.WebGLRenderTarget;
  private px: Uint8Array;
  private img: ImageData;
  private yaw = 0.6;
  private pitch = 0.25;
  private velYaw = 0;
  private idle = 0;
  private drag: { x: number; y: number } | null = null;
  /** Frames drawn (e2e checks it turns). */
  frames = 0;

  constructor(private renderer: THREE.WebGLRenderer, model: THREE.Group, box: THREE.Box3, env: THREE.Texture | null, readonly size = 384) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.canvas.className = 'viewer-canvas';
    this.img = this.canvas.getContext('2d')!.createImageData(size, size);
    this.px = new Uint8Array(size * size * 4);
    this.rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    // centre the model on its box, fit the camera to its bounding sphere
    const c = box.getCenter(new THREE.Vector3());
    model.position.sub(c);
    this.pivot.add(model);
    this.scene.add(this.pivot);
    const r = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
    this.camera.position.set(0, 0, (r / Math.sin(THREE.MathUtils.degToRad(15))) * 1.08);
    this.camera.lookAt(0, 0, 0);
    this.scene.environment = env;
    // the workshop's light: studio reflections, ~4000 K key above-left, weak neutral rim, green-dark ground
    this.scene.environmentIntensity = ENV_INTENSITY;
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x0b2a20, 0.6));
    const key = new THREE.DirectionalLight(KEY_COLOR, 2.4);
    key.position.set(-2, 3, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xfff4e6, 0.6);
    rim.position.set(3, 1, -3);
    this.scene.add(rim);
    this.canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  private onDown = (e: PointerEvent) => {
    this.drag = { x: e.clientX, y: e.clientY };
    this.velYaw = 0;
    e.preventDefault();
  };
  private onMove = (e: PointerEvent) => {
    if (!this.drag) return;
    const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
    this.drag = { x: e.clientX, y: e.clientY };
    this.yaw += dx * 0.012;
    this.velYaw = dx * 0.012;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.01, -1.2, 1.2);
    this.idle = 0;
  };
  private onUp = () => {
    this.drag = null;
  };

  /** e2e: turns the model as a drag would. */
  turn(rad: number) {
    this.yaw += rad;
    this.idle = 0;
  }

  get angle(): number {
    return this.yaw;
  }

  /** Advances by dt seconds and draws one frame. */
  step(dt: number) {
    if (!this.drag) {
      this.idle += dt;
      this.velYaw *= Math.pow(0.04, dt);
      // a slow turn of its own after a moment without the finger
      this.yaw += this.velYaw + (this.idle > 1.5 ? dt * 0.5 : 0);
    }
    this.pivot.rotation.set(this.pitch, this.yaw, 0, 'XYZ');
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
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.rt.dispose();
    // geometry and materials belong to the item template (shared with the workshop)
  }
}
