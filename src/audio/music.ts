// Generative lo-fi on WebAudio, no files (8.3, after src/audio/music.ts of Glowtrail). Two moods:
// `workshop` — a slow swung beat: warm electric-piano chords, round bass, a very soft kick and brushes, now and then
// a few notes of melody; `shop` — an evening waltz of an old music box over long chords, no drums.
//
// The permanent nodes (buses, reverb, vinyl crackle) are built once. Notes are voices: made
// for their own length and taken apart when they end, so the graph does not grow (`liveNodes`, test). The scheduler
// lays out whole steps LOOKAHEAD seconds ahead by the context's clock; a suspended context (hidden tab, sound off)
// stops it by itself. Each mood has its own bus: changing the mood fades one out and the other in.
//
// The music never competes with the cleaning: while the finger rubs it goes down by 40 %, under the bells of a
// finished item and under the «welcome back» window — further.

export type Mood = 'workshop' | 'shop';

/** Loudness at 100 % of the slider. */
export const MUSIC_GAIN = 1.5;
export const MOOD_FADE = 2.4;
/** The music's share while the finger cleans (−40 %), under a chime, under the offline window. */
export const SCRUB_DUCK = 0.6;
export const CHIME_DUCK = 0.35;
export const HOLD_DUCK = 0.3;
/** Strokes follow one another: the music comes back only after a pause this long, s. */
const SCRUB_HOLD = 0.6;
const CHIME_TIME = 2.2;
const LOOKAHEAD = 1.2;
export const TICK_MS = 250;

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

interface Chord {
  notes: number[];
  bass: number;
}

interface MoodSpec {
  /** Seconds per eighth note, and steps (eighths) in a bar. */
  step: number;
  bar: number;
  /** Off-beats come this much later (share of a step). */
  swing: number;
  /** Four-bar phrases; the next one is drawn after each. */
  phrases: Chord[][];
  /** Melody notes, from low to high (a pentatonic). */
  scale: number[];
  /** Chance of a melody note on a step while the melody is on. */
  density: number;
}

const c = (bass: number, ...notes: number[]): Chord => ({ bass, notes });

const MOODS: Record<Mood, MoodSpec> = {
  // F / A minor, 70 bpm
  workshop: {
    step: 60 / 70 / 2,
    bar: 8,
    swing: 0.28,
    phrases: [
      [c(41, 57, 60, 64, 67), c(40, 55, 59, 62, 66), c(38, 53, 57, 60, 64), c(36, 55, 59, 62, 64)],
      [c(38, 53, 57, 60, 64), c(43, 53, 57, 59, 64), c(36, 52, 55, 59, 62), c(45, 55, 60, 64, 67)],
      [c(41, 57, 60, 64, 67), c(43, 57, 59, 62, 65), c(45, 55, 60, 64, 67), c(45, 55, 60, 62, 64)],
    ],
    scale: [69, 72, 74, 76, 79, 81],
    density: 0.3,
  },
  // D major, a waltz at 80
  shop: {
    step: 60 / 80 / 2,
    bar: 6,
    swing: 0,
    phrases: [
      [c(38, 54, 57, 61), c(47, 54, 57, 62), c(43, 54, 59, 62), c(45, 52, 57, 59)],
      [c(38, 54, 57, 61), c(42, 52, 57, 61), c(43, 54, 59, 62), c(43, 55, 58, 62)],
      [c(40, 55, 59, 62), c(45, 55, 59, 61), c(38, 54, 57, 61), c(47, 54, 57, 62)],
    ],
    scale: [74, 76, 78, 81, 83, 86, 88],
    density: 0.42,
  },
};

interface Track {
  /** Dry sound and the reverb send; a mood fades out in both. */
  bus: GainNode;
  wet: GainNode;
  /** Time of the next step and its number from the start of the phrase. */
  next: number;
  at: number;
  phrase: Chord[];
  /** Index in the scale; the melody walks from it. */
  note: number;
  /** Bars left of melody (> 0) or of rest (< 0). */
  sing: number;
}

export class LofiMusic {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private duckGain!: GainNode;
  private crackle!: GainNode;
  private noise!: AudioBuffer;
  private tracks!: Record<Mood, Track>;
  private volume = 0.5;
  private scrubAt = -Infinity;
  private chimeUntil = -Infinity;
  private held = false;
  private ducked = 1;
  mood: Mood = 'workshop';
  /** Nodes of the notes that sound or are planned (leak check). */
  liveNodes = 0;

  constructor(private rand: () => number = Math.random) {}

  /** What it plays at now: slider × ducking (e2e, tests). */
  get level(): number {
    return this.volume * this.ducked;
  }

