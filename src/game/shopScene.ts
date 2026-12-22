// The antique shop diorama (6.1): three halls side by side, each a small open-front room with 8 procedural pieces of
// furniture. Its own scene and camera, drawn by the workshop's renderer only while the shop tab is open (the
// workshop scene is not rendered then). The look (6.2) follows docs/design/lavka-scene.js: green lacquered panels
// with a brass belt, a dark-green checkered floor, an arched window with an evening sky, lacquer and brass furniture.
// Tier looks: 0 «В пыли» — grey-green, dull, cobwebbed; 1 — clean; 2 — extra parts (minTier 2) and more gloss;
// 3 — gold trims and a glint.
import * as THREE from 'three';
import { DECOR_SLOTS, DISPLAY_PLACES_MAX, FURNITURE, HALLS, HALL_DECOR, decorSlotKey, displayPlaceInfo, hallOpen, tierOf, type DecorKind, type DisplayItem, type HallId } from '../core';
import { SIGN_Y, buildDecor, disposeDecor } from './decorArt';
import { KEY_COLOR } from './stage';
import { reducedMotion } from '../ui/motion';

/** The shop shares the workshop's studio reflections; the hall has more lit surfaces, so a bit less of them. */
const SHOP_ENV_INTENSITY = 0.28;

const ROOM_W = 5;
const ROOM_D = 7;
const ROOM_H = 3;
/**
 * The camera looks at the back wall from the front, like docs/design/10-lavka-hall.png: about VIEW_W metres of the
 * back wall fill the screen width (the side walls stay off screen), furniture stands along the back wall and in front.
 */
const VIEW_W = 3.5;
const CAM_Y = 3.4;
/** Furniture builders are in their own units; this brings them to the design scene's size (showcase ≈ 0.56 m). */
const FURN_SCALE = 0.62;
/** Height the chandelier builder was made for (it hangs from this). */
const CH = 3.6;
/** «Украсить»: the front edge of the floor that must stay in view (the front plants and rugs stand behind it). */
const WHOLE_FRONT_Z = -0.6;
/** «Украсить»: the outer front plant slot (x, z) that must stay inside the screen's sides. */
const WHOLE_SIDE_X = 1.55;
const WHOLE_SIDE_Z = -1.05;
/** Halls are this far apart along x (fog hides the neighbours). */
const HALL_STEP = 14;

// the design scene's materials: lacquer greens, brass, ivory (wood → lacquer, dark → deep lacquer, light → lacquer 2);
// no brown (Р.6): cardboard is sage, the pegboard and the piano are green lacquer
const C = {
  wood: 0x0f3a2c, dark: 0x0e3428, light: 0x14503d, metal: 0x8a9096, brass: 0xe0ac4a, gold: 0xffd04a, cream: 0xf3ead2,
  red: 0x8a2f28, green: 0x1f6a51, blue: 0x2f5f86, teal: 0x2fa07a, card: 0x8c9a7a, black: 0x0b1a14, ivory: 0xfff4dc,
};
const LACQUER = new Set<number>([C.wood, C.dark, C.light, C.green]);
const BRASS = new Set<number>([C.brass, C.gold]);
const DUST = new THREE.Color(0x59645e);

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
    // lacquer: half-metallic and glossy; brass: full metal (as in the design scene) unless the part says otherwise
    const lac = LACQUER.has(color), brass = BRASS.has(color);
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? (brass ? 0.26 : o.metal ? 0.35 : lac ? 0.34 : 0.7),
      metalness: o.metal ?? (brass ? 1 : lac ? 0.45 : 0),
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
    b.box(1.4, 0.9, 0.05, 0, 1.7, 0, 0x245e4a);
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
    b.cyl(0.015, 0.015, 0.6, 0, CH - 0.3, 0, C.metal, { metal: 0.9 });
    b.torus(0.45, 0.03, 0, CH - 0.65, 0, C.brass, { metal: 0.8, rx: Math.PI / 2 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.cyl(0.03, 0.03, 0.14, Math.cos(a) * 0.45, CH - 0.56, Math.sin(a) * 0.45, C.ivory, { glow: 1 });
      b.sph(0.03, Math.cos(a) * 0.45, CH - 0.47, Math.sin(a) * 0.45, 0xffd08a, { minTier: 2, glow: 2 });
    }
    b.torus(0.25, 0.025, 0, CH - 0.75, 0, C.gold, { minTier: 3, metal: 1, rx: Math.PI / 2 });
    b.glint(0.5, CH - 0.8, 0.2);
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
    b.box(1.5, 1.15, 0.55, 0, 0.575, -0.05, C.dark);
    b.box(1.4, 0.06, 0.25, 0, 0.75, 0.33, C.ivory, { rough: 0.4 });
    for (let i = 0; i < 9; i++) b.box(0.05, 0.03, 0.12, -0.6 + i * 0.15, 0.79, 0.28, C.black);
    b.cyl(0.03, 0.03, 0.18, -0.55, 1.24, 0, C.ivory, { minTier: 2, glow: 0.8 });
    b.cyl(0.03, 0.03, 0.18, 0.55, 1.24, 0, C.ivory, { minTier: 2, glow: 0.8 });
    b.box(1.52, 0.03, 0.57, 0, 1.16, -0.05, C.gold, { minTier: 3, metal: 1, rough: 0.25 });
    b.glint(0.6, 1.4, 0.2);
  },
};

