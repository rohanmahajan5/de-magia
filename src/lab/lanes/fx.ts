import * as THREE from 'three';
import { LANES, type Lane } from './matrix';

/** Additive spark burst pool for blade clashes, parries, and hits. */
export class Sparks {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private tint: Float32Array;
  private next = 0;
  private readonly n = 720;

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
      new THREE.PointsMaterial({
        size: 0.14,
        map: tex,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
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
      this.vel.set(
        [
          r * Math.cos(a) * s + (dir?.x ?? 0) * speed,
          u * s + 1.2 + (dir?.y ?? 0) * speed,
          r * Math.sin(a) * s + (dir?.z ?? 0) * speed,
        ],
        k * 3,
      );
      this.tint.set([c.r, c.g, c.b], k * 3);
      this.life[k] = 0.35 + Math.random() * 0.38;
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

/** Expanding shockwave ring pool for parries, clashes, and heavy impacts. */
export class ImpactRings {
  readonly group = new THREE.Group();
  private pool: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; maxLife: number; speed: number }[] = [];
  private next = 0;

  constructor(count = 10) {
    const geom = new THREE.RingGeometry(0.18, 0.28, 32);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({ mesh, mat, life: 0, maxLife: 0.35, speed: 3.5 });
    }
  }

  spawn(at: THREE.Vector3, color: THREE.ColorRepresentation, speed = 3.5, lookAt?: THREE.Vector3): void {
    const r = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    r.mesh.position.copy(at);
    r.mesh.scale.setScalar(0.35);
    if (lookAt) r.mesh.lookAt(lookAt);
    r.mat.color.set(color);
    r.mat.opacity = 0.95;
    r.life = 0.34;
    r.maxLife = 0.34;
    r.speed = speed;
    r.mesh.visible = true;
  }

  update(dt: number, cameraPos: THREE.Vector3): void {
    for (const r of this.pool) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const k = 1 - r.life / r.maxLife;
      r.mesh.lookAt(cameraPos);
      r.mesh.scale.setScalar(0.3 + k * r.speed * 0.55);
      r.mat.opacity = (1 - k) * (1 - k) * 0.72;
    }
  }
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
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  setColor(c: THREE.ColorRepresentation): void {
    this.color.set(c);
  }

  clear(): void {
    this.pts.length = 0;
    this.age.length = 0;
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
      this.col.set(
        [this.color.r * a * 0.25, this.color.g * a * 0.25, this.color.b * a * 0.25, this.color.r * a, this.color.g * a, this.color.b * a],
        i * 6,
      );
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

export interface LaneOccupancy {
  kind: 'idle' | 'attack_light' | 'attack_heavy' | 'block_parry' | 'block_active' | 'clash';
  intensity: number; // 0..1
}

/**
 * 3D spatial lane ribbons suspended in the space BETWEEN the two fighters.
 * Nothing glows at rest; each lane lights up only while an action occupies it.
 */
export class SpatialLaneChannels {
  readonly group = new THREE.Group();
  private lanes: Record<Lane, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = {} as Record<
    Lane,
    { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }
  >;

  constructor() {
    for (const lane of LANES) {
      // Curved tube bridging fighter A -> fighter B in each spatial channel
      const pts: THREE.Vector3[] = [];
      const steps = 14;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const z = (u - 0.5) * 1.4;
        const arch = Math.sin(u * Math.PI);
        const x = lane === 'left' ? -0.46 * (0.45 + 0.55 * arch) : lane === 'right' ? 0.46 * (0.45 + 0.55 * arch) : 0;
        const y = lane === 'top' ? 1.56 + 0.36 * arch : 1.18 + 0.08 * arch;
        pts.push(new THREE.Vector3(x, y, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const geom = new THREE.TubeGeometry(curve, 16, 0.026, 8, false);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      this.group.add(mesh);
      this.lanes[lane] = { mesh, mat };
    }
  }

  /** Position the shared 3-lane space midway between player (pA) and foe (pB). */
  update(pA: THREE.Vector3, pB: THREE.Vector3, occ: Record<Lane, LaneOccupancy>): void {
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    const toB = new THREE.Vector3().subVectors(pB, pA).setY(0);
    const dist = Math.max(0.8, toB.length());
    const yaw = Math.atan2(toB.x, toB.z);
    this.group.position.set(mid.x, 0, mid.z);
    this.group.rotation.y = yaw;
    this.group.scale.set(1, 1, Math.min(1.5, dist / 1.55));

    for (const lane of LANES) {
      const o = occ[lane];
      const { mesh, mat } = this.lanes[lane];
      const vis = o.intensity > 0.02;
      mesh.visible = vis;
      if (!vis) continue;
      if (o.kind === 'attack_heavy') mat.color.setHex(0xff4e3a);
      else if (o.kind === 'attack_light') mat.color.setHex(0xff9b54);
      else if (o.kind === 'block_parry') mat.color.setHex(0x7ce8ff);
      else if (o.kind === 'block_active') mat.color.setHex(0xd8e8f8);
      else if (o.kind === 'clash') mat.color.setHex(0xffe57f);
      else mat.color.setHex(0xffffff);
      mat.opacity = Math.min(0.82, o.intensity * 0.78);
    }
  }
}

/** Synthesised combat audio (zero external audio files). */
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
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), c.currentTime + dur);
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

  play(kind: 'parry' | 'clang' | 'heavyClang' | 'hit' | 'heavyHit' | 'clash' | 'shove' | 'whoosh'): void {
    switch (kind) {
      case 'whoosh':
        this.burst(780, 1.2, 0.2, 0.16, 'bandpass', 2.2);
        break;
      case 'clang':
        for (const f of [2100, 3350, 4420]) this.tone(f * (0.97 + Math.random() * 0.06), 0.32, 0.065, 'triangle');
        this.burst(5200, 0.8, 0.07, 0.28, 'highpass');
        break;
      case 'heavyClang':
        for (const f of [1360, 2180, 3040]) this.tone(f * (0.97 + Math.random() * 0.06), 0.52, 0.08, 'triangle');
        this.burst(4200, 0.8, 0.1, 0.35, 'highpass');
        break;
      case 'clash':
        for (const f of [1640, 2480, 3680, 4920]) this.tone(f * (0.98 + Math.random() * 0.04), 0.65, 0.075, 'triangle');
        this.burst(5800, 0.7, 0.12, 0.38, 'highpass');
        break;
      case 'parry':
        for (const f of [1760, 2640, 3520, 5280]) this.tone(f, 0.92, 0.08, 'sine');
        this.burst(6600, 0.7, 0.1, 0.36, 'highpass');
        break;
      case 'hit':
        this.burst(260, 0.9, 0.18, 0.6, 'lowpass', 0.5);
        this.burst(2400, 1.0, 0.09, 0.18, 'bandpass', 0.6);
        break;
      case 'heavyHit':
        this.burst(150, 0.9, 0.32, 0.92, 'lowpass', 0.45);
        this.burst(2100, 1.0, 0.11, 0.22, 'bandpass', 0.55);
        break;
      case 'shove':
        this.burst(210, 0.8, 0.24, 0.58, 'lowpass', 0.6);
        break;
    }
  }
}
