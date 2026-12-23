// Material patch: blends the clean material with the restoration layers using the cleaning masks.
// Mask 0 (canvas): R = dust removed, G = rust removed, B = polished (3.4). Dirt 0 (data): R = dust, G = rust.
// Mask 1 (canvas): R = web removed, G = sticker removed, B = crack removed. Dirt 1 (data): R = web, G = sticker, B = crack.
// Stickers: the paper is drawn from the sticker atlas through each sticker's frame (uStk*), so its text stays sharp;
// the sticker channel of mask 1 below PEELED = paper, from PEELED to 1 = the sticky trace being rubbed off.
import * as THREE from 'three';

export interface DirtUniforms {
  uMask: { value: THREE.Texture | null };
  uDirt: { value: THREE.Texture | null };
  uMask2: { value: THREE.Texture | null };
  uDirt2: { value: THREE.Texture | null };
  uGold: { value: number };
  uShine: { value: number };
  uSeed: { value: number };
  /** Shader dirt noise scale: the item's real radius / 12 cm (itemPrep shaderNoiseScale), 1 by default. */
  uNoise: { value: number };
  /** Sticker atlas (one row per design) and up to 3 stickers: centre, u / hw, v / hh, normal, atlas row. */
  uStkTex: { value: THREE.Texture | null };
  uStkC: { value: THREE.Vector3[] };
  uStkU: { value: THREE.Vector3[] };
  uStkV: { value: THREE.Vector3[] };
  uStkN: { value: THREE.Vector3[] };
  uStkRow: { value: number[] };
  uStkCount: { value: number };
  /** 1 = the clean surface looks dull until polished (items from POLISH_FROM); the polish is mask 0 B. */
  uDull: { value: number };
  /** Soft glow of the mask-1 layers (web, sticker, crack) 0..1 — the new layer pulses at the item start. */
  uPulse2: { value: THREE.Vector3 };
}

export const MAX_STICKERS = 3;
const v3s = () => Array.from({ length: MAX_STICKERS }, () => new THREE.Vector3());

/** Part of the cache key of every item's program. */
export const DIRT_PROGRAM = 'shine-dirt-v6';

export function createDirtUniforms(): DirtUniforms {
  return {
    uMask: { value: null }, uDirt: { value: null }, uMask2: { value: null }, uDirt2: { value: null }, uGold: { value: 0 }, uShine: { value: 0 }, uSeed: { value: 0 }, uNoise: { value: 1 },
    uStkTex: { value: null }, uStkC: { value: v3s() }, uStkU: { value: v3s() }, uStkV: { value: v3s() }, uStkN: { value: v3s() },
    uStkRow: { value: [0, 0, 0] }, uStkCount: { value: 0 }, uPulse2: { value: new THREE.Vector3() }, uDull: { value: 0 },
  };
}

const NOISE = /* glsl */ `
uniform sampler2D uMask;
uniform sampler2D uDirt;
uniform float uNoise;
uniform sampler2D uMask2;
uniform sampler2D uDirt2;
uniform float uGold;
uniform float uShine;
uniform float uDull;
uniform float uSeed;
uniform sampler2D uStkTex;
uniform vec3 uStkC[${MAX_STICKERS}];
uniform vec3 uStkU[${MAX_STICKERS}];
uniform vec3 uStkV[${MAX_STICKERS}];
uniform vec3 uStkN[${MAX_STICKERS}];
uniform float uStkRow[${MAX_STICKERS}];
uniform float uStkCount;
uniform vec3 uPulse2;
varying vec2 vMaskUv;
varying vec3 vItemPos;
float ssH13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float ssNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ssH13(i), ssH13(i + vec3(1,0,0)), f.x), mix(ssH13(i + vec3(0,1,0)), ssH13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(ssH13(i + vec3(0,0,1)), ssH13(i + vec3(1,0,1)), f.x), mix(ssH13(i + vec3(0,1,1)), ssH13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float ssFbm(vec3 p) { return ssNoise(p) * 0.5 + ssNoise(p * 2.03) * 0.3 + ssNoise(p * 4.11) * 0.2; }
`;

