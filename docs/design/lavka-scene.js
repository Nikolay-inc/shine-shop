// Образец сцены для макетов Shine Shop: зал лавки, мебель, растения, сундук, монета, кристалл, инструменты.
// three 0.170; модели — /public/models/*.glb игры (CC0, Poly Haven). Запуск: страница с importmap на three,
// затем window.shotHall(W, H) или window.shotObject(name, size). Для игры — взять построение сцены, не API снимков.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const SIZE = { watch: 8, compass: 15, teaset: 30, lantern: 29, goblets: 22, kettle: 37, oillamp: 80, mantelclock: 48, binocular: 18, spectacles: 16, hat: 30, chest: 96, candlestick: 22, magnifier: 27, vase: 30, wallclock: 35 };
async function model(id, sizeCm, exact) {
  const g = await loader.loadAsync(`/shine-shop/public/models/${id}.glb`);
  const o = g.scene;
  o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  const box = new THREE.Box3().setFromObject(o);
  const s = new THREE.Vector3(); box.getSize(s);
  const k = (sizeCm ?? SIZE[id] ?? 20) * (exact ? 1 : (window.ITEM_SCALE || 1)) / 100 / Math.max(s.x, s.y, s.z);
  o.scale.setScalar(k);
  const b2 = new THREE.Box3().setFromObject(o);
  const c = new THREE.Vector3(); b2.getCenter(c);
  o.position.set(-c.x, -b2.min.y, -c.z);
  const w = new THREE.Group(); w.add(o); return w;
}

// ---------- materials ----------
const M = {
  lacquer: new THREE.MeshPhysicalMaterial({ color: 0x0f3a2c, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
  lacquer2: new THREE.MeshPhysicalMaterial({ color: 0x14503d, metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.08 }),
  wall: new THREE.MeshPhysicalMaterial({ color: 0x184f3e, metalness: 0.3, roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
  wallDark: new THREE.MeshPhysicalMaterial({ color: 0x0e3428, metalness: 0.3, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xe0ac4a, metalness: 1, roughness: 0.26 }),
  brassDark: new THREE.MeshStandardMaterial({ color: 0xb78434, metalness: 1, roughness: 0.4 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.004, ior: 1.5, transparent: true, opacity: 1, specularIntensity: 1 }),
  shelfGlass: new THREE.MeshPhysicalMaterial({ color: 0xcff5e6, metalness: 0, roughness: 0.05, transmission: 0.9, thickness: 0.01, ior: 1.5 }),
  dusty: new THREE.MeshStandardMaterial({ color: 0x59645e, metalness: 0.1, roughness: 0.95 }),
  dustyMetal: new THREE.MeshStandardMaterial({ color: 0x7d7a6c, metalness: 0.6, roughness: 0.85 }),
  dustyGlass: new THREE.MeshStandardMaterial({ color: 0xaab4ad, metalness: 0, roughness: 0.9, transparent: true, opacity: 0.22 }),
  ivory: new THREE.MeshStandardMaterial({ color: 0xf3ead2, roughness: 0.5 }),
  candle: new THREE.MeshStandardMaterial({ color: 0xfff4dc, roughness: 0.6, emissive: 0x332410, emissiveIntensity: 0.4 }),
  flame: new THREE.MeshBasicMaterial({ color: 0xffd27a }),
  bulb: new THREE.MeshBasicMaterial({ color: 0xffe3a0 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x0a2219, roughness: 0.8 }),
  wire: new THREE.LineBasicMaterial({ color: 0x0b2a20 }),
};

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
const box = (w, h, d, m, r = 0) => { const g = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d); const x = new THREE.Mesh(g, m); x.castShadow = x.receiveShadow = true; return x; };
const cyl = (rt, rb, h, m, s = 24) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m); x.castShadow = x.receiveShadow = true; return x; };
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

// ---------- room ----------
function buildRoom(scene) {
  const W = 3.0, H = 2.9;
  const floorTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#185443'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#0b2c22'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    g.strokeStyle = 'rgba(240,205,133,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, 256, 256); g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  }, [7, 8]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 2, 5), new THREE.MeshPhysicalMaterial({ map: floorTex, roughness: 0.22, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 2.5); floor.receiveShadow = true; scene.add(floor);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 2, H), M.wall); back.position.set(0, H / 2, 0); back.receiveShadow = true; scene.add(back);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W + 2, 5), M.ceiling); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, 2.5); scene.add(ceil);
  for (const s of [-1, 1]) { const side = new THREE.Mesh(new THREE.PlaneGeometry(5, H), M.wallDark); side.rotation.y = -s * Math.PI / 2; side.position.set(s * (W / 2 + 0.5), H / 2, 2.5); side.receiveShadow = true; scene.add(side); }
  // wainscot
  scene.add(at(box(W + 2, 0.92, 0.03, M.wallDark), 0, 0.46, 0.015));
  for (let x = -2.2; x <= 2.2; x += 0.5) scene.add(at(box(0.4, 0.62, 0.02, M.lacquer2, 0.008), x, 0.48, 0.035));
  scene.add(at(box(W + 2, 0.05, 0.06, M.brass), 0, 0.94, 0.03));
  scene.add(at(box(W + 2, 0.08, 0.04, M.brassDark), 0, 0.04, 0.02));
  // pilasters + crown
  for (let x = -2.25; x <= 2.3; x += 0.62) scene.add(at(box(0.07, H - 1.05, 0.03, M.wallDark), x, 0.97 + (H - 1.05) / 2, 0.015));
  scene.add(at(box(W + 2, 0.07, 0.07, M.brass), 0, H - 0.1, 0.035));
}

function buildWindow(scene) {
  const g = new THREE.Group();
  const w = 0.62, h = 1.0, r = w / 2;
  const outer = new THREE.Shape(); outer.moveTo(-w / 2 - 0.06, 0); outer.lineTo(w / 2 + 0.06, 0); outer.lineTo(w / 2 + 0.06, h); outer.absarc(0, h, r + 0.06, 0, Math.PI, false); outer.lineTo(-w / 2 - 0.06, 0);
  const inner = new THREE.Path(); inner.moveTo(-w / 2, 0.02); inner.lineTo(w / 2, 0.02); inner.lineTo(w / 2, h); inner.absarc(0, h, r, 0, Math.PI, false); inner.lineTo(-w / 2, 0.02);
  outer.holes.push(inner);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.06, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 32 }), M.brass);
  frame.castShadow = true; g.add(frame);
  const paneShape = new THREE.Shape(); paneShape.moveTo(-w / 2, 0.02); paneShape.lineTo(w / 2, 0.02); paneShape.lineTo(w / 2, h); paneShape.absarc(0, h, r, 0, Math.PI, false);
  const sky = canvasTex(256, 512, (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#163f5a'); gr.addColorStop(0.45, '#2f7a86'); gr.addColorStop(0.8, '#e8b06a'); gr.addColorStop(1, '#f6cf8c');
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,248,220,.95)'; c.beginPath(); c.arc(W * 0.66, H * 0.2, 16, 0, 7); c.fill();
    const glow = c.createRadialGradient(W * 0.66, H * 0.2, 10, W * 0.66, H * 0.2, 60); glow.addColorStop(0, 'rgba(255,240,200,.4)'); glow.addColorStop(1, 'rgba(255,240,200,0)'); c.fillStyle = glow; c.fillRect(0, 0, W, H);
    c.fillStyle = '#1b4a4a'; c.beginPath(); c.moveTo(0, H * 0.86); for (let x = 0; x <= W; x += 16) c.lineTo(x, H * (0.8 + 0.05 * Math.sin(x * 0.05) + 0.03 * Math.sin(x * 0.13))); c.lineTo(W, H); c.lineTo(0, H); c.fill();
  });
  const pg = new THREE.ShapeGeometry(paneShape, 32);
  const pos = pg.attributes.position, uv = pg.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, pos.getY(i) / (h + r));
  const pane = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: sky })); pane.position.z = 0.01; g.add(pane);
  // muntins
  g.add(at(box(0.025, h + r - 0.03, 0.04, M.brassDark), 0, (h + r) / 2, 0.04));
  g.add(at(box(w, 0.025, 0.04, M.brassDark), 0, h * 0.55, 0.04));
  g.add(at(box(w + 0.2, 0.05, 0.14, M.brass), 0, -0.02, 0.07));
  g.position.set(0, 1.12, 0.0);
  scene.add(g);
  const wl = new THREE.PointLight(0xffcf8f, 1.2, 3, 2); wl.position.set(0, 1.8, 0.5); scene.add(wl);
  return g;
}