/**
 * Where each piece stands in its hall: position (y = height above floor) and turn. Frontal layout (mockup 10): a back
 * row against the wall (z ≈ −3.1), things on the wall above it, a front row nearer the camera; the visible width
 * shrinks towards the camera, so the front row keeps closer to the middle.
 */
const PLACE: Record<string, [number, number, number, number]> = {
  // workshop: bench with the pegboard over it, the lamp by the window, the sink; cabinet and shelf at the sides
  bench: [-0.9, 0, -3.05, 0], pegboard: [-0.9, 0, -3.45, 0], lamp: [0.05, 0, -3.05, 0], sink: [0.9, 0, -3.1, 0],
  chemcab: [-1.4, 0, -2.6, 0.45], shelf: [1.4, 0, -2.6, -0.45], armchair: [-0.7, 0, -1.6, 0.45], vise: [0.75, 0, -1.65, -0.3],
  // sales hall: showcases at the sides, the counter in front of the window, the register behind, rug and chandelier
  case2: [-1.35, 0, -3.1, 0.18], case3: [1.35, 0, -3.1, -0.18], register: [0, 0, -3.2, 0], counter: [0, 0, -2.45, 0],
  case1: [-1.0, 0, -1.75, 0.3], case4: [1.0, 0, -1.75, -0.3], rug: [0, 0, -1.1, 0], chandelier: [0, ROOM_H - CH * FURN_SCALE, -2.4, 0],
  // attic: boxes and chests by the round window, the ladder, the clock and the piano at the sides, globe and gramophone
  boxes: [-1.15, 0, -3.1, 0.15], round_window: [0, 0, -3.45, 0], chests: [1.0, 0, -3.05, -0.1], ladder: [-0.35, 0, -3.15, 0],
  grandclock: [-1.4, 0, -2.6, 0.5], piano: [1.3, 0, -2.6, -0.5], globe: [0.65, 0, -1.65, 0], gramophone: [-0.65, 0, -1.65, 0.3],
};

/**
 * Where the 12 decor slots of each hall stand (6.4), in hall coordinates: [x, y, z, rotation y]. Kinds by index —
 * `HALL_DECOR`: 0–3 plants and 7 the sign on its stand (floor), 4–6 paintings (back wall, y — the middle), 8–9 rugs
 * (floor), 10–11 garlands (the middle of the string, under the cornice).
 */
