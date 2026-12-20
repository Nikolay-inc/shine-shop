// The antique shop diorama (6.1): three halls side by side, each a small open-front room with 8 procedural pieces of
// furniture in the same warm light as the workshop. Its own scene and camera, drawn by the workshop's renderer only
// while the shop tab is open (the workshop scene is not rendered then). Tier looks: 0 «В пыли» — grey, dull,
// cobwebbed; 1 — clean colours; 2 — extra parts (marked minTier 2) and a bit of gloss; 3 — gold trims and a glint.
import * as THREE from 'three';
import { FURNITURE, HALLS, hallOpen, tierOf, type HallId } from '../core';

const ROOM_W = 5;
const ROOM_D = 7;
const ROOM_H = 3.6;
/** Halls are this far apart along x (fog hides the neighbours). */
const HALL_STEP = 14;

const C = {
  wood: 0x7a4f2e, dark: 0x4a2e1a, light: 0xa77b4f, metal: 0x8a9096, brass: 0xc9a040, gold: 0xf0c75a, cream: 0xeadcc0,
  red: 0x8a2f28, green: 0x4f6b44, blue: 0x3d5a7a, teal: 0x6fa3a0, card: 0xb08a5a, black: 0x1d130c, ivory: 0xf4eee0,
};
const DUST = new THREE.Color(0x8c857c);

interface PartOpts {
  minTier?: number;
  metal?: number;
  rough?: number;
  glow?: number;
  glass?: boolean;
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Builds the meshes of one piece (origin on the floor, front towards +z). */
class Builder {
  readonly g = new THREE.Group();
  private add(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, o: PartOpts) {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? (o.metal ? 0.35 : 0.7),
      metalness: o.metal ?? 0,
      transparent: !!o.glass,
      opacity: o.glass ? 0.28 : 1,
      depthWrite: !o.glass,
    });
    m.userData = { base: new THREE.Color(color), rough: m.roughness, metal: m.metalness, glow: o.glow ?? 0, glass: !!o.glass };
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    mesh.castShadow = !o.glass;
    mesh.receiveShadow = true;
    mesh.userData.minTier = o.minTier ?? 0;
    this.g.add(mesh);
    return mesh;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, o: PartOpts = {}) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, o);
  }
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, color: number, o: PartOpts = {}) {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, 20), color, x, y, z, o);
  }
  sph(r: number, x: number, y: number, z: number, color: number, o: PartOpts = {}) {
    return this.add(new THREE.SphereGeometry(r, 20, 14), color, x, y, z, o);
  }
  torus(r: number, t: number, x: number, y: number, z: number, color: number, o: PartOpts = {}) {
    return this.add(new THREE.TorusGeometry(r, t, 10, 32), color, x, y, z, o);
  }
  /** Four legs under a top of w × d at height h. */
  legs(w: number, d: number, h: number, color: number, t = 0.08) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.box(t, h, t, sx * (w / 2 - t), h / 2, sz * (d / 2 - t), color);
  }
  /** A chest: box, round lid, brass bands (tier 2), gold lock (tier 3). */
  chest(x: number, s: number) {
    this.box(0.75 * s, 0.4 * s, 0.45 * s, x, 0.2 * s, 0, C.wood);
    this.cyl(0.225 * s, 0.225 * s, 0.75 * s, x, 0.4 * s, 0, C.wood, { rz: Math.PI / 2 });
    for (const dx of [-0.25, 0.25]) this.box(0.05 * s, 0.42 * s, 0.47 * s, x + dx * s, 0.2 * s, 0, C.brass, { minTier: 2, metal: 0.8 });
    this.box(0.1 * s, 0.12 * s, 0.03 * s, x, 0.38 * s, 0.23 * s, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    this.glint(x + 0.3 * s, 0.7 * s, 0.2);
  }
  /** A glint (tier 3): a small bright star the scene makes twinkle. */
  glint(x: number, y: number, z: number) {
    const m = this.add(new THREE.OctahedronGeometry(0.07), C.gold, x, y, z, { minTier: 3, glow: 1.6, metal: 1, rough: 0.2 });
    m.castShadow = false;
    m.userData.glint = true;
  }
}

type Build = (b: Builder) => void;