function buildChandelier(scene) {
  const g = new THREE.Group();
  g.add(at(cyl(0.008, 0.008, 0.6, M.brassDark), 0, 0.3, 0));
  g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), M.brass), 0, 0, 0));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.012, 12, 64), M.brass); ring.rotation.x = Math.PI / 2; ring.position.y = -0.12; g.add(ring);
  const lights = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * 0.26, z = Math.sin(a) * 0.26;
    const arm = cyl(0.007, 0.007, 0.27, M.brass); arm.rotation.z = Math.PI / 2; arm.rotation.y = -a; arm.position.set(x / 2, -0.06, z / 2); g.add(arm);
    g.add(at(cyl(0.035, 0.02, 0.03, M.brass), x, -0.1, z));
    g.add(at(cyl(0.012, 0.012, 0.09, M.candle), x, -0.04, z));
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), M.flame); f.scale.set(1, 1.8, 1); f.position.set(x, 0.015, z); g.add(f);
    if (i % 2 === 0) { const l = new THREE.PointLight(0xffb867, 1.1, 3.5, 2); l.position.set(x, 0.03, z); lights.push(l); g.add(l); }
  }
  g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), M.brass), 0, -0.22, 0));
  g.position.set(0, 2.5, 1.55);
  scene.add(g);
  return g;
}

