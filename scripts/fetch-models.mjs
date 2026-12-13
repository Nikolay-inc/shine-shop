// Downloads CC0 models from Poly Haven (public API), compresses them
// (meshopt geometry + WebP 1k textures) into public/models/*.glb and writes
// public/models/manifest.json.
//
//   npm run models                          download + compress every model in MODELS (skips existing files)
//   node scripts/fetch-models.mjs --search  find candidates in the Poly Haven API: suitable categories and sizes,
//                                           compress each one into .cache/candidates and check the budgets
//                                           (≤ MAX_POLYS triangles after simplification, ≤ MAX_BYTES compressed)
//   ... --search --only id1,id2             only these Poly Haven ids
//   ... --search --no-measure               metadata only (no downloads)
import { mkdir, writeFile, rm, stat, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, '.cache', 'polyhaven');
const CANDIDATES = path.join(ROOT, '.cache', 'candidates');
const OUT = path.join(ROOT, 'public', 'models');

// key -> Poly Haven asset id (keys are referenced by `model` in src/core/config.ts).
// Sets (tea set, goblets) are one file; config picks a node from it.
// Why each model was chosen, and its collection: docs/models.md.
export const MODELS = {
  watch: 'pocket_watch',
  compass: 'seadogs_compass',
  magnifier: 'magnifying_glass_01',
  elephant: 'carved_wooden_elephant',
  teaset: 'tea_set_01',
  pliers: 'pliers',
  brassvase: 'brass_vase_04',
  hammer: 'cross_pein_hammer',
  goblets: 'brass_goblets',
  jug: 'jug_01',
  oilcan: 'small_oil_can_01',
  wrench: 'adjustable_wrench',
  binocular: 'vintage_binocular',
  metaljug: 'metal_jug',
  kettle: 'brass_pot_02',
  horse: 'horse_statue_01',
  vase: 'antique_ceramic_vase_01',
  lantern: 'Lantern_01',
  camera: 'Camera_01',
  drill: 'vintage_hand_drill',
  microscope: 'vintage_microscope',
  mantelclock: 'mantel_clock_01',
  oillamp: 'vintage_oil_lamp',
  chest: 'treasure_chest',
  // stage 4.1: 34 more (found with --search)
  wallclock: 'wall_clock',
  phoneclock: 'vintage_telephone_wall_clock',
  spectacles: 'round_spectacles',
  multimeter: 'retro_multimeter',
  videocam: 'vintage_video_camera',
  cassette: 'cassette_player',
  instrument: 'vintage_spacecraft_instrument',
  enamelpot: 'pot_enamel_01',
  woodplate: 'carved_wooden_plate',
  woodbowl: 'wooden_bowl_02',
  elkettle: 'vintage_electric_kettle',
  brasspan: 'brass_pan_01',
  handplane: 'hand_plane_no4',
  hacksaw: 'rusted_hacksaw',
  blowtorch: 'brass_blowtorch',
  hatchet: 'hatchet',
  toolbox: 'metal_toolbox',
  tape: 'measuring_tape_01',
  mousetrap: 'mousetrap',
  woodlantern: 'wooden_lantern_01',
  bucket: 'wooden_bucket_01',
  signallamp: 'signal_flashlight',
  searchlight: 'portable_searchlight',
  megaphone: 'Megaphone_01',
  dagger: 'ornate_medieval_dagger',
  fishknife: 'fish_knife',
  hat: 'fishermans_hat',
  candlestick: 'wooden_candlestick',
  frame: 'standing_picture_frame_01',
  ceramicvase: 'ceramic_vase_01',
  sungka: 'sungka_board',
  bust: 'marble_bust_01',
  horsehead: 'horse_head',
  ukulele: 'Ukulele_01',
};
/** Sets whose pieces are picked by node name: keep nodes separate (no join/flatten). */
const KEEP_NODES = new Set(['teaset', 'goblets']);
/** Budgets per model (mobile-friendly): triangles after simplification, compressed file size. */
const MAX_POLYS = 15000;
const MAX_BYTES = 600 * 1024;
/** Aim a little under the triangle budget (simplification lands only roughly on the ratio). */
const SIMPLIFY_MARGIN = 0.96;
/** Allowed simplification error per pass: fine first, looser only when the mesh does not get under the budget. */
const SIMPLIFY_ERROR = [0.001, 0.003, 0.01, 0.02];

