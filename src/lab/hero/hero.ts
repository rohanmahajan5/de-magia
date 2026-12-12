import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  VRMSpringBoneManager, VRMSpringBoneJoint, VRMSpringBoneCollider, VRMSpringBoneColliderShapeCapsule,
  VRMSpringBoneColliderShapeSphere, type VRMSpringBoneColliderGroup,
} from '@pixiv/three-vrm';

export interface HeroDef {
  id: string;
  name: string;
  file: string;
  blurb: string;
  /** What the outfit was drawn against. The images themselves are not in the repo. */
  refs: string[];
  /** Head bone scale: VRoid heads are large for an adult figure. */
  headScale: number;
}

export const HEROES: HeroDef[] = [
  {
    id: 'dancer', name: 'Duskdancer', file: '/hero/dancer.glb', headScale: 0.94,
    blurb: 'Halter top, bare midriff, asymmetric wrap skirt, arm veils. Ink, teal and gold.',
    refs: ['FFXIV Thavnairian Bustier / Sarouel (dancer glamour)', 'FFXIV Makai Moon Guide', 'Genshin Yae Miko (detached sleeves, hip panels)'],
  },
  {
    id: 'oracle', name: 'Oracle', file: '/hero/oracle.glb', headScale: 0.94,
    blurb: 'Strapless bodice, obi sash and bow, open tail coat over a pleated mini, bell sleeves. Ivory, crimson and gold.',
    refs: ['FFXIV Edengate Jacket of Casting', 'FFXIV Aglaia healer coat', 'Genshin Ningguang (gold trim on ivory), Lisa (open coat tails)'],
  },
];

export interface Hero {
  def: HeroDef;
  /** Add this to the scene / player. Faces +Z like the UAL source skeleton, in T-pose until retargeted. */
  root: THREE.Group;
  model: THREE.Object3D;
  rightHand: THREE.Object3D;
  springJoints: number;
  /** Call after the pose for this frame has been written (after Retargeter.update). */
  update(dt: number, wind?: THREE.Vector3): void;
  /** Snap the spring bones to rest, e.g. after a teleport. */
  resetSprings(): void;
  setOutline(on: boolean): void;
}

interface SpringKind { test: RegExp; stiffness: number; drag: number; gravity: number; radius: number; wind: number; body: boolean }
const SPRINGS: SpringKind[] = [
  { test: /^S_(skirt|mini)_/, stiffness: 0.55, drag: 0.42, gravity: 0.5, radius: 0.035, wind: 1, body: true },
  { test: /^S_tabard_/, stiffness: 0.3, drag: 0.4, gravity: 0.7, radius: 0.03, wind: 1, body: true },
  { test: /^S_(ribbon|veil)_/, stiffness: 0.12, drag: 0.3, gravity: 0.6, radius: 0.02, wind: 1.6, body: true },
  { test: /^S_sleeve_/, stiffness: 0.5, drag: 0.4, gravity: 0.8, radius: 0.02, wind: 0.8, body: false },
  { test: /^HairJoint/, stiffness: 1.6, drag: 0.5, gravity: 0.12, radius: 0.02, wind: 0.5, body: false },
  { test: /^J_Sec_._Bust/, stiffness: 3.2, drag: 0.6, gravity: 0.0, radius: 0.0, wind: 0, body: false },
];