function buildGarland(scene) {
  const pts = [];
  const g = new THREE.Group();
  for (let i = 0; i <= 120; i++) { const t = i / 120; const x = -1.7 + 3.4 * t; const y = 2.66 - 0.16 * Math.abs(Math.sin(t * Math.PI * 3)); pts.push(new THREE.Vector3(x, y, 0.1)); }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), M.wire));
  for (let i = 0; i <= 120; i += 6) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), M.bulb); b.position.copy(pts[i]).add(new THREE.Vector3(0, -0.025, 0)); g.add(b); }
  scene.add(g);
}

function buildPainting(scene) {
  const g = new THREE.Group();
  g.add(at(box(0.6, 0.46, 0.04, M.brass, 0.01), 0, 0, 0));
  const art = canvasTex(256, 192, (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#3e7f86'); gr.addColorStop(0.55, '#c9a46a'); gr.addColorStop(1, '#2a5a48');
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,236,190,.9)'; c.beginPath(); c.arc(W * 0.7, H * 0.38, 14, 0, 7); c.fill();
    c.fillStyle = '#1e4a3b'; c.beginPath(); c.moveTo(0, H * 0.7); c.bezierCurveTo(W * 0.3, H * 0.45, W * 0.5, H * 0.75, W, H * 0.55); c.lineTo(W, H); c.lineTo(0, H); c.fill();
    c.fillStyle = '#123629'; c.beginPath(); c.moveTo(0, H * 0.85); c.bezierCurveTo(W * 0.4, H * 0.7, W * 0.7, H * 0.95, W, H * 0.8); c.lineTo(W, H); c.lineTo(0, H); c.fill();
    for (let i = 0; i < 1400; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},.05)`; c.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), new THREE.MeshStandardMaterial({ map: art, roughness: 0.7 })); p.position.z = 0.021; g.add(p);
  g.position.set(-0.95, 2.22, 0.03); g.scale.setScalar(0.85);
  scene.add(g);
  return g;
}

async function buildShelf(scene) {
  const g = new THREE.Group();
  g.add(at(box(0.62, 0.035, 0.24, M.lacquer), 0, 0, 0.12));
  g.add(at(box(0.62, 0.015, 0.01, M.brass), 0, 0.012, 0.245));
  for (const x of [-0.25, 0.25]) { const b = box(0.03, 0.16, 0.16, M.brass); b.position.set(x, -0.09, 0.08); g.add(b); }
  const items = [['lantern', -0.2, 36], ['goblets', 0.02, 26], ['kettle', 0.2, 34]];
  for (const [id, x, sz] of items) { const m = await model(id, sz, true); m.position.set(x, 0.018, 0.12); m.rotation.y = 0.4; g.add(m); }
  g.position.set(0.95, 2.0, 0);
  scene.add(g);
  return g;
}

async function buildShowcase(dusty) {
  const g = new THREE.Group();
  const W = 0.56, D = 0.42;
  const body = dusty ? M.dusty : M.lacquer, metal = dusty ? M.dustyMetal : M.brass, glassM = dusty ? M.dustyGlass : M.glass;
  g.add(at(box(W + 0.04, 0.06, D + 0.04, metal), 0, 0.03, 0));
  g.add(at(box(W, 0.56, D, body, 0.01), 0, 0.34, 0));
  for (const x of [-0.13, 0.13]) { g.add(at(box(0.22, 0.42, 0.012, dusty ? M.dusty : M.lacquer2, 0.006), x, 0.34, D / 2 + 0.004)); g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), metal), x > 0 ? x - 0.08 : x + 0.08, 0.36, D / 2 + 0.02)); }
  g.add(at(box(W + 0.03, 0.025, D + 0.03, metal), 0, 0.63, 0));
  const top = 1.66, H = top - 0.64;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(box(0.022, H, 0.022, metal), sx * (W / 2 - 0.011), 0.64 + H / 2, sz * (D / 2 - 0.011)));
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, H), glassM); front.position.set(0, 0.64 + H / 2, D / 2 - 0.005); g.add(front);
  for (const sx of [-1, 1]) { const s = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.04, H), glassM); s.rotation.y = Math.PI / 2; s.position.set(sx * (W / 2 - 0.005), 0.64 + H / 2, 0); g.add(s); }
  const backP = new THREE.Mesh(new THREE.PlaneGeometry(W, H), dusty ? M.dusty : M.lacquer2); backP.position.set(0, 0.64 + H / 2, -D / 2 + 0.003); backP.receiveShadow = true; g.add(backP);
  g.add(at(box(W - 0.03, 0.012, D - 0.04, dusty ? M.dustyGlass : M.shelfGlass), 0, 1.13, 0));
  g.add(at(box(W + 0.06, 0.05, D + 0.06, metal), 0, top + 0.02, 0));
  g.add(at(box(W - 0.06, 0.06, 0.02, metal), 0, top + 0.07, -D / 2 + 0.04));
  if (!dusty) {
    const items = [['mantelclock', 0, 0.655, 0.0, 0.25, 44], ['compass', -0.12, 1.14, 0.03, 0.7, 20], ['binocular', 0.12, 1.14, 0.0, -0.5, 24]];
    for (const [id, x, y, z, ry, sz] of items) { const m = await model(id, sz, true); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); }
  } else {
    const web = [];
    const cx = -W / 2 + 0.03, cy = top - 0.03, z = D / 2 - 0.02;
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 * (i / 6); web.push(new THREE.Vector3(cx, cy, z), new THREE.Vector3(cx + Math.cos(a) * 0.2, cy + Math.sin(a) * 0.2, z)); }
    for (const r of [0.05, 0.09, 0.13, 0.17]) for (let i = 0; i < 6; i++) { const a1 = -Math.PI / 2 * (i / 6), a2 = -Math.PI / 2 * ((i + 1) / 6); web.push(new THREE.Vector3(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z), new THREE.Vector3(cx + Math.cos(a2) * r * 0.93, cy + Math.sin(a2) * r * 0.93, z)); }
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(web), new THREE.LineBasicMaterial({ color: 0xf0f0e8, transparent: true, opacity: 0.55 })));
    const dust = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.004, D + 0.06), new THREE.MeshStandardMaterial({ color: 0x9aa39c, roughness: 1 })); dust.position.y = top + 0.047; g.add(dust);
  }
  return g;
}

async function buildCounter(scene) {
  const g = new THREE.Group();
  const W = 1.0, H = 0.86, D = 0.46;
  g.add(at(box(W, 0.06, D, M.brassDark), 0, 0.03, 0));
  g.add(at(box(W - 0.02, H - 0.1, D - 0.02, M.lacquer, 0.01), 0, 0.06 + (H - 0.1) / 2, 0));
  for (const x of [-0.3, 0, 0.3]) g.add(at(box(0.26, 0.52, 0.012, M.lacquer2, 0.006), x, 0.43, D / 2 - 0.004));
  for (const x of [-0.3, 0, 0.3]) g.add(at(box(0.27, 0.012, 0.014, M.brass), x, 0.7, D / 2));
  g.add(at(box(W + 0.06, 0.045, D + 0.06, M.lacquer2, 0.012), 0, H, 0));
  g.add(at(box(W + 0.065, 0.014, D + 0.065, M.brass), 0, H - 0.024, 0));
  // cash register
  const reg = new THREE.Group();
  reg.add(at(box(0.3, 0.1, 0.26, M.brass, 0.01), 0, 0.05, 0));
  const kb = box(0.28, 0.05, 0.14, M.brassDark, 0.008); kb.rotation.x = 0.45; kb.position.set(0, 0.12, 0.05); reg.add(kb);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) { const k = cyl(0.011, 0.011, 0.014, M.ivory, 12); k.rotation.x = 0.45; k.position.set(-0.1 + c * 0.05, 0.142 + r * 0.018, 0.09 - r * 0.04); reg.add(k); }
  reg.add(at(box(0.22, 0.12, 0.1, M.brass, 0.01), 0, 0.18, -0.07));
  const disp = canvasTex(128, 48, (c, W, H) => { c.fillStyle = '#071d16'; c.fillRect(0, 0, W, H); c.fillStyle = '#9ff5d4'; c.font = 'bold 34px monospace'; c.textAlign = 'center'; c.fillText('24', W / 2, 36); });
  const dm = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.05), new THREE.MeshBasicMaterial({ map: disp })); dm.position.set(0, 0.2, -0.019); reg.add(dm);
  reg.position.set(-0.26, H + 0.022, -0.02); reg.rotation.y = 0.15;
  g.add(reg);
  const lamp = await model('oillamp', 46); lamp.position.set(0.32, H + 0.022, -0.02); g.add(lamp);
  const lampL = new THREE.PointLight(0xffc27a, 0.5, 1.6, 2); lampL.position.set(0.32, H + 0.35, 0.05); g.add(lampL);
  g.position.set(0, 0, 1.3);
  scene.add(g);
  return g;
}

function buildRug(scene) {
  const t = canvasTex(512, 256, (c, W, H) => {
    c.fillStyle = '#0f3a2c'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#c9933c'; c.fillRect(10, 10, W - 20, H - 20);
    c.fillStyle = '#1d5a47'; c.fillRect(22, 22, W - 44, H - 44);
    c.strokeStyle = '#e0b35a'; c.lineWidth = 3; c.strokeRect(40, 40, W - 80, H - 80);
    c.fillStyle = '#e0b35a';
    c.save(); c.translate(W / 2, H / 2); c.rotate(Math.PI / 4); c.fillRect(-40, -40, 80, 80); c.restore();
    c.fillStyle = '#123f31'; c.save(); c.translate(W / 2, H / 2); c.rotate(Math.PI / 4); c.fillRect(-28, -28, 56, 56); c.restore();
    for (let i = 0; i < 6000; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},.04)`; c.fillRect(Math.random() * W, Math.random() * H, 1, 2); }
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.95), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.004, 2.25); rug.receiveShadow = true; scene.add(rug);
}