/** Search: Poly Haven categories of small old things worth cleaning, and the ones that never fit the stand. */
const SEARCH_CATEGORIES = ['props', 'decorative', 'tools', 'containers', 'lighting', 'dishes', 'vases', 'electronics', 'office', 'instrument', 'appliances', 'wall decoration', 'industrial'];
const SEARCH_SKIP = ['nature', 'plants', 'rocks', 'trees', 'ground cover', 'grass', 'flowers', 'potted plants', 'succulent', 'structures', 'buildings', 'seating', 'bed', 'furniture', 'shelves', 'table', 'rigged', 'food', 'creature', 'ships'];
/** Largest dimension that still sits on the stand, cm; source mesh not heavier than this (simplification degrades). */
const SEARCH_SIZE_CM = [4, 70];
const SEARCH_MAX_SOURCE_POLYS = 60000;

const UA = { 'User-Agent': 'shine-shop-prototype-model-fetcher' };
const bin = path.join(ROOT, 'node_modules', '.bin', 'gltf-transform');
const json = async (url) => (await fetch(url, { headers: UA })).json();

async function download(url, dest) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

/** Downloads the 1k glTF of a Poly Haven asset and compresses it into `out`. */
async function build(id, out, keepNodes = false, info = null) {
  info ??= await json(`https://api.polyhaven.com/info/${id}`);
  const files = await json(`https://api.polyhaven.com/files/${id}`);
  const g = files.gltf['1k'].gltf;
  const dir = path.join(CACHE, id); // each download in its own folder
  await rm(dir, { recursive: true, force: true });
  const main = path.join(dir, path.basename(new URL(g.url).pathname));
  await download(g.url, main);
  for (const [rel, f] of Object.entries(g.include)) await download(f.url, path.join(dir, rel));
  const keep = keepNodes ? ['--join', 'false', '--flatten', 'false'] : [];
  await mkdir(path.dirname(out), { recursive: true });
  // the API polycount is not always the triangle count (quads, or plain wrong): simplify by the real result, with a margin
  let ratio = Math.min(1, (MAX_POLYS * SIMPLIFY_MARGIN) / (info.polycount || MAX_POLYS));
  for (let pass = 0; pass < 4; pass++) {
    execFileSync(bin, ['optimize', main, out, ...keep,
      '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024',
      '--simplify-ratio', ratio.toFixed(4), '--simplify-error', String(SIMPLIFY_ERROR[pass])], { stdio: 'ignore' });
    const tris = await triangles(out);
    if (tris <= MAX_POLYS) break;
    ratio *= (MAX_POLYS * SIMPLIFY_MARGIN) / tris;
  }
  return info;
}

let io = null;
/** Triangles in a compressed .glb (meshopt decoded). */
async function triangles(file) {
  if (!io) {
    await MeshoptDecoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  }
  const doc = await io.read(file);
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const idx = p.getIndices();
    n += (idx ? idx.getCount() : p.getAttribute('POSITION')?.getCount() ?? 0) / 3;
  }
  return Math.round(n);
}

/** Largest real-world dimension in cm (Poly Haven dimensions are millimetres). */
const sizeCm = (info) => Math.round(Math.max(0, ...(info.dimensions ?? [])) / 10);

