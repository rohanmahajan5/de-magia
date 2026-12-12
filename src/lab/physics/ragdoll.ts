import * as THREE from 'three';
import type { Mannequin } from './common';
import { G, groups, Phys, RAPIER } from './phys';

interface Seg {
  bone: string;
  end: string;
  /** Extra length past the end bone (head top, hand). */
  ext?: number;
  r: number;
  mass: number;
  parent?: string;
  /** Hinge around the bone's local X with [min, max] flex in radians; otherwise a ball joint with a cone limit. */
  hinge?: [number, number];
  cone?: number;
}

const side = (s: 'L' | 'R'): Seg[] => [
  { bone: `DEF-upper_arm.${s}`, end: `DEF-forearm.${s}`, r: 0.05, mass: 2.2, parent: 'DEF-spine.002', cone: 1.5 },
  { bone: `DEF-forearm.${s}`, end: `DEF-hand.${s}`, ext: 0.1, r: 0.042, mass: 1.6, parent: `DEF-upper_arm.${s}`, hinge: [0, 2.3] },
  { bone: `DEF-thigh.${s}`, end: `DEF-shin.${s}`, r: 0.075, mass: 7, parent: 'DEF-hips', cone: 1.0 },
  { bone: `DEF-shin.${s}`, end: `DEF-foot.${s}`, r: 0.055, mass: 3.5, parent: `DEF-thigh.${s}`, hinge: [0, 2.4] },
  { bone: `DEF-foot.${s}`, end: `DEF-toe.${s}`, ext: 0.06, r: 0.045, mass: 1, parent: `DEF-shin.${s}`, hinge: [-1.7, -0.7] },
];

/** 13 bodies on the Quaternius UAL rig. Bone names are Rigify deform bones. */
const SEGS: Seg[] = [
  { bone: 'DEF-hips', end: 'DEF-spine.002', r: 0.12, mass: 11 },
  { bone: 'DEF-spine.002', end: 'DEF-neck', r: 0.135, mass: 15, parent: 'DEF-hips', cone: 0.45 },
  { bone: 'DEF-neck', end: 'DEF-head', ext: 0.17, r: 0.095, mass: 5, parent: 'DEF-spine.002', cone: 0.6 },
  ...side('L'),
  ...side('R'),
];

interface Part {
  seg: Seg;
  bone: THREE.Bone;
  body: RAPIER.RigidBody;
  parent?: Part;
  /** Bone direction in the body frame, and the same direction expressed in the parent body frame at rest. */
  axis: THREE.Vector3;
  restInParent: THREE.Vector3;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Ragdoll built from the mannequin's current pose, so it can take over from any animation frame.
 * Rapier's JS API has hinge limits but no cone/twist limit on ball joints, so shoulders, hips, spine and
 * neck get a penalty-torque cone limit applied before each step.
 */
export class Ragdoll {
  parts: Part[] = [];
  active = false;
  selfCollide = false;
  private rest = new Map<string, THREE.Vector3>();

  constructor(private phys: Phys, private man: Mannequin) {
    // Cone limits are measured against the bind pose, so record it before any animation plays.
    man.root.updateWorldMatrix(true, true);
    for (const seg of SEGS) {
      if (!seg.parent) continue;
      const bone = man.bones.get(seg.bone)!;
      const end = man.bones.get(seg.end)!;
      const parent = man.bones.get(seg.parent)!;
      const dir = end.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(_p)).normalize();
      this.rest.set(seg.bone, dir.applyQuaternion(parent.getWorldQuaternion(_q).invert()));
    }
  }