// ---------- plants ----------
function leafGeo(len, wid, bend) {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(wid, len * 0.25, wid * 0.9, len * 0.75, 0, len); s.bezierCurveTo(-wid * 0.9, len * 0.75, -wid, len * 0.25, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, bend * (y / len) ** 2 * len + Math.abs(x) * 0.25); }
  g.computeVertexNormals(); return g;
}
const leafM = new THREE.MeshPhysicalMaterial({ color: 0x2f8a55, roughness: 0.45, sheen: 0.5, sheenColor: 0x9fe0b0, side: THREE.DoubleSide, clearcoat: 0.3 });
const leafM2 = new THREE.MeshPhysicalMaterial({ color: 0x4fae5c, roughness: 0.5, side: THREE.DoubleSide });
function pot(color, metal) {
  const pts = [[0, 0], [0.07, 0], [0.075, 0.01], [0.09, 0.11], [0.1, 0.12], [0.1, 0.135], [0.088, 0.135], [0.08, 0.12]].map(([x, y]) => new THREE.Vector2(x, y));
  const m = metal ? M.brass : new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
  const p = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), m); p.castShadow = true;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.085, 32), new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 1 })); soil.rotation.x = -Math.PI / 2; soil.position.y = 0.125;
  const g = new THREE.Group(); g.add(p, soil); return g;
}
function rnd(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function plant(kind) {
  const g = new THREE.Group(); const R = rnd(kind.length * 977 + 13);
  if (kind === 'ficus') {
    g.add(pot(0, true));
    const stem = cyl(0.008, 0.012, 0.32, new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.9 })); stem.position.y = 0.28; g.add(stem);
    for (let i = 0; i < 26; i++) { const l = new THREE.Mesh(leafGeo(0.11, 0.045, 0.3), leafM); const a = R() * Math.PI * 2, y = 0.22 + R() * 0.26; l.position.set(Math.cos(a) * 0.02, y, Math.sin(a) * 0.02); l.rotation.set(-0.9 - R() * 0.5, a + Math.PI / 2, 0, 'YXZ'); l.rotation.y = -a + Math.PI / 2; l.rotation.x = -(0.5 + R() * 0.6); g.add(l); }
  } else if (kind === 'palm') {
    g.add(pot(0x2fa07a));
    for (let f = 0; f < 9; f++) {
      const a = (f / 9) * Math.PI * 2 + R(); const tilt = 0.5 + R() * 0.5; const len = 0.3 + R() * 0.12;
      const fr = new THREE.Group(); fr.position.y = 0.13; fr.rotation.y = a;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, len * 0.9, len * 0.3 * tilt), new THREE.Vector3(0, len * 0.6, len * tilt));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.003, 5), leafM2); fr.add(tube);
      for (let i = 2; i < 16; i++) { const t = i / 16; const p = curve.getPoint(t); for (const s of [-1, 1]) { const l = new THREE.Mesh(leafGeo(0.075 * (1 - t * 0.5), 0.008, 0.1), leafM2); l.position.copy(p); l.rotation.set(-0.6, 0, s * (1.1 - t * 0.3)); fr.add(l); } }
      g.add(fr);
    }
  } else if (kind === 'orchid') {
    g.add(pot(0xf2efe6));
    for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(leafGeo(0.14, 0.04, 0.6), leafM); l.position.y = 0.13; l.rotation.set(-1.25, i * Math.PI / 2 + 0.4, 0, 'YXZ'); g.add(l); }
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0.01, 0.3, 0), new THREE.Vector3(0.05, 0.42, 0.02), new THREE.Vector3(0.12, 0.45, 0.04)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.003, 6), new THREE.MeshStandardMaterial({ color: 0x3d6b3a })));
    const petal = new THREE.MeshPhysicalMaterial({ color: 0xf6e8ff, roughness: 0.4, sheen: 1, sheenColor: 0xffffff, side: THREE.DoubleSide });
    const lip = new THREE.MeshStandardMaterial({ color: 0xa0408a, roughness: 0.5, side: THREE.DoubleSide });
    for (let i = 0; i < 5; i++) { const t = 0.45 + i * 0.13; const p = curve.getPoint(Math.min(t, 1)); const fl = new THREE.Group(); fl.position.copy(p).add(new THREE.Vector3(0, -0.02, 0.025)); for (let k = 0; k < 5; k++) { const pe = new THREE.Mesh(leafGeo(0.03, 0.02, 0.05), petal); pe.rotation.z = (k / 5) * Math.PI * 2; fl.add(pe); } const c = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), lip); c.position.z = 0.004; fl.add(c); fl.lookAt(fl.position.clone().add(new THREE.Vector3(0.2, 0, 1))); g.add(fl); }
  } else {
    g.add(pot(0x1f6a51));
    const trunk = cyl(0.008, 0.012, 0.25, new THREE.MeshStandardMaterial({ color: 0x6a4a34, roughness: 0.9 })); trunk.position.y = 0.25; g.add(trunk);
    for (let i = 0; i < 70; i++) { const l = new THREE.Mesh(leafGeo(0.05, 0.02, 0.2), leafM); const v = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(0.1); l.position.set(v.x, 0.43 + v.y, v.z); l.lookAt(l.position.clone().add(v)); l.rotateX(-Math.PI / 2); g.add(l); }
    const lem = new THREE.MeshPhysicalMaterial({ color: 0xf5cf2e, roughness: 0.35, clearcoat: 0.5 });
    for (let i = 0; i < 7; i++) { const v = new THREE.Vector3(R() - 0.5, R() - 0.3, R() - 0.5).normalize().multiplyScalar(0.105); const s = new THREE.Mesh(new THREE.SphereGeometry(0.017, 16, 12), lem); s.scale.set(1, 1.25, 1); s.position.set(v.x, 0.43 + v.y, v.z); g.add(s); }
  }
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}


