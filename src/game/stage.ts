// Three.js stage: green workshop backdrop, bench, neutral-warm key light with a soft shadow, the item pivot, picking.
import { DIRT_PROGRAM } from './dirtMaterial';
import { reportGl } from '../monitoring';
import * as THREE from 'three';
import { StudioEnvironment } from './studioEnv';
import { surfaceNormal, type PreparedItem } from './itemPrep';

export interface Hit {
  /** Hit point in item space (unit-sphere coordinates). */
  local: THREE.Vector3;
  point: THREE.Vector3;
  /** Unit surface normal at the hit in item space, from the vertex normals as stored (not turned towards the ray). */
  normal: THREE.Vector3;
}

/** Height of the bench top the item rests on. */
const PEDESTAL_TOP = 0;
const ITEM_LIFT = 1.06; // initial centre height of the unit-sphere item (it then rests on the bench)
/** Real-world reference (cm) that conveys the item's true size: the width of a bench board. */
const PLANK_CM = 14;
/** ~4000 K: soft neutral-warm lamp (docs/design/README.md «Сцена и свет»). */
export const KEY_COLOR = 0xffdcb8;
/** Strength of the studio reflections (metals must not go black). */
export const ENV_INTENSITY = 1.25;
/** Item height on screen (share of the canvas height) when no HUD band is set. */
const ITEM_SCREEN_H = 0.6;
/** Item height as a share of the free band between the top HUD and the item name (Р.4). */
const ITEM_BAND_H = 0.86;
// scratch objects: the per-frame code allocates nothing
const corner = new THREE.Vector3();
const tmpV = new THREE.Vector3();
/** The pose every item starts in. */
const START_YAW = 0.55;
const START_PITCH = 0.15;

/** Item-space direction towards the camera in the start pose (stickers go on the side the player sees first). */
export function startViewDir(): [number, number, number] {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(START_PITCH, START_YAW, 0, 'XYZ')).invert();
  const v = new THREE.Vector3(0, 0.2, 1).normalize().applyQuaternion(q);
  return [v.x, v.y, v.z];
}
const tmpW = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
const camTarget = new THREE.Vector3();
const hitLocal = new THREE.Vector3();
const hitNormal = new THREE.Vector3();
const scratchScreen = { x: 0, y: 0 };
const scratchRect = { left: 0, top: 0, right: 0, bottom: 0 };

