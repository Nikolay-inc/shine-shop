// Builds cleanable items: glTF from public/models (if listed in manifest.json) or procedural fallback.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { itemById, type ItemDef } from '../core';
import { buildProcedural } from './procedural';
import { instantiate, prepareTemplate, type ItemTemplate, type PreparedItem } from './itemPrep';
import { isConnectionError, isMemoryError, reportModel } from '../monitoring';

interface Manifest {
  models: Record<string, { file: string; polyhaven?: string; url?: string }>;
}

/**
 * Prepared items kept in memory, the latest used: the one on the pedestal, the next one, the album's window and a few
 * recent ones. All 60 together are 1.3 GB — the phone closes such an app (11.1).
 */
export const KEEP_ITEMS = 6;

export class ItemFactory {
  private manifest: Manifest['models'] = {};
  private cache = new Map<string, Promise<THREE.Object3D | null>>();
  private templates = new Map<string, ItemTemplate>();
  /** Models of the items that come next (`preload`): loaded, not prepared. */
  private wanted = new Set<string>();
  private sizes = new Map<string, { sizeCm: number; radiusCm: number }>();
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private base = import.meta.env.BASE_URL;
  private renderer?: THREE.WebGLRenderer;

  /** The renderer is used once per item type to find which surfaces are visible from outside. */
  setRenderer(r: THREE.WebGLRenderer) {
    this.renderer = r;
  }

  async init(): Promise<void> {
    try {
      const res = await fetch(`${this.base}models/manifest.json`, { cache: 'no-cache' });
      if (res.ok) this.manifest = ((await res.json()) as Manifest).models ?? {};
    } catch {
      this.manifest = {};
    }
  }

  get modelKeys(): string[] {
    return Object.keys(this.manifest);
  }

  hasModel(def: ItemDef): boolean {
    return !!def.model && !!this.manifest[def.model];
  }

  /** Starts loading the models of these items in the background; the models wanted before may go (`trim`). */
  preload(defs: ItemDef[]) {
    this.wanted = new Set(defs.filter((d) => this.hasModel(d)).map((d) => d.model!));
    for (const key of this.wanted) void this.load(key);
  }

  /** What is in memory (e2e). */
  get kept() {
    return { items: this.templates.size, models: this.cache.size };
  }

  /**
   * Lets the oldest prepared items go, and the models nobody needs. If one of them is still on the screen, nothing breaks:
   * three.js uploads its geometry and textures again.
   */
  private trim() {
    for (const [id, t] of this.templates) {
      if (this.templates.size <= KEEP_ITEMS) break;
      this.templates.delete(id);
      for (const { geo, mat } of t.geos) {
        geo.disposeBoundsTree?.();
        geo.dispose();
        disposeMaterial(mat);
      }
    }
    const used = new Set([...this.templates.keys()].map((id) => itemById(id).model));
    for (const [key, loading] of this.cache) {
      if (used.has(key) || this.wanted.has(key)) continue;
      this.cache.delete(key);
      void loading.then((scene) => scene?.traverse((o) => disposeMesh(o as THREE.Mesh)));
    }
  }

  /** The benchmark (9.3): the model is downloaded, but the item is prepared from the beginning. */
  async forget(def: ItemDef) {
    if (this.hasModel(def)) await this.load(def.model!);
    this.templates.delete(def.id);
  }

  private load(key: string): Promise<THREE.Object3D | null> {
    let p = this.cache.get(key);
    if (!p) {
      p = this.loader
        .loadAsync(`${this.base}models/${this.manifest[key].file}`)
        .then((g) => g.scene)
        .catch((e) => {
          console.warn(`model ${key} failed, using procedural for now`, e);
          const memory = isMemoryError(e);
          if (memory || !isConnectionError(e)) reportModel(key, e, memory);
          this.cache.delete(key); // retry next time instead of sticking to the fallback
          return null;
        });
      this.cache.set(key, p);
    }
    return p;
  }

  /**
   * Geometry, mask atlas and surface raster are prepared once per item type and cached.
   * Returns the item plus its real size in cm (from the model, metres → cm; fallback: config).
   */
  async build(def: ItemDef): Promise<{ item: PreparedItem; sizeCm: number; radiusCm: number }> {
    const sizeCm = def.sizeCm;
    const loaded = !this.templates.has(def.id) && this.hasModel(def) ? await this.load(def.model!) : null;
    let t = this.templates.get(def.id); // after the download: it may have been prepared meanwhile (`prepareAhead`)
    if (!t) {
      const src = loaded && def.nodes ? pickNodes(loaded, def.nodes) : loaded;
      t = src ? prepareTemplate(src, true, this.renderer) : prepareTemplate(buildProcedural(def.shape, def.look), false, this.renderer);
      // cache only the intended look: a fallback after a failed download must not stick
      if (src || !this.hasModel(def)) this.templates.set(def.id, t);
      // Poly Haven models are real-world scale (metres); the procedural fallback uses the config size
      const cm = src ? t.sizeUnits * 100 : def.sizeCm;
      this.sizes.set(def.id, { sizeCm: Math.max(1, Math.round(cm)), radiusCm: (cm * t.radiusUnits) / (t.sizeUnits || 1) });
    }
    if (this.templates.delete(def.id)) this.templates.set(def.id, t); // the latest used is the last one
    this.trim();
    const sz = this.sizes.get(def.id) ?? { sizeCm, radiusCm: sizeCm * 0.6 };
    return { item: instantiate(t), ...sz };
  }

  /**
   * The item as it looks restored, without the dirt shader (the album's 3D view, 4.2): the template's own
   * materials, in normalized item space. Shares geometry and materials with the template — do not dispose them.
   */
  async cleanModel(def: ItemDef): Promise<{ group: THREE.Group; box: THREE.Box3 }> {
    await this.build(def);
    const t = this.templates.get(def.id)!;
    const group = new THREE.Group();
    for (const p of t.geos) group.add(new THREE.Mesh(p.geo, p.mat));
    return { group, box: t.box };
  }
}

function disposeMesh(m: THREE.Mesh) {
  if (!m.isMesh) return;
  m.geometry.dispose();
  (Array.isArray(m.material) ? m.material : [m.material]).forEach(disposeMaterial);
}

function disposeMaterial(mat: THREE.Material) {
  for (const v of Object.values(mat)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
  mat.dispose();
}

/** One piece of a set (e.g. the teapot + its lid from the tea set), keeping world transforms. */
function pickNodes(scene: THREE.Object3D, names: string[]): THREE.Object3D | null {
  scene.updateMatrixWorld(true);
  const g = new THREE.Group();
  for (const name of names) {
    const o = scene.getObjectByName(name);
    if (!o) continue;
    const c = o.clone(true);
    c.matrixAutoUpdate = false;
    c.matrix.copy(o.matrixWorld);
    g.add(c);
  }
  return g.children.length ? g : null;
}