function tool(kind) {
  const g = new THREE.Group();
  const wood = new THREE.MeshPhysicalMaterial({ color: 0x9a5e34, roughness: 0.45, clearcoat: 0.6 });
  if (kind === 'sponge') {
    const sp = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.05, 0.08, 4, 0.018), new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.95 }));
    const top = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.018, 0.08, 4, 0.008), new THREE.MeshStandardMaterial({ color: 0x2fb37f, roughness: 0.7 }));
    sp.position.y = 0.025; top.position.y = 0.058; g.add(sp, top);
    const bub = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.9, thickness: 0.01, iridescence: 1 });
    for (const [x, y, z, r] of [[0.05, 0.085, 0.02, 0.014], [0.03, 0.1, -0.01, 0.009], [-0.04, 0.08, 0.03, 0.01]]) { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), bub); b.position.set(x, y, z); g.add(b); }
    g.rotation.set(0.35, -0.5, 0.1);
  } else if (kind === 'brush') {
    const h = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.035, 0.06, 4, 0.014), wood); h.position.y = 0.05; g.add(h);
    const fer = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.012, 0.055, 2, 0.004), M.brass); fer.position.y = 0.028; g.add(fer);
    const br = new THREE.MeshStandardMaterial({ color: 0xf1e2bd, roughness: 0.9 });
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) { const t = cyl(0.007, 0.006, 0.04, br, 8); t.position.set(-0.06 + i * 0.02, 0.003, -0.018 + j * 0.018); g.add(t); }
    g.rotation.set(0.45, -0.5, 0.15);
  } else if (kind === 'washer') {
    const red = new THREE.MeshPhysicalMaterial({ color: 0x2f8fd8, roughness: 0.3, clearcoat: 1 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.06, 0.04, 4, 0.015), red); body.position.set(0, 0.08, 0); g.add(body);
    const grip = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.09, 0.035, 4, 0.012), new THREE.MeshStandardMaterial({ color: 0x1b2a2a, roughness: 0.6 })); grip.position.set(-0.025, 0.03, 0); grip.rotation.z = 0.25; g.add(grip);
    const barrel = cyl(0.008, 0.008, 0.14, M.brass, 16); barrel.rotation.z = Math.PI / 2; barrel.position.set(0.12, 0.09, 0); g.add(barrel);
    const tip = cyl(0.012, 0.008, 0.02, M.brassDark, 16); tip.rotation.z = Math.PI / 2; tip.position.set(0.195, 0.09, 0); g.add(tip);
    const water = new THREE.MeshPhysicalMaterial({ color: 0xbff0ff, roughness: 0.05, transmission: 0.8, thickness: 0.02 });
    for (const [x, y, r] of [[0.23, 0.095, 0.01], [0.255, 0.085, 0.008], [0.25, 0.105, 0.006]]) { const d = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), water); d.position.set(x, y, 0.005); g.add(d); }
    g.rotation.set(0.2, -0.45, 0);
  } else if (kind === 'laser') {
    const b = cyl(0.02, 0.02, 0.16, new THREE.MeshPhysicalMaterial({ color: 0x8c3fd6, roughness: 0.3, clearcoat: 1 }), 24); b.rotation.z = Math.PI / 2; b.position.y = 0.05; g.add(b);
    const n = cyl(0.012, 0.02, 0.03, M.brass, 24); n.rotation.z = Math.PI / 2; n.position.set(0.095, 0.05, 0); g.add(n);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.1, 8), new THREE.MeshBasicMaterial({ color: 0xff6b5b })); beam.rotation.z = Math.PI / 2; beam.position.set(0.16, 0.05, 0); g.add(beam);
    g.rotation.set(0.3, -0.5, 0.25);
  } else {
    const h = cyl(0.012, 0.014, 0.1, wood, 16); h.rotation.z = Math.PI / 2; h.position.set(-0.07, 0.03, 0); g.add(h);
    const bl = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.004, 0.04, 2, 0.002), new THREE.MeshStandardMaterial({ color: 0xd7dde0, metalness: 1, roughness: 0.25 })); bl.position.set(0.04, 0.03, 0); g.add(bl);
    const put = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 })); put.scale.set(1.4, 0.5, 1); put.position.set(0.07, 0.037, 0); g.add(put);
    g.rotation.set(0.5, -0.5, 0.2);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return g;
}
function coin() {
  const gold = new THREE.MeshStandardMaterial({ color: 0xffd04a, metalness: 1, roughness: 0.2, emissive: 0x6a4500, emissiveIntensity: 0.45 });
  const pts = [[0, 0], [0.045, 0], [0.05, 0.003], [0.05, 0.009], [0.045, 0.012], [0.04, 0.012], [0.039, 0.009], [0, 0.009]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.LatheGeometry(pts, 64), gold); g.add(c);
  const st = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.012 : 0.026; const a = Math.PI / 2 + i * Math.PI / 5; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(st, { depth: 0.002, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2 }), gold); star.rotation.x = -Math.PI / 2; star.position.y = 0.009; g.add(star);
  g.rotation.set(1.15, 0, -0.25);
  return g;
}
function gem() {
  const st = new THREE.Shape(); const n = 8;
  for (let i = 0; i < n; i++) { const r = i % 2 ? 0.012 : 0.045; const a = Math.PI / 2 + i * Math.PI * 2 / n; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const geo = new THREE.ExtrudeGeometry(st, { depth: 0.006, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.022, bevelSegments: 1 }); geo.center();
  const m = new THREE.MeshPhysicalMaterial({ color: 0x2fd39a, metalness: 0.25, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x0c5a3e, emissiveIntensity: 0.5, flatShading: true, iridescence: 0.4 });
  const g = new THREE.Group(); g.add(new THREE.Mesh(geo, m)); g.rotation.set(-0.15, 0.35, 0);
  return g;
}


function treasure() {
  const g = new THREE.Group();
  const W = 0.5, D = 0.32, H = 0.24;
  g.add(at(box(W, H, D, M.lacquer, 0.02), 0, H / 2, 0));
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) g.add(at(box(0.035, H + 0.01, D + 0.012, M.brass, 0.006), x, H / 2, 0));
  g.add(at(box(W + 0.012, 0.03, D + 0.012, M.brass, 0.006), 0, H - 0.015, 0));
  g.add(at(box(W + 0.012, 0.025, D + 0.012, M.brass, 0.006), 0, 0.012, 0));
  const lock = box(0.07, 0.08, 0.02, M.brass, 0.008); lock.position.set(0, H - 0.05, D / 2 + 0.01); g.add(lock);
  const key = at(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 16), M.lacquer), 0, H - 0.055, D / 2 + 0.02); key.rotation.x = Math.PI / 2; g.add(key);
  const lid = new THREE.Group();
  const lidM = M.lacquer.clone(); lidM.side = THREE.DoubleSide; const shell = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 32, 1, false, 0, Math.PI), lidM); shell.rotation.z = Math.PI / 2; shell.castShadow = true; lid.add(shell);
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) { const bm = M.brass.clone(); bm.side = THREE.DoubleSide; const b = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 0.006, D / 2 + 0.006, 0.035, 32, 1, true, 0, Math.PI), bm); b.rotation.z = Math.PI / 2; b.position.x = x; lid.add(b); }
  const lidPivot = new THREE.Group(); lidPivot.position.set(0, H, -D / 2); lid.position.set(0, 0, D / 2); lidPivot.add(lid); lidPivot.rotation.x = -1.7; g.add(lidPivot);
  const gold = new THREE.MeshStandardMaterial({ color: 0xffd04a, metalness: 1, roughness: 0.2, emissive: 0x6a4500, emissiveIntensity: 0.45 });
  const R = rnd(11);
  const cg = new THREE.CylinderGeometry(0.028, 0.028, 0.006, 28);
  for (let i = 0; i < 160; i++) { const x = (R() - 0.5) * (W - 0.06), z = (R() - 0.5) * (D - 0.06); const hump = 0.11 * (1 - (x / (W / 2)) ** 2) * (1 - (z / (D / 2)) ** 2); const c = new THREE.Mesh(cg, gold); c.position.set(x, H - 0.01 + hump * R() + 0.01, z); c.rotation.set((R() - 0.5) * 1.2, R() * 3, (R() - 0.5) * 1.2); c.castShadow = true; g.add(c); }
  for (let i = 0; i < 18; i++) { const a = R() * Math.PI * 2, r = 0.3 + R() * 0.18; const c = new THREE.Mesh(cg, gold); c.position.set(Math.cos(a) * r, 0.004 + (i % 3) * 0.006, 0.08 + Math.abs(Math.sin(a)) * r * 0.5); c.rotation.set((R() - 0.5) * 0.4, R() * 3, (R() - 0.5) * 0.4); g.add(c); }
  const gm = gem().children[0].material;
  for (const [x, z, s] of [[-0.1, 0.03, 0.9], [0.13, -0.04, 0.7]]) { const gg = gem(); gg.scale.setScalar(s); gg.position.set(x, H + 0.07, z); gg.rotation.set(-0.2, R() * 2, 0.3); g.add(gg); }
  g.rotation.y = -0.3;
  return g;
}

