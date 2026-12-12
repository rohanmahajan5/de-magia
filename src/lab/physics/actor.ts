import * as THREE from 'three';
import { loadMannequin, type Mannequin } from './common';
import { G, groups, Phys, RAPIER } from './phys';
import { Ragdoll } from './ragdoll';

const H = 1.75;
const R = 0.3;

/**
 * Mannequin with three physical states:
 *  - anim: kinematic capsule, animation-driven; stagger slides go through Rapier's character controller so walls stop them
 *  - ragdoll: 13 dynamic bodies drive the skeleton
 *  - getup: pose blends from where the ragdoll ended back into animation
 */
export class Actor {
  state: 'anim' | 'ragdoll' | 'getup' = 'anim';
  ragdoll: Ragdoll;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  ctrl: RAPIER.KinematicCharacterController;
  knock = new THREE.Vector3();
  autoGetUp = true;
  idle = 'Idle_Loop';
  home = new THREE.Vector3();
  homeYaw = 0;
  private rest = 0;
  private blend = 0;
  private from = new Map<THREE.Bone, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  private hipsHome = new THREE.Vector3();

  static async create(phys: Phys, scene: THREE.Scene, pos: THREE.Vector3, yaw = 0, tint?: number, accent?: number): Promise<Actor> {
    const man = await loadMannequin(tint, accent);
    return new Actor(phys, scene, man, pos, yaw);
  }

