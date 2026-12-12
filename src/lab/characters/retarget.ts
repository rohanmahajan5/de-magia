import * as THREE from 'three';

// Canonical humanoid bone names (same vocabulary as VRM humanoid bones).
const SIDE = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'];
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const SEGS = ['Proximal', 'Intermediate', 'Distal'];
const THUMB = ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal'];

export const CANON: string[] = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'];
for (const s of ['left', 'right']) {
  for (const b of SIDE) CANON.push(s + b);
  for (const f of FINGERS) for (const g of SEGS) CANON.push(s + f + g);
  for (const t of THUMB) CANON.push(s + t);
}

export type RigMap = Record<string, string | string[]>;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function mirror(left: RigMap, l: string, r: string): RigMap {
  const out: RigMap = { ...left };
  for (const [k, v] of Object.entries(left)) {
    if (!k.startsWith('left')) continue;
    const swap = (x: string) => x.split(l).join(r);
    out['right' + k.slice(4)] = Array.isArray(v) ? v.map(swap) : swap(v);
  }
  return out;
}

function fingers(fn: (finger: string, i: number) => string, thumb: (i: number) => string): RigMap {
  const m: RigMap = {};
  FINGERS.forEach((f) => SEGS.forEach((g, i) => (m['left' + f + g] = fn(f, i + 1))));
  THUMB.forEach((t, i) => (m['left' + t] = thumb(i + 1)));
  return m;
}

// Source rig: Quaternius Universal Animation Library (Rigify DEF bones).
export const UAL_MAP: RigMap = mirror(
  {
    hips: 'DEF-hips', spine: 'DEF-spine.001', chest: 'DEF-spine.002', upperChest: 'DEF-spine.003',
    neck: 'DEF-neck', head: 'DEF-head',
    leftShoulder: 'DEF-shoulder.L', leftUpperArm: 'DEF-upper_arm.L', leftLowerArm: 'DEF-forearm.L', leftHand: 'DEF-hand.L',
    leftUpperLeg: 'DEF-thigh.L', leftLowerLeg: 'DEF-shin.L', leftFoot: 'DEF-foot.L', leftToes: 'DEF-toe.L',
    ...fingers(
      (f, i) => `DEF-f_${f === 'Little' ? 'pinky' : f.toLowerCase()}.0${i}.L`,
      (i) => `DEF-thumb.0${i}.L`,
    ),
  },
  '.L', '.R',
);

export const RIG_MAPS: Record<string, RigMap> = {
  // Mixamo and Ready Player Me (same names, with or without the "mixamorig" prefix).
  mixamo: mirror(
    {
      hips: 'Hips', spine: 'Spine', chest: 'Spine1', upperChest: 'Spine2', neck: 'Neck', head: 'Head',
      leftShoulder: 'LeftShoulder', leftUpperArm: 'LeftArm', leftLowerArm: 'LeftForeArm', leftHand: 'LeftHand',
      leftUpperLeg: 'LeftUpLeg', leftLowerLeg: 'LeftLeg', leftFoot: 'LeftFoot', leftToes: 'LeftToeBase',
      ...fingers((f, i) => `LeftHand${f === 'Little' ? 'Pinky' : f}${i}`, (i) => `LeftHandThumb${i}`),
    },
    'Left', 'Right',
  ),
  // Older Quaternius characters / monsters and RobotExpressive.
  quaternius: mirror(
    {
      hips: 'Hips', spine: 'Abdomen', upperChest: ['Chest', 'Torso'], neck: 'Neck', head: 'Head',
      leftShoulder: 'Shoulder.L', leftUpperArm: 'UpperArm.L', leftLowerArm: 'LowerArm.L',
      leftHand: ['Wrist.L', 'Fist.L', 'Palm2.L', 'Middle1.L'],
      leftUpperLeg: 'UpperLeg.L', leftLowerLeg: 'LowerLeg.L', leftFoot: 'Foot.L',
    },
    '.L', '.R',
  ),
  kaykit: mirror(
    {
      hips: 'hips', spine: 'spine', upperChest: 'chest', head: 'head',
      leftUpperArm: 'upperarm.l', leftLowerArm: 'lowerarm.l', leftHand: ['hand.l', 'wrist.l'],
      leftUpperLeg: 'upperleg.l', leftLowerLeg: 'lowerleg.l', leftFoot: 'foot.l', leftToes: 'toes.l',
    },
    '.l', '.r',
  ),
};

