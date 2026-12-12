import * as THREE from 'three';

// Target = Quaternius UAL mannequin (three's GLTFLoader strips the dots from node names).
export type Slot =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'shoulderL' | 'upperArmL' | 'lowerArmL' | 'handL'
  | 'shoulderR' | 'upperArmR' | 'lowerArmR' | 'handR'
  | 'upperLegL' | 'lowerLegL' | 'footL' | 'toeL'
  | 'upperLegR' | 'lowerLegR' | 'footR' | 'toeR';

export type BoneMap = Partial<Record<Slot, string>>;

export const TARGET_MAP: Record<Slot, string> = {
  hips: 'DEF-hips', spine: 'DEF-spine001', chest: 'DEF-spine003', neck: 'DEF-neck', head: 'DEF-head',
  shoulderL: 'DEF-shoulderL', upperArmL: 'DEF-upper_armL', lowerArmL: 'DEF-forearmL', handL: 'DEF-handL',
  shoulderR: 'DEF-shoulderR', upperArmR: 'DEF-upper_armR', lowerArmR: 'DEF-forearmR', handR: 'DEF-handR',
  upperLegL: 'DEF-thighL', lowerLegL: 'DEF-shinL', footL: 'DEF-footL', toeL: 'DEF-toeL',
  upperLegR: 'DEF-thighR', lowerLegR: 'DEF-shinR', footR: 'DEF-footR', toeR: 'DEF-toeR',
};

export const KAYKIT_MAP: BoneMap = {
  hips: 'hips', spine: 'spine', chest: 'chest', head: 'head',
  upperArmL: 'upperarml', lowerArmL: 'lowerarml', handL: 'wristl',
  upperArmR: 'upperarmr', lowerArmR: 'lowerarmr', handR: 'wristr',
  upperLegL: 'upperlegl', lowerLegL: 'lowerlegl', footL: 'footl', toeL: 'toesl',
  upperLegR: 'upperlegr', lowerLegR: 'lowerlegr', footR: 'footr', toeR: 'toesr',
};

export const CMU_MAP: BoneMap = {
  hips: 'Hips', spine: 'LowerBack', chest: 'Spine1', neck: 'Neck1', head: 'Head',
  shoulderL: 'LeftShoulder', upperArmL: 'LeftArm', lowerArmL: 'LeftForeArm', handL: 'LeftHand',
  shoulderR: 'RightShoulder', upperArmR: 'RightArm', lowerArmR: 'RightForeArm', handR: 'RightHand',
  upperLegL: 'LeftUpLeg', lowerLegL: 'LeftLeg', footL: 'LeftFoot', toeL: 'LeftToeBase',
  upperLegR: 'RightUpLeg', lowerLegR: 'RightLeg', footR: 'RightFoot', toeR: 'RightToeBase',
};

export const BANDAI_MAP: BoneMap = {
  hips: 'Hips', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head',
  shoulderL: 'Shoulder_L', upperArmL: 'UpperArm_L', lowerArmL: 'LowerArm_L', handL: 'Hand_L',
  shoulderR: 'Shoulder_R', upperArmR: 'UpperArm_R', lowerArmR: 'LowerArm_R', handR: 'Hand_R',
  upperLegL: 'UpperLeg_L', lowerLegL: 'LowerLeg_L', footL: 'Foot_L', toeL: 'Toes_L',
  upperLegR: 'UpperLeg_R', lowerLegR: 'LowerLeg_R', footR: 'Foot_R', toeR: 'Toes_R',
};

// Segments whose direction is matched between the two skeletons to build a shared reference pose.
const ALIGN: [Slot, Slot][] = [
  ['spine', 'chest'], ['chest', 'head'],
  ['upperLegL', 'lowerLegL'], ['lowerLegL', 'footL'], ['footL', 'toeL'],
  ['upperLegR', 'lowerLegR'], ['lowerLegR', 'footR'], ['footR', 'toeR'],
  ['shoulderL', 'upperArmL'], ['upperArmL', 'lowerArmL'], ['lowerArmL', 'handL'],
  ['shoulderR', 'upperArmR'], ['upperArmR', 'lowerArmR'], ['lowerArmR', 'handR'],
];

const ORDER: Slot[] = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL', 'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL', 'toeL', 'upperLegR', 'lowerLegR', 'footR', 'toeR',
];

function find(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let hit: THREE.Object3D | undefined;
  root.traverse((o) => { if (!hit && o.name === name) hit = o; });
  return hit;
}

const wq = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

function setWorldQuat(o: THREE.Object3D, q: THREE.Quaternion) {
  const pq = o.parent ? wq(o.parent) : new THREE.Quaternion();
  o.quaternion.copy(pq.invert().multiply(q));
  o.updateMatrixWorld(true);
}

