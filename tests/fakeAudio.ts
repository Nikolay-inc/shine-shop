/** Minimal fake of the Web Audio graph: records AudioContext state and the last gain targets. */
export function fakeContext() {
  const param = () => {
    const p = { value: 0, target: NaN, setTargetAtTime: (v: number) => (p.target = v), setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return p;
  };
  /** Started sources with their end, to play time forward (`finish`). */
  const playing: { end: number; onended: (() => void) | null }[] = [];
  const node = () => ({ connect: (n: unknown) => n, disconnect() {}, start() {}, stop() {} });
  const source = () => {
    const n = {
      ...node(),
      onended: null as (() => void) | null,
      end: Infinity,
      start() {
        ctx.started++;
        playing.push(n);
      },
      stop(at: number) {
        n.end = at;
      },
    };
    return n;
  };
  const gains: ReturnType<typeof param>[] = [];
  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    gains,
    started: 0,
    /** Moves the clock; the sources that ended by then tell so. */
    advance(to: number) {
      ctx.currentTime = to;
      for (const n of playing.filter((x) => x.end <= to)) {
        playing.splice(playing.indexOf(n), 1);
        n.onended?.();
      }
    },
    createGain: () => {
      const g = { ...node(), gain: param() };
      gains.push(g.gain);
      return g;
    },
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => Object.assign(source(), { buffer: null, loop: false }),
    createBiquadFilter: () => ({ ...node(), type: '', Q: param(), frequency: param() }),
    createOscillator: () => Object.assign(source(), { type: '', frequency: param(), detune: param() }),
    createConvolver: () => ({ ...node(), buffer: null }),
    suspend: async () => void (ctx.state = 'suspended'),
    resume: async () => void (ctx.state = 'running'),
    close: async () => void (ctx.state = 'closed'),
  };
  return ctx;
}
