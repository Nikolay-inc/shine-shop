// Adaptive pixel ratio. Pure: fed one measurement window (~2 s) at a time.
export const PR_STEP = 0.25;
export const PR_MIN = 1;
/** Lower after this many consecutive slow windows… */
export const LOW_FPS = 50;
export const LOW_WINDOWS = 3;
/** …raise after this many seconds of consistently fast frames. */
export const HIGH_FPS = 57;
export const HIGH_SECONDS = 10;
/** A frame longer than this is a pause (model preparation, tab switch), not a weak device. */
export const LONG_FRAME_MS = 250;

export interface QualityWindow {
  fps: number;
  seconds: number;
  /** The tab was visible for the whole window. */
  visible: boolean;
  /** An item was loading / being prepared during the window. */
  loading: boolean;
  /** Longest frame in the window. */
  maxFrameMs: number;
}

export interface QualityState {
  lowWindows: number;
  highSeconds: number;
}

export const newQualityState = (): QualityState => ({ lowWindows: 0, highSeconds: 0 });

/** Forget the streaks (after an item change or a return to the tab). */
export function resetQuality(st: QualityState) {
  st.lowWindows = 0;
  st.highSeconds = 0;
}

/** Returns the pixel ratio to use after this window (mutates the streak counters). */
export function adaptPixelRatio(st: QualityState, w: QualityWindow, pr: number, maxPr: number): number {
  const valid = w.visible && !w.loading && w.maxFrameMs <= LONG_FRAME_MS;
  if (!valid) {
    resetQuality(st);
    return pr;
  }
  if (w.fps < LOW_FPS) {
    st.highSeconds = 0;
    st.lowWindows++;
    if (st.lowWindows >= LOW_WINDOWS) {
      st.lowWindows = 0;
      return Math.max(PR_MIN, pr - PR_STEP);
    }
    return pr;
  }
  st.lowWindows = 0;
  if (w.fps >= HIGH_FPS) {
    st.highSeconds += w.seconds;
    if (st.highSeconds >= HIGH_SECONDS - 1e-9) {
      st.highSeconds = 0;
      if (pr < maxPr) return Math.min(maxPr, pr + PR_STEP);
    }
  } else st.highSeconds = 0;
  return pr;
}
