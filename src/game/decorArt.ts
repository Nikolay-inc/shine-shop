// Shop decor models (6.4), procedural like the rest of the shop, after docs/design/lavka-scene.js: plants (its
// `plant()` builders: ficus, palm, orchid, lemon tree), framed paintings and signs with canvas pictures, rugs with
// canvas patterns, garlands on a sagging string. Sizes in metres. Origins: plants, signs (on a stand) and rugs — on the
// floor; paintings — the middle of their back, against the wall (front +z); garlands — the middle of the string.
import * as THREE from 'three';
import type { DecorKind } from '../core';

// ---------- shared materials (built once; dispose never: they live as long as the shop) ----------

const brass = new THREE.MeshStandardMaterial({ color: 0xe0ac4a, metalness: 1, roughness: 0.26 });
const brassDark = new THREE.MeshStandardMaterial({ color: 0xb78434, metalness: 1, roughness: 0.4 });
const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x0f3a2c, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
const leafM = new THREE.MeshPhysicalMaterial({ color: 0x2f8a55, roughness: 0.45, sheen: 0.5, sheenColor: 0x9fe0b0, side: THREE.DoubleSide, clearcoat: 0.3 });
const leafM2 = new THREE.MeshPhysicalMaterial({ color: 0x4fae5c, roughness: 0.5, side: THREE.DoubleSide });
const soilM = new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 1 });
const barkM = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.9 });
const stringM = new THREE.MeshStandardMaterial({ color: 0x2a2418, roughness: 0.8 });

function cyl(rt: number, rb: number, h: number, m: THREE.Material): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 16), m);
  c.castShadow = true;
  return c;
}

/** A seeded 0..1 stream (the design scene's `rnd`), so a variant always looks the same. */
function rnd(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// ---------- plants (lavka-scene.js) ----------

function leafGeo(len: number, wid: number, bend: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(wid, len * 0.25, wid * 0.9, len * 0.75, 0, len);
  s.bezierCurveTo(-wid * 0.9, len * 0.75, -wid, len * 0.25, 0, 0);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), x = p.getX(i);
    p.setZ(i, bend * (y / len) ** 2 * len + Math.abs(x) * 0.25);
  }
  g.computeVertexNormals();
  return g;
}

function pot(color: number, metal = false): THREE.Group {
  const pts = [[0, 0], [0.07, 0], [0.075, 0.01], [0.09, 0.11], [0.1, 0.12], [0.1, 0.135], [0.088, 0.135], [0.08, 0.12]].map(([x, y]) => new THREE.Vector2(x, y));
  const m = metal ? brass : new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
  const p = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), m);
  p.castShadow = true;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.085, 24), soilM);
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.125;
  const g = new THREE.Group();
  g.add(p, soil);
  return g;
}