const BACK = -ROOM_D / 2 + 0.01;
// (markers of two places never overlap on 375×667: e2e i18n-check measures their text over the scene)
const DECOR_PLACE: Record<HallId, [number, number, number, number][]> = {
  workshop: [
    [-1.45, 0, -1.05, 0.3], [1.45, 0, -1.05, -0.3], [-0.3, 0, -2.45, 0], [1.25, 0, -2.5, 0],
    [-1.2, 1.95, BACK, 0], [1.3, 2.05, BACK, 0], [-0.5, 1.55, BACK, 0],
    [0.55, 0, -0.95, -0.25],
    [0, 0, -1.0, 0], [-0.75, 0, -1.75, 0.3],
    [-0.95, 2.86, BACK + 0.03, 0], [1.0, 2.86, BACK + 0.03, 0],
  ],
  sales: [
    [-1.5, 0, -1.05, 0.3], [1.5, 0, -1.05, -0.3], [-0.62, 0, -3.05, 0], [0.62, 0, -3.05, 0],
    [-1.2, 2.0, BACK, 0], [1.2, 2.0, BACK, 0], [-0.85, 1.45, BACK, 0],
    [-0.05, 0, -0.62, 0],
    [-1.0, 0, -2.3, 0], [1.0, 0, -2.3, 0],
    [-0.95, 2.86, BACK + 0.03, 0], [0.95, 2.86, BACK + 0.03, 0],
  ],
  attic: [
    // (the back plant left of the middle: at x 0.25 its marker sat on the sign's)
    [-1.5, 0, -1.05, 0.3], [1.5, 0, -1.05, -0.3], [-0.3, 0, -2.4, 0], [-1.15, 0, -2.0, 0],
    [0, 2.3, BACK, 0], [1.25, 1.6, BACK, 0], [-0.85, 2.05, BACK, 0],
    [0.3, 0, -1.0, -0.2],
    [0, 0, -1.0, 0], [-0.75, 0, -1.55, 0],
    [-0.95, 2.6, BACK + 0.03, 0], [0.95, 2.6, BACK + 0.03, 0],
  ],
};

/** The marker point of a slot, from its origin: plants and the sign — their middle; garlands — towards the outer end. */
function decorMarker(slot: number, x: number, out: THREE.Vector3): THREE.Vector3 {
  const k = HALL_DECOR[slot];
  if (k === 'flower') return out.set(0, 0.4, 0);
  if (k === 'sign') return out.set(0, SIGN_Y, 0.05);
  if (k === 'rug') return out.set(0, 0.02, 0);
  if (k === 'garland') return out.set(Math.sign(x) * 0.4, -0.12, 0);
  return out.set(0, 0, 0.02);
}