export interface ScreenPoint {
  x: number;
  y: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 9 / 16, 0.1, 60);
  readonly pivot = new THREE.Group();
  private item: PreparedItem | null = null;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private baseDist = 7;
  zoom = 1;
  /** Rotation state: yaw/pitch with inertia. */
  yaw = 0.5;
  pitch = 0.18;
  private velYaw = 0;
  private velPitch = 0;
  private width = 1;
  private height = 1;
  bob = 0;
  /** 0.62 (small item, more empty space around it) … 1 (large item fills the frame). */
  private fill = 1;
  private tableMap: THREE.Texture | null = null;
  private turnTo: { yaw: number; pitch: number } | null = null;
  /** Screen rects (canvas px) of HUD the item must not sit under — the item is framed to stay clear of them. */
  private hudZones: { left: number; top: number; right: number; bottom: number }[] = [];
  /** Free band (canvas px) between the top HUD and the item name: the item is centred in it (lens shift). */
  private band = { top: 0, bottom: 0 };

  constructor(canvas: HTMLCanvasElement) {
    // ?quality=low: no MSAA, no shadows — for e2e on software WebGL (CI); game logic is identical
    const low = new URLSearchParams(location.search).get('quality') === 'low';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      if (gl.isContextLost()) return; // every shader "fails" then
      const log = { program: gl.getProgramInfoLog(program)?.trim() ?? '', vertex: gl.getShaderInfoLog(vs)?.trim() ?? '', fragment: gl.getShaderInfoLog(fs)?.trim() ?? '' };
      console.error('shader error', log);
      reportGl('shader', log);
    };
    this.buildEnvironment();
    this.scene.environmentIntensity = ENV_INTENSITY;
    // GPU context loss (driver reset, tab in background on mobile): keep the page, wait for the browser to restore it
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allows webglcontextrestored (three.js does it too; kept explicit)
      this.contextLost = true;
      const { memory, render } = this.renderer.info;
      // phones take the context from hidden pages as a matter of course: the tag tells those apart
      reportGl('context_lost', { ...memory, calls: render.calls, reason: (e as WebGLContextEvent).statusMessage, pixelRatio: this.renderer.getPixelRatio() }, { hidden: String(document.hidden) });
      this.onContextChange?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      // three.js re-uploads geometry and textures by itself; the PMREM environment was a GPU-only render target
      this.buildEnvironment();
      this.onContextChange?.(false);
    });
    this.scene.background = new THREE.Color(0x06140f);
    this.scene.fog = new THREE.Fog(0x06140f, 14, 28);

    this.buildWorkshop();
    this.pivot.position.set(0, PEDESTAL_TOP + ITEM_LIFT, 0);
    this.scene.add(this.pivot);
  }

  private buildWorkshop() {
    // key: soft neutral-warm lamp (~4000 K) above-left with a soft shadow; weak neutral rim from behind;
    // fill comes from the studio environment (and a faint hemisphere so the bench is not black)
    const key = new THREE.SpotLight(KEY_COLOR, 85, 30, 0.42, 0.9, 1.6);
    key.position.set(-2.8, 7.6, 4.0);
    key.target.position.set(0, ITEM_LIFT * 0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 6;
    key.shadow.camera.near = 3;
    key.shadow.camera.far = 16;
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xfff4e6, 0.7);
    rim.position.set(4, 3.5, -4);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x0b2a20, 0.2));

    // the workshop behind, blurred in advance
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 19.5),
      new THREE.MeshBasicMaterial({ map: backdropTexture(), fog: false, toneMapped: false }),
    );
    wall.position.set(0, 3.6, -9);
    this.scene.add(wall);

    // dark green bench; the key spot makes the pool of soft light under the item
    this.tableMap = benchTexture();
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 16),
      new THREE.MeshStandardMaterial({ map: this.tableMap, roughness: 0.85, metalness: 0, envMapIntensity: 0.1, color: 0x8fa8a0 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.set(0, PEDESTAL_TOP, -1);
    table.receiveShadow = true;
    this.scene.add(table);
  }

  contextLost = false;

  /** Did the GPU run out of memory since the last look? Asked once per item: the answer waits for the GPU. */
  outOfMemory(): boolean {
    const gl = this.renderer.getContext();
    let out = false;
    for (let i = 0; i < 8; i++) {
      const code = gl.getError();
      if (code === gl.NO_ERROR || code === gl.CONTEXT_LOST_WEBGL) break;
      out ||= code === gl.OUT_OF_MEMORY;
    }
    return out;
  }

  /** Called with true when the WebGL context is lost and false when it is restored. */
  onContextChange?: (lost: boolean) => void;

  private buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const old = this.scene.environment;
    const studio = new StudioEnvironment();
    this.scene.environment = pmrem.fromScene(studio, 0.03).texture;
    studio.dispose();
    old?.dispose();
    pmrem.dispose();
  }

  /** Device limit for the pixel ratio (adaptive quality never goes above it). */
  readonly maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  /** Applies a pixel ratio chosen by adaptPixelRatio (src/core/quality.ts). */
  setPixelRatio(pr: number) {
    if (pr === this.renderer.getPixelRatio()) return;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyBand();
    this.fitCamera();
  }

  /** Lens shift: the point the camera looks at lands in the middle of the free band, not of the screen. */
  private applyBand() {
    const { top, bottom } = this.band;
    if (bottom - top > 40 && this.height > 1) this.camera.setViewOffset(this.width, this.height, 0, this.height / 2 - (top + bottom) / 2, this.width, this.height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /**
   * @param sizeCm  real largest dimension of the item
   * @param radiusCm real bounding-sphere radius (= 1 world unit, since items are normalized to a unit sphere)
   */
  /**
   * The shader programs of the items stay alive when their materials go (9.3): three.js deletes a program with its last
   * material, and the next item compiled the same one again — more than half of its preparation. There are only a few
   * kinds (glass, with or without a normal map…).
   */
  private keepPrograms() {
    for (const p of (this.renderer.info.programs ?? []) as { cacheKey: string; usedTimes: number }[]) {
      if (this.kept.has(p) || !p.cacheKey.includes(DIRT_PROGRAM)) continue;
      this.kept.add(p);
      p.usedTimes++;
    }
  }
  private kept = new WeakSet<object>();

  /** Compiles what an item needs while another one is on the stand (9.3); the browser does it in the background if it can. */
  async warm(item: PreparedItem): Promise<void> {
    try {
      await this.renderer.compileAsync(item.root, this.camera, this.scene);
      this.keepPrograms();
    } finally {
      for (const m of item.meshes) (m.material as THREE.Material).dispose();
    }
  }

  setItem(item: PreparedItem | null, sizeCm = 20, radiusCm = 12) {
    if (this.item) {
      this.keepPrograms();
      this.pivot.remove(this.item.root);
      // geometry is cached per item type (ItemFactory); only materials are per instance
      for (const m of this.item.meshes) (m.material as THREE.Material).dispose();
    }
    this.item = item;
    if (item) {
      this.pivot.add(item.root);
      this.yaw = START_YAW;
      this.pitch = START_PITCH;
      this.velYaw = this.velPitch = 0;
      this.zoom = 1;
      this.applyScale(sizeCm, radiusCm);
      this.fitCamera();
      this.pivot.position.y = PEDESTAL_TOP + this.restLift();
    }
  }

  /**
   * Frame the item by its bounding box (not the sphere), so long thin things (hammer, lamp) are not tiny:
   * height ~86 % of the free band between the top HUD and the item name (Р.4; without a band ~60 % of the screen),
   * width up to ~80 %; the helper bubble pushes it back.
   */
  private fitCamera() {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const size = this.item ? this.item.box.getSize(new THREE.Vector3()) : new THREE.Vector3(1.4, 1.4, 1.4);
    const halfH = (size.y / 2) * 1.05;
    const halfW = (Math.hypot(size.x, size.z) / 2) * 0.85;
    const bandH = this.band.bottom - this.band.top;
    const share = bandH > 40 && this.height > 1 ? (ITEM_BAND_H * bandH) / this.height : ITEM_SCREEN_H;
    const byBox = Math.max(halfH / (share * t), halfW / (0.8 * t * this.camera.aspect));
    // never so close that rotating swings the item far out of the frame
    const bySphere = Math.max(1 / (0.75 * t), 1 / (1.05 * t * this.camera.aspect));
    this.baseDist = Math.max(byBox, bySphere * 0.75);
    // step back until the item's projected box (initial pose) clears the HUD zones (the helper bubble)
    if (this.item && this.hudZones.length) {
      for (let i = 0; i < 30 && this.hudOverlap(); i++) this.baseDist *= 1.04;
    }
  }

  setHudZones(z: { left: number; top: number; right: number; bottom: number }[], band?: { top: number; bottom: number }) {
    this.hudZones = z;
    if (band) {
      this.band = band;
      this.applyBand();
    }
    this.fitCamera();
  }

  /** Projected bounding box of the item in its current pose (canvas px). */
  itemRect(out = { left: 0, top: 0, right: 0, bottom: 0 }) {
    if (!this.item) return out;
    const saveTurn = this.turnTo;
    this.update(0);
    this.turnTo = saveTurn;
    this.pivot.updateMatrixWorld(true);
    const b = this.item.box;
    out.left = out.top = Infinity;
    out.right = out.bottom = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(this.pivot.matrixWorld);
      const p = this.toScreen(corner, scratchScreen);
      out.left = Math.min(out.left, p.x);
      out.right = Math.max(out.right, p.x);
      out.top = Math.min(out.top, p.y);
      out.bottom = Math.max(out.bottom, p.y);
    }
    return out;
  }

  private hudOverlap(): boolean {
    const r = this.itemRect(scratchRect);
    return this.hudZones.some((z) => r.left < z.right && r.right > z.left && r.top < z.bottom && r.bottom > z.top);
  }

  /** Dark silhouette of an item (album "next" card), rendered off-screen. */
  silhouette(meshes: THREE.Mesh[], box: THREE.Box3, size = 112): string {
    const scene = new THREE.Scene();
    const mat = new THREE.MeshBasicMaterial({ color: 0x041a12, side: THREE.DoubleSide }); // a dark green shadow of the item (README: no brown)
    const g = new THREE.Group();
    for (const m of meshes) g.add(new THREE.Mesh(m.geometry, mat));
    g.rotation.set(0.15, 0.55, 0, 'XYZ');
    scene.add(g);
    const sz = box.getSize(new THREE.Vector3());
    const half = Math.max(sz.x, sz.y, sz.z) * 0.5;
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 10);
    cam.position.set(0, 0, 4);
    cam.lookAt(0, 0, 0);
    const rt = new THREE.WebGLRenderTarget(size, size);
    const prevTarget = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearColor(new THREE.Color());
    const prevAlpha = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    const px = new Uint8Array(size * size * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose();
    mat.dispose();
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const img = c.getContext('2d')!.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); // GL rows are bottom-up
    c.getContext('2d')!.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  /** Real scale: the bench boards keep their real width relative to the item; small items stay a bit smaller. */
  private applyScale(sizeCm: number, radiusCm: number) {
    const t = THREE.MathUtils.clamp(Math.log(sizeCm / 8) / Math.log(96 / 8), 0, 1);
    this.fill = 0.92 + 0.08 * t;
    const plank = THREE.MathUtils.clamp(PLANK_CM / radiusCm, 0.25, 4);
    this.tableMap?.repeat.set(30 / (6 * plank), 16 / (6 * plank));
  }

  /** How high the item centre must be for its rotated bounding box to rest on the pedestal. */
  private restLift(): number {
    if (!this.item) return ITEM_LIFT;
    const b = this.item.box;
    const q = tmpQ.setFromEuler(tmpE.set(this.pitch, this.yaw, 0, 'XYZ'));
    let minY = Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyQuaternion(q);
      minY = Math.min(minY, corner.y);
    }
    return -minY + 0.03;
  }

  rotate(dx: number, dy: number) {
    const k = 0.009;
    this.velYaw = dx * k;
    this.velPitch = dy * k;
    this.yaw += dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -1.5, 1.5);
    this.turnTo = null;
  }

  /** Turns the item about its vertical axis by `rad` (the stand spins slowly while polishing). */
  spin(rad: number) {
    this.yaw += rad;
    this.turnTo = null;
  }

  release() {
    /* keep velocity for inertia */
  }

  stopInertia() {
    this.velYaw = this.velPitch = 0;
    this.turnTo = null;
  }

  /** Smoothly turns the item to the given angles (nearest equivalent yaw). */
  turnToAngles(yaw: number, pitch: number) {
    const twoPi = Math.PI * 2;
    this.velYaw = this.velPitch = 0;
    this.turnTo = { yaw: yaw + Math.round((this.yaw - yaw) / twoPi) * twoPi, pitch };
  }

  /** Smoothly turns the item so that item-space direction `d` faces the camera. */
  faceDirection(d: THREE.Vector3) {
    const yaw = Math.atan2(-d.x, d.z);
    const pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)) + 0.15, -1.5, 1.5);
    // nearest equivalent yaw
    const twoPi = Math.PI * 2;
    const target = yaw + Math.round((this.yaw - yaw) / twoPi) * twoPi;
    this.velYaw = this.velPitch = 0;
    this.turnTo = { yaw: target, pitch };
  }

  setZoom(z: number) {
    this.zoom = THREE.MathUtils.clamp(z, 0.5, 1.35);
  }

  update(dt: number) {
    const damp = Math.pow(0.02, dt);
    this.velYaw *= damp;
    this.velPitch *= damp;
    this.yaw += this.velYaw * 0.5 * (dt * 60);
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.velPitch * 0.5 * (dt * 60), -1.5, 1.5);
    if (this.turnTo) {
      const k = 1 - Math.pow(0.04, dt);
      this.yaw += (this.turnTo.yaw - this.yaw) * k;
      this.pitch += (this.turnTo.pitch - this.pitch) * k;
      if (Math.abs(this.turnTo.yaw - this.yaw) + Math.abs(this.turnTo.pitch - this.pitch) < 0.01) this.turnTo = null;
    }
    this.pivot.rotation.set(this.pitch, this.yaw, 0, 'XYZ');
    // rest on the pedestal; lift smoothly when a rotation needs more clearance
    const lift = PEDESTAL_TOP + this.restLift();
    this.pivot.position.y += (lift - this.pivot.position.y) * (dt > 0 ? 1 - Math.pow(0.001, dt) : 1);
    const d = (this.baseDist * this.zoom) / this.fill;
    const target = camTarget.set(0, this.pivot.position.y - 0.12 * this.zoom, 0);
    this.camera.position.set(0, target.y + d * 0.2, d);
    this.camera.lookAt(target);
  }

  /** Frames of the workshop scene drawn (the shop has its own counter). */
  renders = 0;

  render() {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
    this.renders++;
  }

  /** Raycast the item from canvas-relative pixel coords. */
  pick(x: number, y: number): Hit | null {
    if (!this.item) return null;
    this.ndc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    (this.raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
    const hits = this.raycaster.intersectObjects(this.item.meshes, false);
    const hit = hits[0];
    if (!hit) return null;
    const local = hit.object.worldToLocal(hitLocal.copy(hit.point));
    const mesh = hit.object as THREE.Mesh;
    const normal = hit.face ? surfaceNormal(mesh.geometry, hit.face.a, hit.face.b, hit.face.c, local, hitNormal) : hitNormal.set(0, 0, 0);
    return { local, point: hit.point, normal };
  }

  /** Projects a world point to canvas pixels. */
  toScreen(p: THREE.Vector3, out: ScreenPoint = { x: 0, y: 0 }): ScreenPoint {
    const v = tmpV.copy(p).project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (-v.y * 0.5 + 0.5) * this.height;
    return out;
  }

  /** Item-space point → canvas pixels. */
  itemToScreen(p: { x: number; y: number; z: number }, out: ScreenPoint = { x: 0, y: 0 }): ScreenPoint {
    if (!this.item) return out;
    this.item.root.updateWorldMatrix(true, false);
    return this.toScreen(this.item.root.localToWorld(tmpW.set(p.x, p.y, p.z)), out);
  }

  /** Unit direction from the item towards the camera, in item space. */
  viewDir(out: THREE.Vector3): THREE.Vector3 {
    if (!this.item) return out.set(0, 0, 1);
    this.item.root.updateWorldMatrix(true, false);
    return this.item.root.worldToLocal(out.copy(this.camera.position)).normalize();
  }

  /** Item centre and radius (unit sphere) in canvas pixels, written into `out`. */
  itemScreen(out: { x: number; y: number; r: number }) {
    this.toScreen(this.pivot.position, out);
    const cy = out.y;
    tmpV.copy(this.pivot.position);
    tmpV.y += 1;
    tmpV.project(this.camera);
    out.r = Math.abs(cy - (-tmpV.y * 0.5 + 0.5) * this.height);
    return out;
  }

  /** Renders and returns a square JPEG crop around the item (for "до/после"). */
  snapshot(size = 360): string {
    this.update(0);
    this.render();
    const src = this.renderer.domElement;
    if (!src.width || !src.height) return '';
    const c = this.toScreen(this.pivot.getWorldPosition(new THREE.Vector3()));
    const top = this.toScreen(this.pivot.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.25, 0)));
    const sx = src.width / this.width;
    const half = Math.abs(c.y - top.y) * sx;
    const out = document.createElement('canvas');
    out.width = out.height = size;
    const g = out.getContext('2d')!;
    g.fillStyle = '#06140f';
    g.fillRect(0, 0, size, size);
    g.drawImage(src, c.x * sx - half, c.y * sx - half, half * 2, half * 2, 0, 0, size, size);
    return out.toDataURL('image/jpeg', 0.86);
  }
}


