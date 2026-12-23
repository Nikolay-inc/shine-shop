import { describe, expect, it } from 'vitest';
import { CHIME_DUCK, HOLD_DUCK, LofiMusic, MUSIC_GAIN, SCRUB_DUCK } from '../src/audio/music';
import { fakeContext } from './fakeAudio';

function make(volume = 0.5) {
  let x = 7;
  const rand = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const ctx = fakeContext();
  const m = new LofiMusic(rand);
  m.setVolume(volume);
  m.attach(ctx as unknown as AudioContext);
  const play = (seconds: number) => {
    let most = 0;
    for (const end = ctx.currentTime + seconds; ctx.currentTime < end; ) {
      ctx.advance(ctx.currentTime + 0.25);
      m.tick();
      most = Math.max(most, m.liveNodes);
    }
    return most;
  };
  return { m, ctx, play };
}

describe('lo-fi music (8.3)', () => {
  it('plays for an hour without piling up nodes, in both moods', () => {
    const { m, ctx, play } = make();
    const first = play(60);
    expect(ctx.started).toBeGreaterThan(100);
    expect(play(1800)).toBeLessThan(first * 1.6 + 20);
    m.setMood('shop');
    play(1800);
    expect(m.liveNodes).toBeLessThan(first * 1.6 + 20);
    m.setVolume(0); // nothing new is planned, the rest rings out
    play(20);
    expect(m.liveNodes).toBe(0);
  });

  it('silent at 0 %, while the context is suspended nothing is planned, and no burst after it', () => {
    const { m, ctx, play } = make(0);
    const base = ctx.started; // the vinyl
    play(30);
    expect(ctx.started).toBe(base);
    m.setVolume(0.5);
    ctx.state = 'suspended';
    play(30);
    expect(ctx.started).toBe(base);
    ctx.state = 'running';
    m.tick();
    expect(ctx.started - base).toBeLessThan(40); // about a second of notes, not half a minute
  });

  it('steps back for the cleaning, the chime and the offline window, and returns after them', () => {
    const { m, play } = make(1);
    expect(m.level).toBe(1);
    m.scrub();
    expect(m.level).toBeCloseTo(SCRUB_DUCK);
    play(0.5);
    expect(m.level).toBeCloseTo(SCRUB_DUCK); // between two strokes it does not pump
    play(0.75);
    expect(m.level).toBe(1);
    m.hold(true);
    m.chime();
    expect(m.level).toBeCloseTo(Math.min(CHIME_DUCK, HOLD_DUCK));
    m.hold(false);
    expect(m.level).toBeCloseTo(CHIME_DUCK);
    play(3);
    expect(m.level).toBe(1);
  });

  it('the slider sets the master, the mood fades the buses', () => {
    const { m, ctx } = make();
    m.setVolume(0.25);
    expect(ctx.gains[0].target).toBeCloseTo(0.25 * MUSIC_GAIN);
    m.setMood('shop');
    expect(ctx.gains.map((g) => g.target).filter((v) => v === 1)).toHaveLength(2); // dry and reverb of the shop
    expect(ctx.gains.map((g) => g.target).filter((v) => v === 0).length).toBeGreaterThanOrEqual(3); // the workshop's and the vinyl
  });
});
