// Page script of scripts/sprites.html: window.shot(name, size) renders one sprite of src/game/spriteArt.ts on a
// transparent background, crops it to its pixels and returns a webp data URL.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SKINS } from '../src/core/config';
import { boostModel, chestModel, coinModel, giftModel, gemModel, studioScene, toolModel, type SpriteTool } from '../src/game/spriteArt';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(1);
const pmrem = new THREE.PMREMGenerator(renderer);
const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

function build(name: string): THREE.Object3D {
  if (name === 'coin') return coinModel();
  if (name === 'gem') return gemModel();
  if (name === 'chest') return chestModel();
  if (name === 'gift') return giftModel();
  if (name === 'boost') return boostModel();
  // tool-<tool>-<skin>
  const [, tool, skin] = name.split('-');
  const k = SKINS.find((x) => x.id === skin)!;
  return toolModel(tool as SpriteTool, skin === 'classic' ? null : { color: k.color, accent: k.accent });
}

(window as unknown as { shot: (name: string, size: number) => string }).shot = (name, size) => {
  const s = studioScene(env);
  const o = build(name);
  s.add(o);
  const b = new THREE.Box3().setFromObject(o);
  const c = b.getCenter(new THREE.Vector3());
  const sz = b.getSize(new THREE.Vector3());
  renderer.setSize(size, size, false);
  renderer.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
  const d = (Math.max(sz.x, sz.y, sz.z) / (2 * Math.tan((cam.fov * Math.PI) / 360))) * 1.15 + sz.z / 2;
  cam.position.set(c.x, c.y + d * 0.18, c.z + d);
  cam.lookAt(c);
  renderer.render(s, cam);
  // crop to the drawn pixels (+2 px)
  const src = renderer.domElement;
  const t = document.createElement('canvas');
  t.width = t.height = size;
  const g = t.getContext('2d')!;
  g.drawImage(src, 0, 0);
  const px = g.getImageData(0, 0, size, size).data;
  let x0 = size, y0 = size, x1 = 0, y1 = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (px[(y * size + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(size - 1, x1 + 2); y1 = Math.min(size - 1, y1 + 2);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(t, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/webp', 0.9);
};
(window as unknown as { ready: boolean }).ready = true;
