import * as THREE from 'three';
import { Howl, Howler } from 'howler';
import type { Layer } from './catalog';

export type Bus = 'sfx' | 'amb' | 'music';
export type ReverbPreset = 'none' | 'hall' | 'temple' | 'cave';
export type Backend = 'webaudio' | 'howler';

const REVERBS: Record<Exclude<ReverbPreset, 'none'>, { seconds: number; decay: number; wet: number }> = {
  hall: { seconds: 1.6, decay: 2.6, wet: 0.22 },
  temple: { seconds: 3.2, decay: 2.0, wet: 0.35 },
  cave: { seconds: 5.0, decay: 1.5, wet: 0.5 },
};

export interface PlayOpts {
  bus?: Bus;
  gain?: number;
  rate?: number;
  delay?: number;
  loop?: boolean;
  /** route through a THREE.PositionalAudio attached to this object */
  at?: THREE.Object3D;
}

export interface Voice {
  stop(fade?: number): void;
  setGain(g: number, ramp?: number): void;
}

/**
 * One AudioContext shared by three.js (listener + positional audio), raw Web Audio buses and Tone.js.
 * Howler keeps its own context; its master gain is tapped by a second analyser.
 */
export class Engine {
  readonly listener = new THREE.AudioListener();
  readonly ctx: AudioContext = this.listener.context;
  readonly buses: Record<Bus, GainNode>;
  readonly master: GainNode;
  readonly analyser: AnalyserNode;
  readonly reverbSend: GainNode;
  private convolver: ConvolverNode;
  private wet: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private howls = new Map<string, Howl>();
  private rr = new Map<string, number>();
  private howlerAnalyser: AnalyserNode | null = null;

  variation = true;
  backend: Backend = 'webaudio';
  panning: PanningModelType = 'HRTF';
  distanceModel: DistanceModelType = 'inverse';
  refDistance = 2;
  rolloff = 1;
  lastPlayed: { file: string; rate: number; backend: Backend }[] = [];

  constructor() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.master.connect(comp).connect(this.analyser).connect(ctx.destination);

