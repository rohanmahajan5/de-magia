import * as Tone from 'tone';
import type { Engine } from './engine';

type Disposable = { dispose(): unknown };

/** Tone.js experiments: spells built from oscillators/noise only, and two generative music beds. */
export class Synths {
  private out: Tone.Gain;
  private verb: Tone.Reverb;
  private musicOut: Tone.Gain;
  private musicVerb: Tone.Reverb;
  private music: Disposable[] = [];
  private musicTimer: number | null = null;
  playing: string | null = null;

  constructor(private engine: Engine) {
    Tone.setContext(engine.ctx);
    this.out = new Tone.Gain(0.8);
    this.out.connect(engine.buses.sfx);
    this.verb = new Tone.Reverb({ decay: 3.5, wet: 1 });
    const verbGain = new Tone.Gain(0.35);
    this.verb.chain(verbGain, this.out);
    this.musicOut = new Tone.Gain(0.7);
    this.musicOut.connect(engine.buses.music);
    this.musicVerb = new Tone.Reverb({ decay: 6, wet: 0.45 });
    this.musicVerb.connect(this.musicOut);
  }

  private later(seconds: number, nodes: Disposable[]): void {
    window.setTimeout(() => nodes.forEach((n) => n.dispose()), seconds * 1000);
  }

  /** Filtered noise with a gain envelope and a filter sweep. */
  private noise(
    type: 'white' | 'pink' | 'brown',
    filter: BiquadFilterType,
    f0: number,
    f1: number,
    t0: number,
    dur: number,
    peak: number,
    q = 1,
    wet = false,
  ): Disposable[] {
    const n = new Tone.Noise(type);
    const f = new Tone.Filter({ type: filter, frequency: f0, Q: q });
    const g = new Tone.Gain(0);
    n.chain(f, g, this.out);
    if (wet) g.connect(this.verb);
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.start(t0).stop(t0 + dur + 0.05);
    return [n, f, g];
  }