function plant(kind: string): THREE.Group {
  const g = new THREE.Group();
  const R = rnd(kind.length * 977 + 13);
  if (kind === 'ficus') {
    g.add(pot(0, true));
    const stem = cyl(0.008, 0.012, 0.32, barkM);
    stem.position.y = 0.28;
    g.add(stem);
    const geo = leafGeo(0.11, 0.045, 0.3);
    for (let i = 0; i < 26; i++) {
      const l = new THREE.Mesh(geo, leafM);
      const a = R() * Math.PI * 2, y = 0.22 + R() * 0.26;
      l.position.set(Math.cos(a) * 0.02, y, Math.sin(a) * 0.02);
      l.rotation.set(-(0.5 + R() * 0.6), -a + Math.PI / 2, 0, 'YXZ');
      g.add(l);
    }
  } else if (kind === 'palm') {
    g.add(pot(0x2fa07a));
    for (let f = 0; f < 9; f++) {
      const a = (f / 9) * Math.PI * 2 + R();
      const tilt = 0.5 + R() * 0.5;
      const len = 0.3 + R() * 0.12;
      const fr = new THREE.Group();
      fr.position.y = 0.13;
      fr.rotation.y = a;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, len * 0.9, len * 0.3 * tilt), new THREE.Vector3(0, len * 0.6, len * tilt));
      fr.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.003, 5), leafM2));
      for (let i = 2; i < 16; i++) {
        const t = i / 16;
        const p = curve.getPoint(t);
        for (const s of [-1, 1]) {
          const l = new THREE.Mesh(leafGeo(0.075 * (1 - t * 0.5), 0.008, 0.1), leafM2);
          l.position.copy(p);
          l.rotation.set(-0.6, 0, s * (1.1 - t * 0.3));
          fr.add(l);
        }
      }
      g.add(fr);
    }
  } else if (kind === 'orchid') {
    g.add(pot(0xf2efe6));
    const geo = leafGeo(0.14, 0.04, 0.6);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(geo, leafM);
      l.position.y = 0.13;
      l.rotation.set(-1.25, (i * Math.PI) / 2 + 0.4, 0, 'YXZ');
      g.add(l);
    }
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0.01, 0.3, 0), new THREE.Vector3(0.05, 0.42, 0.02), new THREE.Vector3(0.12, 0.45, 0.04)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.003, 6), new THREE.MeshStandardMaterial({ color: 0x3d6b3a })));
    const petal = new THREE.MeshPhysicalMaterial({ color: 0xf6e8ff, roughness: 0.4, sheen: 1, sheenColor: 0xffffff, side: THREE.DoubleSide });
    const lip = new THREE.MeshStandardMaterial({ color: 0xa0408a, roughness: 0.5, side: THREE.DoubleSide });
    const pgeo = leafGeo(0.03, 0.02, 0.05);
    for (let i = 0; i < 5; i++) {
      const p = curve.getPoint(Math.min(0.45 + i * 0.13, 1));
      const fl = new THREE.Group();
      fl.position.copy(p).add(new THREE.Vector3(0, -0.02, 0.025));
      for (let k = 0; k < 5; k++) {
        const pe = new THREE.Mesh(pgeo, petal);
        pe.rotation.z = (k / 5) * Math.PI * 2;
        fl.add(pe);
      }
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), lip);
      c.position.z = 0.004;
      fl.add(c);
      fl.lookAt(fl.position.clone().add(new THREE.Vector3(0.2, 0, 1)));
      g.add(fl);
    }
  } else if (kind === 'sakura') {
    // the weekly reward: a small cherry tree in blossom
    g.add(pot(0x24324f));
    const trunk = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(0.035, 0.22, 0), new THREE.Vector3(-0.015, 0.32, 0.01), new THREE.Vector3(0.02, 0.42, 0)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(trunk, 16, 0.011, 7), barkM));
    const petal = new THREE.MeshPhysicalMaterial({ color: 0xffb7cf, roughness: 0.5, sheen: 1, sheenColor: 0xffffff, side: THREE.DoubleSide });
    const petal2 = new THREE.MeshPhysicalMaterial({ color: 0xffe3ec, roughness: 0.5, side: THREE.DoubleSide });
    const geo = new THREE.IcosahedronGeometry(0.016, 0);
    for (const [cx, cy, cz, r] of [[0.02, 0.46, 0, 0.1], [-0.09, 0.38, 0.02, 0.07], [0.11, 0.37, -0.01, 0.075]]) {
      const branch = new THREE.LineCurve3(new THREE.Vector3(0.005, 0.3, 0), new THREE.Vector3(cx, cy, cz));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(branch, 4, 0.006, 6), barkM));
      for (let i = 0; i < 60; i++) {
        const v = new THREE.Vector3(R() - 0.5, (R() - 0.5) * 0.75, R() - 0.5).normalize().multiplyScalar(r * (0.6 + R() * 0.45));
        const f = new THREE.Mesh(geo, i % 3 ? petal : petal2);
        f.position.set(cx + v.x, cy + v.y * 0.8, cz + v.z);
        f.rotation.set(R() * 3, R() * 3, 0);
        g.add(f);
      }
    }
  } else {
    // lemon tree
    g.add(pot(0x1f6a51));
    const trunk = cyl(0.008, 0.012, 0.25, new THREE.MeshStandardMaterial({ color: 0x6a4a34, roughness: 0.9 }));
    trunk.position.y = 0.25;
    g.add(trunk);
    const geo = leafGeo(0.05, 0.02, 0.2);
    for (let i = 0; i < 70; i++) {
      const l = new THREE.Mesh(geo, leafM);
      const v = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(0.1);
      l.position.set(v.x, 0.43 + v.y, v.z);
      l.lookAt(l.position.clone().add(v));
      l.rotateX(-Math.PI / 2);
      g.add(l);
    }
    const lem = new THREE.MeshPhysicalMaterial({ color: 0xf5cf2e, roughness: 0.35, clearcoat: 0.5 });
    const lgeo = new THREE.SphereGeometry(0.017, 12, 8);
    for (let i = 0; i < 7; i++) {
      const v = new THREE.Vector3(R() - 0.5, R() - 0.3, R() - 0.5).normalize().multiplyScalar(0.105);
      const s = new THREE.Mesh(lgeo, lem);
      s.scale.set(1, 1.25, 1);
      s.position.set(v.x, 0.43 + v.y, v.z);
      g.add(s);
    }
  }
  // the design scene's plants are ~0.5 m; a bit bigger reads better from the shop camera
  g.scale.setScalar(1.5);
  return g;
}