    const mk = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(this.master);
      return g;
    };
    this.buses = { sfx: mk(0.9), amb: mk(0.6), music: mk(0.5) };

    this.reverbSend = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.reverbSend.connect(this.convolver).connect(this.wet).connect(this.master);
    this.buses.sfx.connect(this.reverbSend);

    // three.js positional sounds come out of listener.gain: fold them into the sfx bus.
    this.listener.gain.disconnect();
    this.listener.gain.connect(this.buses.sfx);
  }

  async unlock(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (Howler.ctx && Howler.ctx.state !== 'running') void Howler.ctx.resume();
  }

  setReverb(preset: ReverbPreset): void {
    const now = this.ctx.currentTime;
    if (preset === 'none') {
      this.wet.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const p = REVERBS[preset];
    this.convolver.buffer = this.impulse(p.seconds, p.decay);
    this.wet.gain.setTargetAtTime(p.wet, now, 0.05);
  }

  /** Synthetic impulse response: exponentially decaying stereo noise. */
  private impulse(seconds: number, decay: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  url(file: string): string {
    return `/audio/${file}.ogg`;
  }

  load(file: string): Promise<AudioBuffer> {
    let p = this.buffers.get(file);
    if (!p) {
      p = fetch(this.url(file))
        .then((r) => {
          if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => this.ctx.decodeAudioData(b));
      this.buffers.set(file, p);
    }
    return p;
  }

  /** Round-robin through variants so the same file never plays twice in a row. */
  pick(files: string[]): string {
    if (files.length === 1) return files[0];
    const key = files[0];
    const prev = this.rr.get(key) ?? -1;
    let i = Math.floor(Math.random() * files.length);
    if (i === prev) i = (i + 1) % files.length;
    this.rr.set(key, i);
    return files[i];
  }

  private jitter(rate: number): number {
    return this.variation ? rate * (0.94 + Math.random() * 0.12) : rate;
  }

  async playFiles(files: string[], opts: PlayOpts = {}): Promise<Voice> {
    const file = this.variation ? this.pick(files) : files[0];
    const rate = opts.loop ? (opts.rate ?? 1) : this.jitter(opts.rate ?? 1);
    const gain = (opts.gain ?? 1) * (this.variation ? 0.9 + Math.random() * 0.1 : 1);
    this.lastPlayed.push({ file, rate, backend: opts.at ? 'webaudio' : this.backend });
    if (this.lastPlayed.length > 6) this.lastPlayed.shift();
    if (this.backend === 'howler' && !opts.at && !opts.loop) return this.playHowl(file, rate, gain, opts.delay ?? 0);
    const buffer = await this.load(file);
    return opts.at ? this.playPositional(buffer, opts.at, rate, gain, opts) : this.playBuffer(buffer, rate, gain, opts);
  }

  async playLayers(layers: Layer[], opts: PlayOpts = {}): Promise<void> {
    await Promise.all(layers.flatMap((l) => l.files.map((f) => this.load(f))));
    for (const l of layers) {
      void this.playFiles(l.files, { ...opts, gain: (opts.gain ?? 1) * (l.gain ?? 1), rate: (opts.rate ?? 1) * (l.rate ?? 1), delay: (opts.delay ?? 0) + (l.delay ?? 0) });
    }
  }

  private playBuffer(buffer: AudioBuffer, rate: number, gain: number, opts: PlayOpts): Voice {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.loop = !!opts.loop;
    const g = ctx.createGain();
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    if (opts.loop) {
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 1.2);
    } else g.gain.value = gain;
    src.connect(g).connect(this.buses[opts.bus ?? 'sfx']);
    src.start(t0);
    return {
      stop: (fade = 0.05) => {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(0, t, fade / 3);
        src.stop(t + fade + 0.05);
      },
      setGain: (v, ramp = 0.1) => g.gain.setTargetAtTime(v, ctx.currentTime, ramp / 3),
    };
  }

  private playPositional(buffer: AudioBuffer, at: THREE.Object3D, rate: number, gain: number, opts: PlayOpts): Voice {
    const a = new THREE.PositionalAudio(this.listener);
    a.setBuffer(buffer);
    a.setPlaybackRate(rate);
    a.setLoop(!!opts.loop);
    a.setVolume(gain);
    this.applyPanner(a);
    at.add(a);
    a.play(opts.delay ?? 0);
    const dispose = (): void => {
      if (a.isPlaying) a.stop();
      at.remove(a);
    };
    if (!opts.loop) a.source!.onended = dispose;
    return {
      stop: dispose,
      setGain: (v) => a.setVolume(v),
    };
  }

  applyPanner(a: THREE.PositionalAudio): void {
    a.panner.panningModel = this.panning;
    a.setDistanceModel(this.distanceModel);
    a.setRefDistance(this.refDistance);
    a.setRolloffFactor(this.rolloff);
    a.setMaxDistance(40);
  }

  private playHowl(file: string, rate: number, gain: number, delay: number): Voice {
    let h = this.howls.get(file);
    if (!h) {
      h = new Howl({ src: [this.url(file)], preload: true });
      this.howls.set(file, h);
    }
    const howl = h;
    let id: number | undefined;
    const timer = window.setTimeout(() => {
      id = howl.play();
      howl.rate(rate, id);
      howl.volume(gain * this.buses.sfx.gain.value, id);
    }, delay * 1000);
    return {
      stop: () => {
        clearTimeout(timer);
        if (id !== undefined) howl.stop(id);
      },
      setGain: (v) => {
        if (id !== undefined) howl.volume(v, id);
      },
    };
  }

  /** Analysers to draw: the shared context plus Howler's own context once it exists. */
  analysers(): AnalyserNode[] {
    if (!this.howlerAnalyser && Howler.ctx && Howler.masterGain) {
      this.howlerAnalyser = Howler.ctx.createAnalyser();
      this.howlerAnalyser.fftSize = 2048;
      Howler.masterGain.connect(this.howlerAnalyser);
    }
    return this.howlerAnalyser ? [this.analyser, this.howlerAnalyser] : [this.analyser];
  }
}
