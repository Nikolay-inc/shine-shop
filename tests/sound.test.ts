import { afterEach, describe, expect, it } from 'vitest';
import { Sound } from '../src/audio/sound';

/** Minimal fake of the Web Audio graph: records AudioContext state and the last gain targets. */
function fakeContext() {
  const param = () => {
    const p = { value: 0, target: NaN, setTargetAtTime: (v: number) => (p.target = v), setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return p;
  };
  const node = () => ({ connect: (n: unknown) => n, start() {}, stop() {} });
  const gains: ReturnType<typeof param>[] = [];
  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    gains,
    createGain: () => {
      const g = { ...node(), gain: param() };
      gains.push(g.gain);
      return g;
    },
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => ({ ...node(), buffer: null, loop: false }),
    createBiquadFilter: () => ({ ...node(), type: '', Q: param(), frequency: param() }),
    createOscillator: () => ({ ...node(), type: '', frequency: param() }),
    suspend: async () => void (ctx.state = 'suspended'),
    resume: async () => void (ctx.state = 'running'),
    close: async () => void (ctx.state = 'closed'),
  };
  return ctx;
}

let sound: Sound | null = null;
afterEach(() => sound?.dispose());

function make() {
  const ctx = fakeContext();
  sound = new Sound(() => ctx as unknown as AudioContext);
  sound.unlock();
  return { s: sound, ctx };
}

describe('Sound: hidden tab and interrupted gestures (Б7)', () => {
  it('suspends the AudioContext when hidden and resumes when visible', () => {
    const { s, ctx } = make();
    expect(ctx.state).toBe('running');
    s.hide();
    expect(ctx.state).toBe('suspended');
    s.show();
    expect(ctx.state).toBe('running');
  });

  it('stays suspended on return when sound is off; unmuting resumes', () => {
    const { s, ctx } = make();
    s.setMuted(true);
    expect(ctx.state).toBe('suspended');
    s.hide();
    s.show();
    expect(ctx.state).toBe('suspended');
    s.setMuted(false);
    expect(ctx.state).toBe('running');
  });

  it('a touch while hidden does not resume the context', () => {
    const { s, ctx } = make();
    s.hide();
    s.unlock();
    expect(ctx.state).toBe('suspended');
  });

  it('hide and stopScrub fade the scrub noise and the laser hum to zero', () => {
    const { s, ctx } = make();
    s.setTool('laser');
    s.scrub(1);
    // gains: [master, scrub, hum, ambience]
    const [, scrub, hum] = ctx.gains;
    expect(scrub.target).toBeGreaterThan(0);
    expect(hum.target).toBeGreaterThan(0);
    s.stopScrub();
    expect(scrub.target).toBe(0);
    expect(hum.target).toBe(0);
    s.scrub(1);
    s.hide();
    expect(scrub.target).toBe(0);
    expect(hum.target).toBe(0);
  });

  it('the «Звук» slider sets the effects volume; mute wins over it (8.1)', () => {
    const { s, ctx } = make();
    s.setVolume(0.5);
    expect(ctx.gains[0].target).toBeCloseTo(0.45);
    s.setMuted(true);
    s.setVolume(1);
    expect(ctx.gains[0].target).toBe(0);
    s.setMuted(false);
    expect(ctx.gains[0].target).toBeCloseTo(0.9);
  });
});
