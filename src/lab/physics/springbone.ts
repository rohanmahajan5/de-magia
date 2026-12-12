import * as THREE from 'three';

export interface SpringParams {
  /** Pull back to the rest direction, 1/s^2 scale. */
  stiffness: number;
  /** Velocity lost per step, 0..1. */
  drag: number;
  /** Downward pull, m/s^2 scale. */
  gravity: number;
  /** Largest swing away from the rest direction, radians. */
  maxAngle: number;
}

const _tail = new THREE.Vector3();
const _rest = new THREE.Vector3();
const _head = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/**
 * One soft-tissue / secondary-motion bone: a point mass at the bone tail on a fixed-length stick, pulled back
 * to the animated rest direction (the scheme VRM spring bones and Unity "dynamic bone" use). It only rotates the
 * bone, so it works on any rig that has a helper bone with skin weights (bust, glute, belly, pouch, tail).
 */
export class SpringBone {
  private restQuat: THREE.Quaternion;
  private axis: THREE.Vector3;
  private length: number;
  private cur = new THREE.Vector3();
  private prev = new THREE.Vector3();

  constructor(public bone: THREE.Object3D, tailLocal?: THREE.Vector3) {
    this.restQuat = bone.quaternion.clone();
    const child = bone.children.find((c) => (c as THREE.Bone).isBone);
    const t = tailLocal ?? (child ? child.position.clone() : new THREE.Vector3(0, 0.07, 0));
    this.length = Math.max(t.length(), 1e-3);
    this.axis = t.clone().normalize();
    bone.updateWorldMatrix(true, false);
    this.cur.copy(t).applyMatrix4(bone.matrixWorld);
    this.prev.copy(this.cur);
  }

  update(dt: number, p: SpringParams): void {
    const bone = this.bone;
    const parent = bone.parent!;
    parent.updateWorldMatrix(true, false);
    parent.matrixWorld.decompose(_head, _pq, _v);
    const scale = _v.x;
    const len = this.length * scale;
    // Where the bone sits and points with no simulation.
    _m.compose(bone.position, this.restQuat, bone.scale).premultiply(parent.matrixWorld);
    _head.setFromMatrixPosition(_m);
    _rest.copy(this.axis).applyQuaternion(_q.copy(_pq).multiply(this.restQuat)).normalize();

    // Verlet step: inertia, spring to rest, gravity.
    _tail.copy(this.cur).add(_v.copy(this.cur).sub(this.prev).multiplyScalar(1 - p.drag));
    _tail.addScaledVector(_rest, p.stiffness * dt * len);
    _tail.y -= p.gravity * dt * dt;
    // Fixed length, then clamp the swing angle.
    _tail.sub(_head).normalize();
    const ang = _tail.angleTo(_rest);
    if (ang > p.maxAngle) {
      _v.crossVectors(_rest, _tail).normalize();
      _tail.copy(_rest).applyAxisAngle(_v, p.maxAngle);
    }
    this.prev.copy(this.cur);
    this.cur.copy(_head).addScaledVector(_tail, len);

    // Rotate the bone so its axis points at the simulated tail.
    _q.setFromUnitVectors(_rest, _tail);
    const world = _q.multiply(_pq.clone().multiply(this.restQuat));
    bone.quaternion.copy(_pq.invert().multiply(world));
    bone.updateMatrix();
  }

  /** Angle between simulated and rest direction, for the HUD. */
  get swing(): number {
    return this.bone.quaternion.angleTo(this.restQuat);
  }

  reset(): void {
    this.bone.quaternion.copy(this.restQuat);
    this.bone.updateWorldMatrix(true, false);
    this.cur.copy(this.axis).multiplyScalar(this.length).applyMatrix4(this.bone.matrixWorld);
    this.prev.copy(this.cur);
  }
}

/** Bones a rig exposes for soft-tissue motion. In-house Blender rigs: Breast.L/R, Glute.L/R. */
export const SOFT_BONE = /breast|glute/i;