// ---------- canvas pictures ----------

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const PAINT: Record<string, (c: CanvasRenderingContext2D, w: number, h: number) => void> = {
  landscape(c, w, h) {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#f6c46a');
    sky.addColorStop(0.6, '#e98a5a');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffe7a8';
    c.beginPath();
    c.arc(w * 0.68, h * 0.38, h * 0.12, 0, Math.PI * 2);
    c.fill();
    for (const [y, col] of [[0.62, '#2f6a4f'], [0.74, '#1f4d3a'], [0.86, '#143a2c']] as const) {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) c.lineTo(x, h * y + Math.sin(x / (w * 0.13) + y * 9) * h * 0.06);
      c.lineTo(w, h);
      c.fill();
    }
  },
  still(c, w, h) {
    c.fillStyle = '#2a1f1a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#6a3a24';
    c.fillRect(0, h * 0.72, w, h * 0.28);
    c.fillStyle = '#3f6f8f';
    c.beginPath();
    c.ellipse(w * 0.4, h * 0.55, w * 0.12, h * 0.2, 0, 0, Math.PI * 2);
    c.fill();
    c.fillRect(w * 0.36, h * 0.25, w * 0.08, h * 0.16);
    for (const [x, col] of [[0.62, '#e0a030'], [0.72, '#c8402a'], [0.67, '#8fb040']] as const) {
      c.fillStyle = col;
      c.beginPath();
      c.arc(w * x, h * 0.7, h * 0.07, 0, Math.PI * 2);
      c.fill();
    }
  },
  sea(c, w, h) {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.55);
    sky.addColorStop(0, '#9fd0e8');
    sky.addColorStop(1, '#e8f0e0');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2f6f8f';
    c.fillRect(0, h * 0.55, w, h * 0.45);
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      c.beginPath();
      for (let x = 0; x <= w; x += 6) c.lineTo(x, h * (0.63 + k * 0.09) + Math.sin(x / 14 + k) * 3);
      c.stroke();
    }
    c.fillStyle = '#5a3a24';
    c.beginPath();
    c.moveTo(w * 0.3, h * 0.58);
    c.lineTo(w * 0.55, h * 0.58);
    c.lineTo(w * 0.5, h * 0.64);
    c.lineTo(w * 0.34, h * 0.64);
    c.fill();
    c.fillStyle = '#fff8e6';
    c.beginPath();
    c.moveTo(w * 0.43, h * 0.22);
    c.lineTo(w * 0.43, h * 0.56);
    c.lineTo(w * 0.58, h * 0.56);
    c.fill();
  },
  // the weekly sets' rewards (7.2): a tea table by the window, a clock-faced moon over the roofs
  tearoom(c, w, h) {
    c.fillStyle = '#2f6a5a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffe2a0';
    c.fillRect(w * 0.6, h * 0.1, w * 0.3, h * 0.42);
    c.fillStyle = '#2f6a5a';
    c.fillRect(w * 0.74, h * 0.1, w * 0.02, h * 0.42);
    c.fillRect(w * 0.6, h * 0.29, w * 0.3, h * 0.02);
    c.fillStyle = '#f3ead2';
    c.fillRect(0, h * 0.74, w, h * 0.26);
    c.fillStyle = '#c8402a';
    for (let x = 0; x < w; x += w / 8) c.fillRect(x, h * 0.86, w / 16, h * 0.14);
    c.fillStyle = '#3f86b0';
    c.beginPath();
    c.ellipse(w * 0.34, h * 0.58, w * 0.14, h * 0.17, 0, 0, Math.PI * 2);
    c.fill();
    c.fillRect(w * 0.31, h * 0.35, w * 0.06, h * 0.08);
    c.strokeStyle = '#3f86b0';
    c.lineWidth = h * 0.045;
    c.beginPath();
    c.arc(w * 0.19, h * 0.57, h * 0.09, Math.PI * 0.5, Math.PI * 1.5);
    c.moveTo(w * 0.46, h * 0.62);
    c.lineTo(w * 0.55, h * 0.45);
    c.stroke();
    c.fillStyle = '#fff8e6';
    c.beginPath();
    c.arc(w * 0.7, h * 0.66, h * 0.11, 0, Math.PI);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = 3;
    for (const x of [0.67, 0.72]) {
      c.beginPath();
      for (let y = 0; y <= 20; y++) c.lineTo(w * x + Math.sin(y / 3) * 3, h * (0.62 - y * 0.008));
      c.stroke();
    }
  },
  moon(c, w, h) {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#141c46');
    sky.addColorStop(1, '#4a4f9c');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff8e6';
    for (let i = 0; i < 26; i++) c.fillRect((i * 97) % w, (i * 53) % (h * 0.7), 2, 2);
    const x = w * 0.5, y = h * 0.42, r = h * 0.28;
    c.fillStyle = '#ffe7a8';
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#6a4a1a';
    c.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
      c.lineTo(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93);
      c.stroke();
    }
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x, y - r * 0.6);
    c.lineTo(x, y);
    c.lineTo(x + r * 0.4, y + r * 0.2);
    c.stroke();
    c.fillStyle = '#0d1230';
    for (let i = 0; i < 6; i++) {
      const bx = (i * w) / 6, bh = h * (0.14 + ((i * 37) % 11) / 90);
      c.fillRect(bx, h - bh, w / 6, bh);
      c.beginPath();
      c.moveTo(bx - 4, h - bh);
      c.lineTo(bx + w / 12, h - bh - h * 0.09);
      c.lineTo(bx + w / 6 + 4, h - bh);
      c.fill();
    }
  },
  portrait(c, w, h) {
    const bg = c.createRadialGradient(w / 2, h * 0.4, 4, w / 2, h * 0.5, h * 0.7);
    bg.addColorStop(0, '#4a5a3a');
    bg.addColorStop(1, '#141a10');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#20202a';
    c.beginPath();
    c.ellipse(w / 2, h * 1.02, w * 0.36, h * 0.36, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#e8c4a0';
    c.beginPath();
    c.ellipse(w / 2, h * 0.42, w * 0.15, h * 0.19, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#3a2418';
    c.beginPath();
    c.ellipse(w / 2, h * 0.3, w * 0.17, h * 0.11, 0, Math.PI, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f3ead2';
    c.fillRect(w * 0.44, h * 0.64, w * 0.12, h * 0.08);
  },
};

function painting(id: string): THREE.Group {
  const g = new THREE.Group();
  const portrait = id === 'portrait';
  const w = portrait ? 0.4 : 0.56, h = portrait ? 0.52 : 0.42;
  const fr = 0.05;
  const frameM = id === 'still' || id === 'portrait' ? brassDark : brass;
  for (const [bw, bh, x, y] of [[w + fr * 2, fr, 0, h / 2 + fr / 2], [w + fr * 2, fr, 0, -h / 2 - fr / 2], [fr, h, -w / 2 - fr / 2, 0], [fr, h, w / 2 + fr / 2, 0]] as const) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.04), frameM);
    b.position.set(x, y, 0.02);
    b.castShadow = true;
    g.add(b);
  }
  const tex = canvasTex(portrait ? 192 : 256, portrait ? 256 : 192, (c) => PAINT[id](c, c.canvas.width, c.canvas.height));
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  pic.position.z = 0.012;
  g.add(pic);
  return g;
}