/** Applies a tier's look to a built piece. */
function applyTier(g: THREE.Object3D, tier: number) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.visible = (mesh.userData.minTier ?? 0) <= tier;
    const m = mesh.material as THREE.MeshStandardMaterial;
    const u = m.userData as { base: THREE.Color; rough: number; metal: number; glow: number; glass: boolean };
    if (tier === 0) {
      m.color.copy(u.base).lerp(DUST, 0.85).multiplyScalar(0.8); // grey and matte: no trace of red or brown (Р.6)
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

/** A canvas texture (sRGB). */
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Shared room materials (design scene: wall, wallDark, lacquer2, brass, brassDark). */
const ROOM = {
  wall: new THREE.MeshStandardMaterial({ color: 0x184f3e, metalness: 0.3, roughness: 0.55 }),
  wallDark: new THREE.MeshStandardMaterial({ color: 0x0e3428, metalness: 0.3, roughness: 0.5 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x14503d, metalness: 0.45, roughness: 0.34 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xe0ac4a, metalness: 1, roughness: 0.26 }),
  brassDark: new THREE.MeshStandardMaterial({ color: 0xb78434, metalness: 1, roughness: 0.4 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x0a2219, roughness: 0.8 }),
};

/** Dark-green checkered floor with thin brass seams. */
function floorTexture(): THREE.CanvasTexture {
  const t = canvasTex(256, 256, (g) => {
    g.fillStyle = '#185443';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#0b2c22';
    g.fillRect(0, 0, 128, 128);
    g.fillRect(128, 128, 128, 128);
    g.strokeStyle = 'rgba(240,205,133,.35)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 256, 256);
    g.beginPath();
    g.moveTo(128, 0);
    g.lineTo(128, 256);
    g.moveTo(0, 128);
    g.lineTo(256, 128);
    g.stroke();
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(ROOM_W / 1.4, ROOM_D / 1.4);
  return t;
}

/** Evening sky for the arched window: teal to warm orange, a pale sun, a dark hill line. */
function skyTexture(): THREE.CanvasTexture {
  return canvasTex(128, 256, (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#163f5a');
    gr.addColorStop(0.45, '#2f7a86');
    gr.addColorStop(0.8, '#e8b06a');
    gr.addColorStop(1, '#f6cf8c');
    c.fillStyle = gr;
    c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,248,220,.95)';
    c.beginPath();
    c.arc(W * 0.66, H * 0.2, 8, 0, 7);
    c.fill();
    c.fillStyle = '#1b4a4a';
    c.beginPath();
    c.moveTo(0, H * 0.86);
    for (let x = 0; x <= W; x += 8) c.lineTo(x, H * (0.8 + 0.05 * Math.sin(x * 0.1) + 0.03 * Math.sin(x * 0.26)));
    c.lineTo(W, H);
    c.lineTo(0, H);
    c.fill();
  });
}

/** An arched window in a brass frame (design scene buildWindow, ×1.3 for this room). */
function archWindow(sky: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const w = 0.8, h = 1.3, r = w / 2, f = 0.08;
  const outer = new THREE.Shape();
  outer.moveTo(-w / 2 - f, 0);
  outer.lineTo(w / 2 + f, 0);
  outer.lineTo(w / 2 + f, h);
  outer.absarc(0, h, r + f, 0, Math.PI, false);
  outer.lineTo(-w / 2 - f, 0);
  const inner = new THREE.Path();
  inner.moveTo(-w / 2, 0.02);
  inner.lineTo(w / 2, 0.02);
  inner.lineTo(w / 2, h);
  inner.absarc(0, h, r, 0, Math.PI, false);
  inner.lineTo(-w / 2, 0.02);
  outer.holes.push(inner);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.06, bevelEnabled: false, curveSegments: 24 }), ROOM.brass);
  g.add(frame);
  const pane = new THREE.Shape();
  pane.moveTo(-w / 2, 0.02);
  pane.lineTo(w / 2, 0.02);
  pane.lineTo(w / 2, h);
  pane.absarc(0, h, r, 0, Math.PI, false);
  const pg = new THREE.ShapeGeometry(pane, 24);
  const pos = pg.attributes.position, uv = pg.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, pos.getY(i) / (h + r));
  const glass = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: sky }));
  glass.position.z = 0.01;
  g.add(glass);
  const bar = (bw: number, bh: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.05), ROOM.brassDark);
    m.position.set(x, y, 0.04);
    g.add(m);
  };
  bar(0.03, h + r - 0.04, 0, (h + r) / 2);
  bar(w, 0.03, 0, h * 0.55);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.26, 0.06, 0.18), ROOM.brass);
  sill.position.set(0, -0.02, 0.09);
  g.add(sill);
  return g;
}

/** Where the arched window is on the back wall of a hall (the attic has its round window as furniture). */
const WINDOW_X: Partial<Record<HallId, number>> = { workshop: 0.25, sales: 0 };

interface Piece {
  id: string;
  hall: HallId;
  group: THREE.Group;
  web: THREE.LineSegments;
  tier: number;
  anchor: THREE.Vector3;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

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

  private floorTex = floorTexture();
  private skyTex = skyTexture();