  constructor(private phys: Phys, scene: THREE.Scene, public man: Mannequin, pos: THREE.Vector3, yaw: number) {
    this.home.copy(pos);
    this.homeYaw = yaw;
    man.root.position.copy(pos);
    man.root.rotation.y = yaw;
    scene.add(man.root);
    this.ragdoll = new Ragdoll(phys, man);
    this.hipsHome.copy(man.bones.get('DEF-hips')!.position);
    this.body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + H / 2, pos.z));
    this.collider = phys.world.createCollider(
      RAPIER.ColliderDesc.capsule(H / 2 - R, R).setCollisionGroups(groups(G.CHAR, G.WORLD | G.PROP | G.SHOT | G.CHAR)),
      this.body,
    );
    this.ctrl = phys.world.createCharacterController(0.02);
    this.ctrl.enableAutostep(0.35, 0.2, false);
    this.ctrl.enableSnapToGround(0.3);
    this.ctrl.setApplyImpulsesToDynamicBodies(true);
    this.ctrl.setCharacterMass(70);
    man.play(this.idle, 0);
  }

  get position(): THREE.Vector3 {
    return this.state === 'ragdoll' ? this.ragdoll.hips : this.man.root.position;
  }

  /** Light hit: play a flinch and slide back; the slide collides with the world. */
  stagger(dir: THREE.Vector3, speed: number, clip = 'Hit_Chest'): void {
    if (this.state !== 'anim') {
      this.ragdoll.impulse(dir.clone().setLength(speed * 12));
      return;
    }
    this.knock.copy(dir).setY(0).setLength(speed);
    const a = this.man.play(clip, 0.06, true);
    const back = (): void => {
      this.man.mixer.removeEventListener('finished', back);
      if (this.state === 'anim' && this.man.current === a) this.man.play(this.idle, 0.2);
    };
    this.man.mixer.addEventListener('finished', back);
  }

  /** Heavy hit: hand the skeleton to the ragdoll with a starting velocity, plus an optional point impulse. */
  launch(vel: THREE.Vector3, at?: THREE.Vector3, imp?: THREE.Vector3): void {
    if (this.state !== 'ragdoll') {
      this.state = 'ragdoll';
      this.collider.setEnabled(false);
      // Activate first: stopping the mixer puts the bones back in the bind pose.
      this.ragdoll.activate(vel);
      this.man.mixer.stopAllAction();
      this.man.current = null;
      this.rest = 0;
    } else {
      for (const p of this.ragdoll.parts) {
        const v = p.body.linvel();
        p.body.setLinvel({ x: v.x + vel.x, y: v.y + vel.y, z: v.z + vel.z }, true);
      }
    }
    if (imp) this.ragdoll.impulse(imp, at);
  }

  getUp(): void {
    if (this.state !== 'ragdoll') return;
    const hips = this.ragdoll.hips;
    this.from.clear();
    // Capture world-space pose, move the root under the hips, then express the pose in the new root frame.
    const world = new Map<THREE.Bone, THREE.Matrix4>();
    for (const b of this.man.bones.values()) world.set(b, b.matrixWorld.clone());
    this.ragdoll.deactivate();
    const hit = this.phys.world.castRay(new RAPIER.Ray({ x: hips.x, y: hips.y + 0.3, z: hips.z }, { x: 0, y: -1, z: 0 }), 5, true, undefined, groups(0xffff, G.WORLD));
    const y = hit ? hips.y + 0.3 - hit.timeOfImpact : 0;
    this.man.root.position.set(hips.x, y, hips.z);
    this.man.root.updateMatrixWorld(true);
    const hipsBone = this.man.bones.get('DEF-hips')!;
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    for (const b of this.man.bones.values()) {
      if (b !== hipsBone && !this.ragdoll_has(b)) continue;
      const parentInv = new THREE.Matrix4().copy(b.parent!.matrixWorld).invert();
      m.multiplyMatrices(parentInv, world.get(b)!);
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      m.decompose(p, q, s);
      if (b === hipsBone) {
        b.position.copy(p);
        b.quaternion.copy(q);
        b.updateMatrixWorld(true);
      }
      this.from.set(b, { q, p });
    }
    this.body.setNextKinematicTranslation({ x: hips.x, y: y + H / 2, z: hips.z });
    this.body.setTranslation({ x: hips.x, y: y + H / 2, z: hips.z }, true);
    this.collider.setEnabled(true);
    this.state = 'getup';
    this.blend = 0;
    this.man.play(this.idle, 0);
  }

  private ragdoll_has(b: THREE.Bone): boolean {
    return SEG_BONES.has((b.userData.name as string) ?? b.name);
  }

  reset(): void {
    this.ragdoll.deactivate();
    this.state = 'anim';
    this.knock.set(0, 0, 0);
    this.man.root.position.copy(this.home);
    this.man.root.rotation.set(0, this.homeYaw, 0);
    this.man.bones.get('DEF-hips')!.position.copy(this.hipsHome);
    this.body.setTranslation({ x: this.home.x, y: this.home.y + H / 2, z: this.home.z }, true);
    this.collider.setEnabled(true);
    this.man.mixer.stopAllAction();
    this.man.current = null;
    this.man.play(this.idle, 0);
  }

  /** Call before Phys.step. */
  update(dt: number): void {
    if (this.state === 'ragdoll') {
      this.rest = this.ragdoll.speed < 0.35 ? this.rest + dt : 0;
      if (this.autoGetUp && this.rest > 1.3) this.getUp();
      return;
    }
    this.man.mixer.update(dt);
    if (this.state === 'getup') {
      this.blend = Math.min(1, this.blend + dt / 0.7);
      const k = this.blend * this.blend * (3 - 2 * this.blend);
      const hips = this.man.bones.get('DEF-hips')!;
      for (const [b, f] of this.from) {
        b.quaternion.copy(f.q.clone().slerp(b.quaternion, k));
        if (b === hips) b.position.copy(f.p.clone().lerp(b.position, k));
      }
      if (this.blend >= 1) this.state = 'anim';
    }
    if (!this.phys.ready) return;
    // Kinematic movement: decaying knockback plus gravity, resolved against the world.
    const t = this.body.translation();
    const move = { x: this.knock.x * dt, y: -6 * dt, z: this.knock.z * dt };
    this.ctrl.computeColliderMovement(this.collider, move, undefined, groups(G.CHAR, G.WORLD | G.PROP | G.CHAR));
    const m = this.ctrl.computedMovement();
    this.body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
    this.man.root.position.set(t.x + m.x, t.y + m.y - H / 2, t.z + m.z);
    this.knock.multiplyScalar(Math.exp(-5.5 * dt));
  }

  /** Call after Phys.step. */
  post(): void {
    if (this.state === 'ragdoll') this.ragdoll.sync();
  }

  owns(c: RAPIER.Collider): boolean {
    return c.handle === this.collider.handle || this.ragdoll.has(c.parent());
  }
}

const SEG_BONES = new Set([
  'DEF-hips', 'DEF-spine.002', 'DEF-neck',
  ...['L', 'R'].flatMap((s) => [`DEF-upper_arm.${s}`, `DEF-forearm.${s}`, `DEF-thigh.${s}`, `DEF-shin.${s}`, `DEF-foot.${s}`]),
]);
