// How long the parts of the last item preparation took, ms (9.3): the performance overlay and the device benchmark.
export type PrepPart = 'geometry' | 'raster' | 'visibility' | 'tree' | 'dirt' | 'view';
export const prepTimes: Record<PrepPart, number> = { geometry: 0, raster: 0, visibility: 0, tree: 0, dirt: 0, view: 0 };

export function resetPrepTimes() {
  for (const k of Object.keys(prepTimes) as PrepPart[]) prepTimes[k] = 0;
}

export function timed<T>(part: PrepPart, f: () => T): T {
  const t0 = performance.now();
  try {
    return f();
  } finally {
    prepTimes[part] += performance.now() - t0;
  }
}

/** Everything but the download of the model. */
export const prepTotal = () => Object.values(prepTimes).reduce((a, b) => a + b, 0);
