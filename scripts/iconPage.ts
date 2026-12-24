// The picture of the app icon (11.2): a pocket watch, half still under dust and rust, half polished to a shine, on the
// green of the evening workshop with warm lamp light. All in code: simple forms with the game's studio light; the two
// states are two renders of one watch joined along a wipe. `window.art(kind, w, h)` → PNG data URL, for make-icons.ts
// and store-shots.ts.
import * as THREE from 'three';
import { StudioEnvironment } from '../src/game/studioEnv';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const pmrem = new THREE.PMREMGenerator(renderer);
const env = pmrem.fromScene(new StudioEnvironment(), 0.02).texture;
const rnd = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;

const canvas = (w: number, h = w) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};

/** Rust and dust: blotches of three browns over grey, the same every time. */
function grime(): THREE.Texture {
  const [c, g] = canvas(512);
  const r = rnd(77);
  g.fillStyle = '#a19a8c';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = ['#6e5844', '#b9b3a5', '#857a6a', '#96643c', '#cbc5b7'][Math.floor(r() * 5)];
    g.globalAlpha = 0.12 + r() * 0.25;
    g.beginPath();
    g.arc(r() * 512, r() * 512, 2 + r() ** 4 * 34, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const dirt = grime();

function watch(dirty: boolean): THREE.Group {
  const g = new THREE.Group();
  const old = (tint: number) => new THREE.MeshStandardMaterial({ map: dirt, color: tint, roughness: 0.95, metalness: 0.1 });
  const brass = dirty ? old(0xe6d8c4) : new THREE.MeshStandardMaterial({ color: 0xffc04a, metalness: 1, roughness: 0.16 });
  const deep = dirty ? old(0xb5a590) : new THREE.MeshStandardMaterial({ color: 0xd9962c, metalness: 1, roughness: 0.28 });
  const face = dirty ? old(0xffffff) : new THREE.MeshPhysicalMaterial({ color: 0xfff6df, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 });
  const ink = new THREE.MeshStandardMaterial({ color: dirty ? 0x4a3a2c : 0x0f3a2c, roughness: 0.5 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  };
  // the case: a turned profile with a rounded rim and a step to the dial
  const p = [[0, -0.2], [0.75, -0.2], [0.97, -0.08], [1.03, 0.04], [1.0, 0.14], [0.92, 0.2], [0.85, 0.17], [0.82, 0.1], [0.8, 0.08]].map(([x, y]) => new THREE.Vector2(x, y));
  add(new THREE.LatheGeometry(new THREE.SplineCurve(p).getPoints(60), 160), brass).rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.83, 0.83, 0.02, 120), face, 0, 0, 0.07).rotation.x = Math.PI / 2;
  add(new THREE.TorusGeometry(0.72, 0.012, 12, 120), deep, 0, 0, 0.085);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6, big = i % 3 === 0;
    const m = add(new THREE.BoxGeometry(big ? 0.07 : 0.035, big ? 0.17 : 0.11, 0.02), ink, Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0.09);
    m.rotation.z = -a;
  }
  for (const [a, len, w] of [[-1.02, 0.4, 0.075], [0.98, 0.56, 0.055]]) {
    const hand = add(new THREE.BoxGeometry(w, len, 0.025), ink, Math.sin(a) * len * 0.42, Math.cos(a) * len * 0.42, 0.125);
    hand.rotation.z = -a;
  }
  add(new THREE.SphereGeometry(0.075, 32, 20), brass, 0, 0, 0.12);
  // the crown and the bow
  add(new THREE.CylinderGeometry(0.11, 0.14, 0.16, 48), deep, 0, 1.06, 0);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.17, 24), brass, 0, 1.2, 0);
  for (let i = 0; i < 18; i++) add(new THREE.CylinderGeometry(0.014, 0.014, 0.17, 6), deep, Math.sin((i * Math.PI) / 9) * 0.172, 1.2, Math.cos((i * Math.PI) / 9) * 0.172);
  add(new THREE.TorusGeometry(0.25, 0.055, 24, 80), brass, 0, 1.42, 0);
  g.rotation.set(-0.22, 0.3, -0.12);
  return g;
}