  private bells(): Tone.PolySynth<Tone.FMSynth> {
    const s = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3.01,
      modulationIndex: 12,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.6 },
      modulationEnvelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.3 },
      volume: -14,
    });
    s.connect(this.out);
    s.connect(this.verb);
    return s;
  }

  play(name: string): number {
    const t = Tone.now() + 0.02;
    switch (name) {
      case 'glintstone': {
        const b = this.bells();
        ['F#5', 'A5', 'C#6', 'F#6', 'A6'].forEach((n, i) => b.triggerAttackRelease(n, 0.3, t + i * 0.045, 0.6));
        const travel = this.noise('pink', 'bandpass', 900, 4200, t + 0.2, 0.4, 0.5, 3);
        ['C#7', 'F#7', 'A7', 'E7'].forEach((n, i) => b.triggerAttackRelease(n, 0.5, t + 0.62 + i * 0.012, 0.9));
        const shard = this.noise('white', 'highpass', 5000, 9000, t + 0.62, 0.22, 0.35, 1, true);
        this.later(3.5, [b, ...travel, ...shard]);
        return 0.62;
      }
      case 'lightning': {
        const crack = this.noise('white', 'bandpass', 7000, 250, t, 0.28, 1, 0.8, true);
        const nodes: Disposable[] = [...crack];
        for (let i = 0; i < 6; i++) nodes.push(...this.noise('white', 'highpass', 2500, 6000, t + 0.05 + Math.random() * 0.45, 0.03 + Math.random() * 0.04, 0.5));
        nodes.push(...this.noise('brown', 'lowpass', 160, 60, t + 0.05, 1.6, 0.9, 1, true));
        const buzz = new Tone.FMSynth({ harmonicity: 0.5, modulationIndex: 40, oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.05 }, volume: -16 });
        buzz.connect(this.out);
        buzz.triggerAttackRelease(58, 0.18, t);
        this.later(2.5, [...nodes, buzz]);
        return 0;
      }
      case 'anemo': {
        const n = new Tone.Noise('pink');
        const f = new Tone.Filter({ type: 'bandpass', frequency: 400, Q: 2.5 });
        const g = new Tone.Gain(0);
        n.chain(f, g, this.out);
        g.connect(this.verb);
        f.frequency.setValueAtTime(400, t);
        f.frequency.exponentialRampToValueAtTime(2600, t + 0.5);
        f.frequency.exponentialRampToValueAtTime(700, t + 1.3);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.7, t + 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
        n.start(t).stop(t + 1.5);
        const flute = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.12, decay: 0.2, sustain: 0.6, release: 0.6 }, volume: -15 });
        const vib = new Tone.Vibrato(6, 0.15);
        flute.chain(vib, this.out);
        vib.connect(this.verb);
        flute.triggerAttack('E5', t + 0.1);
        flute.frequency.exponentialRampToValueAtTime(Tone.Frequency('A5').toFrequency(), t + 0.55);
        flute.frequency.exponentialRampToValueAtTime(Tone.Frequency('B5').toFrequency(), t + 0.9);
        flute.triggerRelease(t + 0.95);
        this.later(3, [n, f, g, flute, vib]);
        return 0.3;
      }
      case 'hydro': {
        const s = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.005, decay: 0.07, sustain: 0, release: 0.02 }, volume: -8 });
        s.connect(this.out);
        s.connect(this.verb);
        for (let i = 0; i < 9; i++) {
          const f0 = 350 + Math.random() * 500 + i * 40;
          const ti = t + i * 0.055 + Math.random() * 0.02;
          s.triggerAttackRelease(f0, 0.07, ti);
          s.frequency.setValueAtTime(f0, ti);
          s.frequency.exponentialRampToValueAtTime(f0 * 2.2, ti + 0.06);
        }
        const splash = this.noise('white', 'lowpass', 3500, 500, t + 0.5, 0.5, 0.35, 1, true);
        this.later(2.5, [s, ...splash]);
        return 0.5;
      }
      case 'geo': {
        const m = new Tone.MembraneSynth({ pitchDecay: 0.08, octaves: 5, envelope: { attack: 0.001, decay: 0.7, sustain: 0, release: 0.4 }, volume: -4 });
        m.connect(this.out);
        m.triggerAttackRelease('C1', 0.6, t + 0.15);
        const rise = this.noise('brown', 'lowpass', 90, 420, t, 0.2, 0.7);
        const rumble = this.noise('brown', 'lowpass', 400, 70, t + 0.15, 1.1, 1, 1, true);
        const grit = this.noise('white', 'bandpass', 1800, 600, t + 0.15, 0.35, 0.3, 0.7);
        this.later(2.5, [m, ...rise, ...rumble, ...grit]);
        return 0.15;
      }
      case 'sefirot': {
        const p = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fatsawtooth', count: 3, spread: 24 }, envelope: { attack: 0.5, decay: 0.3, sustain: 0.7, release: 1.6 }, volume: -22 });
        const lp = new Tone.Filter({ type: 'lowpass', frequency: 600, Q: 0.7 });
        const ch = new Tone.Chorus(3, 2.5, 0.6).start();
        p.chain(lp, ch, this.out);
        ch.connect(this.verb);
        lp.frequency.setValueAtTime(600, t);
        lp.frequency.exponentialRampToValueAtTime(7000, t + 0.7);
        p.triggerAttackRelease(['D3', 'A3', 'D4', 'F#4', 'A4', 'E5'], 1.3, t);
        const b = this.bells();
        ['A6', 'D7', 'F#7', 'A7'].forEach((n, i) => b.triggerAttackRelease(n, 0.6, t + 0.65 + i * 0.07, 0.5));
        this.later(5, [p, lp, ch, b]);
        return 0.65;
      }
      case 'mantra': {
        const saw = new Tone.Oscillator(65.4, 'sawtooth');
        const f1 = new Tone.Filter({ type: 'bandpass', frequency: 800, Q: 6 });
        const f2 = new Tone.Filter({ type: 'bandpass', frequency: 1200, Q: 8 });
        const g = new Tone.Gain(0);
        saw.connect(f1);
        saw.connect(f2);
        f1.connect(g);
        f2.connect(g);
        g.connect(this.out);
        g.connect(this.verb);
        // a → u → m
        f1.frequency.setValueAtTime(800, t);
        f1.frequency.linearRampToValueAtTime(350, t + 1.6);
        f1.frequency.linearRampToValueAtTime(250, t + 3);
        f2.frequency.setValueAtTime(1200, t);
        f2.frequency.linearRampToValueAtTime(800, t + 1.6);
        f2.frequency.linearRampToValueAtTime(500, t + 3);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(1.4, t + 0.5);
        g.gain.linearRampToValueAtTime(0.9, t + 3);
        g.gain.linearRampToValueAtTime(0, t + 4.2);
        saw.start(t).stop(t + 4.3);
        const drone = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.8, decay: 0.2, sustain: 0.8, release: 1.5 }, volume: -20 });
        drone.connect(this.out);
        drone.connect(this.verb);
        drone.triggerAttackRelease(['C2', 'G2', 'C3'], 3.2, t);
        this.later(6.5, [saw, f1, f2, g, drone]);
        return 0.5;
      }
      case 'qi': {
        const nodes: Disposable[] = [];
        ['D4', 'E4', 'G4', 'A4', 'D5'].forEach((n, i) => {
          const pl = new Tone.PluckSynth({ attackNoise: 1.2, dampening: 5200, resonance: 0.96, volume: -4 });
          pl.connect(this.out);
          pl.connect(this.verb);
          pl.triggerAttack(n, t + i * 0.04);
          nodes.push(pl);
        });
        nodes.push(...this.noise('white', 'highpass', 900, 7000, t + 0.24, 0.2, 0.6, 1, true));
        this.later(4, nodes);
        return 0.24;
      }
      default:
        return 0;
    }
  }

  stopMusic(): void {
    if (this.musicTimer !== null) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    Tone.getTransport().stop();
    Tone.getTransport().cancel();
    const old = this.music;
    this.music = [];
    this.playing = null;
    old.forEach((n) => {
      const s = n as unknown as { releaseAll?: () => void };
      s.releaseAll?.();
    });
    window.setTimeout(() => old.forEach((n) => n.dispose()), 2500);
  }

  startMusic(name: string): void {
    this.stopMusic();
    this.playing = name;
    const tr = Tone.getTransport();
    const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
    if (name === 'penta') {
      tr.bpm.value = 84;
      const harp = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.002, decay: 0.9, sustain: 0, release: 0.9 }, volume: -12 });
      const lead = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.08, decay: 0.2, sustain: 0.7, release: 0.5 }, portamento: 0.04, volume: -13 });
      const vib = new Tone.Vibrato(5.5, 0.12);
      const pad = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fattriangle', count: 3, spread: 18 }, envelope: { attack: 1.5, decay: 0.5, sustain: 0.8, release: 2.5 }, volume: -22 });
      harp.fan(this.musicOut, this.musicVerb);
      lead.chain(vib, this.musicVerb);
      pad.fan(this.musicOut, this.musicVerb);
      const chords = [
        ['D3', 'A3', 'F#4'],
        ['B2', 'F#3', 'D4'],
        ['G2', 'D3', 'B3'],
        ['A2', 'E3', 'C#4'],
      ];
      const arps = [
        ['D4', 'F#4', 'A4', 'B4', 'D5', 'F#5'],
        ['B3', 'D4', 'F#4', 'A4', 'B4', 'D5'],
        ['G3', 'B3', 'D4', 'E4', 'G4', 'B4'],
        ['A3', 'B3', 'E4', 'F#4', 'A4', 'E5'],
      ];
      const scale = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6'];
      let bar = 0;
      let step = 0;
      let leadIdx = 2;
      const barLoop = new Tone.Loop((time) => {
        pad.triggerAttackRelease(chords[bar % 4], '1m', time);
        bar++;
      }, '1m').start(0);
      const arpLoop = new Tone.Loop((time) => {
        const a = arps[(bar + 3) % 4];
        const n = step % 8 < 6 ? a[step % 8 < 4 ? step % 8 : 7 - (step % 8) + 1] : pick(a);
        if (Math.random() < 0.9) harp.triggerAttackRelease(n, '4n', time, 0.5 + Math.random() * 0.4);
        step++;
      }, '8n').start(0);
      const leadLoop = new Tone.Loop((time) => {
        if (bar < 2 || Math.random() < 0.3) return;
        leadIdx = Math.max(0, Math.min(scale.length - 1, leadIdx + pick([-2, -1, -1, 1, 1, 2])));
        lead.triggerAttackRelease(scale[leadIdx], pick(['4n', '2n', '4n.']), time, 0.7);
      }, '2n').start('2m');
      this.music = [harp, lead, vib, pad, barLoop, arpLoop, leadLoop];
      tr.start('+0.05');
    } else {
      const pad = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'fatsawtooth', count: 3, spread: 30 }, envelope: { attack: 3, decay: 1, sustain: 0.8, release: 4 }, volume: -24 });
      const lp = new Tone.Filter({ type: 'lowpass', frequency: 900, Q: 0.5 });
      const vowel = new Tone.Filter({ type: 'peaking', frequency: 700, Q: 2, gain: 8 });
      pad.chain(lp, vowel, this.musicVerb);
      const cel = new Tone.PolySynth(Tone.FMSynth, { harmonicity: 4, modulationIndex: 6, envelope: { attack: 0.001, decay: 1.4, sustain: 0, release: 1.4 }, modulationEnvelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.3 }, volume: -16 });
      cel.fan(this.musicOut, this.musicVerb);
      const chords = [
        ['F#2', 'C#3', 'A3', 'C#4'],
        ['D2', 'A2', 'F#3', 'A3'],
        ['B1', 'F#2', 'D3', 'F#3'],
        ['C#2', 'G#2', 'E3', 'G#3'],
      ];
      const scale = ['F#5', 'G#5', 'A5', 'B5', 'C#6', 'E6', 'F#6', 'A6'];
      let i = 0;
      const padLoop = new Tone.Loop((time) => {
        pad.triggerAttackRelease(chords[i++ % 4], 7, time);
      }, 8).start(0);
      const bell = (): void => {
        if (this.playing !== 'academy') return;
        const n = pick(scale);
        cel.triggerAttackRelease(n, 1, Tone.now(), 0.3 + Math.random() * 0.5);
        if (Math.random() < 0.4) cel.triggerAttackRelease(pick(scale), 1, Tone.now() + 0.18, 0.3);
        this.musicTimer = window.setTimeout(bell, 600 + Math.random() * 1900);
      };
      this.musicTimer = window.setTimeout(bell, 1500);
      this.music = [pad, lp, vowel, cel, padLoop];
      tr.start('+0.05');
    }
  }
}