/** Bench top: dark green lacquer with fine long grain (its repeat follows the item's real size). */
function benchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#123f31';
  g.fillRect(0, 0, 512, 512);
  // boards 128 px wide, a slightly different shade each, thin dark seams
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ['#134233', '#113b2e', '#144536', '#103a2d'][i];
    g.fillRect(0, i * 128, 512, 126);
    g.fillStyle = 'rgba(3,18,12,0.55)';
    g.fillRect(0, i * 128 + 126, 512, 2);
  }
  // long grain
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = i % 3 ? 'rgba(3,18,12,0.16)' : 'rgba(159,245,212,0.05)';
    g.lineWidth = 0.8 + ((i * 7) % 5) * 0.3;
    g.beginPath();
    const yy = (i * 37) % 512;
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, yy + Math.sin(x / 70 + i) * 2.5);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/**
 * The workshop behind the item, blurred in advance (one texture, no depth of field): green metallic radial
 * gradient, a diagonal sheen, shelves and tools as soft dark shapes, 8 bokeh in the sheen's colours, fine flakes.
 * Colours from docs/design/README.md (--bg). Vignette and grain are a CSS layer over the canvas (#scene-fx).
 */
function backdropTexture(): THREE.CanvasTexture {
  const W = 1024, H = 768;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const bg = g.createRadialGradient(W * 0.5, H * 0.38, 20, W * 0.5, H * 0.45, W * 0.72);
  bg.addColorStop(0, '#2A7259');
  bg.addColorStop(0.45, '#113A2D');
  bg.addColorStop(1, '#06140F');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // workshop silhouettes, soft (the blur is the «depth of field»)
  g.filter = 'blur(7px)';
  g.fillStyle = 'rgba(3,18,12,0.5)';
  g.fillRect(40, 520, 944, 20); // shelf
  const jars = [70, 110, 60, 95, 130, 80, 105, 70, 120, 90];
  for (let i = 0; i < jars.length; i++) g.fillRect(70 + i * 92, 520 - jars[i], 44 + (i * 13) % 26, jars[i]);
  g.fillStyle = 'rgba(3,18,12,0.38)';
  g.fillRect(600, 120, 330, 230); // pegboard
  g.fillStyle = 'rgba(3,18,12,0.45)';
  g.fillRect(650, 150, 12, 150); // tools on it
  g.fillRect(720, 150, 80, 18);
  g.fillRect(752, 166, 12, 140);
  g.beginPath();
  g.arc(860, 170, 22, 0, Math.PI * 2);
  g.fill();
  g.fillRect(852, 170, 14, 150);
  g.fillStyle = 'rgba(63,211,160,0.07)'; // a tall window glow on the left
  g.fillRect(90, 90, 200, 300);
  // diagonal sheen (the metallic «перелив»)
  g.filter = 'blur(30px)';
  const sh = g.createLinearGradient(0, H, W, 0);
  sh.addColorStop(0.3, 'rgba(159,245,212,0)');
  sh.addColorStop(0.5, 'rgba(159,245,212,0.12)');
  sh.addColorStop(0.58, 'rgba(255,233,160,0.06)');
  sh.addColorStop(0.75, 'rgba(159,245,212,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, W, H);
  // bokeh: 8 soft discs, mint and brass
  g.filter = 'blur(5px)';
  const bokeh = [
    [120, 200, 34, '159,245,212', 0.16], [300, 120, 22, '255,233,160', 0.14], [820, 110, 30, '159,245,212', 0.12],
    [930, 300, 40, '255,233,160', 0.1], [210, 420, 26, '159,245,212', 0.1], [700, 430, 20, '255,233,160', 0.12],
    [520, 90, 16, '159,245,212', 0.14], [60, 560, 38, '255,233,160', 0.08],
  ] as const;
  for (const [x, y, r, rgb, a] of bokeh) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(0.8, `rgba(${rgb},${a * 0.8})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // metallic flakes: tiny light dots, a few brighter
  g.filter = 'none';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2200; i++) {
    const a = rnd() < 0.04 ? 0.35 : 0.05 + rnd() * 0.07;
    g.fillStyle = `rgba(207,227,217,${a.toFixed(3)})`;
    g.fillRect(rnd() * W, rnd() * H, 1.2, 1.2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
