// 3D sprites of the interface (Р.3): coin, shine crystal, the cleaning tools and the reward chest — built like the
// design scene docs/design/lavka-scene.js (simple forms with PBR materials) and rendered to webp by
// `npm run sprites` (scripts/sprites.mjs → scripts/sprites.html). The game only loads the webp files.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const brass = new THREE.MeshStandardMaterial({ color: 0xe0ac4a, metalness: 1, roughness: 0.26 });
const brassDark = new THREE.MeshStandardMaterial({ color: 0xb78434, metalness: 1, roughness: 0.4 });
const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x0f3a2c, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
const goldMat = () => new THREE.MeshStandardMaterial({ color: 0xffd04a, metalness: 1, roughness: 0.2, emissive: 0x6a4500, emissiveIntensity: 0.45 });

const box = (w: number, h: number, d: number, m: THREE.Material, r = 0) => new THREE.Mesh(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), m);
const cyl = (rt: number, rb: number, h: number, m: THREE.Material, s = 24) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m);
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
  o.position.set(x, y, z);
  return o;
};
const rnd = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;

export type SpriteTool = 'sponge' | 'brush' | 'washer' | 'laser' | 'putty' | 'rag';

/** A skin's colours (config SKINS); null — the design's own colours (the classic skin). */
export interface ToolTint {
  color: string;
  accent: string;
}

export function toolModel(kind: SpriteTool, tint: ToolTint | null = null): THREE.Group {
  const g = new THREE.Group();
  const body = (design: number) => (tint ? new THREE.Color(tint.color) : new THREE.Color(design));
  const wood = new THREE.MeshPhysicalMaterial({ color: body(0x9a5e34), roughness: 0.45, clearcoat: 0.6 });
  if (kind === 'sponge') {
    g.add(at(box(0.12, 0.05, 0.08, new THREE.MeshStandardMaterial({ color: body(0xffc93c), roughness: 0.95 }), 0.018), 0, 0.025, 0));
    g.add(at(box(0.12, 0.018, 0.08, new THREE.MeshStandardMaterial({ color: tint ? new THREE.Color(tint.accent) : 0x2fb37f, roughness: 0.7 }), 0.008), 0, 0.058, 0));
    const bub = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.9, thickness: 0.01, iridescence: 1 });
    for (const [x, y, z, r] of [[0.05, 0.085, 0.02, 0.014], [0.03, 0.1, -0.01, 0.009], [-0.04, 0.08, 0.03, 0.01]]) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), bub), x, y, z));
    g.rotation.set(0.35, -0.5, 0.1);
  } else if (kind === 'brush') {
    g.add(at(box(0.16, 0.035, 0.06, wood, 0.014), 0, 0.05, 0));
    g.add(at(box(0.15, 0.012, 0.055, brass, 0.004), 0, 0.028, 0));
    const br = new THREE.MeshStandardMaterial({ color: 0xf1e2bd, roughness: 0.9 });
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) g.add(at(cyl(0.007, 0.006, 0.04, br, 8), -0.06 + i * 0.02, 0.003, -0.018 + j * 0.018));
    g.rotation.set(0.45, -0.5, 0.15);
  } else if (kind === 'washer') {
    g.add(at(box(0.1, 0.06, 0.04, new THREE.MeshPhysicalMaterial({ color: body(0x2f8fd8), roughness: 0.3, clearcoat: 1 }), 0.015), 0, 0.08, 0));
    const grip = at(box(0.035, 0.09, 0.035, new THREE.MeshStandardMaterial({ color: 0x1b2a2a, roughness: 0.6 }), 0.012), -0.025, 0.03, 0);
    grip.rotation.z = 0.25;
    g.add(grip);
    const barrel = at(cyl(0.008, 0.008, 0.14, brass, 16), 0.12, 0.09, 0);
    barrel.rotation.z = Math.PI / 2;
    const tip = at(cyl(0.012, 0.008, 0.02, brassDark, 16), 0.195, 0.09, 0);
    tip.rotation.z = Math.PI / 2;
    g.add(barrel, tip);
    const water = new THREE.MeshPhysicalMaterial({ color: 0xbff0ff, roughness: 0.05, transmission: 0.8, thickness: 0.02 });
    for (const [x, y, r] of [[0.23, 0.095, 0.01], [0.255, 0.085, 0.008], [0.25, 0.105, 0.006]]) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), water), x, y, 0.005));
    g.rotation.set(0.2, -0.45, 0);
  } else if (kind === 'laser') {
    const b = at(cyl(0.02, 0.02, 0.16, new THREE.MeshPhysicalMaterial({ color: body(0x8c3fd6), roughness: 0.3, clearcoat: 1 }), 24), 0, 0.05, 0);
    b.rotation.z = Math.PI / 2;
    const n = at(cyl(0.012, 0.02, 0.03, brass, 24), 0.095, 0.05, 0);
    n.rotation.z = Math.PI / 2;
    const beam = at(new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.1, 8), new THREE.MeshBasicMaterial({ color: 0xff6b5b })), 0.16, 0.05, 0);
    beam.rotation.z = Math.PI / 2;
    g.add(b, n, beam);
    g.rotation.set(0.3, -0.5, 0.25);
  } else if (kind === 'rag') {
    // a folded polishing cloth: two soft layers and a glint
    const cloth = new THREE.MeshStandardMaterial({ color: body(0xe9dcc4), roughness: 0.95 });
    const a = at(box(0.13, 0.016, 0.09, cloth, 0.008), 0, 0.01, 0);
    const b2 = at(box(0.1, 0.016, 0.07, cloth, 0.008), 0.012, 0.026, 0.006);
    b2.rotation.y = 0.35;
    const fold = at(box(0.13, 0.006, 0.02, new THREE.MeshStandardMaterial({ color: tint ? new THREE.Color(tint.accent) : 0xc9b48f, roughness: 0.9 }), 0.003), 0, 0.019, 0.035);
    g.add(a, b2, fold);
    g.rotation.set(0.6, -0.4, 0.05);
  } else {
    const h = at(cyl(0.012, 0.014, 0.1, wood, 16), -0.07, 0.03, 0);
    h.rotation.z = Math.PI / 2;
    g.add(h);
    g.add(at(box(0.1, 0.004, 0.04, new THREE.MeshStandardMaterial({ color: 0xd7dde0, metalness: 1, roughness: 0.25 }), 0.002), 0.04, 0.03, 0));
    const put = at(new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 })), 0.07, 0.037, 0);
    put.scale.set(1.4, 0.5, 1);
    g.add(put);
    g.rotation.set(0.5, -0.5, 0.2);
  }
  return g;
}

