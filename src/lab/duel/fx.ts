import * as THREE from 'three';

/** Additive spark burst pool for blade clashes and hits. */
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

/** Ribbon that follows the blade while it is swinging. */
export class BladeTrail {
  readonly mesh: THREE.Mesh;
  private readonly n = 18;
  private pos: Float32Array;
  private col: Float32Array;
  private age: number[] = [];
  private pts: [THREE.Vector3, THREE.Vector3][] = [];
  private color = new THREE.Color();

  constructor(color: THREE.ColorRepresentation) {
    this.color.set(color);
    this.pos = new Float32Array(this.n * 2 * 3);
    this.col = new Float32Array(this.n * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx: number[] = [];
    for (let i = 0; i < this.n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.mesh.frustumCulled = false;
  }

  setColor(c: THREE.ColorRepresentation): void {
    this.color.set(c);
  }

  update(dt: number, base: THREE.Object3D, tip: THREE.Object3D, active: boolean, strength: number): void {
    for (let i = 0; i < this.age.length; i++) this.age[i] += dt;
    if (active) {
      this.pts.unshift([base.getWorldPosition(new THREE.Vector3()), tip.getWorldPosition(new THREE.Vector3())]);
      this.age.unshift(0);
    }
    while (this.pts.length > this.n || (this.age.length && this.age[this.age.length - 1] > 0.22)) {
      this.pts.pop();
      this.age.pop();
    }
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      const live = i < this.pts.length;
      const a = live ? Math.max(0, 1 - this.age[i] / 0.22) * strength : 0;
      if (p) {
        this.pos.set([p[0].x, p[0].y, p[0].z, p[1].x, p[1].y, p[1].z], i * 6);
      }
      this.col.set([this.color.r * a * 0.25, this.color.g * a * 0.25, this.color.b * a * 0.25, this.color.r * a, this.color.g * a, this.color.b * a], i * 6);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

/** Small synthesised combat sounds (no audio assets). */
export class Sfx {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;

  unlock(): void {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, len);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = undefined;
    }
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

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'triangle'): void {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  whoosh(heavy: boolean): void {
    this.burst(heavy ? 500 : 900, 1.2, heavy ? 0.28 : 0.18, heavy ? 0.22 : 0.14, 'bandpass', 2.4);
  }
  clang(heavy: boolean): void {
    for (const f of heavy ? [1480, 2310, 3170] : [2100, 3350, 4420]) this.tone(f * (0.97 + Math.random() * 0.06), heavy ? 0.5 : 0.3, 0.07, 'triangle');
    this.burst(5200, 0.8, 0.07, 0.3, 'highpass');
  }
  parry(): void {
    for (const f of [1760, 2640, 3520, 5280]) this.tone(f, 0.9, 0.08, 'sine');
    this.burst(6500, 0.7, 0.1, 0.35, 'highpass');
  }
  hit(heavy: boolean): void {
    this.burst(heavy ? 160 : 260, 0.9, heavy ? 0.3 : 0.18, heavy ? 0.9 : 0.6, 'lowpass', 0.5);
    this.burst(2400, 1, 0.09, 0.18, 'bandpass', 0.6);
  }
  shove(): void {
    this.burst(220, 0.8, 0.22, 0.6, 'lowpass', 0.6);
  }
  warn(): void {
    this.tone(880, 0.09, 0.03, 'square');
  }
  clash(): void {
    for (const f of [1320, 1980, 2970, 4400]) this.tone(f, 0.55, 0.07, 'triangle');
    this.burst(5800, 0.7, 0.11, 0.35, 'highpass');
  }
  imbue(): void {
    this.tone(520, 0.32, 0.06, 'sine');
    this.tone(780, 0.38, 0.05, 'triangle');
  }
}