/** The sign's text (i18n, set by the game before building: «Антиквариат»). */
let signText = 'Antiques';
export function setSignText(text: string) {
  signText = text;
}

function sign(id: string): THREE.Group {
  const g = new THREE.Group();
  const w = 0.9, h = 0.26;
  const look = {
    board: { bg: '#5a3a24', fg: '#f6d27a', edge: brassDark, font: 'bold italic' },
    brass: { bg: '#d9a441', fg: '#3a2410', edge: brass, font: 'bold' },
    enamel: { bg: '#1f4f86', fg: '#fff8e6', edge: lacquer, font: 'bold' },
    gilded: { bg: '#0f3a2c', fg: '#ffd97a', edge: brass, font: 'bold italic' },
  }[id] ?? { bg: '#5a3a24', fg: '#f6d27a', edge: brassDark, font: 'bold' };
  const tex = canvasTex(512, 148, (c) => {
    c.fillStyle = look.bg;
    c.fillRect(0, 0, 512, 148);
    c.strokeStyle = look.fg;
    c.lineWidth = 6;
    c.strokeRect(12, 12, 488, 124);
    c.fillStyle = look.fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let size = 64;
    c.font = `${look.font} ${size}px Georgia, serif`;
    while (c.measureText(signText).width > 440 && size > 24) c.font = `${look.font} ${(size -= 2)}px Georgia, serif`;
    c.fillText(signText, 256, 78);
  });
  // a shop sign on a stand (the shop's «штендер»): the board on two brass posts, origin on the floor
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), [look.edge, look.edge, look.edge, look.edge, new THREE.MeshStandardMaterial({ map: tex, roughness: id === 'brass' ? 0.3 : 0.55, metalness: id === 'brass' ? 0.7 : 0 }), look.edge]);
  board.position.y = SIGN_Y;
  board.castShadow = true;
  g.add(board);
  if (id === 'gilded') {
    // the weekly reward: a brass sun with a mint gem on top of the board
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), new THREE.MeshPhysicalMaterial({ color: 0x7df0c4, roughness: 0.15, clearcoat: 1, emissive: 0x178a60, emissiveIntensity: 0.5 }));
    gem.position.set(0, SIGN_Y + h / 2 + 0.07, 0.01);
    g.add(gem);
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI;
      const ray = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 8), brass);
      ray.position.set(Math.cos(a) * 0.11, SIGN_Y + h / 2 + 0.02 + Math.sin(a) * 0.12, 0);
      ray.rotation.z = a - Math.PI / 2;
      g.add(ray);
    }
  }
  for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
    const post = cyl(0.012, 0.012, SIGN_Y + h / 2, brass);
    post.position.set(x, (SIGN_Y + h / 2) / 2, -0.025);
    g.add(post);
    const foot = cyl(0.05, 0.06, 0.02, brassDark);
    foot.position.set(x, 0.01, -0.025);
    g.add(foot);
  }
  return g;
}