export function coinModel(): THREE.Group {
  const gold = goldMat();
  const pts = [[0, 0], [0.045, 0], [0.05, 0.003], [0.05, 0.009], [0.045, 0.012], [0.04, 0.012], [0.039, 0.009], [0, 0.009]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 64), gold));
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.012 : 0.026;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i) st.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else st.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(st, { depth: 0.002, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2 }), gold);
  star.rotation.x = -Math.PI / 2;
  star.position.y = 0.009;
  g.add(star);
  g.rotation.set(1.15, 0, -0.25);
  return g;
}

export function gemModel(): THREE.Group {
  const st = new THREE.Shape();
  const n = 8;
  for (let i = 0; i < n; i++) {
    const r = i % 2 ? 0.012 : 0.045;
    const a = Math.PI / 2 + (i * Math.PI * 2) / n;
    if (i) st.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else st.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geo = new THREE.ExtrudeGeometry(st, { depth: 0.006, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.022, bevelSegments: 1 });
  geo.center();
  const m = new THREE.MeshPhysicalMaterial({ color: 0x2fd39a, metalness: 0.25, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x0c5a3e, emissiveIntensity: 0.5, flatShading: true, iridescence: 0.4 });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, m));
  g.rotation.set(-0.15, 0.35, 0);
  return g;
}

/** An open chest with coins and two crystals: offline reward, collection sets. */
export function chestModel(): THREE.Group {
  const g = new THREE.Group();
  const W = 0.5, D = 0.32, H = 0.24;
  g.add(at(box(W, H, D, lacquer, 0.02), 0, H / 2, 0));
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) g.add(at(box(0.035, H + 0.01, D + 0.012, brass, 0.006), x, H / 2, 0));
  g.add(at(box(W + 0.012, 0.03, D + 0.012, brass, 0.006), 0, H - 0.015, 0));
  g.add(at(box(W + 0.012, 0.025, D + 0.012, brass, 0.006), 0, 0.012, 0));
  g.add(at(box(0.07, 0.08, 0.02, brass, 0.008), 0, H - 0.05, D / 2 + 0.01));
  const key = at(cyl(0.012, 0.012, 0.022, lacquer, 16), 0, H - 0.055, D / 2 + 0.02);
  key.rotation.x = Math.PI / 2;
  g.add(key);
  const lid = new THREE.Group();
  const lidM = lacquer.clone();
  lidM.side = THREE.DoubleSide;
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 32, 1, false, 0, Math.PI), lidM);
  shell.rotation.z = Math.PI / 2;
  lid.add(shell);
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) {
    const bm = brass.clone();
    bm.side = THREE.DoubleSide;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 0.006, D / 2 + 0.006, 0.035, 32, 1, true, 0, Math.PI), bm);
    b.rotation.z = Math.PI / 2;
    b.position.x = x;
    lid.add(b);
  }
  const pivot = new THREE.Group();
  pivot.position.set(0, H, -D / 2);
  lid.position.set(0, 0, D / 2);
  pivot.add(lid);
  pivot.rotation.x = -1.7;
  g.add(pivot);
  const gold = goldMat();
  const R = rnd(11);
  const cg = new THREE.CylinderGeometry(0.028, 0.028, 0.006, 28);
  for (let i = 0; i < 160; i++) {
    const x = (R() - 0.5) * (W - 0.06), z = (R() - 0.5) * (D - 0.06);
    const hump = 0.11 * (1 - (x / (W / 2)) ** 2) * (1 - (z / (D / 2)) ** 2);
    const c = at(new THREE.Mesh(cg, gold), x, H - 0.01 + hump * R() + 0.01, z);
    c.rotation.set((R() - 0.5) * 1.2, R() * 3, (R() - 0.5) * 1.2);
    g.add(c);
  }
  for (let i = 0; i < 18; i++) {
    const a = R() * Math.PI * 2, r = 0.3 + R() * 0.18;
    const c = at(new THREE.Mesh(cg, gold), Math.cos(a) * r, 0.004 + (i % 3) * 0.006, 0.08 + Math.abs(Math.sin(a)) * r * 0.5);
    c.rotation.set((R() - 0.5) * 0.4, R() * 3, (R() - 0.5) * 0.4);
    g.add(c);
  }
  for (const [x, z, s] of [[-0.1, 0.03, 0.9], [0.13, -0.04, 0.7]]) {
    const gg = gemModel();
    gg.scale.setScalar(s);
    gg.position.set(x, H + 0.07, z);
    gg.rotation.set(-0.2, R() * 2, 0.3);
    g.add(gg);
  }
  g.rotation.y = -0.3;
  return g;
}