/** One state of the watch, `size` px, transparent; the watch with its bow fills the height. */
function render(dirty: boolean, size: number): HTMLCanvasElement {
  const s = new THREE.Scene();
  s.environment = env;
  s.environmentIntensity = dirty ? 0.8 : 1.25;
  const key = new THREE.DirectionalLight(0xffe6c0, dirty ? 1.4 : 2.4);
  key.position.set(-2.5, 4, 5);
  const o = watch(dirty);
  s.add(key, o);
  renderer.setSize(size, size, false);
  renderer.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  cam.position.set(0, 0.28, 7);
  cam.lookAt(0, 0.28, 0);
  renderer.render(s, cam);
  const [c, g] = canvas(size);
  g.drawImage(renderer.domElement, 0, 0);
  return c;
}

/** The wipe between the two states: a soft S from the upper right to the lower left. */
function wipe(g: CanvasRenderingContext2D, n: number) {
  g.moveTo(n * 0.66, -n * 0.05);
  g.bezierCurveTo(n * 0.36, n * 0.34, n * 0.66, n * 0.6, n * 0.33, n * 1.05);
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, a = 1) {
  g.save();
  g.translate(x, y);
  g.globalAlpha = a;
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.1);
  glow.addColorStop(0, 'rgba(255,246,214,.75)');
  glow.addColorStop(1, 'rgba(255,230,160,0)');
  g.fillStyle = glow;
  g.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  g.fillStyle = '#fffdf2';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const q = (i * Math.PI) / 4, d = i % 2 ? r * 0.16 : r;
    g.lineTo(Math.sin(q) * d, -Math.cos(q) * d);
  }
  g.fill();
  g.restore();
}

function hero(n: number): HTMLCanvasElement {
  const [out, g] = canvas(n);
  g.drawImage(render(false, n), 0, 0);
  const [d, dg] = canvas(n);
  dg.beginPath();
  wipe(dg, n);
  dg.lineTo(-n, n * 1.05);
  dg.lineTo(-n, -n);
  dg.closePath();
  dg.clip();
  dg.drawImage(render(true, n), 0, 0);
  g.drawImage(d, 0, 0);
  // the light runs along the wipe, only over the watch
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.lineCap = 'round';
  for (const [w, c] of [[0.05, 'rgba(255,240,190,.28)'], [0.022, 'rgba(255,248,222,.6)'], [0.008, '#fffdf4']] as const) {
    g.lineWidth = n * w;
    g.strokeStyle = c;
    g.beginPath();
    wipe(g, n);
    g.stroke();
  }
  g.restore();
  star(g, n * 0.76, n * 0.33, n * 0.13);
  star(g, n * 0.8, n * 0.62, n * 0.06, 0.95);
  star(g, n * 0.6, n * 0.83, n * 0.045, 0.9);
  return out;
}

/** The evening workshop: emerald, a warm lamp behind the item, bokeh. */
function backdrop(g: CanvasRenderingContext2D, w: number, h: number, cx: number, cy: number, r: number) {
  g.fillStyle = '#06140f';
  g.fillRect(0, 0, w, h);
  let q = g.createRadialGradient(cx, cy, 0, cx, cy, r * 1.5);
  for (const [s, c] of [[0, '#2f9a74'], [0.4, '#1b6b50'], [0.75, '#0e3b2c'], [1, '#06140f']] as const) q.addColorStop(s, c);
  g.fillStyle = q;
  g.fillRect(0, 0, w, h);
  q = g.createRadialGradient(cx, cy - r * 0.1, 0, cx, cy - r * 0.1, r * 0.95);
  q.addColorStop(0, 'rgba(255,205,105,.62)');
  q.addColorStop(0.5, 'rgba(255,190,90,.2)');
  q.addColorStop(1, 'rgba(255,190,90,0)');
  g.fillStyle = q;
  g.fillRect(0, 0, w, h);
  const p = rnd(4242);
  for (let i = 0; i < Math.round((14 * w * h) / (r * r * 4)); i++) {
    const x = p() * w, y = p() * h, b = r * (0.04 + p() * 0.11), warm = p() > 0.45;
    q = g.createRadialGradient(x, y, b * 0.6, x, y, b);
    q.addColorStop(0, warm ? 'rgba(255,214,107,.2)' : 'rgba(110,240,196,.17)');
    q.addColorStop(1, 'rgba(255,214,107,0)');
    g.fillStyle = q;
    g.fillRect(x - b, y - b, b * 2, b * 2);
  }
}