function gradient(steps: number[]): THREE.DataTexture {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((s, i) => data.set([s, s, s, 255], i * 4));
  const t = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
const SKIN_RAMP = gradient([170, 235, 255]);
const CLOTH_RAMP = gradient([105, 185, 240, 255]);

function outlineMaterial(width: number): THREE.Material {
  const m = new THREE.MeshBasicMaterial({ color: 0x2a1622, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n transformed += normalize(objectNormal) * ${width.toFixed(5)};`,
    );
  };
  m.customProgramCacheKey = () => `hero-outline-${width}`;
  return m;
}

function restyle(model: THREE.Object3D): THREE.Mesh[] {
  const outlines: THREE.Mesh[] = [];
  const cache = new Map<THREE.Material, THREE.Material>();
  const thin = outlineMaterial(0.0016);
  const convert = (src: THREE.MeshStandardMaterial): THREE.Material => {
    const n = src.name;
    let out: THREE.Material;
    if (/_(EYE|FACE)$/.test(n) && !/Face_00_SKIN/.test(n)) {
      out = new THREE.MeshBasicMaterial({ map: src.map, transparent: src.transparent, alphaTest: src.alphaTest, side: src.side, depthWrite: src.depthWrite });
    } else if (/SKIN|HAIR/.test(n)) {
      const hair = /HAIR/.test(n);
      out = new THREE.MeshToonMaterial({ map: src.map, gradientMap: SKIN_RAMP, alphaTest: hair ? 0.5 : src.alphaTest, side: hair ? THREE.DoubleSide : src.side });
    } else if (/^H_gold/.test(n)) {
      out = new THREE.MeshStandardMaterial({ color: 0xf2b84a, metalness: 0.9, roughness: 0.34, emissive: 0x6a3c08, emissiveIntensity: 0.55 });
    } else if (/^H_gem/.test(n)) {
      out = new THREE.MeshStandardMaterial({ color: src.color, roughness: 0.1, emissive: src.color, emissiveIntensity: 0.8 });
    } else {
      // garment atlases: toon-shaded diffuse, gold areas of the texture pick up a metal highlight
      const m = new THREE.MeshToonMaterial({ map: src.map, color: src.map ? 0xffffff : src.color, gradientMap: CLOTH_RAMP, alphaTest: /tight/.test(n) ? 0.5 : 0 });
      out = m;
    }
    out.name = n;
    return out;
  };
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const src = mesh.material as THREE.MeshStandardMaterial;
    if (!cache.has(src)) cache.set(src, convert(src));
    mesh.material = cache.get(src)!;
    const n = src.name;
    if (mesh.isSkinnedMesh && !/_(EYE|FACE)$/.test(n) && !/HAIR_0|H_gem/.test(n) || /Face_00_SKIN/.test(n)) {
      const ol = new THREE.SkinnedMesh(mesh.geometry, thin);
      ol.bind(mesh.skeleton, mesh.bindMatrix);
      ol.frustumCulled = false;
      ol.name = `${mesh.name}_outline`;
      ol.userData.outline = true;
      outlines.push(ol);
      mesh.parent!.add(ol);
      ol.position.copy(mesh.position); ol.quaternion.copy(mesh.quaternion); ol.scale.copy(mesh.scale);
    }
  });
  return outlines;
}

function buildSprings(model: THREE.Object3D) {
  const manager = new VRMSpringBoneManager();
  const bone = (n: string) => model.getObjectByName(n)!;
  const body: VRMSpringBoneCollider[] = [];
  const capsule = (from: string, to: string, radius: number, t0 = 0, t1 = 1) => {
    const a = bone(from); const b = bone(to);
    if (!a || !b) return;
    const tail = b.position.clone();
    const col = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeCapsule({
      offset: tail.clone().multiplyScalar(t0), tail: tail.clone().multiplyScalar(t1), radius,
    }));
    a.add(col); body.push(col);
  };
  const sphere = (on: string, offset: THREE.Vector3, radius: number) => {
    const a = bone(on); if (!a) return;
    const col = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeSphere({ offset, radius }));
    a.add(col); body.push(col);
  };
  for (const s of ['L', 'R']) {
    capsule(`J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, 0.082, 0.05, 1);
    capsule(`J_Bip_${s}_LowerLeg`, `J_Bip_${s}_Foot`, 0.058);
  }
  sphere('J_Bip_C_Hips', new THREE.Vector3(0, -0.02, 0), 0.125);
  capsule('J_Bip_C_Spine', 'J_Bip_C_Chest', 0.1);
  const groups: VRMSpringBoneColliderGroup[] = [{ colliders: body, name: 'body' }];

  const joints: { joint: VRMSpringBoneJoint; kind: SpringKind }[] = [];
  model.traverse((o) => {
    const kind = SPRINGS.find((k) => k.test.test(o.name));
    if (!kind || !(o as THREE.Bone).isBone) return;
    const child = o.children.find((c) => (c as THREE.Bone).isBone && kind.test.test(c.name)) ?? null;
    const joint = new VRMSpringBoneJoint(o, child, {
      hitRadius: kind.radius, stiffness: kind.stiffness, dragForce: kind.drag, gravityPower: kind.gravity,
      gravityDir: new THREE.Vector3(0, -1, 0),
    }, kind.body ? groups : []);
    manager.addJoint(joint);
    joints.push({ joint, kind });
  });
  return { manager, joints };
}

const _f = new THREE.Vector3();

export async function loadHero(def: HeroDef | string, loader = new GLTFLoader()): Promise<Hero> {
  const d = typeof def === 'string' ? HEROES.find((h) => h.id === def)! : def;
  const gltf = await loader.loadAsync(d.file);
  const model = gltf.scene;
  // VRoid rigs face -Z; turn the model inside a holder so the holder faces +Z like the UAL skeleton.
  model.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.name = `hero-${d.id}`;
  root.add(model);
  const outlines = restyle(model);
  model.getObjectByName('J_Bip_C_Head')?.scale.setScalar(d.headScale);
  root.updateMatrixWorld(true);
  const { manager, joints } = buildSprings(model);
  manager.setInitState();
  manager.reset();
  let t = 0;
  return {
    def: d, root, model,
    rightHand: model.getObjectByName('J_Bip_R_Hand')!,
    springJoints: joints.length,
    update(dt, wind) {
      t += dt;
      for (const { joint, kind } of joints) {
        const s = joint.settings;
        _f.set(0, -kind.gravity, 0);
        if (wind && kind.wind) _f.addScaledVector(wind, kind.wind * (0.75 + 0.25 * Math.sin(t * 2.3 + joint.bone.id)));
        s.gravityPower = _f.length();
        if (s.gravityPower > 1e-5) s.gravityDir.copy(_f).normalize();
      }
      manager.update(Math.min(dt, 1 / 20));
    },
    resetSprings() { manager.reset(); },
    setOutline(on) { for (const o of outlines) o.visible = on; },
  };
}