  constructor() {
    this.scene.background = new THREE.Color(0x06140f);
    this.scene.fog = new THREE.Fog(0x06140f, 16, 30);
    this.key = new THREE.SpotLight(KEY_COLOR, 38, 12, 0.85, 0.8, 1.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 5;
    this.key.shadow.camera.near = 0.5;
    this.key.shadow.camera.far = 20;
    this.scene.add(this.key, this.key.target);
    // design scene hallLights: a cool mint fill from the sky, a mint rim from behind, the warm key from above
    const rim = new THREE.DirectionalLight(0x9fe8d0, 0.5);
    rim.position.set(-4, 6, -3);
    this.scene.add(rim, new THREE.HemisphereLight(0xa8e8cf, 0x05140e, 0.3));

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
      b.g.scale.setScalar(FURN_SCALE);
      b.g.traverse((o) => (o.userData.furniture = f.id));
      // bounds in hall coordinates (the piece has no parent yet)
      b.g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(b.g);
      const hall = this.halls.get(f.hall)!;
      hall.add(b.g);
      const web = cobweb(box);
      hall.add(web);
      // the chip sits on the piece's front, a bit under its middle (mockup 10)
      const anchor = new THREE.Vector3((box.min.x + box.max.x) / 2 + hall.position.x, box.min.y + (box.max.y - box.min.y) * 0.45, box.max.z);
      this.pieces.set(f.id, { id: f.id, hall: f.hall, group: b.g, web, tier: -1, anchor });
      b.g.traverse((o) => {
        if (o.userData.glint) this.glints.push(o as THREE.Mesh);
      });
    }
  }

