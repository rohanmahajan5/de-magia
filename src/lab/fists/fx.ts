import * as THREE from 'three';

/** Additive spark burst pool for impacts (copied from the duel lab). */
export class Sparks {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private tint: Float32Array;
  private next = 0;
  private readonly n = 600;

  constructor() {
    this.pos = new Float32Array(this.n * 3);
    this.col = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    this.tint = new Float32Array(this.n * 3);
    this.life = new Float32Array(this.n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const tex = sparkTexture();
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 0.13, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.points.frustumCulled = false;
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count: number, speed: number, dir?: THREE.Vector3): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % this.n;
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random());
      this.pos.set([at.x, at.y, at.z], k * 3);
      this.vel.set([r * Math.cos(a) * s + (dir?.x ?? 0) * speed, u * s + 1.2 + (dir?.y ?? 0) * speed, r * Math.sin(a) * s + (dir?.z ?? 0) * speed], k * 3);
      this.tint.set([c.r, c.g, c.b], k * 3);
      this.life[k] = 0.35 + Math.random() * 0.35;
    }
  }

  update(dt: number): void {
    for (let k = 0; k < this.n; k++) {
      if (this.life[k] <= 0) {
        this.col[k * 3] = this.col[k * 3 + 1] = this.col[k * 3 + 2] = 0;
        continue;
      }
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= 9 * dt;
      for (let j = 0; j < 3; j++) {
        this.pos[k * 3 + j] += this.vel[k * 3 + j] * dt;
        this.col[k * 3 + j] = this.tint[k * 3 + j] * Math.min(1, Math.max(0, this.life[k]) * 4);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

function sparkTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}


/** Flat rings that expand and fade where something lands. */
export class Shock {
  readonly group = new THREE.Group();
  private items: { mesh: THREE.Mesh; t: number; dur: number; size: number }[] = [];

  spawn(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.ColorRepresentation, size: number, dur = 0.32): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 40), mat);
    mesh.position.copy(at);
    mesh.lookAt(at.clone().add(facing));
    this.group.add(mesh);
    this.items.push({ mesh, t: 0, dur, size });
  }

  update(dt: number): void {
    for (const it of this.items) {
      it.t += dt;
      const k = Math.min(1, it.t / it.dur);
      it.mesh.scale.setScalar(it.size * (0.25 + 0.75 * (1 - (1 - k) * (1 - k))));
      (it.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }
    for (const it of this.items.filter((i) => i.t >= i.dur)) {
      this.group.remove(it.mesh);
      it.mesh.geometry.dispose();
      (it.mesh.material as THREE.Material).dispose();
    }
    this.items = this.items.filter((i) => i.t < i.dur);
  }
}

const seq = (base: string, n: number) => Array.from({ length: n }, (_, i) => `/audio/fist/${base}_${i + 1}.ogg`);
const BANKS = {
  jab: seq('punch_medium_kenney', 5),
  heavy: seq('punch_heavy_kenney', 5),
  body: seq('body_kenney', 5),
  cloth: seq('cloth_kenney', 4),
  slap: seq('hit_rubberduck', 4),
  slam: seq('slam_rubberduck', 3),
};
type Bank = keyof typeof BANKS;

/** Kenney / rubberduck CC0 samples (already in the repo) layered with a little Web Audio synthesis. */
export class Sfx {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private bufs = new Map<Bank, AudioBuffer[]>();
  private last = new Map<Bank, number>();

  unlock(): void {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, len);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      for (const [bank, files] of Object.entries(BANKS) as [Bank, string[]][]) {
        Promise.all(files.map((f) => fetch(f).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b))))
          .then((list) => this.bufs.set(bank, list))
          .catch(() => {});
      }
    } catch {
      this.ctx = undefined;
    }
  }

  private sample(bank: Bank, gain: number, rate = 1, delay = 0): boolean {
    const c = this.ctx;
    const list = this.bufs.get(bank);
    if (!c || !list?.length) return false;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last.get(bank)) i = (i + 1) % list.length;
    this.last.set(bank, i);
    const src = c.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g).connect(c.destination);
    src.start(c.currentTime + delay);
    return true;
  }

  private burst(freq: number, q: number, dur: number, gain: number, type: BiquadFilterType = 'bandpass', sweep = 1): void {
    const c = this.ctx;
    if (!c || !this.noise) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, c.currentTime);
    f.frequency.exponentialRampToValueAtTime(freq * sweep, c.currentTime + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start();
    src.stop(c.currentTime + dur);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'triangle', glide = 1): void {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(freq * glide, c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  swing(heavy: boolean): void {
    if (!this.sample('cloth', heavy ? 0.8 : 0.55, heavy ? 0.85 : 1.35)) this.burst(heavy ? 500 : 900, 1.2, heavy ? 0.25 : 0.15, 0.14, 'bandpass', 2.2);
  }
  hit(heavy: boolean): void {
    if (!this.sample(heavy ? 'heavy' : 'jab', 1)) this.burst(heavy ? 160 : 260, 0.9, heavy ? 0.3 : 0.18, heavy ? 0.9 : 0.6, 'lowpass', 0.5);
    if (heavy) this.sample('body', 0.6, 0.9, 0.04);
  }
  block(heavy: boolean): void {
    if (!this.sample('body', heavy ? 0.9 : 0.6, heavy ? 0.8 : 1.1)) this.burst(220, 0.8, 0.2, 0.6, 'lowpass', 0.6);
    this.burst(1200, 1.4, 0.06, 0.12, 'bandpass', 0.7);
  }
  parry(): void {
    this.sample('slap', 0.9, 1.1);
    for (const f of [880, 1320, 1760]) this.tone(f, 0.55, 0.06, 'sine');
  }
  clash(): void {
    this.sample('slap', 1, 0.8);
    this.sample('jab', 0.7, 0.8);
    this.burst(3000, 1, 0.08, 0.2, 'bandpass', 0.5);
  }
  grab(): void {
    this.sample('cloth', 0.9, 0.7);
  }
  slam(): void {
    if (!this.sample('slam', 0.9)) this.burst(120, 0.8, 0.4, 0.9, 'lowpass', 0.5);
    this.sample('body', 0.8, 0.8, 0.05);
  }
  art(kind: 'kabbalah' | 'vedic' | 'daoist'): void {
    if (kind === 'kabbalah') for (const f of [660, 990, 1320]) this.tone(f, 0.8, 0.05, 'sine');
    else if (kind === 'vedic') {
      this.burst(400, 0.7, 0.5, 0.5, 'lowpass', 3);
      this.tone(110, 0.6, 0.12, 'sawtooth', 1.5);
    } else {
      this.sample('cloth', 0.8, 1.6);
      this.tone(520, 0.4, 0.05, 'triangle', 1.4);
    }
  }
  tick(): void {
    this.tone(1400, 0.05, 0.03, 'square');
  }
}