// ---------- lighting rigs ----------
function hallLights(scene) {
  scene.environment = envTex; scene.environmentIntensity = 0.22;
  scene.add(new THREE.HemisphereLight(0xa8e8cf, 0x05140e, 0.35));
  const key = new THREE.SpotLight(0xffd6a0, 22, 8, 0.9, 0.9, 1.5);
  key.position.set(0.3, 2.85, 2.8); key.target.position.set(0, 0.6, 1.0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.radius = 4;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x9fe8d0, 0.35); rim.position.set(-2, 3, -1); scene.add(rim);
}
function studioLights(scene) {
  scene.environment = envTex; scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight(0xcff5e6, 0x0b2a20, 0.6));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.4); key.position.set(-1.5, 3, 2.5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ff5d4, 1.2); rim.position.set(2, 1.5, -2); scene.add(rim);
}

// ---------- API ----------
const hall = { scene: null, parts: {} };
window.ITEM_SCALE = 1.7;
async function buildHall() {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x06140f);
  hallLights(s); buildRoom(s); buildWindow(s); buildChandelier(s); buildGarland(s); buildRug(s);
  hall.parts.painting = buildPainting(s);
  hall.parts.shelf = await buildShelf(s);
  const left = await buildShowcase(false); left.position.set(-0.95, 0, 0.3); left.rotation.y = 0.18; s.add(left);
  const right = await buildShowcase(true); right.position.set(0.95, 0, 0.3); right.rotation.y = -0.18; s.add(right);
  hall.parts.left = left; hall.parts.right = right;
  hall.parts.counter = await buildCounter(s);
  hall.scene = s;
}
const v = new THREE.Vector3();
function proj(cam, W, H, x, y, z) { v.set(x, y, z).project(cam); return [Math.round((v.x + 1) / 2 * W), Math.round((1 - v.y) / 2 * H)]; }