  activate(vel?: THREE.Vector3): void {
    if (this.active) return;
    this.active = true;
    const { world } = this.phys;
    this.man.root.updateWorldMatrix(true, true);
    const byBone = new Map<string, Part>();
    const filter = G.WORLD | G.PROP | G.SHOT | G.DEBRIS | (this.selfCollide ? G.RAGDOLL : 0);
    for (const seg of SEGS) {
      const bone = this.man.bones.get(seg.bone)!;
      const end = this.man.bones.get(seg.end)!;
      bone.matrixWorld.decompose(_p, _q, _s);
      const pos = _p.clone();
      const quat = _q.clone();
      const endPos = end.getWorldPosition(new THREE.Vector3());
      const local = endPos.sub(pos).applyQuaternion(quat.clone().invert());
      const axis = local.clone().normalize();
      const len = local.length() + (seg.ext ?? 0);
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation(quat)
          .setLinearDamping(0.05)
          .setAngularDamping(1.6)
          .setCcdEnabled(true),
      );
      if (vel) body.setLinvel(vel, true);
      const half = Math.max(len / 2 - seg.r, 0.01);
      const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      const mid = axis.clone().multiplyScalar(len / 2);
      const desc = RAPIER.ColliderDesc.capsule(half, seg.r)
        .setTranslation(mid.x, mid.y, mid.z)
        .setRotation(rot)
        .setMass(seg.mass)
        .setFriction(0.9)
        .setRestitution(0.05)
        .setCollisionGroups(groups(G.RAGDOLL, filter));
      world.createCollider(desc, body);
      const part: Part = { seg, bone, body, axis, restInParent: this.rest.get(seg.bone) ?? axis };
      byBone.set(seg.bone, part);
      this.parts.push(part);

      if (!seg.parent) continue;
      const parent = byBone.get(seg.parent)!;
      part.parent = parent;
      const pt = parent.body.translation();
      const pq = parent.body.rotation();
      const anchorParent = pos
        .clone()
        .sub(_a.set(pt.x, pt.y, pt.z))
        .applyQuaternion(_q.set(pq.x, pq.y, pq.z, pq.w).invert());
      const zero = { x: 0, y: 0, z: 0 };
      let joint: RAPIER.ImpulseJoint;
      if (seg.hinge) {
        const x = { x: 1, y: 0, z: 0 };
        joint = world.createImpulseJoint(RAPIER.JointData.revolute(anchorParent, zero, x), parent.body, body, true);
        (joint as RAPIER.RevoluteImpulseJoint).setLimits(seg.hinge[0], seg.hinge[1]);
      } else {
        joint = world.createImpulseJoint(RAPIER.JointData.spherical(anchorParent, zero), parent.body, body, true);
      }
      joint.setContactsEnabled(false);
    }
  }

  /** Penalty torques that keep ball joints inside their cone. Call from Phys.preStep. */
  preStep(): void {
    if (!this.active) return;
    for (const part of this.parts) {
      const cone = part.seg.cone;
      if (cone === undefined || !part.parent) continue;
      const cq = part.body.rotation();
      const pq = part.parent.body.rotation();
      _a.copy(part.axis).applyQuaternion(_q.set(cq.x, cq.y, cq.z, cq.w));
      _b.copy(part.restInParent).applyQuaternion(_q.set(pq.x, pq.y, pq.z, pq.w));
      const angle = _a.angleTo(_b);
      if (angle <= cone) continue;
      const k = Math.min(angle - cone, 1.2) * 1.4 * part.seg.mass * 0.05;
      _a.cross(_b);
      if (_a.lengthSq() < 1e-8) continue;
      _a.normalize().multiplyScalar(k);
      part.body.applyTorqueImpulse(_a, true);
      part.parent.body.applyTorqueImpulse(_a.multiplyScalar(-1), true);
    }
  }

  /** Write body transforms back into the skeleton. Call after the physics step. */
  sync(): void {
    if (!this.active) return;
    for (const part of this.parts) {
      const { bone, body } = part;
      const parent = bone.parent!;
      parent.updateWorldMatrix(true, false);
      const r = body.rotation();
      _q.set(r.x, r.y, r.z, r.w);
      if (!part.parent) {
        const t = body.translation();
        _m.compose(_p.set(t.x, t.y, t.z), _q, bone.getWorldScale(_s));
        _m.premultiply(new THREE.Matrix4().copy(parent.matrixWorld).invert());
        _m.decompose(bone.position, bone.quaternion, _s);
      } else {
        const pw = parent.getWorldQuaternion(new THREE.Quaternion());
        bone.quaternion.copy(pw.invert().multiply(_q));
      }
      bone.updateMatrix();
    }
    this.man.root.updateMatrixWorld(true);
  }

  /** Impulse on the body nearest to a world point (or the chest if none is given). */
  impulse(imp: THREE.Vector3, at?: THREE.Vector3): void {
    if (!this.active) return;
    let best = this.parts[1];
    if (at) {
      let bd = Infinity;
      for (const p of this.parts) {
        const t = p.body.translation();
        const d = at.distanceToSquared(_a.set(t.x, t.y, t.z));
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    if (at) best.body.applyImpulseAtPoint(imp, at, true);
    else best.body.applyImpulse(imp, true);
  }

  get hips(): THREE.Vector3 {
    const t = this.parts[0].body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  get speed(): number {
    let s = 0;
    for (const p of this.parts) {
      const v = p.body.linvel();
      s = Math.max(s, Math.hypot(v.x, v.y, v.z));
    }
    return s;
  }

  has(body: RAPIER.RigidBody | null): boolean {
    return !!body && this.parts.some((p) => p.body.handle === body.handle);
  }

  deactivate(): void {
    if (!this.active) return;
    for (const p of this.parts) this.phys.world.removeRigidBody(p.body);
    this.parts = [];
    this.active = false;
  }
}