export interface RetargetOptions {
  fps?: number;
  start?: number;
  end?: number;
  /** source reference pose: clip to sample at t=0 (else the source's bind/rest pose is used) */
  refClip?: THREE.AnimationClip;
  /** use this time of the clip itself as the reference pose (for rigs whose rest pose is not a T/A-pose);
   *  the actor must be standing upright at that time */
  refTime?: number;
  /** degrees to pull the upper arms in towards the body when they hang below the shoulder
   *  (chibi rigs hold their elbows far out to clear a wide torso) */
  armAdduct?: number;
}

function basis(B: Record<Slot, THREE.Object3D>): THREE.Quaternion {
  const right = wp(B.upperLegL).sub(wp(B.upperLegR)).normalize();
  const up = wp(B.chest).sub(wp(B.hips)).normalize();
  const fwd = new THREE.Vector3().crossVectors(right, up).normalize();
  right.crossVectors(up, fwd).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, fwd));
}

/**
 * World-space rotation-delta retarget. Both skeletons are put in a common reference pose
 * (the target is bent until its limb directions match the source's), then per frame
 * Qtarget = Qsource * Qsource_ref^-1 * Qtarget_ref. Hip translation is scaled by leg length
 * and the clip is dropped so the lowest foot touches the ground.
 */
export function retargetClip(
  target: THREE.Object3D,
  source: THREE.Object3D,
  clip: THREE.AnimationClip,
  map: BoneMap,
  name: string,
  opt: RetargetOptions = {},
): THREE.AnimationClip {
  const fps = opt.fps ?? 30;
  const slots = ORDER.filter((s) => map[s] && find(source, map[s]!));
  const S = Object.fromEntries(slots.map((s) => [s, find(source, map[s]!)!])) as Record<Slot, THREE.Object3D>;
  const T = Object.fromEntries(slots.map((s) => [s, find(target, TARGET_MAP[s])!])) as Record<Slot, THREE.Object3D>;

  // remember target rest so we can restore it
  const tBones: THREE.Object3D[] = [];
  target.traverse((o) => { if ((o as THREE.Bone).isBone) tBones.push(o); });
  const rest = tBones.map((b) => ({ b, q: b.quaternion.clone(), p: b.position.clone() }));

  // source reference pose
  const mixer = new THREE.AnimationMixer(source);
  let refAction: THREE.AnimationAction | undefined;
  if (opt.refTime !== undefined) {
    const a = mixer.clipAction(clip); a.play(); mixer.setTime(opt.refTime);
    refAction = a;
  } else if (opt.refClip) {
    const a = mixer.clipAction(opt.refClip); a.play(); mixer.setTime(0);
    refAction = a;
  } else {
    source.traverse((o) => { if (o.userData.restQ) { o.quaternion.copy(o.userData.restQ); o.position.copy(o.userData.restP); } });
  }
  source.updateMatrixWorld(true);
  target.updateMatrixWorld(true);

  const sRef = {} as Record<Slot, THREE.Quaternion>;
  for (const s of slots) sRef[s] = wq(S[s]);
  const legLen = (B: Record<Slot, THREE.Object3D>) =>
    wp(B.upperLegL).distanceTo(wp(B.lowerLegL)) + wp(B.lowerLegL).distanceTo(wp(B.footL));
  const scale = legLen(T) / legLen(S);

  const footRestY = Math.min(...tBones.filter((b) => /DEF-(foot|toe)/.test(b.name)).map((b) => wp(b).y));
  // bend the target into the source's reference pose
  if (opt.refTime !== undefined) {
    const rot = basis(S).multiply(basis(T).invert());
    setWorldQuat(T.hips, rot.multiply(wq(T.hips)));
  }
  for (const [a, b] of ALIGN) {
    if (!S[a] || !S[b]) continue;
    const ds = wp(S[b]).sub(wp(S[a]));
    const dt = wp(T[b]).sub(wp(T[a]));
    if (ds.lengthSq() < 1e-10 || dt.lengthSq() < 1e-10) continue;
    const rot = new THREE.Quaternion().setFromUnitVectors(dt.normalize(), ds.normalize());
    setWorldQuat(T[a], rot.multiply(wq(T[a])));
  }
  const offs = {} as Record<Slot, THREE.Quaternion>; // Qsource_ref^-1 * Qtarget_ref
  for (const s of slots) offs[s] = sRef[s].clone().invert().multiply(wq(T[s]));
  target.updateMatrixWorld(true);
  if (refAction) { refAction.stop(); mixer.uncacheAction(refAction.getClip()); }

  const action = mixer.clipAction(clip);
  action.play();
  const t0 = opt.start ?? 0;
  const t1 = Math.min(opt.end ?? clip.duration, clip.duration);
  const n = Math.max(2, Math.round((t1 - t0) * fps) + 1);
  const times = new Float32Array(n);
  const qv = Object.fromEntries(slots.map((s) => [s, new Float32Array(n * 4)])) as Record<Slot, Float32Array>;
  const hipPos = new Float32Array(n * 3);
  const hipsParent = T.hips.parent!;
  const feet = (['footL', 'footR', 'toeL', 'toeR'] as Slot[]).filter((s) => T[s]);
  let minFoot = Infinity;
  const origin = new THREE.Vector3();
  const prev = {} as Record<Slot, THREE.Quaternion>;
  const tmpPos: THREE.Vector3[] = [];

  for (let i = 0; i < n; i++) {
    const t = t0 + (i / (n - 1)) * (t1 - t0);
    times[i] = t - t0;
    mixer.setTime(Math.min(t, clip.duration - 1e-4));
    source.updateMatrixWorld(true);
    const p = wp(S.hips).multiplyScalar(scale);
    if (i === 0) origin.set(p.x, 0, p.z);
    p.sub(origin);
    tmpPos.push(p.clone());
    T.hips.position.copy(hipsParent.worldToLocal(p.clone()));
    T.hips.updateMatrixWorld(true);
    for (const s of slots) {
      const q = wq(S[s]).multiply(offs[s]);
      if (opt.armAdduct && (s === 'upperArmL' || s === 'upperArmR')) {
        const lower = s === 'upperArmL' ? S.lowerArmL : S.lowerArmR;
        const d = wp(lower).sub(wp(S[s])).normalize();
        const hq = wq(T.hips);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hq);
        const w = 1 - THREE.MathUtils.smoothstep(d.dot(up), -0.5, 0.3);
        const ang = THREE.MathUtils.degToRad(opt.armAdduct) * w * (s === 'upperArmL' ? -1 : 1);
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(fwd, ang));
      }
      setWorldQuat(T[s], q);
      const lq = T[s].quaternion;
      if (prev[s] && prev[s].dot(lq) < 0) lq.set(-lq.x, -lq.y, -lq.z, -lq.w);
      prev[s] = lq.clone();
      lq.toArray(qv[s], i * 4);
    }
    for (const f of feet) minFoot = Math.min(minFoot, wp(T[f]).y);
  }
  const lift = footRestY - minFoot;
  for (let i = 0; i < n; i++) {
    const p = tmpPos[i]; p.y += lift;
    hipsParent.worldToLocal(p).toArray(hipPos, i * 3);
  }

  action.stop();
  mixer.uncacheRoot(source);
  for (const r of rest) { r.b.quaternion.copy(r.q); r.b.position.copy(r.p); }
  target.updateMatrixWorld(true);

  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack(`${TARGET_MAP.hips}.position`, times as any, hipPos as any),
  ];
  for (const s of slots) tracks.push(new THREE.QuaternionKeyframeTrack(`${TARGET_MAP[s]}.quaternion`, times as any, qv[s] as any));
  return new THREE.AnimationClip(name, t1 - t0, tracks);
}