export function findSoftBones(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    const name = (o.userData.name as string | undefined) ?? o.name;
    if ((o as THREE.Bone).isBone && SOFT_BONE.test(name)) out.push(o);
  });
  return out;
}

export interface SoftSpot {
  name: string;
  parent: string;
  /** Centre of the soft region on the skin and the direction the bone points, in the character's bind-pose space (metres). */
  center: THREE.Vector3;
  out: THREE.Vector3;
  radius: number;
  /** Largest share of a vertex's weight handed to the helper bone. */
  weight: number;
}

/**
 * Adds soft-tissue helper bones to an already skinned character at load time and re-weights nearby vertices to them,
 * for rigs that ship without such bones. Call it straight after loading: root at the origin, skeleton in bind pose. A stand-in for doing the same in Blender (which gives better falloff).
 */
export function addSoftBones(root: THREE.Object3D, bones: Map<string, THREE.Bone>, spots: SoftSpot[]): THREE.Bone[] {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const made: THREE.Bone[] = [];
  const depth = 0.09;
  for (const s of spots) {
    const parent = bones.get(s.parent);
    if (!parent) continue;
    const bone = new THREE.Bone();
    bone.name = s.name;
    bone.userData.name = s.name;
    // Head sits inside the body behind the soft region; local +Y points out through it.
    const headWorld = s.center.clone().addScaledVector(s.out, -depth).applyMatrix4(root.matrixWorld);
    const outWorld = s.out.clone().transformDirection(root.matrixWorld);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outWorld);
    const world = new THREE.Matrix4().compose(headWorld, q, new THREE.Vector3(1, 1, 1));
    world.premultiply(new THREE.Matrix4().copy(parent.matrixWorld).invert()).decompose(bone.position, bone.quaternion, bone.scale);
    parent.add(bone);
    bone.updateWorldMatrix(false, false);
    bones.set(s.name, bone);
    made.push(bone);
  }
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const geo = (mesh.geometry = mesh.geometry.clone());
    const pos = geo.getAttribute('position');
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    const base = mesh.skeleton.bones.length;
    const toChar = new THREE.Matrix4().multiplyMatrices(inv, mesh.bindMatrix);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toChar);
      for (let k = 0; k < made.length; k++) {
        const s = spots[k];
        const d = v.distanceTo(s.center) / s.radius;
        if (d >= 1) continue;
        const w = s.weight * (1 - d * d) ** 2;
        // Scale the existing weights down and give the weakest slot to the helper bone.
        const ws = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
        let weakest = 0;
        for (let j = 1; j < 4; j++) if (ws[j] < ws[weakest]) weakest = j;
        const kept = 1 - ws[weakest];
        for (let j = 0; j < 4; j++) ws[j] = j === weakest ? w : (ws[j] / Math.max(kept, 1e-6)) * (1 - w);
        sw.setXYZW(i, ws[0], ws[1], ws[2], ws[3]);
        si.setComponent(i, weakest, base + k);
        break;
      }
    }
    sw.needsUpdate = true;
    si.needsUpdate = true;
    const all = [...mesh.skeleton.bones, ...made];
    const inverses = [...mesh.skeleton.boneInverses, ...made.map((b) => new THREE.Matrix4().copy(b.matrixWorld).invert())];
    mesh.bind(new THREE.Skeleton(all, inverses), mesh.bindMatrix);
  });
  return made;
}

/** Furthest skin point from the body axis along a direction near a height, to place a helper bone on the surface. */
export function surfacePoint(root: THREE.Object3D, x: number, y: number, dir: THREE.Vector3, tol = 0.04): THREE.Vector3 {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const v = new THREE.Vector3();
  const best = new THREE.Vector3(x, y, 0);
  let bd = -Infinity;
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.bindMatrix);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (Math.abs(v.x - x) > tol || Math.abs(v.y - y) > tol) continue;
      const d = v.dot(dir);
      if (d > bd) {
        bd = d;
        best.copy(v);
      }
    }
  });
  return best;
}