/** Resolve a rig map against a loaded model. Names are compared with punctuation stripped. */
export function resolveBones(model: THREE.Object3D, map: RigMap): Map<string, THREE.Object3D> {
  const byName = new Map<string, THREE.Object3D>();
  model.traverse((o) => {
    if (!(o as THREE.Bone).isBone && o.type !== 'Object3D') return;
    const n = norm(o.name).replace(/^mixamorig\d*/, '');
    if (!byName.has(n)) byName.set(n, o);
  });
  const out = new Map<string, THREE.Object3D>();
  const used = new Set<THREE.Object3D>();
  for (const canon of CANON) {
    const v = map[canon];
    if (!v) continue;
    for (const cand of Array.isArray(v) ? v : [v]) {
      const b = byName.get(norm(cand));
      if (b && !used.has(b)) { out.set(canon, b); used.add(b); break; }
    }
  }
  return out;
}

// Bones that some rigs export detached from the limb (IK targets parented to the root).
const LIMB_PARENT: Record<string, string> = {
  leftFoot: 'leftLowerLeg', rightFoot: 'rightLowerLeg', leftHand: 'leftLowerArm', rightHand: 'rightLowerArm',
};

interface BoneLink {
  canon: string;
  bone: THREE.Object3D;
  restWorldQ: THREE.Quaternion;
  depth: number;
  attach?: { to: THREE.Object3D; offset: THREE.Vector3 };
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function depthOf(o: THREE.Object3D): number { let d = 0; for (let p = o.parent; p; p = p.parent) d++; return d; }
function isAncestor(a: THREE.Object3D, o: THREE.Object3D): boolean { for (let p = o.parent; p; p = p.parent) if (p === a) return true; return false; }

/** Pose snapshot of a skeleton in a reference pose (both rigs must be in the same pose, here a T-pose). */
export class RigPose {
  bones: Map<string, THREE.Object3D>;
  restQ = new Map<string, THREE.Quaternion>();
  links: BoneLink[] = [];
  hipsRest = new THREE.Vector3(); // hips position relative to root, world units
  hipHeight = 1;
  mover?: THREE.Object3D; // ancestor of both hips and legs when the legs are not parented to the hips
  restLocal = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();

