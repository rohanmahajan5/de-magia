import * as THREE from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RIG_MAPS, UAL_MAP, RigPose, resolveBones, retarget, toTPose, type RigMap } from '../characters/retarget';

const side = (m: RigMap): RigMap => {
  const out: RigMap = { ...m };
  for (const [k, v] of Object.entries(m)) {
    if (k.startsWith('left')) out['right' + k.slice(4)] = (v as string).replace(/\.L$/, '.R');
  }
  return out;
};

const RIGS: Record<string, RigMap> = {
  // Quaternius 62-joint modular rig: the legs hang off `Body`, not `Hips`, so `Body` is the pelvis.
  quaternius: { ...RIG_MAPS.quaternius, hips: 'Body', spine: 'Abdomen', chest: 'Torso', upperChest: 'Chest' },
  // Polygonal Mind statics rigged in Blender (tools/rig_static.py) with UAL bone names.
  ual: UAL_MAP,
  wizardus: side({
    hips: 'DEF-PELVIS', spine: 'DEF-SPINE', upperChest: 'DEF-CHEST', neck: 'DEF-NECK', head: 'DEF-HEAD',
    leftShoulder: 'DEF-SHOULDER.L', leftUpperArm: 'DEF-ARM.L', leftLowerArm: 'DEF-FOREARM.L', leftHand: 'DEF-HAND.L',
    leftUpperLeg: 'DEF-LEG.L', leftLowerLeg: 'DEF-SHIN.L', leftFoot: 'DEF-FOOT.L', leftToes: 'DEF-TOES.L',
  }),
};

export interface SkinDef {
  id: string;
  label: string;
  url: string;
  rig: keyof typeof RIGS;
  height?: number;
  yaw?: number;
}

/** Poly Pizza characters (licences in ASSETS.md). Order is the `H` cycle order after Vita and the mannequin. */
export const SKINS = [
  { id: 'witch', label: 'Witch', url: '/characters/polypizza/witch.glb', rig: 'quaternius', height: 1.78 },
  { id: 'hooded', label: 'Hooded', url: '/characters/polypizza/hooded_adventurer.glb', rig: 'quaternius' },
  { id: 'adventurer', label: 'Adventurer', url: '/characters/polypizza/adventurer.glb', rig: 'quaternius' },
  { id: 'wizardus', label: 'Wizardus', url: '/characters/polypizza/wizardus_maximus.glb', rig: 'wizardus', height: 1.85 },
  { id: 'hoodmage', label: 'Hood Mage', url: '/characters/polypizza/wizard.glb', rig: 'ual', height: 1.8 },
] as const satisfies readonly SkinDef[];

export type SkinId = (typeof SKINS)[number]['id'];

export interface Skin {
  def: SkinDef;
  /** Add to the same parent as the UAL source model. */
  holder: THREE.Group;
  pose: RigPose;
  handR?: THREE.Object3D;
  handL?: THREE.Object3D;
}

function skinnedHeight(root: THREE.Object3D): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    if (m.isSkinnedMesh) m.skeleton.update();
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      v.fromBufferAttribute(pos, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, v);
      box.expandByPoint(v.applyMatrix4(m.matrixWorld));
    }
  });
  return box;
}

/** Put every bone back in its bind pose; Poly Pizza exports leave the nodes in an animation frame. */
function bindPose(root: THREE.Object3D): void {
  root.updateWorldMatrix(true, true);
  const want = new Map<THREE.Object3D, THREE.Matrix4>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.skeleton.bones.forEach((b, i) => {
      if (!want.has(b)) want.set(b, m.skeleton.boneInverses[i].clone().invert().premultiply(m.matrixWorld));
    });
  });
  const depth = (o: THREE.Object3D) => {
    let d = 0;
    for (let p = o.parent; p; p = p.parent) d++;
    return d;
  };
  const inv = new THREE.Matrix4();
  for (const [b, w] of [...want].sort((x, y) => depth(x[0]) - depth(y[0]))) {
    b.parent!.updateWorldMatrix(true, false);
    inv.copy(b.parent!.matrixWorld).invert().multiply(w).decompose(b.position, b.quaternion, b.scale);
  }
  root.updateWorldMatrix(true, true);
}

export async function loadSkin(loader: GLTFLoader, def: SkinDef): Promise<Skin> {
  const gltf = await loader.loadAsync(def.url);
  const model = gltf.scene;
  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const s = mat as THREE.MeshStandardMaterial;
      if (s.isMeshStandardMaterial) {
        s.metalness = Math.min(s.metalness, 0.2);
        s.roughness = Math.max(s.roughness, 0.6);
      }
    }
  });
  const holder = new THREE.Group();
  holder.name = `skin-${def.id}`;
  holder.add(model);
  if (def.yaw) model.rotation.y = def.yaw;
  bindPose(holder);
  const box = skinnedHeight(holder);
  const s = (def.height ?? 1.72) / (box.max.y - box.min.y);
  model.scale.multiplyScalar(s);
  model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
  const bones = resolveBones(model, RIGS[def.rig]);
  if (!bones.has('hips')) throw new Error(`skin ${def.id}: no hips bone`);
  toTPose(holder, bones);
  return { def, holder, pose: new RigPose(holder, bones), handR: bones.get('rightHand'), handL: bones.get('leftHand') };
}

/**
 * Snapshot the UAL source skeleton in its T-pose. `source` and every skin holder must share a parent
 * with identity rotation while this runs.
 */
export function sourcePose(source: THREE.Object3D, tpose: THREE.AnimationClip): RigPose {
  const mixer = new THREE.AnimationMixer(source);
  const act = mixer.clipAction(tpose);
  act.play();
  mixer.setTime(0);
  source.updateMatrixWorld(true);
  const pose = new RigPose(source, resolveBones(source, UAL_MAP));
  act.stop();
  mixer.uncacheRoot(source);
  return pose;
}

export interface HandFit {
  /** Rotation taking source-hand local axes to this skin's hand local axes. */
  q: THREE.Quaternion;
  /** 1 / world scale of the skin's hand bone (Quaternius armatures are scaled x100). */
  inv: number;
}

export function handFit(src: RigPose, dst: RigPose, hand: 'rightHand' | 'leftHand' = 'rightHand'): HandFit | undefined {
  const a = src.restQ.get(hand);
  const b = dst.restQ.get(hand);
  const bone = dst.bones.get(hand);
  if (!a || !b || !bone) return undefined;
  return { q: b.clone().invert().multiply(a), inv: 1 / bone.getWorldScale(new THREE.Vector3()).x };
}

/** Re-express a child authored for the source hand so it sits the same way in the skin's hand. */
export function fitToHand(o: THREE.Object3D, fit: HandFit): void {
  o.position.applyQuaternion(fit.q).multiplyScalar(fit.inv);
  o.quaternion.premultiply(fit.q);
  o.scale.multiplyScalar(fit.inv);
}

export { retarget };