  private buildRoom(id: HallId): THREE.Group {
    const g = new THREE.Group();
    const add = (m: THREE.Mesh, x: number, y: number, z: number) => {
      m.position.set(x, y, z);
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
    const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), new THREE.MeshStandardMaterial({ map: this.floorTex, roughness: 0.22, metalness: 0.2 })), 0, 0, 0);
    floor.rotation.x = -Math.PI / 2;
    const back = -ROOM_D / 2;
    add(new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), ROOM.wall), 0, ROOM_H / 2, back);
    for (const s of [-1, 1]) {
      const side = add(new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), ROOM.wallDark), (s * ROOM_W) / 2, ROOM_H / 2, 0);
      side.rotation.y = -s * (Math.PI / 2);
    }
    // wainscot: dark band, lacquered panels, brass belt over it and a brass skirting; pilasters and a crown above
    const belt = 1.17;
    box(ROOM_W, belt, 0.03, ROOM.wallDark, 0, belt / 2, back + 0.015);
    for (let x = -ROOM_W / 2 + 0.36; x < ROOM_W / 2 - 0.2; x += 0.62) box(0.5, 0.78, 0.02, ROOM.panel, x, 0.6, back + 0.035);
    box(ROOM_W, 0.06, 0.07, ROOM.brass, 0, belt + 0.03, back + 0.035);
    box(ROOM_W, 0.1, 0.05, ROOM.brassDark, 0, 0.05, back + 0.025);
    for (let x = -ROOM_W / 2 + 0.05; x <= ROOM_W / 2; x += 0.78) box(0.08, ROOM_H - belt - 0.14, 0.03, ROOM.wallDark, x, belt + (ROOM_H - belt) / 2, back + 0.015);
    box(ROOM_W, 0.09, 0.09, ROOM.brass, 0, ROOM_H - 0.12, back + 0.045);
    for (const s of [-1, 1]) {
      box(0.07, 0.06, ROOM_D, ROOM.brass, s * (ROOM_W / 2 - 0.035), belt + 0.03, 0);
      box(0.05, 0.1, ROOM_D, ROOM.brassDark, s * (ROOM_W / 2 - 0.025), 0.05, 0);
    }
    // the diorama's cut: a dark plinth under the floor with a brass edge
    const base = box(ROOM_W + 0.3, 0.35, ROOM_D + 0.3, ROOM.wallDark, 0, -0.18, 0);
    base.castShadow = false;
    box(ROOM_W + 0.32, 0.05, 0.05, ROOM.brassDark, 0, -0.02, ROOM_D / 2 + 0.15);
    box(ROOM_W + 0.3, 0.12, 0.3, ROOM.wallDark, 0, ROOM_H, back - 0.05);
    const wx = WINDOW_X[id];
    if (wx !== undefined) {
      const win = archWindow(this.skyTex);
      win.position.set(wx, 1.42, back + 0.02);
      g.add(win);
    }
    if (id === 'attic') {
      // a roof beam across the attic
      box(ROOM_W, 0.25, 0.25, ROOM.wallDark, 0, ROOM_H - 0.15, -2.9);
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

  /**
   * Frontal framing: the camera stands so that VIEW_W metres of the back wall fill the width; it looks down at the
   * height that puts the room's middle (between the cornice and the floor in front) in the free band between the
   * hall bar and the shop buttons.
   */
  private fit() {
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tanH = tanV * this.camera.aspect;
    const top = 1 - (2 * this.clearTop) / this.height;
    const bottom = -1 + (2 * this.clearBottom) / this.height;
    const mid = (top + bottom) / 2;
    // the band's middle shows the furniture (between the back row and the front row, at counter height);
    // «Украсить» (whole) — the camera steps back until the room from the cornice to the front floor fits the band
    let viewW = VIEW_W;
    for (;;) {
      this.dist = viewW / 2 / tanH;
      let best = 1.2, bestErr = Infinity;
      for (let ly = 0.2; ly <= 2.4; ly += 0.02) {
        this.lookY = ly;
        this.place(0);
        let err: number;
        // (the room's top under the decor bar: on a tall screen the spare height goes to the floor, not the void)
        if (this.whole) err = Math.abs(tmpV.set(0, ROOM_H - 0.05, -ROOM_D / 2).project(this.camera).y - top);
        else err = Math.abs(tmpV.set(0, 0.7, -2.4).project(this.camera).y - mid);
        if (err < bestErr) {
          bestErr = err;
          best = ly;
        }
      }
      this.lookY = best;
      if (!this.whole || viewW >= 7) break;
      this.place(0);
      const hi = tmpV.set(0, ROOM_H - 0.05, -ROOM_D / 2).project(this.camera).y;
      const lo = tmpV.set(0, 0, WHOLE_FRONT_Z).project(this.camera).y;
      // the front plants (closest to the camera) stay inside the screen's sides
      const side = tmpV.set(WHOLE_SIDE_X, 0.4, WHOLE_SIDE_Z).project(this.camera).x;
      if (hi <= top && lo >= bottom && side <= 0.86) break;
      viewW += 0.1;
    }
    this.place(this.camX);
  }

  /** «Украсить» (6.4): the whole room, from the cornice to the front floor, between the decor bar and the drawer. */
  private whole = false;
  setWhole(on: boolean) {
    if (this.whole === on) return;
    this.whole = on;
    this.fit();
  }

  private lookY = 1.2;

  private place(x: number) {
    const back = -ROOM_D / 2;
    this.camera.position.set(x, CAM_Y, back + this.dist);
    this.camera.lookAt(x, this.lookY, back);
    this.camera.updateMatrixWorld();
  }

  /** Finger drag along x (pixels since the drag started); release snaps to the nearest hall in the drag direction. */
  dragBy(dxPx: number) {
    this.drag = -(dxPx / this.width) * VIEW_W * 1.3;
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
    this.place(this.camX);
    this.key.position.set(this.camX + 0.6, ROOM_H - 0.1, 0.5);
    this.key.target.position.set(this.camX, 0.4, -2.6);
    this.key.target.updateMatrixWorld();
    const still = reducedMotion(); // the glints stand still with «reduce motion» (Р.7)
    for (let i = 0; i < this.glints.length; i++) {
      const g = this.glints[i];
      if (still) {
        g.scale.setScalar(1);
        g.rotation.y = i;
        continue;
      }
      const k = 0.6 + 0.6 * Math.max(0, Math.sin(this.time * 2.4 + i * 1.7));
      g.scale.setScalar(k);
      g.rotation.y = this.time * 1.5 + i;
    }
  }

  render(renderer: THREE.WebGLRenderer, env: THREE.Texture | null) {
    this.scene.environment = env;
    this.scene.environmentIntensity = SHOP_ENV_INTENSITY;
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

  // ---------- decor (6.4) ----------

  /** Built decor models by `hall:slot:variant` (built once, shown when placed or previewed). */
  private decorModels = new Map<string, THREE.Object3D>();
  /** What each slot shows now (`hall:slot` → key in decorModels). */
  private decorShown = new Map<string, string>();

  private decorModel(hall: HallId, slot: number, variant: string): THREE.Object3D {
    const key = `${hall}:${slot}:${variant}`;
    let m = this.decorModels.get(key);
    if (!m) {
      m = buildDecor(HALL_DECOR[slot], variant);
      const [x, y, z, ry] = DECOR_PLACE[hall][slot];
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.halls.get(hall)!.add(m);
      this.decorModels.set(key, m);
    }
    return m;
  }

  /** Shows the placed decor; `preview` replaces one slot's variant (the «Украсить» mode tries it on). */
  setDecor(placed: Readonly<Record<string, string>>, preview: { hall: HallId; slot: number; variant: string } | null = null) {
    for (const h of HALLS) {
      for (let slot = 0; slot < DECOR_SLOTS; slot++) {
        const sk = decorSlotKey(h.id, slot);
        const variant = preview && preview.hall === h.id && preview.slot === slot ? preview.variant : (placed[sk] ?? null);
        const want = variant ? `${h.id}:${slot}:${variant}` : '';
        const was = this.decorShown.get(sk) ?? '';
        if (want === was) continue;
        if (was) this.decorModels.get(was)!.visible = false;
        if (variant) this.decorModel(h.id, slot, variant).visible = true;
        this.decorShown.set(sk, want);
      }
    }
  }

  /** Screen points of the current hall's decor slots (the «Украсить» markers). */
  decorAnchors(out: ShopAnchor[] = []): ShopAnchor[] {
    const hallId = HALLS[this.hall].id;
    const hx = this.halls.get(hallId)!.position.x;
    for (let slot = 0; slot < DECOR_SLOTS; slot++) {
      const [x, y, z] = DECOR_PLACE[hallId][slot];
      decorMarker(slot, x, tmpV).add(tmpV2.set(x + hx, y, z)).project(this.camera);
      const a = out[slot] ?? (out[slot] = { id: '', x: 0, y: 0 });
      a.id = String(slot);
      a.x = ((tmpV.x + 1) / 2) * this.width;
      a.y = ((1 - tmpV.y) / 2) * this.height;
    }
    out.length = DECOR_SLOTS;
    return out;
  }

  /** Decor models shown in the current hall (for e2e). */
  get decorVisible(): number {
    const hallId = HALLS[this.hall].id;
    let n = 0;
    for (const [sk, key] of this.decorShown) if (key && sk.startsWith(`${hallId}:`)) n++;
    return n;
  }

  /** A sprite of a decor variant (the «Украсить» tiles), as a data URL. */
  decorPicture(renderer: THREE.WebGLRenderer, env: THREE.Texture | null, slot: number, variant: string, size = 128): string {
    return decorShot(renderer, env, HALL_DECOR[slot], variant, size);
  }

  // ---------- showcases (6.2) ----------

  private sprites: (THREE.Sprite | null)[] = [];
  private spriteTex = new Map<string, THREE.Texture>();
  private texLoader = new THREE.TextureLoader();

  /** Where a showcase place is, in its piece's coordinates: four spots on the counter, three inside each showcase. */
  private static spot(place: number): { id: string; x: number; y: number; z: number; size: number } {
    const info = displayPlaceInfo(place);
    if (info.counter) return { id: 'counter', x: -0.72 + info.slot * 0.48, y: 0.99, z: 0.06, size: 0.36 };
    return { id: info.caseId, x: -0.26 + info.slot * 0.26, y: 0.53, z: 0, size: 0.3 };
  }

  /** Items on the showcases as sprites of their album pictures (no picture yet — the place stays empty). */
  setDisplay(display: readonly (DisplayItem | null)[], thumb: (itemId: string) => string | null) {
    for (let p = 0; p < DISPLAY_PLACES_MAX; p++) {
      const d = display[p] ?? null;
      const url = d ? thumb(d.itemId) : null;
      let sp = this.sprites[p] ?? null;
      if (!url) {
        if (sp) sp.visible = false;
        continue;
      }
      let tex = this.spriteTex.get(url);
      if (!tex) {
        tex = this.texLoader.load(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.spriteTex.set(url, tex);
      }
      if (!sp) {
        const at = ShopScene.spot(p);
        sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
        sp.scale.setScalar(at.size);
        sp.position.set(at.x, at.y + at.size / 2, at.z);
        sp.renderOrder = 2;
        this.pieces.get(at.id)!.group.add(sp);
        this.sprites[p] = sp;
      }
      (sp.material as THREE.SpriteMaterial).map = tex;
      sp.visible = true;
    }
  }

  /** Items on showcases (sprites shown), for e2e. */
  get displayed(): number {
    return this.sprites.filter((x) => x?.visible).length;
  }

  /** A picture of one piece at a tier (the furniture window: before → after), as a data URL. */
  picture(renderer: THREE.WebGLRenderer, env: THREE.Texture | null, id: string, tier: number, size = 160): string {
    const b = new Builder();
    BUILD[id](b);
    applyTier(b.g, tier);
    const extra: THREE.Object3D[] = [];
    if (tier === 0) extra.push(cobweb(new THREE.Box3().setFromObject(b.g)));
    const url = studioShot(renderer, env, b.g, size, extra);
    for (const o of [b.g, ...extra])
      o.traverse((x) => {
        const m = x as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) (m.material as THREE.Material).dispose();
      });
    return url;
  }
}

/** A decor variant's picture: the drawer's tile, the weekly set's reward (7.2). Needs no shop scene. */
export function decorShot(renderer: THREE.WebGLRenderer, env: THREE.Texture | null, kind: DecorKind, variant: string, size = 128): string {
  const g = buildDecor(kind, variant, true);
  // rugs lie flat: tilt them towards the camera so the pattern shows
  if (kind === 'rug') g.rotation.x = 0.9;
  const url = studioShot(renderer, env, g, size);
  disposeDecor(g);
  return url;
}

/**
 * A sprite of an object in the design scene's studio light (docs/design/lavka-scene.js `shotObject`): 3/4 from
 * above, transparent background; PNG data URL. Disposes nothing (the object may share a model template).
 */
export function studioShot(renderer: THREE.WebGLRenderer, env: THREE.Texture | null, obj: THREE.Object3D, size = 160, extra: THREE.Object3D[] = []): string {
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.32; // the studio environment is brighter than the old room one: sprites keep their look
  const parent = obj.parent;
  scene.add(obj, ...extra);
  const box = new THREE.Box3().setFromObject(obj);
  const key = new THREE.DirectionalLight(0xffe2b8, 2.4);
  key.position.set(-1.5, 3, 2.5);
  const rim = new THREE.DirectionalLight(0x9ff5d4, 1.2);
  rim.position.set(2, 1.5, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xcff5e6, 0x0b2a20, 0.6));
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
  const d = r / Math.sin((15 * Math.PI) / 180);
  cam.position.set(c.x + d * 0.35, c.y + d * 0.35, c.z + d * 0.87);
  cam.near = d / 50;
  cam.far = d * 4;
  cam.updateProjectionMatrix();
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
  scene.remove(obj, ...extra);
  if (parent) parent.add(obj);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