/** A gift box with a brass bow: the daily reward (7.1). */
export function giftModel(): THREE.Group {
  const g = new THREE.Group();
  const mint = new THREE.MeshPhysicalMaterial({ color: 0x35c795, metalness: 0.15, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
  g.add(at(box(0.3, 0.22, 0.3, mint, 0.02), 0, 0.11, 0));
  g.add(at(box(0.34, 0.07, 0.34, mint, 0.02), 0, 0.245, 0));
  g.add(at(box(0.06, 0.225, 0.306, brass, 0.006), 0, 0.112, 0));
  g.add(at(box(0.306, 0.225, 0.06, brass, 0.006), 0, 0.112, 0));
  g.add(at(box(0.064, 0.075, 0.347, brass, 0.006), 0, 0.246, 0));
  g.add(at(box(0.347, 0.075, 0.064, brass, 0.006), 0, 0.246, 0));
  for (const k of [-1, 1]) {
    const loop = at(new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.017, 14, 36), brass), k * 0.058, 0.33, 0);
    loop.scale.set(1.15, 0.8, 1.5);
    loop.rotation.z = k * 0.45;
    g.add(loop);
  }
  g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 14), brass), 0, 0.302, 0));
  g.rotation.y = -0.55;
  return g;
}

/** A brass gear with a mint bolt: the helper boost (7.1). */
export function boostModel(): THREE.Group {
  const g = new THREE.Group();
  const teeth = 10, R = 0.12;
  const sh = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    for (const [k, r] of [[-0.42, R], [-0.24, R + 0.03], [0.24, R + 0.03], [0.42, R]] as const) {
      const a = ((i + k) / teeth) * Math.PI * 2;
      if (i || k > -0.42) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  sh.closePath();
  const bevel = { bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.006, bevelSegments: 2 };
  g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.03, ...bevel }), brass));
  const plate = at(cyl(0.088, 0.088, 0.012, lacquer, 48), 0, 0, 0.038);
  plate.rotation.x = Math.PI / 2;
  g.add(plate);
  const b = new THREE.Shape();
  [[0.02, 0.105], [-0.052, -0.012], [-0.006, -0.012], [-0.022, -0.105], [0.054, 0.022], [0.008, 0.022]].forEach(([x, y], i) => (i ? b.lineTo(x, y) : b.moveTo(x, y)));
  b.closePath();
  const bolt = new THREE.MeshPhysicalMaterial({ color: 0x7df0c4, metalness: 0.1, roughness: 0.2, clearcoat: 1, emissive: 0x178a60, emissiveIntensity: 0.6 });
  g.add(at(new THREE.Mesh(new THREE.ExtrudeGeometry(b, { depth: 0.022, ...bevel }), bolt), 0, 0, 0.05));
  g.rotation.set(-0.12, 0.4, 0);
  return g;
}

/** Studio light of the design scene's object shots, on a transparent background. */
export function studioScene(env: THREE.Texture | null): THREE.Scene {
  const s = new THREE.Scene();
  s.environment = env;
  s.environmentIntensity = 0.55;
  s.add(new THREE.HemisphereLight(0xcff5e6, 0x0b2a20, 0.6));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.4);
  key.position.set(-1.5, 3, 2.5);
  const rim = new THREE.DirectionalLight(0x9ff5d4, 1.2);
  rim.position.set(2, 1.5, -2);
  s.add(key, rim);
  return s;
}