/** White shape for the themed icon of Android 13+: the case, the hands cut out. */
function mono(n: number, k: number): HTMLCanvasElement {
  const [c, g] = canvas(n);
  g.translate(n / 2, n / 2 + n * k * 0.09);
  g.scale(n * k, n * k);
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = 'round';
  g.beginPath();
  g.arc(0, 0, 0.36, 0, 7);
  g.fill();
  g.fillRect(-0.055, -0.45, 0.11, 0.12);
  g.lineWidth = 0.05;
  g.beginPath();
  g.arc(0, -0.5, 0.085, 0, 7);
  g.stroke();
  g.globalCompositeOperation = 'destination-out';
  g.lineWidth = 0.035;
  g.beginPath();
  g.arc(0, 0, 0.285, 0, 7);
  g.stroke();
  g.lineWidth = 0.055;
  g.beginPath();
  g.moveTo(-0.13, -0.08);
  g.lineTo(0, 0);
  g.lineTo(0.15, -0.1);
  g.stroke();
  return c;
}

const KINDS: Record<string, (w: number, h: number) => HTMLCanvasElement> = {
  /** The whole icon. */
  icon: (w) => {
    const [c, g] = canvas(w);
    backdrop(g, w, w, w / 2, w / 2, w / 2);
    const n = w * 1.0;
    g.shadowColor = 'rgba(0,0,0,.5)';
    g.shadowBlur = w * 0.05;
    g.shadowOffsetY = w * 0.025;
    g.drawImage(hero(n), 0, 0);
    return c;
  },
  /** The two layers of Android's adaptive icon: the watch stays inside the safe circle (66 of 108 dp). */
  background: (w) => {
    const [c, g] = canvas(w);
    backdrop(g, w, w, w / 2, w / 2, w * 0.42);
    return c;
  },
  foreground: (w) => {
    const [c, g] = canvas(w);
    const n = Math.round(w * 0.66);
    g.drawImage(hero(n), (w - n) / 2, (w - n) / 2);
    return c;
  },
  monochrome: (w) => mono(w, 0.62),
  /** iOS shows it «aspect fill»: a phone sees about 46 % of the width. */
  splash: (w) => {
    const [c, g] = canvas(w);
    g.fillStyle = '#06140f';
    g.fillRect(0, 0, w, w);
    const q = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w * 0.3);
    q.addColorStop(0, '#14503c');
    q.addColorStop(1, '#06140f');
    g.fillStyle = q;
    g.fillRect(0, 0, w, w);
    const n = Math.round(w * 0.24);
    g.drawImage(hero(n), (w - n) / 2, (w - n) / 2);
    return c;
  },
  hero: (w) => hero(w),
  /** Behind the store pictures: the glow is where the phone stands. */
  backdrop: (w, h) => {
    const [c, g] = canvas(w, h);
    backdrop(g, w, h, w / 2, h * 0.55, Math.max(w, h) * 0.5);
    return c;
  },
};

Object.assign(window, { art: (kind: string, w: number, h = w) => KINDS[kind](w, h).toDataURL('image/png'), ready: true });
