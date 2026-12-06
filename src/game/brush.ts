// Brush constants shared by the game (dabs) and item preparation (UV overlap check).
import { TOOLS } from '../core';

/** How much one brush dab removes with strength 1 on a dust-1 item. */
export const DAB = 0.3;
/** Visual brush radius multiplier over ToolDef.radius (feel; the sim uses the relative radius). */
export const BRUSH_SCALE = 1.4;
/** Smallest brush radius in item units (unit-sphere items): texels shared by points farther apart than this are a UV overlap. */
export const MIN_BRUSH_RADIUS = Math.min(...TOOLS.map((t) => t.radius)) * BRUSH_SCALE;