const DIRT = /* glsl */ `
vec4 ssDirt = texture2D(uDirt, vMaskUv);
vec4 ssMask = texture2D(uMask, vMaskUv);
float ssA = ssFbm(vItemPos * 6.0 * uNoise + uSeed);
float ssB = ssFbm(vItemPos * 21.0 * uNoise + uSeed * 1.7);
float ssLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.76, 0.28) * (0.55 + ssLum * 0.8), uGold * 0.75);
float ssRust = clamp(ssDirt.g * (1.0 - smoothstep(0.0, 0.8, ssMask.g)) * (0.75 + 0.7 * ssB), 0.0, 1.0);
float ssDust = clamp(ssDirt.r * (1.0 - smoothstep(0.0, 0.8, ssMask.r)) * (0.5 + 0.75 * ssA), 0.0, 1.0);
vec3 ssRustCol = mix(vec3(0.22, 0.09, 0.03), vec3(0.55, 0.26, 0.08), ssB);
vec3 ssDustCol = mix(vec3(0.07, 0.055, 0.04), vec3(0.30, 0.25, 0.19), smoothstep(0.3, 0.85, ssB * 0.5 + ssA * 0.7));
vec4 ssDirt2 = texture2D(uDirt2, vMaskUv);
vec4 ssMask2 = texture2D(uMask2, vMaskUv);
// order from the surface up: crack, rust, sticker (paper, then its sticky trace), dust, cobweb
// crack: a crisp dark line with a ragged edge; filled with putty it takes the base colour
float ssCrack = smoothstep(0.3, 0.62, ssDirt2.b + (ssB - 0.5) * 0.3) * (1.0 - smoothstep(0.0, 0.8, ssMask2.b));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.04, 0.03), ssCrack * 0.92);
diffuseColor.rgb = mix(diffuseColor.rgb, ssRustCol, ssRust);
vec4 ssPaper = vec4(0.0);
if (ssDirt2.g > 0.02) {
  float ssBest = 1e9;
  for (int i = 0; i < ${MAX_STICKERS}; i++) {
    if (float(i) >= uStkCount) break;
    vec3 d = vItemPos - uStkC[i];
    vec2 l = vec2(dot(d, uStkU[i]), dot(d, uStkV[i]));
    float pd = abs(dot(d, uStkN[i]));
    if (max(abs(l.x), abs(l.y)) <= 1.0 && pd < ssBest) {
      ssBest = pd;
      // atlas: one row per design, top row first (the texture is flipped: v = 1 is the top of the canvas)
      ssPaper = texture2D(uStkTex, vec2((l.x + 1.0) * 0.5, 1.0 - (uStkRow[i] + (1.0 - l.y) * 0.5) / 3.0));
    }
  }
}
float ssPeeled = smoothstep(0.4, 0.48, ssMask2.g);
float ssSticker = ssDirt2.g * ssPaper.a * (1.0 - ssPeeled);
float ssTrace = ssDirt2.g * ssPaper.a * ssPeeled * (1.0 - smoothstep(0.5, 0.8, ssMask2.g));
diffuseColor.rgb = mix(diffuseColor.rgb, ssPaper.rgb, ssSticker);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.40, 0.18) * (0.8 + 0.4 * ssA), ssTrace * 0.55);
diffuseColor.rgb = mix(diffuseColor.rgb, ssDustCol, ssDust * 0.96);
diffuseColor.a = mix(diffuseColor.a, 1.0, ssDust * 0.8);
// cobweb: a faint veil with threads running three ways, bent by noise
float ssWebAmt = ssDirt2.r * (1.0 - smoothstep(0.0, 0.8, ssMask2.r));
vec3 ssWp = vItemPos * 9.0 + uSeed;
float ssW1 = abs(fract(dot(ssWp, vec3(0.8, 0.3, 0.5)) + ssA * 1.6) - 0.5);
float ssW2 = abs(fract(dot(ssWp, vec3(-0.45, 0.7, 0.55)) + ssB * 1.4) - 0.5);
float ssW3 = abs(fract(dot(ssWp, vec3(0.2, -0.55, 0.85)) * 1.7 + ssA) - 0.5);
float ssThreads = max(max(1.0 - smoothstep(0.0, 0.05, ssW1), 1.0 - smoothstep(0.0, 0.04, ssW2)), 1.0 - smoothstep(0.0, 0.06, ssW3));
float ssWeb = ssWebAmt * (0.2 + 0.8 * ssThreads);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.89, 0.86), ssWeb * 0.85);
float ssDirty = max(max(ssRust, ssDust), max(ssWeb * 0.6, max(max(ssSticker, ssTrace * 0.5), ssCrack)));
// polishing: a clean but dull surface (a touch darker, no highlights) until the rag brings the shine up
float ssPol = ssMask.b;
float ssDullK = uDull * (1.0 - ssPol) * (1.0 - ssDirty);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(ssLum), 0.25 * ssDullK) * (1.0 - 0.14 * ssDullK);
`;