/** Height of the sign board's middle on its stand. */
export const SIGN_Y = 0.62;

// ---------- rugs ----------

function rugTex(id: string): THREE.CanvasTexture {
  return canvasTex(256, 192, (c) => {
    const W = 256, H = 192;
    const pal = {
      kilim: ['#8a2f28', '#e0ac4a', '#1f4d3a', '#f3ead2'],
      round: ['#2f6a8a', '#f3ead2', '#e0ac4a', '#1a3a5a'],
      persian: ['#7a1f24', '#1f2f5a', '#e0ac4a', '#f3ead2'],
      runner: ['#1f4d3a', '#e0ac4a', '#8a2f28', '#f3ead2'],
      windrose: ['#143a5a', '#e0ac4a', '#e0ac4a', '#f3ead2'],
    }[id] ?? ['#8a2f28', '#e0ac4a', '#1f4d3a', '#f3ead2'];
    c.fillStyle = pal[0];
    c.fillRect(0, 0, W, H);
    c.strokeStyle = pal[2];
    c.lineWidth = 8;
    c.strokeRect(10, 10, W - 20, H - 20);
    c.strokeStyle = pal[3];
    c.lineWidth = 3;
    c.strokeRect(22, 22, W - 44, H - 44);
    c.fillStyle = pal[1];
    if (id === 'windrose') {
      // a compass rose: 8 split rays, long ones to the four winds
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4, len = i % 2 ? 40 : 66;
        for (const s of [-1, 1]) {
          c.fillStyle = s < 0 ? pal[1] : pal[3];
          c.beginPath();
          c.moveTo(W / 2, H / 2);
          c.lineTo(W / 2 + Math.cos(a) * len, H / 2 + Math.sin(a) * len);
          c.lineTo(W / 2 + Math.cos(a + (s * Math.PI) / 8) * 17, H / 2 + Math.sin(a + (s * Math.PI) / 8) * 17);
          c.fill();
        }
      }
    } else if (id === 'kilim' || id === 'runner') {
      for (let x = 40; x < W - 30; x += 36) {
        c.beginPath();
        c.moveTo(x, H / 2 - 30);
        c.lineTo(x + 16, H / 2);
        c.lineTo(x, H / 2 + 30);
        c.lineTo(x - 16, H / 2);
        c.fill();
      }
    } else {
      c.beginPath();
      c.ellipse(W / 2, H / 2, 54, 40, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = pal[0];
      c.beginPath();
      c.ellipse(W / 2, H / 2, 30, 22, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = pal[2];
      for (const [x, y] of [[40, 36], [W - 40, 36], [40, H - 36], [W - 40, H - 36]]) {
        c.beginPath();
        c.arc(x, y, 9, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
}

function rug(id: string): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ map: rugTex(id), roughness: 0.95 });
  const geo = id === 'round' ? new THREE.CircleGeometry(0.5, 40) : new THREE.PlaneGeometry(id === 'runner' ? 1.5 : 1.1, id === 'runner' ? 0.5 : 0.75);
  const r = new THREE.Mesh(geo, m);
  r.rotation.x = -Math.PI / 2;
  r.position.y = 0.006;
  r.receiveShadow = true;
  g.add(r);
  return g;
}

// ---------- garlands ----------

export const GARLAND_SPAN = 1.5;

function garland(id: string, span = GARLAND_SPAN): THREE.Group {
  const g = new THREE.Group();
  const sag = span * 0.11;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-span / 2, 0, 0), new THREE.Vector3(0, -sag * 2, 0.04), new THREE.Vector3(span / 2, 0, 0));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.004, 5), id === 'ivy' ? new THREE.MeshStandardMaterial({ color: 0x3d6b3a }) : stringM));
  const n = Math.round((id === 'ivy' ? 22 : id === 'flags' ? 9 : 12) * (span / GARLAND_SPAN));
  const R = rnd(id.length * 31 + 7);
  const flagCols = [0xc8402a, 0xe0ac4a, 0x2f8a55, 0x2f5f86, 0xf3ead2];
  const bulbGeo = new THREE.SphereGeometry(0.022, 12, 8);
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.018 : 0.04;
    if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.01, bevelEnabled: false });
  const leaf = leafGeo(0.07, 0.03, 0.2);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const p = curve.getPoint(t);
    if (id === 'bulbs') {
      const m = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc860, emissiveIntensity: 1.6, roughness: 0.3 });
      const b = new THREE.Mesh(bulbGeo, m);
      b.position.copy(p).add(new THREE.Vector3(0, -0.03, 0));
      g.add(b);
    } else if (id === 'flags') {
      const s = new THREE.Shape();
      s.moveTo(-0.05, 0);
      s.lineTo(0.05, 0);
      s.lineTo(0, -0.11);
      const f = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ color: flagCols[i % flagCols.length], side: THREE.DoubleSide, roughness: 0.8 }));
      f.position.copy(p);
      f.position.z += 0.005;
      g.add(f);
    } else if (id === 'keys') {
      // the weekly reward: old keys and gears by turns
      const m = i % 2 ? brass : brassDark;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(i % 2 ? 0.024 : 0.03, i % 2 ? 0.006 : 0.009, 8, 24), m);
      ring.position.copy(p).add(new THREE.Vector3(0, -0.035, 0));
      g.add(ring);
      if (i % 2) {
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.075, 0.009), m);
        stem.position.copy(p).add(new THREE.Vector3(0, -0.095, 0));
        g.add(stem);
        for (const [dy, len] of [[-0.125, 0.026], [-0.105, 0.018]]) {
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(len, 0.009, 0.009), m);
          tooth.position.copy(p).add(new THREE.Vector3(len / 2, dy, 0));
          g.add(tooth);
        }
      } else {
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.013, 0.012), m);
          tooth.position.copy(p).add(new THREE.Vector3(Math.cos(a) * 0.042, -0.035 + Math.sin(a) * 0.042, 0));
          tooth.rotation.z = a;
          g.add(tooth);
        }
      }
    } else if (id === 'ivy') {
      const l = new THREE.Mesh(leaf, i % 3 ? leafM : leafM2);
      l.position.copy(p);
      l.rotation.set(0.2, 0, (R() - 0.5) * 2.4 + Math.PI);
      g.add(l);
    } else {
      const m = new THREE.MeshStandardMaterial({ color: 0xffd04a, emissive: 0xffb020, emissiveIntensity: 1.2, metalness: 0.6, roughness: 0.3 });
      const st = new THREE.Mesh(starGeo, m);
      st.position.copy(p).add(new THREE.Vector3(0, -0.05, 0));
      st.rotation.z = R() * 0.6;
      g.add(st);
    }
  }
  return g;
}

/** A decor model of a kind and variant; `icon` — a compact one for the drawer's tiles (a short garland). */
export function buildDecor(kind: DecorKind, variant: string, icon = false): THREE.Group {
  switch (kind) {
    case 'flower':
      return plant(variant);
    case 'painting':
      return painting(variant);
    case 'sign':
      return sign(variant);
    case 'rug':
      return rug(variant);
    case 'garland':
      return garland(variant, icon ? 0.6 : GARLAND_SPAN);
  }
}

/** Frees what a decor model owns (geometries and per-model materials and textures; shared materials stay). */
export function disposeDecor(g: THREE.Object3D) {
  const shared = new Set<THREE.Material>([brass, brassDark, lacquer, leafM, leafM2, soilM, barkM, stringM]);
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (shared.has(mat)) continue;
      (mat as THREE.MeshStandardMaterial).map?.dispose();
      mat.dispose();
    }
  });
}