  attach(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const gain = (v: number, to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    this.master = gain(this.volume * MUSIC_GAIN, ctx.destination);
    this.duckGain = gain(1, this.master);
    // everything through one soft low-pass: the "old tape" of lo-fi, and room above it for the scrubbing noise
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 3400;
    tone.Q.value = 0.4;
    tone.connect(this.duckGain);
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(ctx, 1.6);
    conv.connect(gain(0.5, tone));
    // vinyl: rare tiny clicks in a loop, workshop only
    this.noise = this.noiseBuffer(ctx, 1);
    const vinyl = ctx.createBufferSource();
    vinyl.buffer = this.clicks(ctx, 7);
    vinyl.loop = true;
    this.crackle = gain(this.mood === 'workshop' ? 1 : 0, tone);
    vinyl.connect(this.crackle);
    vinyl.start();
    const track = (m: Mood): Track => ({ bus: gain(m === this.mood ? 1 : 0, tone), wet: gain(m === this.mood ? 1 : 0, conv), next: 0, at: 0, phrase: MOODS[m].phrases[0], note: 2, sing: -2 });
    this.tracks = { workshop: track('workshop'), shop: track('shop') };
    this.tracks[this.mood].next = ctx.currentTime + 0.3;
  }

  /** The «Музыка» slider, 0..1; at 0 nothing is played at all. */
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx) this.master.gain.setTargetAtTime(this.volume * MUSIC_GAIN, this.ctx.currentTime, 0.05);
  }

  setMood(m: Mood) {
    if (m === this.mood) return;
    this.mood = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [id, tr] of Object.entries(this.tracks)) for (const g of [tr.bus, tr.wet]) g.gain.setTargetAtTime(id === m ? 1 : 0, t, MOOD_FADE / 3);
    this.crackle.gain.setTargetAtTime(m === 'workshop' ? 1 : 0, t, MOOD_FADE / 3);
    this.tick();
  }

  /** The finger rubs the item right now (called every frame of a stroke). */
  scrub() {
    if (!this.ctx) return;
    this.scrubAt = this.ctx.currentTime;
    this.duck();
  }

  chime() {
    if (!this.ctx) return;
    this.chimeUntil = this.ctx.currentTime + CHIME_TIME;
    this.duck();
  }

  /** The «welcome back» window is open. */
  hold(on: boolean) {
    this.held = on;
    this.duck();
  }

  private duck() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const k = Math.min(1, t - this.scrubAt < SCRUB_HOLD ? SCRUB_DUCK : 1, t < this.chimeUntil ? CHIME_DUCK : 1, this.held ? HOLD_DUCK : 1);
    if (k === this.ducked) return;
    // down quickly, back slowly
    this.duckGain.gain.setTargetAtTime(k, t, k < this.ducked ? 0.12 : 0.7);
    this.ducked = k;
  }

  /** Lays out the steps up to LOOKAHEAD from now; called every TICK_MS. */
  tick(until?: number) {
    const ctx = this.ctx;
    if (!ctx || (until === undefined && ctx.state !== 'running')) return;
    this.duck();
    if (this.volume === 0) return;
    const tr = this.tracks[this.mood], spec = MOODS[this.mood];
    // after silence (slider at 0, the other mood) it goes on from now, not from where it stopped
    if (tr.next < ctx.currentTime) tr.next = ctx.currentTime + 0.1;
    const end = until ?? ctx.currentTime + LOOKAHEAD;
    while (tr.next < end) {
      this.step(tr, spec);
      tr.next += spec.step;
      tr.at++;
      if (tr.at === spec.bar * tr.phrase.length) {
        tr.at = 0;
        tr.phrase = spec.phrases[Math.floor(this.rand() * spec.phrases.length)];
      }
    }
  }

  private step(tr: Track, spec: MoodSpec) {
    const beat = tr.at % spec.bar;
    const chord = tr.phrase[Math.floor(tr.at / spec.bar)];
    const bar = spec.bar * spec.step;
    // people are never exactly on time
    const t = tr.next + (beat % 2 ? spec.swing * spec.step : 0) + this.rand() * 0.012;
    // three bars of melody, two or three of rest
    if (beat === 0) {
      if (tr.sing > 0) tr.sing = tr.sing > 1 ? tr.sing - 1 : this.rand() < 0.5 ? -2 : -3;
      else if (++tr.sing === 0) tr.sing = 3;
    }
    const workshop = this.mood === 'workshop';
    if (workshop) {
      if (beat === 0) this.chord(tr, t, chord.notes, bar * 1.05, 0.05);
      else if (beat === 5 && this.rand() < 0.45) this.chord(tr, t, chord.notes.slice(1), bar * 0.4, 0.028);
      if (beat === 0) this.bass(tr, t, chord.bass, spec.step * 3);
      else if (beat === 5 || (beat === 3 && this.rand() < 0.25)) this.bass(tr, t, chord.bass + (this.rand() < 0.3 ? 12 : 0), spec.step * 1.6);
      if (beat === 0 || beat === 5) this.kick(tr, t, beat ? 0.09 : 0.13);
      if (beat === 2 || beat === 6) this.brush(tr, t, 1900, 0.13, 0.032);
      this.brush(tr, t, 7000, 0.035, beat % 2 ? 0.007 : 0.012);
    } else {
      if (beat === 0) this.chord(tr, t, chord.notes, bar * 1.25, 0.034, 0.3);
      if (beat === 0) this.bass(tr, t, chord.bass, bar * 0.8);
      // the waltz's «two, three»
      if (beat === 2 || beat === 4) this.pluck(tr, t, chord.notes[beat === 2 ? 1 : 2] + 12, 0.014);
    }
    if (tr.sing > 0 && this.rand() < spec.density) {
      // the melody walks by a step or two and turns back at the edges
      tr.note += Math.round((this.rand() - 0.5) * 4);
      tr.note = Math.min(spec.scale.length - 1, Math.max(0, tr.note));
      this.pluck(tr, t, spec.scale[tr.note], workshop ? 0.026 : 0.034);
    }
  }

  /** A voice: sources and the nodes to take apart when the last of them ends. */
  private play(sources: AudioScheduledSourceNode[], nodes: AudioNode[], t: number, end: number) {
    const total = sources.length + nodes.length;
    this.liveNodes += total;
    let left = sources.length;
    for (const s of sources) {
      s.onended = () => {
        if (--left) return;
        for (const n of [...sources, ...nodes]) n.disconnect();
        this.liveNodes -= total;
      };
      s.start(t);
      s.stop(end);
    }
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    // an old tape: every note a few cents off (a fixed detune; an LFO on each oscillator cost more than all the rest)
    o.detune.value = (this.rand() - 0.5) * 14;
    return o;
  }

  /** An envelope: up in `attack`, down to nothing by `end`; `sustain` — the share still sounding at 3/4 of the way. */
  private env(t: number, peak: number, attack: number, end: number, sustain = 0): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    if (sustain) g.gain.exponentialRampToValueAtTime(peak * sustain, t + (end - t) * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    return g;
  }

  /** Electric piano: a sine with a short bright octave, notes strummed a little apart. */
  private chord(tr: Track, t: number, notes: readonly number[], dur: number, vol: number, attack = 0.02) {
    const lp = this.ctx!.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500; // a phone's speaker plays little below 300 Hz
    lp.connect(tr.bus);
    lp.connect(tr.wet);
    notes.forEach((n, i) => {
      const at = t + i * 0.018, end = at + dur;
      const body = this.osc('triangle', midi(n)), bell = this.osc('sine', midi(n) * 2);
      // held through the bar, then let go
      const g = this.env(at, vol, attack, end, 0.4), g2 = this.env(at, vol * 0.45, attack, at + Math.min(dur, 1.1));
      body.connect(g).connect(lp);
      bell.connect(g2).connect(lp);
      // the last note to end takes the shared filter with it
      this.play([body, bell], i === notes.length - 1 ? [g, g2, lp] : [g, g2], at, end + 0.02);
    });
  }

  private bass(tr: Track, t: number, n: number, dur: number) {
    const o = this.osc('sine', midi(n)), up = this.osc('triangle', midi(n) * 2);
    const g = this.env(t, 0.1, 0.03, t + dur), g2 = this.env(t, 0.016, 0.03, t + dur * 0.6); // the octave is what a phone can play
    o.connect(g).connect(tr.bus);
    up.connect(g2).connect(tr.bus);
    this.play([o, up], [g, g2], t, t + dur + 0.02);
  }

  /** Music box / celesta. */
  private pluck(tr: Track, t: number, n: number, vol: number) {
    const a = this.osc('sine', midi(n)), b = this.osc('sine', midi(n) * 3.01);
    const g = this.env(t, vol, 0.006, t + 1.5), g2 = this.env(t, vol * 0.22, 0.004, t + 0.35);
    a.connect(g);
    b.connect(g2);
    for (const x of [g, g2]) {
      x.connect(tr.bus);
      x.connect(tr.wet);
    }
    this.play([a, b], [g, g2], t, t + 1.55);
  }

  private kick(tr: Track, t: number, vol: number) {
    const o = this.ctx!.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(105, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
    const g = this.env(t, vol, 0.006, t + 0.22);
    o.connect(g).connect(tr.bus);
    this.play([o], [g], t, t + 0.24);
  }

  private brush(tr: Track, t: number, freq: number, dur: number, vol: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx!.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = this.env(t, vol, 0.008, t + dur);
    s.connect(f).connect(g).connect(tr.bus);
    this.play([s], [f, g], t, t + dur + 0.02);
  }

  private noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = this.rand() * 2 - 1;
    return b;
  }

  private clicks(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let n = 0; n < seconds * 5; n++) {
      const at = Math.floor(this.rand() * (d.length - 60)), vol = 0.004 + 0.014 * this.rand() ** 3;
      for (let i = 0; i < 50; i++) d[at + i] += vol * (this.rand() * 2 - 1) * (1 - i / 50) ** 2;
    }
    return b;
  }

  private impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (this.rand() * 2 - 1) * (1 - i / len) ** 3;
    }
    return b;
  }
}