const showcase = (h: number): Build => (b) => {
  b.box(0.9, 0.5, 0.6, 0, 0.25, 0, C.wood);
  b.box(0.86, h, 0.56, 0, 0.5 + h / 2, 0, 0xcfe6ea, { glass: true });
  b.box(0.92, 0.06, 0.62, 0, 0.53 + h, 0, C.dark);
  b.box(0.8, 0.03, 0.5, 0, 0.5 + h * 0.5, 0, C.light);
  b.sph(0.09, -0.2, 0.62, 0.05, C.teal, { minTier: 2, rough: 0.3 });
  b.cyl(0.06, 0.08, 0.2, 0.18, 0.62, 0, C.brass, { minTier: 2, metal: 0.8 });
  b.box(0.94, 0.03, 0.64, 0, 0.51, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
  b.glint(0.35, 0.6 + h, 0.25);
};

/** Builders by furniture id. */
const BUILD: Record<string, Build> = {
  bench(b) {
    b.box(1.6, 0.1, 0.7, 0, 0.85, 0, C.wood);
    b.legs(1.6, 0.7, 0.8, C.dark);
    b.box(1.45, 0.05, 0.55, 0, 0.3, 0, C.dark);
    b.box(0.5, 0.18, 0.4, -0.45, 0.99, 0, C.blue, { minTier: 2, metal: 0.5 });
    b.cyl(0.05, 0.05, 0.3, 0.4, 0.95, 0.1, C.brass, { minTier: 2, metal: 0.8, rz: Math.PI / 2 });
    b.box(1.62, 0.03, 0.72, 0, 0.915, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.7, 1.0, 0.3);
  },
  sink(b) {
    b.box(0.9, 0.8, 0.55, 0, 0.4, 0, C.dark);
    b.box(0.82, 0.14, 0.5, 0, 0.87, 0, C.cream, { rough: 0.3 });
    b.cyl(0.03, 0.03, 0.35, 0, 1.08, -0.18, C.metal, { metal: 0.9 });
    b.box(1.0, 0.7, 0.03, 0, 1.3, -0.27, C.teal, { minTier: 2, rough: 0.35 });
    b.sph(0.06, 0, 1.25, -0.18, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    b.glint(0.38, 1.0, 0.2);
  },
  lamp(b) {
    b.cyl(0.22, 0.26, 0.06, 0, 0.03, 0, C.dark);
    b.cyl(0.03, 0.03, 1.6, 0, 0.83, 0, C.metal, { metal: 0.8 });
    b.cyl(0.14, 0.32, 0.34, 0, 1.72, 0, C.cream, { glow: 0.9 });
    b.torus(0.32, 0.02, 0, 1.55, 0, C.brass, { minTier: 2, metal: 0.8, rx: Math.PI / 2 });
    b.torus(0.15, 0.02, 0, 1.89, 0, C.gold, { minTier: 3, metal: 1, rx: Math.PI / 2 });
    b.glint(0.25, 1.9, 0.1);
  },
  pegboard(b) {
    b.box(1.4, 0.9, 0.05, 0, 1.7, 0, 0x8a6a48);
    b.box(0.08, 0.5, 0.04, -0.45, 1.7, 0.05, C.black);
    b.box(0.35, 0.08, 0.04, -0.1, 1.85, 0.05, C.black);
    b.box(0.06, 0.45, 0.04, -0.03, 1.62, 0.05, C.black);
    b.box(0.25, 0.25, 0.06, 0.4, 1.7, 0.05, C.red, { minTier: 2 });
    b.box(0.08, 0.4, 0.04, 0.2, 1.6, 0.05, C.brass, { minTier: 2, metal: 0.7 });
    b.box(1.48, 0.98, 0.03, 0, 1.7, -0.02, C.gold, { minTier: 3, metal: 1, rough: 0.3 });
    b.glint(0.65, 2.15, 0.08);
  },
  vise(b) {
    b.box(0.7, 0.08, 0.55, 0, 0.75, 0, C.wood);
    b.legs(0.7, 0.55, 0.72, C.dark, 0.07);
    b.box(0.36, 0.2, 0.22, 0, 0.89, 0.05, C.blue, { metal: 0.5, rough: 0.4 });
    b.cyl(0.025, 0.025, 0.4, 0, 0.89, 0.3, C.metal, { metal: 0.9, rx: Math.PI / 2 });
    b.box(0.5, 0.05, 0.3, 0, 0.02, 0, C.red, { minTier: 2 });
    b.sph(0.05, 0, 0.89, 0.5, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    b.glint(0.25, 1.05, 0.2);
  },
  chemcab(b) {
    b.box(0.8, 1.7, 0.45, 0, 0.85, 0, C.green);
    b.box(0.7, 0.9, 0.02, 0, 1.15, 0.235, 0xcfe6ea, { glass: true });
    for (let i = 0; i < 3; i++) b.cyl(0.05, 0.06, 0.2, -0.2 + i * 0.2, 1.0, 0.05, [C.red, C.teal, C.brass][i], { minTier: 2, rough: 0.2 });
    b.box(0.84, 0.04, 0.48, 0, 1.72, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.3, 1.8, 0.2);
  },
  shelf(b) {
    for (const x of [-0.5, 0.5]) b.box(0.05, 1.8, 0.4, x, 0.9, 0, C.wood);
    for (let i = 0; i < 4; i++) b.box(1.0, 0.04, 0.4, 0, 0.2 + i * 0.5, 0, C.light);
    b.box(0.25, 0.2, 0.25, -0.25, 0.82, 0, C.card, { minTier: 2 });
    b.cyl(0.08, 0.08, 0.22, 0.2, 1.33, 0, C.teal, { minTier: 2, rough: 0.3 });
    b.box(0.3, 0.15, 0.25, 0.15, 0.3, 0, C.red, { minTier: 2 });
    b.box(1.06, 0.04, 0.42, 0, 1.82, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.45, 1.9, 0.15);
  },
  armchair(b) {
    b.box(0.8, 0.2, 0.75, 0, 0.45, 0, C.red, { rough: 0.9 });
    b.box(0.8, 0.7, 0.18, 0, 0.85, -0.3, C.red, { rough: 0.9 });
    for (const x of [-0.42, 0.42]) b.box(0.14, 0.32, 0.75, x, 0.6, 0, C.red, { rough: 0.9 });
    b.legs(0.85, 0.75, 0.35, C.dark, 0.07);
    b.box(0.5, 0.12, 0.3, 0, 0.6, 0.05, C.cream, { minTier: 2, rough: 0.9 });
    for (const x of [-0.42, 0.42]) b.sph(0.06, x, 0.8, 0.35, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    b.glint(0.4, 1.25, 0.2);
  },
  counter(b) {
    b.box(2.0, 0.92, 0.6, 0, 0.46, 0, C.wood);
    b.box(2.1, 0.06, 0.7, 0, 0.95, 0, C.dark, { rough: 0.5 });
    b.box(1.8, 0.4, 0.02, 0, 0.5, 0.31, C.light);
    b.cyl(0.025, 0.025, 2.0, 0, 0.2, 0.38, C.brass, { minTier: 2, metal: 0.9, rz: Math.PI / 2 });
    b.box(2.12, 0.03, 0.72, 0, 0.99, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(-0.9, 1.1, 0.3);
  },
  register(b) {
    // the cash register on its own small cabinet
    b.box(0.6, 0.85, 0.5, 0, 0.425, 0, C.dark);
    b.box(0.42, 0.22, 0.34, 0, 0.96, 0, C.brass, { metal: 0.7, rough: 0.4 });
    b.box(0.36, 0.14, 0.12, 0, 1.14, -0.1, C.brass, { metal: 0.7, rough: 0.4 });
    for (let i = 0; i < 4; i++) b.cyl(0.025, 0.025, 0.04, -0.12 + i * 0.08, 1.09, 0.08, C.ivory, { minTier: 2 });
    b.box(0.62, 0.03, 0.52, 0, 0.86, 0, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    b.glint(0.2, 1.25, 0.1);
  },
  case1: showcase(0.8),
  case2: showcase(0.9),
  case3: showcase(0.9),
  case4: showcase(1.2),
  rug(b) {
    b.box(2.2, 0.02, 1.4, 0, 0.01, 0, C.red, { rough: 1 });
    b.box(1.8, 0.022, 1.0, 0, 0.012, 0, C.cream, { minTier: 2, rough: 1 });
    b.box(1.5, 0.024, 0.7, 0, 0.014, 0, C.red, { minTier: 2, rough: 1 });
    for (const x of [-1.12, 1.12]) b.box(0.05, 0.02, 1.4, x, 0.012, 0, C.gold, { minTier: 3, metal: 0.8, rough: 0.4 });
    b.glint(0.9, 0.1, 0.6);
  },
  chandelier(b) {
    b.cyl(0.015, 0.015, 0.6, 0, ROOM_H - 0.3, 0, C.metal, { metal: 0.9 });
    b.torus(0.45, 0.03, 0, ROOM_H - 0.65, 0, C.brass, { metal: 0.8, rx: Math.PI / 2 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.cyl(0.03, 0.03, 0.14, Math.cos(a) * 0.45, ROOM_H - 0.56, Math.sin(a) * 0.45, C.ivory, { glow: 1 });
      b.sph(0.03, Math.cos(a) * 0.45, ROOM_H - 0.47, Math.sin(a) * 0.45, 0xffd08a, { minTier: 2, glow: 2 });
    }
    b.torus(0.25, 0.025, 0, ROOM_H - 0.75, 0, C.gold, { minTier: 3, metal: 1, rx: Math.PI / 2 });
    b.glint(0.5, ROOM_H - 0.8, 0.2);
  },
  boxes(b) {
    b.box(0.6, 0.45, 0.5, 0, 0.225, 0, C.card, { rough: 0.95 });
    b.box(0.5, 0.35, 0.45, 0.05, 0.625, 0, C.card, { rough: 0.95, ry: 0.2 });
    b.box(0.45, 0.4, 0.4, 0.58, 0.2, 0.05, C.card, { rough: 0.95, ry: -0.15 });
    b.box(0.52, 0.04, 0.47, 0.05, 0.81, 0, C.red, { minTier: 2 });
    b.box(0.62, 0.03, 0.52, 0, 0.455, 0, C.gold, { minTier: 3, metal: 0.9, rough: 0.3 });
    b.glint(0.3, 0.95, 0.2);
  },
  chests(b) {
    b.chest(-0.45, 1);
    b.chest(0.45, 0.85);
  },
  ladder(b) {
    const lean = -0.32;
    const g = new THREE.Group();
    for (const x of [-0.25, 0.25]) b.box(0.06, 2.6, 0.06, x, 1.3, 0, C.light);
    for (let i = 0; i < 7; i++) b.box(0.5, 0.04, 0.05, 0, 0.25 + i * 0.35, 0, C.light);
    b.box(0.5, 0.06, 0.08, 0, 0.6, 0.02, C.red, { minTier: 2 });
    for (const x of [-0.25, 0.25]) b.sph(0.05, x, 2.62, 0, C.gold, { minTier: 3, metal: 1, rough: 0.2 });
    b.glint(0.3, 2.4, 0.1);
    for (const c of [...b.g.children]) g.add(c);
    g.rotation.x = lean;
    b.g.add(g);
  },
  round_window(b) {
    b.torus(0.5, 0.07, 0, 2.3, 0, C.wood);
    b.cyl(0.48, 0.48, 0.02, 0, 2.3, -0.02, 0xffd9a0, { rx: Math.PI / 2, glow: 1.2 });
    b.box(0.96, 0.04, 0.04, 0, 2.3, 0.03, C.wood);
    b.box(0.04, 0.96, 0.04, 0, 2.3, 0.03, C.wood);
    b.box(0.9, 0.06, 0.18, 0, 1.75, 0.08, C.wood, { minTier: 2 });
    b.cyl(0.06, 0.05, 0.12, -0.2, 1.84, 0.08, C.red, { minTier: 2 });
    b.torus(0.58, 0.025, 0, 2.3, 0.02, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.4, 2.7, 0.1);
  },
  globe(b) {
    b.cyl(0.18, 0.22, 0.06, 0, 0.03, 0, C.dark);
    b.cyl(0.03, 0.03, 0.7, 0, 0.38, 0, C.dark);
    b.sph(0.28, 0, 0.95, 0, C.blue, { rough: 0.5 });
    b.torus(0.33, 0.02, 0, 0.95, 0, C.brass, { minTier: 2, metal: 0.8, ry: Math.PI / 2 });
    b.torus(0.33, 0.015, 0, 0.95, 0, C.gold, { minTier: 3, metal: 1, rx: Math.PI / 2 });
    b.glint(0.3, 1.25, 0.1);
  },
  gramophone(b) {
    b.box(0.45, 0.6, 0.45, 0, 0.3, 0, C.dark);
    b.box(0.42, 0.14, 0.42, 0, 0.67, 0, C.wood);
    b.cyl(0.18, 0.18, 0.02, 0, 0.75, 0, C.black);
    b.cyl(0.25, 0.02, 0.5, 0.15, 1.0, -0.05, C.brass, { metal: 0.8, rz: -0.9 });
    b.box(0.3, 0.05, 0.3, 0, 0.775, 0, C.red, { minTier: 2 });
    b.box(0.47, 0.03, 0.47, 0, 0.6, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.3, 1.25, 0.1);
  },
  grandclock(b) {
    b.box(0.55, 2.0, 0.35, 0, 1.0, 0, C.dark);
    b.cyl(0.2, 0.2, 0.03, 0, 1.65, 0.18, C.cream, { rx: Math.PI / 2 });
    b.box(0.02, 0.15, 0.01, 0, 1.69, 0.2, C.black);
    b.box(0.3, 0.8, 0.02, 0, 0.8, 0.18, 0xcfe6ea, { glass: true });
    b.cyl(0.07, 0.07, 0.02, 0, 0.6, 0.16, C.brass, { minTier: 2, metal: 0.9, rx: Math.PI / 2 });
    b.box(0.6, 0.05, 0.4, 0, 2.02, 0, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.25, 2.1, 0.2);
  },
  piano(b) {
    b.box(1.5, 1.15, 0.55, 0, 0.575, -0.05, 0x2a1810, { rough: 0.45 });
    b.box(1.4, 0.06, 0.25, 0, 0.75, 0.33, C.ivory, { rough: 0.4 });
    for (let i = 0; i < 9; i++) b.box(0.05, 0.03, 0.12, -0.6 + i * 0.15, 0.79, 0.28, C.black);
    b.cyl(0.03, 0.03, 0.18, -0.55, 1.24, 0, C.ivory, { minTier: 2, glow: 0.8 });
    b.cyl(0.03, 0.03, 0.18, 0.55, 1.24, 0, C.ivory, { minTier: 2, glow: 0.8 });
    b.box(1.52, 0.03, 0.57, 0, 1.16, -0.05, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.6, 1.4, 0.2);
  },
};

/** Where each piece stands in its hall: position (y = height above floor) and turn. */
const PLACE: Record<string, [number, number, number, number]> = {
  bench: [-1.2, 0, -3.05, 0], sink: [1.4, 0, -3.1, 0], pegboard: [-1.2, 0, -3.45, 0], lamp: [0.15, 0, -2.95, 0],
  chemcab: [-2.15, 0, -0.9, Math.PI / 2], shelf: [2.2, 0, -0.9, -Math.PI / 2], vise: [1.85, 0, 1.4, -Math.PI / 2], armchair: [-1.3, 0, 1.4, 0.5],
  counter: [-0.5, 0, -2.3, 0], register: [1.55, 0, -3.0, 0], case1: [-2.1, 0, 1.6, Math.PI / 2], case2: [-2.1, 0, -0.5, Math.PI / 2],
  case3: [2.1, 0, -0.5, -Math.PI / 2], case4: [2.1, 0, 1.6, -Math.PI / 2], rug: [0, 0, 0.6, 0], chandelier: [0, 0, -0.4, 0],
  boxes: [-1.8, 0, -3.0, 0.2], chests: [1.4, 0, -3.0, 0], round_window: [0, 0, -3.45, 0], grandclock: [-2.2, 0, -1.2, Math.PI / 2],
  piano: [2.0, 0, -1.0, -Math.PI / 2], ladder: [-2.0, 0, 1.5, Math.PI / 2], globe: [0.7, 0, 1.0, 0], gramophone: [-0.5, 0, -1.1, 0.3],
};

/** Applies a tier's look to a built piece. */
function applyTier(g: THREE.Object3D, tier: number) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.visible = (mesh.userData.minTier ?? 0) <= tier;
    const m = mesh.material as THREE.MeshStandardMaterial;
    const u = m.userData as { base: THREE.Color; rough: number; metal: number; glow: number; glass: boolean };
    if (tier === 0) {
      m.color.copy(u.base).lerp(DUST, 0.6).multiplyScalar(0.8);
      m.roughness = 1;
      m.metalness = 0;
      m.emissive.setRGB(0, 0, 0);
      if (u.glass) m.opacity = 0.55;
    } else {
      m.color.copy(u.base);
      m.roughness = u.rough * (tier >= 3 ? 0.6 : tier >= 2 ? 0.8 : 1);
      m.metalness = u.metal;
      if (u.glow) m.emissive.copy(u.base).multiplyScalar(0.35 * u.glow);
      if (u.glass) m.opacity = 0.28;
    }
  });
}

/** Cobwebs over a dusty piece: a few thin grey lines between its top corners. */
function cobweb(box: THREE.Box3): THREE.LineSegments {
  const p: number[] = [];
  const { min, max } = box;
  const cx = (min.x + max.x) / 2, cz = max.z;
  for (const sx of [min.x, max.x]) {
    const top = max.y;
    for (let i = 0; i < 5; i++) {
      const a = (i / 4) * Math.PI * 0.5;
      const r = Math.min(0.35, (max.x - min.x) * 0.3);
      const dir = sx === min.x ? 1 : -1;
      p.push(sx, top, cz, sx + dir * Math.cos(a) * r, top - Math.sin(a) * r, cz);
    }
  }
  p.push(min.x, max.y, cz, cx, max.y - 0.15, cz, cx, max.y - 0.15, cz, max.x, max.y, cz);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xd8d2c8, transparent: true, opacity: 0.55 }));
}

function planks(c1: string, c2: string, w = 512, h = 512, n = 8, vertical = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const step = (vertical ? w : h) / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? c1 : c2;
    if (vertical) g.fillRect(i * step, 0, step, h);
    else g.fillRect(0, i * step, w, step);
    g.fillStyle = 'rgba(20,10,4,0.45)';
    if (vertical) g.fillRect(i * step + step - 2, 0, 2, h);
    else g.fillRect(0, i * step + step - 2, w, 2);
  }
  g.strokeStyle = 'rgba(40,20,8,0.18)';
  for (let i = 0; i < 40; i++) {
    g.lineWidth = 1 + (i % 3) * 0.5;
    g.beginPath();
    const k = ((i * 97) % 100) / 100;
    for (let t = 0; t <= (vertical ? h : w); t += 16) {
      const wave = Math.sin(t / 50 + i) * 3;
      if (vertical) g.lineTo(k * w + wave, t);
      else g.lineTo(t, k * h + wave);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const HALL_LOOK: Record<HallId, { wall: [string, string]; floor: [string, string]; trim: number }> = {
  workshop: { wall: ['#6b4a30', '#634429'], floor: ['#5a3a22', '#53351f'], trim: 0x3a2416 },
  sales: { wall: ['#7c5a4a', '#745344'], floor: ['#6e4a2c', '#664428'], trim: 0x4a2a1c },
  attic: { wall: ['#5e4a3a', '#574436'], floor: ['#4d3826', '#473322'], trim: 0x2e2016 },
};

interface Piece {
  id: string;
  hall: HallId;
  group: THREE.Group;
  web: THREE.LineSegments;
  tier: number;
  anchor: THREE.Vector3;
}

const tmpV = new THREE.Vector3();

export interface ShopAnchor {
  id: string;
  x: number;
  y: number;
}

export class ShopScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 9 / 16, 0.1, 80);
  private pieces = new Map<string, Piece>();
  private halls = new Map<HallId, THREE.Group>();
  private key: THREE.SpotLight;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private width = 1;
  private height = 1;
  private dist = 12;
  /** Current hall index and the camera's x (follows the finger while swiping, then eases to the hall). */
  hall = 0;
  private camX = 0;
  private drag = 0;
  private time = 0;
  private glints: THREE.Mesh[] = [];
  renders = 0;
  /** Screen bands the room must stay clear of (header, hall bar, tabs) — canvas px from top and bottom. */
  private clearTop = 120;
  private clearBottom = 120;

  constructor() {
    this.scene.background = new THREE.Color(0x24170f);
    this.scene.fog = new THREE.Fog(0x24170f, 16, 30);
    this.key = new THREE.SpotLight(0xffd6a0, 110, 30, 0.75, 0.7, 1.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 5;
    this.key.shadow.camera.near = 2;
    this.key.shadow.camera.far = 20;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xffb070, 0.8);
    rim.position.set(-4, 5, 6);
    this.scene.add(rim, new THREE.HemisphereLight(0xffe2bf, 0x2a1a10, 0.55));

    HALLS.forEach((h, i) => {
      const g = this.buildRoom(h.id);
      g.position.x = i * HALL_STEP;
      this.halls.set(h.id, g);
      this.scene.add(g);
    });
    for (const f of FURNITURE) {
      const b = new Builder();
      BUILD[f.id](b);
      const [x, y, z, ry] = PLACE[f.id];
      b.g.position.set(x, y, z);
      b.g.rotation.y = ry;
      b.g.traverse((o) => (o.userData.furniture = f.id));
      // bounds in hall coordinates (the piece has no parent yet)
      b.g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(b.g);
      const hall = this.halls.get(f.hall)!;
      hall.add(b.g);
      const web = cobweb(box);
      hall.add(web);
      const anchor = new THREE.Vector3((box.min.x + box.max.x) / 2 + hall.position.x, Math.min(box.max.y, ROOM_H - 0.2) + 0.15, (box.min.z + box.max.z) / 2);
      this.pieces.set(f.id, { id: f.id, hall: f.hall, group: b.g, web, tier: -1, anchor });
      b.g.traverse((o) => {
        if (o.userData.glint) this.glints.push(o as THREE.Mesh);
      });
    }
  }

  private buildRoom(id: HallId): THREE.Group {
    const g = new THREE.Group();
    const look = HALL_LOOK[id];
    const floorTex = planks(look.floor[0], look.floor[1], 512, 512, 7, true);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(1.4, 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);
    const wallTex = planks(look.wall[0], look.wall[1], 512, 512, 9, true);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
    back.position.set(0, ROOM_H / 2, -ROOM_D / 2);
    back.receiveShadow = true;
    g.add(back);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
      side.position.set((s * ROOM_W) / 2, ROOM_H / 2, 0);
      side.rotation.y = -s * (Math.PI / 2);
      side.receiveShadow = true;
      g.add(side);
    }
    // skirting and the floor's front edge (the cut-away diorama look)
    const trim = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W + 0.3, 0.35, ROOM_D + 0.3), trim);
    base.position.y = -0.18;
    base.receiveShadow = true;
    g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W + 0.3, 0.12, 0.3), trim);
    top.position.set(0, ROOM_H, -ROOM_D / 2 - 0.05);
    g.add(top);
    if (id === 'attic') {
      // a roof beam across the attic
      const beam = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.25, 0.25), trim);
      beam.position.set(0, ROOM_H - 0.15, -2.9);
      g.add(beam);
    }
    return g;
  }

  /** Applies furniture tiers and which halls are open (a closed hall is shown dimmed, everything dusty). */
  sync(furniture: Record<string, number>, restored: number) {
    for (const p of this.pieces.values()) {
      const open = hallOpen(p.hall, restored);
      const tier = open ? tierOf(furniture, p.id) : 0;
      if (tier === p.tier) continue;
      p.tier = tier;
      applyTier(p.group, tier);
      p.web.visible = tier === 0;
    }
  }

  resize(w: number, h: number, clearTop: number, clearBottom: number) {
    this.width = w;
    this.height = h;
    this.clearTop = clearTop;
    this.clearBottom = clearBottom;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fit();
  }

  /** Camera distance so the whole room fits between the HUD bands. */
  private fit() {
    const corners: THREE.Vector3[] = [];
    for (const x of [-ROOM_W / 2 - 0.15, ROOM_W / 2 + 0.15]) for (const y of [-0.35, ROOM_H]) for (const z of [-ROOM_D / 2, ROOM_D / 2 + 0.15]) corners.push(new THREE.Vector3(x, y, z));
    const top = 1 - (2 * this.clearTop) / this.height;
    const bottom = -1 + (2 * this.clearBottom) / this.height;
    const mid = (top + bottom) / 2;
    for (let d = 6; d < 40; d += 0.25) {
      this.place(0, d);
      let minY = Infinity, maxY = -Infinity, maxX = 0;
      for (const c of corners) {
        tmpV.copy(c).project(this.camera);
        minY = Math.min(minY, tmpV.y);
        maxY = Math.max(maxY, tmpV.y);
        maxX = Math.max(maxX, Math.abs(tmpV.x));
      }
      if (maxX <= 0.96 && maxY - minY <= top - bottom) {
        this.dist = d;
        // shift the look target so the room sits in the middle of the free band
        this.shift = ((minY + maxY) / 2 - mid) * 0.5;
        break;
      }
    }
    this.place(this.camX, this.dist);
  }

  private shift = 0;

  private place(x: number, d: number) {
    const tilt = 0.62; // radians down
    const ty = 0.9 + this.shift * d * 0.45;
    this.camera.position.set(x, ty + Math.sin(tilt) * d, Math.cos(tilt) * d - 0.2);
    this.camera.lookAt(x, ty, -0.2);
    this.camera.updateMatrixWorld();
  }

  /** Finger drag along x (pixels since the drag started); release snaps to the nearest hall in the drag direction. */
  dragBy(dxPx: number) {
    this.drag = -(dxPx / this.width) * ROOM_W * 1.3;
  }

  release(dxPx: number): number {
    const swipe = Math.abs(dxPx) > this.width * 0.15 ? -Math.sign(dxPx) : 0;
    this.drag = 0;
    return this.goTo(this.hall + swipe);
  }

  goTo(i: number): number {
    this.hall = Math.max(0, Math.min(HALLS.length - 1, i));
    return this.hall;
  }

  /** True while the camera is still moving between halls. */
  get moving(): boolean {
    return Math.abs(this.camX - (this.hall * HALL_STEP + this.drag)) > 0.02;
  }

  update(dt: number) {
    this.time += dt;
    const target = this.hall * HALL_STEP + this.drag;
    this.camX += (target - this.camX) * (this.drag ? 1 : 1 - Math.pow(0.002, dt));
    this.place(this.camX, this.dist);
    this.key.position.set(this.camX + 1.8, 7.2, 4.5);
    this.key.target.position.set(this.camX, 0, -1);
    this.key.target.updateMatrixWorld();
    for (let i = 0; i < this.glints.length; i++) {
      const g = this.glints[i];
      const k = 0.6 + 0.6 * Math.max(0, Math.sin(this.time * 2.4 + i * 1.7));
      g.scale.setScalar(k);
      g.rotation.y = this.time * 1.5 + i;
    }
  }

  render(renderer: THREE.WebGLRenderer, env: THREE.Texture | null) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.5;
    renderer.render(this.scene, this.camera);
    this.renders++;
  }

  /** The furniture under a canvas point (only in the current hall), or null. */
  pick(x: number, y: number): string | null {
    this.ndc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hall = this.halls.get(HALLS[this.hall].id)!;
    const hits = this.raycaster.intersectObject(hall, true);
    for (const h of hits) {
      if (!(h.object as THREE.Mesh).isMesh || !h.object.visible) continue;
      const id = h.object.userData.furniture as string | undefined;
      if (id) return id;
    }
    return null;
  }

  /** Screen points above each piece of the current hall (for the HTML tags). */
  anchors(out: ShopAnchor[] = []): ShopAnchor[] {
    // reuses the objects in `out` (called every frame)
    const hallId = HALLS[this.hall].id;
    let n = 0;
    for (const p of this.pieces.values()) {
      if (p.hall !== hallId) continue;
      tmpV.copy(p.anchor).project(this.camera);
      const a = out[n] ?? (out[n] = { id: '', x: 0, y: 0 });
      a.id = p.id;
      a.x = ((tmpV.x + 1) / 2) * this.width;
      a.y = ((1 - tmpV.y) / 2) * this.height;
      n++;
    }
    out.length = n;
    return out;
  }

  /** A picture of one piece at a tier (the furniture window: before → after), as a data URL. */
  picture(renderer: THREE.WebGLRenderer, env: THREE.Texture | null, id: string, tier: number, size = 160): string {
    const b = new Builder();
    BUILD[id](b);
    applyTier(b.g, tier);
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = 0.5;
    scene.add(b.g);
    const box = new THREE.Box3().setFromObject(b.g);
    if (tier === 0) {
      const web = cobweb(box);
      scene.add(web);
    }
    const key = new THREE.DirectionalLight(0xffd6a0, 2.6);
    key.position.set(2, 4, 5);
    scene.add(key, new THREE.HemisphereLight(0xffe2bf, 0x2a1a10, 0.9));
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    const d = r / Math.sin((15 * Math.PI) / 180);
    cam.position.set(c.x + d * 0.35, c.y + d * 0.35, c.z + d * 0.87);
    cam.lookAt(c);
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    const px = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }
}