async function search(argv) {
  const only = argv.includes('--only') ? new Set(argv[argv.indexOf('--only') + 1].split(',')) : null;
  const measure = !argv.includes('--no-measure');
  const used = new Set(Object.values(MODELS));
  const all = await json('https://api.polyhaven.com/assets?t=models');
  const rows = [];
  for (const [id, a] of Object.entries(all)) {
    const cats = a.categories ?? [];
    if (only ? !only.has(id) : used.has(id) || cats.some((c) => SEARCH_SKIP.includes(c)) || !cats.some((c) => SEARCH_CATEGORIES.includes(c))) continue;
    const cm = sizeCm(a);
    if (!only && (cm < SEARCH_SIZE_CM[0] || cm > SEARCH_SIZE_CM[1] || (a.polycount ?? 0) > SEARCH_MAX_SOURCE_POLYS)) continue;
    rows.push({ id, name: a.name, cm, src: a.polycount ?? 0, cats: cats.filter((c) => c !== 'props' && !c.startsWith('collection')).join(',') });
  }
  rows.sort((x, y) => x.src - y.src);
  console.log(`${rows.length} candidates${measure ? ' (compressing each one into .cache/candidates)' : ''}\n`);
  let ok = 0;
  for (const r of rows) {
    let note = '';
    if (measure) {
      const out = path.join(CANDIDATES, `${r.id}.glb`);
      try {
        if (!existsSync(out)) await build(r.id, out, false, all[r.id]);
        r.bytes = (await stat(out)).size;
        r.tris = await triangles(out);
        r.ok = r.tris <= MAX_POLYS && r.bytes <= MAX_BYTES;
        note = `${String(r.tris).padStart(6)} tris ${String(Math.round(r.bytes / 1024)).padStart(5)} KB  ${r.ok ? 'OK' : 'over budget'}`;
        if (r.ok) ok++;
      } catch (e) {
        note = `failed: ${e.message}`;
      }
    }
    console.log(`${r.id.padEnd(34)} ${String(r.cm).padStart(3)} cm ${String(r.src).padStart(7)} src  ${note}  ${r.cats}`);
  }
  if (measure) console.log(`\n${ok} of ${rows.length} fit (≤ ${MAX_POLYS} triangles, ≤ ${MAX_BYTES / 1024} KB)`);
}

async function fetchAll() {
  await mkdir(OUT, { recursive: true });
  const old = existsSync(path.join(OUT, 'manifest.json')) ? JSON.parse(await readFile(path.join(OUT, 'manifest.json'), 'utf8')).models ?? {} : {};
  const manifest = { source: 'https://polyhaven.com (CC0)', models: {} };
  const over = [];
  for (const [key, id] of Object.entries(MODELS)) {
    const out = path.join(OUT, `${key}.glb`);
    let meta = null;
    if (!existsSync(out)) meta = await build(id, out, KEEP_NODES.has(key));
    meta ??= old[key]?.polyhaven === id && old[key].dimsCm ? null : await json(`https://api.polyhaven.com/info/${id}`);
    const bytes = (await stat(out)).size;
    const tris = await triangles(out);
    const dims = meta ? (meta.dimensions ?? []).map((v) => Math.round(v / 10)) : old[key].dimsCm;
    manifest.models[key] = { file: `${key}.glb`, polyhaven: id, url: `https://polyhaven.com/a/${id}`, license: 'CC0', bytes, tris, dimsCm: dims };
    if (tris > MAX_POLYS || bytes > MAX_BYTES) over.push(key);
    console.log(`${key.padEnd(12)} ${id.padEnd(32)} ${String(Math.round(bytes / 1024)).padStart(5)} KB ${String(tris).padStart(6)} tris`);
  }
  await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`manifest written (${Object.keys(manifest.models).length} models)`);
  if (over.length) console.log(`over budget (≤ ${MAX_POLYS} tris, ≤ ${MAX_BYTES / 1024} KB): ${over.join(', ')}`);
}

const argv = process.argv.slice(2);
if (argv.includes('--search')) await search(argv);
else await fetchAll();
