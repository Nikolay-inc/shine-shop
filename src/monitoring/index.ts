// Error reports (9.2): what the game calls. Without a DSN every call does nothing and the SDK is not loaded. The SDK
// comes a moment after the start: until then errors and calls wait here. Setup — docs/ANALYTICS.md.
import type { GameEvent } from '../core';
import { crumbOf, sentryDsn } from './rules';

export { isConnectionError, isMemoryError } from './rules';

type Sdk = typeof import('./sentry');
type Tags = Record<string, string>;

const MAX_WAITING = 60;
let on = false;
let sdk: Sdk | null = null;
let waiting: ((s: Sdk) => void)[] = [];
let tags: () => Tags = () => ({});
/** One report per failure and visit: a broken shader fails for every item. */
const seen = new Set<string>();

function run(f: (s: Sdk) => void) {
  if (sdk) f(sdk);
  else if (on && waiting.length < MAX_WAITING) waiting.push(f);
}

const early = (e: ErrorEvent | PromiseRejectionEvent) => {
  const err: unknown = 'reason' in e ? e.reason : (e.error ?? e.message);
  run((s) => s.error(err));
};
const listen = (add: boolean) => {
  for (const type of ['error', 'unhandledrejection'] as const) (add ? addEventListener : removeEventListener)(type, early as EventListener);
};

/** The first thing the page does: an error of the start itself must be caught too. */
export function startMonitoring(dsn = sentryDsn(), load: () => Promise<Sdk> = () => import('./sentry')): Promise<void> {
  if (on || !dsn) return Promise.resolve();
  on = true;
  listen(true);
  return load()
    .then(async (s) => {
      await s.start(dsn, () => tags());
      sdk = s;
      for (const f of waiting) f(s);
    })
    .catch(() => {
      on = false; // no network: this visit goes without reports
    })
    .finally(() => {
      listen(false);
      waiting = [];
    });
}

/** Who (only the id) and what is going on — read when a report is made. */
export function describePlayer(id: string, now: () => Tags) {
  tags = now;
  run((s) => s.user(id));
}

export const reportCrumb = (e: GameEvent) => run((s) => s.crumb(crumbOf(e)));

/** A caught error that the player still feels. */
export const reportError = (e: unknown, t?: Tags, extra?: Record<string, unknown>) => run((s) => s.error(e, t, extra));

export type GlFailure = 'context_lost' | 'context_not_restored' | 'shader' | 'out_of_memory' | 'no_webgl';
const GL_TEXT: Record<GlFailure, string> = {
  context_lost: 'WebGL: the context is lost',
  context_not_restored: 'WebGL: the context did not come back',
  shader: 'WebGL: a shader did not compile',
  out_of_memory: 'WebGL: out of memory',
  no_webgl: 'WebGL: no context at the start',
};

export function reportGl(kind: GlFailure, extra: Record<string, unknown> = {}, t: Tags = {}) {
  const key = `${kind} ${kind === 'shader' ? String(extra.program ?? '') : ''}`;
  if (seen.has(key)) return;
  seen.add(key);
  run((s) => s.problem('webgl', GL_TEXT[kind], { ...t, gl: kind }, extra));
}

/** A model that did not load: out of memory or a broken file; a lost connection is not a bug. */
export function reportModel(model: string, e: unknown, memory: boolean) {
  if (seen.has(`model ${model}`)) return;
  seen.add(`model ${model}`);
  run((s) => s.error(e, { model, problem: 'model', ...(memory && { memory: 'out' }) }));
}

export interface GraphicsInfo {
  gpu: string;
  vendor: string;
  webgl: string;
  maxTexture: number;
}

/** The GPU's name: from the debug extension, else what the browser tells everyone. */
export function graphicsInfo(gl: WebGLRenderingContext | WebGL2RenderingContext): GraphicsInfo {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const get = (p: number) => String(gl.getParameter(p) ?? '');
  return {
    gpu: get(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    vendor: get(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
    webgl: get(gl.VERSION),
    maxTexture: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0,
  };
}

interface UaData {
  getHighEntropyValues?(hints: string[]): Promise<{ model?: string; platformVersion?: string }>;
}

/** The phone's model where the browser tells it (Chrome on Android); an iPhone never says which one it is. */
export async function deviceModel(): Promise<string> {
  const ua = (navigator as { userAgentData?: UaData }).userAgentData;
  const v = await ua?.getHighEntropyValues?.(['model']).catch(() => null);
  return v?.model || (/\(([^)]*)\)/.exec(navigator.userAgent)?.[1] ?? '');
}

export async function describeDevice(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  if (!on) return;
  const g = graphicsInfo(gl);
  const model = await deviceModel();
  const nav = navigator as { deviceMemory?: number; hardwareConcurrency?: number };
  run((s) => s.device({ ...g, model, memoryGb: nav.deviceMemory ?? null, cores: nav.hardwareConcurrency ?? null, screen: `${screen.width}×${screen.height}@${devicePixelRatio}` }, g.gpu));
}
