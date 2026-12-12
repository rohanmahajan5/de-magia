import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import type { Ctx, Technique } from '../garments';

const MAP: [string, VRMHumanBoneName][] = [
  ['DEF-hips', 'hips'], ['DEF-spine.001', 'spine'], ['DEF-spine.002', 'chest'], ['DEF-spine.003', 'upperChest'],
  ['DEF-neck', 'neck'], ['DEF-head', 'head'],
];
for (const [s, side] of [['L', 'left'], ['R', 'right']] as const) {
  MAP.push([`DEF-shoulder.${s}`, `${side}Shoulder`], [`DEF-upper_arm.${s}`, `${side}UpperArm`], [`DEF-forearm.${s}`, `${side}LowerArm`], [`DEF-hand.${s}`, `${side}Hand`],
    [`DEF-thigh.${s}`, `${side}UpperLeg`], [`DEF-shin.${s}`, `${side}LowerLeg`], [`DEF-foot.${s}`, `${side}Foot`], [`DEF-toe.${s}`, `${side}Toes`]);
  for (const [f, F] of [['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Little']] as const) {
    MAP.push([`DEF-f_${f}.01.${s}`, `${side}${F}Proximal`], [`DEF-f_${f}.02.${s}`, `${side}${F}Intermediate`], [`DEF-f_${f}.03.${s}`, `${side}${F}Distal`]);
  }
}

/**
 * An artist-authored anime character (VRoid sample, CC0) with spring bones authored in the file, loaded by
 * @pixiv/three-vrm. The mannequin stays hidden and its animation is copied onto the VRM humanoid every frame
 * (both rigs rest in a T-pose, so world-space rotation deltas transfer directly).
 */
export function createVrm(url: string) {
  return async (ctx: Ctx): Promise<Technique> => {
    const { rig, scene, env } = ctx;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm as VRM;
    VRMUtils.rotateVRM0(vrm);
    const S = vrm.scene.quaternion.clone(), Sinv = S.clone().invert();
    const holder = new THREE.Group();
    holder.add(vrm.scene);
    scene.add(holder);
    vrm.scene.traverse((o) => { o.frustumCulled = false; if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    rig.model.visible = false;

    interface Link { src: THREE.Bone; restInv: THREE.Quaternion; node: THREE.Object3D; parent: number; world: THREE.Quaternion }
    const links: Link[] = [];
    for (const [srcName, name] of MAP) {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      if (!node) continue;
      const restQ = new THREE.Quaternion().setFromRotationMatrix(rig.restOf(srcName));
      links.push({ src: rig.bone(srcName), restInv: restQ.invert(), node, parent: -1, world: new THREE.Quaternion() });
    }
    for (const l of links) {
      for (let p = l.node.parent; p; p = p.parent) {
        const i = links.findIndex((x) => x.node === p);
        if (i >= 0) { l.parent = i; break; }
      }
    }
    const hipsNode = vrm.humanoid.getNormalizedBoneNode('hips')!;
    const hipsRest = hipsNode.position.clone();
    const srcHipsRestY = new THREE.Vector3().setFromMatrixPosition(rig.restOf('DEF-hips')).y;
    hipsNode.updateWorldMatrix(true, false);
    const scale = hipsNode.getWorldPosition(new THREE.Vector3()).y / srcHipsRestY;
    const joints = [...(vrm.springBoneManager?.joints ?? [])].map((j) => ({ j, g: j.settings.gravityPower, dir: j.settings.gravityDir.clone(), stiff: j.settings.stiffness, drag: j.settings.dragForce }));
    const m = new THREE.Matrix4(), rootInv = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), f = new THREE.Vector3();
    let first = true;

    return {
      update(dt) {
        holder.position.copy(rig.root.position);
        holder.quaternion.copy(rig.root.quaternion);
        rootInv.copy(rig.root.matrixWorld).invert();
        for (const l of links) {
          m.multiplyMatrices(rootInv, l.src.matrixWorld);
          q.setFromRotationMatrix(m.extractRotation(m)).multiply(l.restInv); // model-space delta from the T-pose
          l.world.copy(Sinv).multiply(q).multiply(S);
        }
        for (const l of links) {
          if (l.parent >= 0) l.node.quaternion.copy(links[l.parent].world).invert().multiply(l.world);
          else l.node.quaternion.copy(l.world);
        }
        m.multiplyMatrices(rootInv, links[0].src.matrixWorld);
        pos.setFromMatrixPosition(m).multiplyScalar(scale).applyQuaternion(Sinv);
        hipsNode.position.set(pos.x, pos.y - hipsRest.y * 0 , pos.z);
        const p = env.params;
        for (const s of joints) {
          f.copy(s.dir).multiplyScalar(s.g + p.extraGravity).addScaledVector(env.wind, p.windGain);
          s.j.settings.gravityPower = f.length();
          s.j.settings.gravityDir.copy(f).normalize();
          s.j.settings.stiffness = s.stiff * p.stiffnessScale;
          s.j.settings.dragForce = Math.min(1, s.drag * p.dragScale);
        }
        holder.updateMatrixWorld(true);
        if (first) { vrm.update(0); vrm.springBoneManager?.reset(); first = false; }
        vrm.update(dt);
      },
      tip: () => false,
      info: () => `${joints.length} authored spring joints, ${vrm.springBoneManager?.colliders.length ?? 0} authored colliders`,
      dispose() {
        scene.remove(holder);
        VRMUtils.deepDispose(vrm.scene);
        rig.model.visible = true;
      },
    };
  };
}
export const vrmParams = { stiffnessScale: 1, dragScale: 1, extraGravity: 0, windGain: 0.05 };