window.shotHall = async (W, H, opts = {}) => {
  if (!hall.scene) await buildHall();
  const s = hall.scene;
  let extra = null;
  if (opts.plant) { extra = plant(opts.plant); extra.scale.setScalar(1.6); extra.position.set(...opts.plantAt); s.add(extra); }
  renderer.setSize(W, H, false);
  const cam = new THREE.PerspectiveCamera(opts.fov ?? 44, W / H, 0.05, 20);
  cam.position.set(0, opts.camY ?? 1.55, opts.camZ ?? 5.6); cam.lookAt(0, opts.lookY ?? 1.22, 0);
  renderer.render(s, cam);
  const png = renderer.domElement.toDataURL('image/png');
  const P = (x, y, z) => proj(cam, W, H, x, y, z);
  const anchors = {
    leftBase: P(-0.91, 0.5, 0.55), counterFront: P(0, 0.62, 1.55), counterTop: P(0.1, 1.3, 1.3),
    rightGlass: P(0.91, 1.15, 0.52), signSlot: P(0, 2.66, 0.05), shelfSlot: P(0.95, 2.35, 0.1), paintingSlot: P(-0.95, 2.22, 0.05),
    floorSlot: P(-0.62, 0.0, 1.75), floorSlot2: P(0.62, 0.0, 1.75), counterSlot: P(0.38, 1.0, 1.3), wallR: P(1.3, 1.3, 0.05),
  };
  if (extra) { s.remove(extra); }
  return { png, anchors };
};

