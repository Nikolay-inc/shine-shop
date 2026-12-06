import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { prepareTemplate, UV_OVERLAP_LIMIT } from '../src/game/itemPrep';

/** Two quads far apart that use the same UV square of one texture (like mirrored UV islands). */
function mirrored(): THREE.Object3D {
  const map = new THREE.Texture();
  const mat = new THREE.MeshStandardMaterial({ map });
  const g = new THREE.Group();
  const a = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  a.position.x = -1;
  const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  b.position.x = 1;
  g.add(a, b);
  return g;
}

describe('mask UV overlap (Б17)', () => {
  it('detects texels shared by distant surface points and repacks the islands apart', () => {
    const t = prepareTemplate(mirrored(), true);
    expect(t.uv.before).toBeGreaterThan(0.5);
    expect(t.uv.repacked).toBe(true);
    expect(t.uv.after).toBeLessThanOrEqual(UV_OVERLAP_LIMIT);
    expect(t.raster.overlapCount).toBe(0);
  });

  it('after repacking, a brush on one quad only reaches texels of that quad', () => {
    const t = prepareTemplate(mirrored(), true);
    const r = t.raster;
    // every covered texel stores one surface point; none of the left quad's texels is shared with the right one
    let left = 0, right = 0;
    for (let k = 0; k < r.covered.length; k++) {
      if (!r.covered[k]) continue;
      if (r.pos[k * 3] < 0) left++;
      else right++;
    }
    expect(left).toBeGreaterThan(1000);
    expect(right).toBeGreaterThan(1000);
    expect(Math.abs(left - right) / (left + right)).toBeLessThan(0.1);
  });

  it('leaves a clean layout alone', () => {
    const map = new THREE.Texture();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshStandardMaterial({ map }));
    const t = prepareTemplate(mesh, true);
    expect(t.uv.before).toBeLessThanOrEqual(UV_OVERLAP_LIMIT);
    expect(t.uv.repacked).toBe(false);
  });
});