  constructor(public root: THREE.Object3D, bones: Map<string, THREE.Object3D>) {
    this.bones = bones;
    root.updateWorldMatrix(true, true);
    root.traverse((o) => this.restLocal.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
    for (const [canon, bone] of bones) {
      const q = bone.getWorldQuaternion(new THREE.Quaternion());
      this.restQ.set(canon, q);
      const link: BoneLink = { canon, bone, restWorldQ: q, depth: depthOf(bone) };
      const lp = LIMB_PARENT[canon] && bones.get(LIMB_PARENT[canon]);
      if (lp && !isAncestor(lp, bone)) {
        link.attach = { to: lp, offset: lp.worldToLocal(bone.getWorldPosition(new THREE.Vector3())) };
      }
      this.links.push(link);
    }
    this.links.sort((a, b) => a.depth - b.depth);
    const hips = bones.get('hips');
    if (hips) {
      const leg = bones.get('leftUpperLeg');
      let m = hips;
      while (leg && m !== leg && !isAncestor(m, leg) && m.parent && m.parent !== root) m = m.parent;
      if (m !== hips && leg && isAncestor(m, leg)) this.mover = m;
      hips.getWorldPosition(this.hipsRest).sub(root.getWorldPosition(_v));
      const foot = bones.get('leftFoot') ?? bones.get('leftLowerLeg');
      const footY = foot ? foot.getWorldPosition(_v2).y : root.getWorldPosition(_v2).y;
      this.hipHeight = Math.max(0.05, hips.getWorldPosition(_v).y - footY);
    }
  }

  resetToRest(): void {
    for (const [o, r] of this.restLocal) { o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s); }
  }
}

/**
 * Live retarget: copy the source skeleton's current pose onto the target, bone by bone, as world-space
 * rotation deltas from the shared reference pose. Works across rigs with different bone axes and rolls.
 */
export function retarget(src: RigPose, dst: RigPose): void {
  src.root.updateWorldMatrix(true, true);
  for (const link of dst.links) {
    const sBone = src.bones.get(link.canon);
    const sRest = src.restQ.get(link.canon);
    if (!sBone || !sRest) continue;
    const bone = link.bone;
    const parent = bone.parent!;
    parent.updateWorldMatrix(true, false);
    if (link.attach) {
      link.attach.to.updateWorldMatrix(true, false);
      _v.copy(link.attach.offset);
      link.attach.to.localToWorld(_v);
      bone.position.copy(parent.worldToLocal(_v));
    }
    // desired world = srcNow * srcRest^-1 * dstRest
    sBone.getWorldQuaternion(_q).multiply(_q2.copy(sRest).invert()).multiply(link.restWorldQ);
    parent.getWorldQuaternion(_q2).invert();
    bone.quaternion.copy(_q2.multiply(_q));
    if (link.canon === 'hips') {
      const k = dst.hipHeight / src.hipHeight;
      sBone.getWorldPosition(_v).sub(src.root.getWorldPosition(_v2)).sub(src.hipsRest).multiplyScalar(k);
      _v.add(dst.hipsRest).add(dst.root.getWorldPosition(_v2));
      // Move the pelvis carrier (hips, or the ancestor that also carries the legs) so the hips land on the target.
      const mover = dst.mover ?? bone;
      const mp = mover.parent!;
      mp.updateWorldMatrix(true, false);
      mover.updateWorldMatrix(false, true);
      _v.sub(bone.getWorldPosition(_v2)).add(mover.getWorldPosition(_v2));
      mover.position.copy(mp.worldToLocal(_v));
      mover.updateWorldMatrix(false, true);
    }
  }
}

const T_POSE: [string, string, [number, number, number]][] = [
  ['leftUpperArm', 'leftLowerArm', [1, 0, 0]], ['leftLowerArm', 'leftHand', [1, 0, 0]],
  ['rightUpperArm', 'rightLowerArm', [-1, 0, 0]], ['rightLowerArm', 'rightHand', [-1, 0, 0]],
  ['leftUpperLeg', 'leftLowerLeg', [0, -1, 0]], ['leftLowerLeg', 'leftFoot', [0, -1, 0]],
  ['rightUpperLeg', 'rightLowerLeg', [0, -1, 0]], ['rightLowerLeg', 'rightFoot', [0, -1, 0]],
];

/**
 * Put a rig into a T-pose (character facing +Z) by straightening each limb segment, so that models
 * authored in an A-pose or relaxed pose share the reference pose the retargeter expects.
 */
export function toTPose(root: THREE.Object3D, bones: Map<string, THREE.Object3D>): void {
  const dir = new THREE.Vector3();
  const want = new THREE.Vector3();
  const r = new THREE.Quaternion();
  for (const [a, b, d] of T_POSE) {
    const bone = bones.get(a);
    const child = bones.get(b);
    if (!bone || !child || !isAncestor(bone, child)) continue;
    root.updateWorldMatrix(true, true);
    child.getWorldPosition(dir).sub(bone.getWorldPosition(_v));
    if (dir.lengthSq() < 1e-10) continue;
    r.setFromUnitVectors(dir.normalize(), want.set(d[0], d[1], d[2]));
    bone.getWorldQuaternion(_q).premultiply(r);
    bone.parent!.getWorldQuaternion(_q2).invert();
    bone.quaternion.copy(_q2.multiply(_q));
  }
  root.updateWorldMatrix(true, true);
}
