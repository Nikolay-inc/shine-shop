// Bundle weight (4.1), two limits: what the game loads at the start (everything but the models, plus the models of
// the first PRELOAD_ITEMS items) < 15 MB, and the whole dist < 40 MB. Usage: npx tsx scripts/weight.ts [dist]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { preloadItems } from '../src/core';

const START_LIMIT = 15 * 1024 * 1024;
const TOTAL_LIMIT = 40 * 1024 * 1024;
const dist = path.resolve(process.argv[2] ?? 'dist');

const files: { rel: string; bytes: number }[] = [];
const walk = (dir: string) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push({ rel: path.relative(dist, p).split(path.sep).join('/'), bytes: statSync(p).size });
  }
};
walk(dist);
const manifest = JSON.parse(readFileSync(path.join(dist, 'models', 'manifest.json'), 'utf8')).models as Record<string, { file: string }>;
const startModels = new Set(preloadItems(0).map((i) => `models/${manifest[i.model!].file}`));
const isModel = (rel: string) => rel.startsWith('models/') && rel.endsWith('.glb');
const total = files.reduce((s, f) => s + f.bytes, 0);
const start = files.filter((f) => !isModel(f.rel) || startModels.has(f.rel)).reduce((s, f) => s + f.bytes, 0);
const mb = (b: number) => (b / 1024 / 1024).toFixed(2);
console.log(`start: ${mb(start)} MB (limit ${mb(START_LIMIT)}; ${startModels.size} models: ${[...startModels].map((f) => path.basename(f, '.glb')).join(', ')})`);
console.log(`dist:  ${mb(total)} MB (limit ${mb(TOTAL_LIMIT)}; ${files.filter((f) => isModel(f.rel)).length} models)`);
const bad = [start >= START_LIMIT && 'start load', total >= TOTAL_LIMIT && 'dist'].filter(Boolean);
if (bad.length) {
  console.log(`::error::bundle too heavy: ${bad.join(', ')}`);
  process.exit(1);
}
