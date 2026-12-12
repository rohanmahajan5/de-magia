import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Capsule collider attached to a mannequin bone (a sphere when a == b). */
export interface Capsule {
  bone: THREE.Object3D;
  a: THREE.Vector3; // bone-local
  b: THREE.Vector3; // bone-local
  radius: number;
  wa: THREE.Vector3; // world, refreshed by Rig.updateColliders
  wb: THREE.Vector3;
}
export interface SphereSample { capsule: Capsule; t: number; radius: number; world: THREE.Vector3 }

interface Step { clip: string; dur?: number; speed?: number; air?: boolean }
export interface Motion {
  id: string; label: string; steps: Step[];
  path: 'none' | 'circle' | 'zigzag'; speed: number; radius?: number; jumpHeight?: number;
}

export const MOTIONS: Motion[] = [
  { id: 'idle', label: 'Idle', steps: [{ clip: 'Idle_Loop' }], path: 'none', speed: 0 },
  { id: 'walk', label: 'Walk (circle)', steps: [{ clip: 'Walk_Loop' }], path: 'circle', speed: 1.5, radius: 3 },
  { id: 'jog', label: 'Jog (circle)', steps: [{ clip: 'Jog_Fwd_Loop' }], path: 'circle', speed: 3.4, radius: 3.5 },
  { id: 'sprint', label: 'Sprint (circle)', steps: [{ clip: 'Sprint_Loop' }], path: 'circle', speed: 6.5, radius: 5 },
  { id: 'zigzag', label: 'Sprint + hard turns', steps: [{ clip: 'Sprint_Loop' }], path: 'zigzag', speed: 6.5 },
  {
    id: 'jump', label: 'Run and jump', path: 'circle', speed: 3.4, radius: 4, jumpHeight: 1.1,
    steps: [{ clip: 'Jog_Fwd_Loop', dur: 1.0 }, { clip: 'Jump_Start', dur: 0.25 }, { clip: 'Jump_Loop', dur: 0.7, air: true }, { clip: 'Jump_Land', dur: 0.45 }],
  },
  { id: 'sword', label: 'Sword attack', steps: [{ clip: 'Sword_Idle', dur: 0.5 }, { clip: 'Sword_Attack' }], path: 'none', speed: 0 },
  { id: 'punch', label: 'Punch combo', steps: [{ clip: 'Punch_Enter', dur: 0.3 }, { clip: 'Punch_Jab' }, { clip: 'Punch_Cross' }, { clip: 'Punch_Jab' }, { clip: 'Punch_Cross' }], path: 'none', speed: 0 },
  { id: 'spell', label: 'Spell cast', steps: [{ clip: 'Spell_Simple_Enter' }, { clip: 'Spell_Simple_Idle_Loop', dur: 0.8 }, { clip: 'Spell_Simple_Shoot' }, { clip: 'Spell_Simple_Exit' }], path: 'none', speed: 0 },
  { id: 'roll', label: 'Dodge roll', steps: [{ clip: 'Jog_Fwd_Loop', dur: 0.8 }, { clip: 'Roll' }], path: 'circle', speed: 3.6, radius: 4 },
  { id: 'dance', label: 'Dance', steps: [{ clip: 'Dance_Loop' }], path: 'none', speed: 0 },
];

export class Rig {
  root = new THREE.Group();
  model!: THREE.Object3D;
  mixer!: THREE.AnimationMixer;
  bones = new Map<string, THREE.Bone>();
  /** World matrix of every bone in the bind (T) pose with the root at the origin. */
  rest = new Map<string, THREE.Matrix4>();
  restInv = new Map<string, THREE.Matrix4>();
  capsules: Capsule[] = [];
  spheres: SphereSample[] = [];
  motion: Motion = MOTIONS[0];
  velocity = new THREE.Vector3();
  private actions = new Map<string, THREE.AnimationAction>();
  private stepIndex = -1;
  private stepTime = 0;
  private current: THREE.AnimationAction | null = null;
  private pathT = 0;
  private zig = { x: -5, dir: 1, turn: 0 };
  private colliderViz = new THREE.Group();

