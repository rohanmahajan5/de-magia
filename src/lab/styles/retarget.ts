import * as THREE from 'three';

/** Universal Animation Library (Rigify DEF) bone -> VRoid/VRM humanoid bone. */
const BONE_MAP: [string, string][] = [
  ['DEF-hips', 'J_Bip_C_Hips'],
  ['DEF-spine001', 'J_Bip_C_Spine'],
  ['DEF-spine002', 'J_Bip_C_Chest'],
  ['DEF-spine003', 'J_Bip_C_UpperChest'],
  ['DEF-neck', 'J_Bip_C_Neck'],
  ['DEF-head', 'J_Bip_C_Head'],
  ...(['L', 'R'] as const).flatMap((s): [string, string][] => [
    [`DEF-shoulder${s}`, `J_Bip_${s}_Shoulder`],
    [`DEF-upper_arm${s}`, `J_Bip_${s}_UpperArm`],
    [`DEF-forearm${s}`, `J_Bip_${s}_LowerArm`],
    [`DEF-hand${s}`, `J_Bip_${s}_Hand`],
    [`DEF-thigh${s}`, `J_Bip_${s}_UpperLeg`],
    [`DEF-shin${s}`, `J_Bip_${s}_LowerLeg`],
    [`DEF-foot${s}`, `J_Bip_${s}_Foot`],
    [`DEF-toe${s}`, `J_Bip_${s}_ToeBase`],
    ...(
      [
        ['thumb', 'Thumb'],
        ['f_index', 'Index'],
        ['f_middle', 'Middle'],
        ['f_ring', 'Ring'],
        ['f_pinky', 'Little'],
      ] as const
    ).flatMap(([a, b]) => [1, 2, 3].map((i): [string, string] => [`DEF-${a}0${i}${s}`, `J_Bip_${s}_${b}${i}`])),
  ]),
];

interface Pair {
  src: THREE.Object3D;
  dst: THREE.Object3D;
  /** inverse(source reference model-space rotation) * target reference model-space rotation */
  offset: THREE.Quaternion;
}

const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * Plays clips authored for one skeleton on another with different bone names, rest
 * orientations and proportions. Each frame the source skeleton is animated invisibly and
 * every mapped bone's model-space rotation delta from a shared reference pose (T-pose) is
 * applied to the target bone. Hip translation is scaled by the leg-length ratio.
 */
export class Retargeter {
  readonly mixer: THREE.AnimationMixer;
  private pairs: Pair[] = [];
  private srcHips!: THREE.Object3D;
  private dstHips!: THREE.Object3D;
  private srcHipsRef = new THREE.Vector3();
  private dstHipsRef = new THREE.Vector3();
  private scale = 1;
  private srcRootInv = new THREE.Matrix4();
  private dstRootInv = new THREE.Matrix4();

  /**
   * @param sourceRoot  scene holding the source skeleton; it is animated but never drawn
   * @param targetRoot  root of the target character, currently in its T-pose rest pose
   * @param referenceClip  clip whose first frame puts the source skeleton in a T-pose
   */
  constructor(
    private sourceRoot: THREE.Object3D,
    private targetRoot: THREE.Object3D,
    referenceClip: THREE.AnimationClip,
  ) {
    this.mixer = new THREE.AnimationMixer(sourceRoot);
    const ref = this.mixer.clipAction(referenceClip);
    ref.play();
    this.mixer.setTime(0);
    sourceRoot.updateMatrixWorld(true);
    targetRoot.updateMatrixWorld(true);
    const srcRootQ = sourceRoot.getWorldQuaternion(new THREE.Quaternion());
    const dstRootQ = targetRoot.getWorldQuaternion(new THREE.Quaternion());
    this.srcRootInv.copy(sourceRoot.matrixWorld).invert();
    this.dstRootInv.copy(targetRoot.matrixWorld).invert();

    for (const [a, b] of BONE_MAP) {
      const src = sourceRoot.getObjectByName(a);
      const dst = targetRoot.getObjectByName(b);
      if (!src || !dst) continue;
      const srcQ = src.getWorldQuaternion(new THREE.Quaternion()).premultiply(srcRootQ.clone().invert());
      const dstQ = dst.getWorldQuaternion(new THREE.Quaternion()).premultiply(dstRootQ.clone().invert());
      this.pairs.push({ src, dst, offset: srcQ.invert().multiply(dstQ) });
    }
    // Parents must be solved before children.
    const depth = (o: THREE.Object3D) => {
      let d = 0;
      for (let p = o.parent; p; p = p.parent) d++;
      return d;
    };
    this.pairs.sort((x, y) => depth(x.dst) - depth(y.dst));

    this.srcHips = this.pairs[0].src;
    this.dstHips = this.pairs[0].dst;
    this.srcHipsRef.setFromMatrixPosition(this.srcHips.matrixWorld).applyMatrix4(this.srcRootInv);
    this.dstHipsRef.setFromMatrixPosition(this.dstHips.matrixWorld).applyMatrix4(this.dstRootInv);
    this.scale = this.dstHipsRef.y / this.srcHipsRef.y;
    ref.stop();
  }

  /** Advance the source animation and copy the pose across. */
  update(dt: number) {
    this.mixer.update(dt);
    this.apply();
  }

  apply() {
    const { sourceRoot, targetRoot } = this;
    sourceRoot.updateMatrixWorld(true);
    targetRoot.updateWorldMatrix(true, false);
    const srcRootQ = sourceRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
    const dstRootQ = targetRoot.getWorldQuaternion(new THREE.Quaternion());

    for (const { src, dst, offset } of this.pairs) {
      // target model-space rotation = source model-space rotation * offset
      src.getWorldQuaternion(_q).premultiply(srcRootQ).multiply(offset);
      // into world space, then into the parent's space
      _q.premultiply(dstRootQ);
      dst.parent!.updateWorldMatrix(true, false);
      dst.parent!.getWorldQuaternion(_qp).invert();
      dst.quaternion.copy(_qp.multiply(_q));
    }

    // Hips translation, scaled to the target's proportions.
    this.srcRootInv.copy(sourceRoot.matrixWorld).invert();
    _v.setFromMatrixPosition(this.srcHips.matrixWorld).applyMatrix4(this.srcRootInv);
    _v.sub(this.srcHipsRef).multiplyScalar(this.scale).add(this.dstHipsRef);
    _v.applyMatrix4(targetRoot.matrixWorld);
    this.dstHips.parent!.updateWorldMatrix(true, false);
    _v.applyMatrix4(_m.copy(this.dstHips.parent!.matrixWorld).invert());
    this.dstHips.position.copy(_v);
  }
}