window.shotObject = async (what, S, opts = {}) => {
  const s = new THREE.Scene(); studioLights(s);
  let o;
  if (what === 'showcase-dusty') o = await buildShowcase(true);
  else if (what === 'showcase') o = await buildShowcase(false);
  else if (what.startsWith('plant:')) o = plant(what.slice(6));
  else if (what.startsWith('tool:')) o = tool(what.slice(5));
  else if (what === 'coin') o = coin();
  else if (what === 'gem') o = gem();
  else if (what === 'treasure') o = treasure();
  else if (what === 'chest') {
    o = new THREE.Group(); const ch = await model('chest', 70); ch.rotation.y = -0.5; o.add(ch);
    const coinM = new THREE.MeshStandardMaterial({ color: 0xf1c04f, metalness: 1, roughness: 0.25 });
    const R = rnd(7);
    for (let i = 0; i < 34; i++) { const c = cyl(0.03, 0.03, 0.006, coinM, 32); const a = R() * Math.PI * 2, r = 0.25 + R() * 0.25; c.position.set(Math.cos(a) * r * 1.2, 0.004 + (i % 4) * 0.006, 0.25 + Math.sin(a) * r * 0.5); c.rotation.set((R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.5); o.add(c); }
    for (let i = 0; i < 10; i++) { const c = cyl(0.03, 0.03, 0.006, coinM, 32); c.position.set(-0.1 + (i % 5) * 0.06, 0.004 + Math.floor(i / 5) * 0.007, 0.46); o.add(c); }
  } else { o = await model(what, opts.size, true); }
  if (opts.ry) o.rotation.y += opts.ry;
  s.add(o);
  const b = new THREE.Box3().setFromObject(o); const c = new THREE.Vector3(), sz = new THREE.Vector3(); b.getCenter(c); b.getSize(sz);
  const W = S * (opts.aspect ?? 1), H = S;
  renderer.setSize(W, H, false); renderer.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(opts.fov ?? 28, W / H, 0.01, 50);
  const d = Math.max(sz.y, sz.x / (W / H), sz.z) / (2 * Math.tan((cam.fov * Math.PI) / 360)) * (opts.pad ?? 1.25) + sz.z / 2;
  const el = opts.el ?? 0.18;
  cam.position.set(c.x, c.y + d * el, c.z + d); cam.lookAt(c.x, c.y, c.z);
  renderer.render(s, cam);
  return renderer.domElement.toDataURL('image/png');
};
window.ready = true;