  async load(url: string): Promise<void> {
    const gltf = await new GLTFLoader().loadAsync(url);
    this.model = gltf.scene;
    this.root.add(this.model);
    this.model.updateMatrixWorld(true);
    this.model.traverse((o) => {
      const b = o as THREE.Bone;
      if (b.isBone) {
        this.bones.set(b.name, b);
        this.rest.set(b.name, b.matrixWorld.clone());
        this.restInv.set(b.name, b.matrixWorld.clone().invert());
      }
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; }
    });
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const clip of gltf.animations) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
    this.buildColliders();
    this.root.add(this.colliderViz);
    this.colliderViz.visible = false;
    this.setMotion('idle');
  }

  bone(name: string): THREE.Bone {
    const b = this.bones.get(name) ?? this.bones.get(name.replace(/\./g, ''));
    if (!b) throw new Error(`bone not found: ${name}`);
    return b;
  }
  private key(name: string): string { return this.bone(name).name; }
  restOf(name: string): THREE.Matrix4 { return this.rest.get(this.key(name))!; }
  restInvOf(name: string): THREE.Matrix4 { return this.restInv.get(this.key(name))!; }

  /** Rest-pose world point -> where that point is now, following `boneName` rigidly. */
  restToWorld(boneName: string, p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).applyMatrix4(this.restInvOf(boneName)).applyMatrix4(this.bone(boneName).matrixWorld);
  }

  private buildColliders(): void {
    const P = (n: string) => new THREE.Vector3().setFromMatrixPosition(this.restOf(n));
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const add = (boneName: string, a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
      const inv = this.restInvOf(boneName);
      this.capsules.push({
        bone: this.bone(boneName), a: a.clone().applyMatrix4(inv), b: b.clone().applyMatrix4(inv), radius,
        wa: a.clone(), wb: b.clone(),
      });
    };
    add('DEF-head', V(0, 1.665, 0.01), V(0, 1.7, 0.01), 0.105);
    add('DEF-neck', V(0, 1.5, -0.01), V(0, 1.58, 0), 0.055);
    add('DEF-spine.003', V(-0.13, 1.42, -0.02), V(0.13, 1.42, -0.02), 0.085);
    add('DEF-spine.003', V(-0.07, 1.33, 0.0), V(0.07, 1.33, 0.0), 0.125);
    add('DEF-spine.001', V(0, 1.07, -0.01), V(0, 1.22, 0), 0.125);
    add('DEF-hips', V(-0.07, 0.95, -0.02), V(0.07, 0.95, -0.02), 0.13);
    for (const s of ['L', 'R']) {
      add(`DEF-thigh.${s}`, P(`DEF-thigh.${s}`), P(`DEF-shin.${s}`), 0.085);
      add(`DEF-shin.${s}`, P(`DEF-shin.${s}`), P(`DEF-foot.${s}`), 0.06);
      add(`DEF-foot.${s}`, P(`DEF-foot.${s}`), P(`DEF-toe.${s}`), 0.05);
      add(`DEF-upper_arm.${s}`, P(`DEF-upper_arm.${s}`), P(`DEF-forearm.${s}`), 0.055);
      add(`DEF-forearm.${s}`, P(`DEF-forearm.${s}`), P(`DEF-hand.${s}`), 0.045);
    }
    const mat = new THREE.MeshBasicMaterial({ color: 0xff3d7f, wireframe: true, transparent: true, opacity: 0.5, depthTest: false });
    for (const c of this.capsules) {
      const len = c.a.distanceTo(c.b);
      const n = Math.max(1, Math.ceil(len / (c.radius * 1.1)));
      for (let i = 0; i <= n; i++) {
        if (len < 1e-4 && i > 0) break;
        this.spheres.push({ capsule: c, t: n ? i / n : 0, radius: c.radius, world: new THREE.Vector3() });
      }
      const g = new THREE.CapsuleGeometry(c.radius, len, 3, 8);
      const m = new THREE.Mesh(g, mat);
      m.userData.capsule = c;
      m.matrixAutoUpdate = false;
      this.colliderViz.add(m);
    }
  }

  showColliders(on: boolean): void { this.colliderViz.visible = on; }

  updateColliders(): void {
    for (const c of this.capsules) {
      c.wa.copy(c.a).applyMatrix4(c.bone.matrixWorld);
      c.wb.copy(c.b).applyMatrix4(c.bone.matrixWorld);
    }
    for (const s of this.spheres) s.world.lerpVectors(s.capsule.wa, s.capsule.wb, s.t);
    if (this.colliderViz.visible) {
      const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), q = new THREE.Quaternion(), mid = new THREE.Vector3();
      const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
      for (const m of this.colliderViz.children) {
        const c = m.userData.capsule as Capsule;
        d.subVectors(c.wb, c.wa);
        if (d.lengthSq() < 1e-8) d.set(0, 1, 0);
        q.setFromUnitVectors(up, d.normalize());
        mid.addVectors(c.wa, c.wb).multiplyScalar(0.5);
        m.matrix.compose(mid, q, new THREE.Vector3(1, 1, 1)).premultiply(inv);
        m.matrixWorldNeedsUpdate = true;
      }
    }
  }

  setMotion(id: string): void {
    this.motion = MOTIONS.find((m) => m.id === id) ?? MOTIONS[0];
    this.stepIndex = -1;
    this.stepTime = 0;
    this.nextStep();
    if (this.motion.path === 'none') {
      this.root.position.y = 0;
    }
  }

  private nextStep(): void {
    const steps = this.motion.steps;
    this.stepIndex = (this.stepIndex + 1) % steps.length;
    this.stepTime = 0;
    const step = steps[this.stepIndex];
    const action = this.actions.get(step.clip);
    if (!action) throw new Error(`clip not found: ${step.clip}`);
    if (action === this.current && steps.length === 1) return;
    action.reset();
    action.timeScale = step.speed ?? 1;
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.fadeIn(0.12).play();
    if (this.current && this.current !== action) this.current.fadeOut(0.12);
    this.current = action;
  }

  private stepDuration(): number {
    const step = this.motion.steps[this.stepIndex];
    return step.dur ?? this.actions.get(step.clip)!.getClip().duration - 0.05;
  }

  update(dt: number): void {
    const m = this.motion;
    this.stepTime += dt;
    if (m.steps.length > 1 && this.stepTime >= this.stepDuration()) this.nextStep();
    this.mixer.update(dt);

    const prev = this.root.position.clone();
    if (m.path === 'circle') {
      const r = m.radius ?? 3;
      this.pathT += (m.speed / r) * dt;
      this.root.position.set(Math.sin(this.pathT) * r, 0, Math.cos(this.pathT) * r - r);
      this.root.rotation.y = this.pathT + Math.PI / 2;
    } else if (m.path === 'zigzag') {
      const z = this.zig;
      if (z.turn > 0) {
        z.turn -= dt;
        const k = 1 - Math.max(z.turn, 0) / 0.22;
        this.root.rotation.y = (z.dir > 0 ? Math.PI / 2 : -Math.PI / 2) + (1 - k) * Math.PI;
      } else {
        z.x += z.dir * m.speed * dt;
        this.root.rotation.y = z.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        if (Math.abs(z.x) > 5) { z.x = Math.sign(z.x) * 5; z.dir *= -1; z.turn = 0.22; }
      }
      this.root.position.set(z.x, 0, 0);
    }
    const step = m.steps[this.stepIndex];
    if (step.air && m.jumpHeight) {
      const s = Math.min(this.stepTime / this.stepDuration(), 1);
      this.root.position.y = 4 * m.jumpHeight * s * (1 - s);
    } else if (m.path !== 'none') {
      this.root.position.y = 0;
    }
    if (dt > 0) this.velocity.subVectors(this.root.position, prev).divideScalar(dt);
    this.root.updateMatrixWorld(true);
    this.updateColliders();
  }
}