/** Same rig, different bone names (UAL2 Unreal naming -> UAL1 Godot naming). */
export function renameUal2Clip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const fix = (bone: string): string | null => {
    if (bone.includes('leaf')) return null;
    const side = (s: string) => s.toUpperCase();
    let m: RegExpMatchArray | null;
    if (bone === 'root') return 'root';
    if (bone === 'pelvis') return 'DEF-hips';
    if ((m = bone.match(/^spine_0(\d)$/))) return `DEF-spine00${m[1]}`;
    if (bone === 'neck_01') return 'DEF-neck';
    if (bone === 'Head') return 'DEF-head';
    if ((m = bone.match(/^(index|middle|ring|pinky|thumb)_0(\d)_([lr])$/)))
      return `DEF-${m[1] === 'thumb' ? 'thumb' : 'f_' + m[1]}0${m[2]}${side(m[3])}`;
    const simple: Record<string, string> = {
      clavicle: 'shoulder', upperarm: 'upper_arm', lowerarm: 'forearm', hand: 'hand',
      thigh: 'thigh', calf: 'shin', foot: 'foot', ball: 'toe',
    };
    if ((m = bone.match(/^([a-z]+)_([lr])$/)) && simple[m[1]]) return `DEF-${simple[m[1]]}${side(m[2])}`;
    return null;
  };
  const tracks: THREE.KeyframeTrack[] = [];
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const bone = fix(tr.name.slice(0, dot));
    if (!bone) continue;
    const c = tr.clone(); c.name = bone + tr.name.slice(dot); tracks.push(c);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