/** Converts any glTF/three material into a patched MeshStandardMaterial sharing `u`. */
export function patchMaterial(src: THREE.Material, u: DirtUniforms): THREE.MeshStandardMaterial {
  const s = src as THREE.MeshPhysicalMaterial;
  const isGlass = (s.transmission ?? 0) > 0 || (s.transparent && s.opacity < 0.95) || /glass/i.test(src.name);
  const m = new THREE.MeshStandardMaterial({
    name: src.name,
    color: s.color?.clone() ?? new THREE.Color(0xffffff),
    map: s.map ?? null,
    normalMap: s.normalMap ?? null,
    roughness: s.roughness ?? 0.5,
    roughnessMap: s.roughnessMap ?? null,
    metalness: s.metalness ?? 0,
    metalnessMap: s.metalnessMap ?? null,
    aoMap: s.aoMap ?? null,
    emissive: s.emissive?.clone() ?? new THREE.Color(0),
    emissiveMap: s.emissiveMap ?? null,
    side: src.side,
    transparent: isGlass,
    opacity: isGlass ? 0.35 : 1,
    depthWrite: !isGlass,
  });
  if (s.normalScale) m.normalScale.copy(s.normalScale);
  if (isGlass) {
    m.color.set(0xfff4e0);
    m.roughness = 0.05;
    m.metalness = 0;
  }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 maskUv;\nvarying vec2 vMaskUv;\nvarying vec3 vItemPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMaskUv = maskUv;\nvItemPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + DIRT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.93, ssDirty);\nroughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.8), ssDullK);\nroughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.14), ssPol * uDull * (1.0 - ssDirty));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, ssDirty * 0.9);\nmetalnessFactor = mix(metalnessFactor, 1.0, uGold * 0.6);\nmetalnessFactor = min(1.0, metalnessFactor + 0.3 * ssPol * step(0.4, metalnessFactor));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.86, 0.6) * uShine * (1.0 - ssDirty) * 0.5;\ntotalEmissiveRadiance += vec3(1.0, 0.85, 0.55) * (ssWebAmt * uPulse2.x + ssSticker * uPulse2.y + ssCrack * uPulse2.z) * 0.6;\n// polished glint: a crisp highlight from the key light side, moving as the item turns\nfloat ssGl = pow(max(dot(normal, normalize(normalize(vec3(0.3, 0.4, 0.85)) + normalize(vViewPosition))), 0.0), 40.0);\ntotalEmissiveRadiance += vec3(1.0, 0.93, 0.8) * ssGl * ssMask.b * uDull * (1.0 - ssDirty) * 1.6;');
  };
  m.customProgramCacheKey = () => DIRT_PROGRAM;
  return m;
}
