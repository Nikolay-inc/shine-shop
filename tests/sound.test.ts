import { afterEach, describe, expect, it } from 'vitest';
import { Sound } from '../src/audio/sound';
import { fakeContext } from './fakeAudio';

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

  it('an ad silences the game: neither a touch nor the return of the tab wakes it before the ad is closed', () => {
    const { s, ctx } = make();
    s.holdForAd(true);
    expect(ctx.state).toBe('suspended');
    s.unlock();
    s.hide();
    s.show();
    expect(ctx.state).toBe('suspended');
    s.holdForAd(false);
    expect(ctx.state).toBe('running');
    s.setMuted(true);
    s.holdForAd(true);
    s.holdForAd(false);
    expect(ctx.state).toBe('suspended');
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

describe('Sound: music under the effects (8.3)', () => {
  it('rubbing lowers the music by 40 %, the finish chime more; its slider does not touch the effects', () => {
    const { s, ctx } = make();
    s.setMusicVolume(1);
    expect(s.music.level).toBe(1);
    s.scrub(0.5);
    expect(s.music.level).toBeCloseTo(0.6);
    s.chime();
    expect(s.music.level).toBeCloseTo(0.35);
    ctx.currentTime = 3;
    s.music.tick();
    expect(s.music.level).toBe(1);
    expect(ctx.gains[0].target).toBeNaN(); // the effects' master was not moved
  });
});
