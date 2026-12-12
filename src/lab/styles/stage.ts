import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Retargeter } from './retarget';
import type { EnvMap, SurfaceRole } from './styles/types';

export interface Stage {
  scene: THREE.Scene;
  hero: THREE.Object3D;
  head: THREE.Object3D | null;
  hand: THREE.Object3D | null;
  env: { day: EnvMap; dusk: EnvMap };
  retargeter: Retargeter;
  clips: Map<string, THREE.AnimationClip>;
  play(name: string): void;
}

const gltf = new GLTFLoader();
const load = (url: string) => new Promise<GLTF>((res, rej) => gltf.load(url, res, undefined, rej));

async function loadEnv(url: string): Promise<EnvMap> {
  const texture = await new RGBELoader().loadAsync(url);
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  // Find the sun: brightest texel of the equirect map.
  const { data, width, height } = texture.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const half = data instanceof Uint16Array;
  let best = -1, bi = 0;
  for (let i = 0; i < width * height; i += 3) {
    const r = half ? THREE.DataUtils.fromHalfFloat(data[i * 4]) : data[i * 4];
    const g = half ? THREE.DataUtils.fromHalfFloat(data[i * 4 + 1]) : data[i * 4 + 1];
    if (r + g > best) { best = r + g; bi = i; }
  }
  const u = ((bi % width) + 0.5) / width, row = (Math.floor(bi / width) + 0.5) / height;
  const v = texture.flipY ? 1 - row : row;
  const phi = (u - 0.5) * Math.PI * 2, theta = (v - 0.5) * Math.PI;
  const sunDirection = new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
  return { texture, sunDirection };
}

function tag(root: THREE.Object3D, role: SurfaceRole | ((m: THREE.Mesh) => SurfaceRole)) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.userData.styleRole = typeof role === 'function' ? role(m) : role;
    m.castShadow = true;
    m.receiveShadow = true;
  });
}

/** Detach a node from a kit, centre it on its footprint and place it. */
function place(scene: THREE.Scene, node: THREE.Object3D, x: number, z: number, rotY = 0, scale = 1, y = 0) {
  const clone = node.clone();
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.setScalar(1);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const c = box.getCenter(new THREE.Vector3());
  clone.position.set(-c.x, -box.min.y, -c.z);
  const pivot = new THREE.Group();
  pivot.add(clone);
  pivot.position.set(x, y, z);
  pivot.rotation.y = rotY;
  pivot.scale.setScalar(scale);
  scene.add(pivot);
  return pivot;
}

function vitaRole(m: THREE.Mesh): SurfaceRole {
  const n = (m.material as THREE.Material).name;
  if (n.includes('Face_00_SKIN') || n.endsWith('_FACE')) return 'face';
  if (n.endsWith('_EYE')) return 'eye';
  if (n.endsWith('_SKIN')) return 'skin';
  if (n.includes('_HAIR')) return 'hair';
  return 'cloth';
}

export async function buildStage(base: string, renderer: THREE.WebGLRenderer): Promise<Stage> {
  const scene = new THREE.Scene();
  const tex = new THREE.TextureLoader();
  const [vita, anims, statue, rocks, fort, day, dusk, gDiff, gNor, gArm] = await Promise.all([
    load(`${base}styles/character/vita.glb`),
    load(`${base}models/AnimationLibrary_Godot_Standard.gltf`),
    load(`${base}styles/set/gothic_statue.glb`),
    load(`${base}styles/set/rock_moss_set_01.glb`),
    load(`${base}styles/set/modular_fort_01.glb`),
    loadEnv(`${base}styles/env/kloppenheim_06_puresky_1k.hdr`),
    loadEnv(`${base}styles/env/belfast_sunset_puresky_1k.hdr`),
    tex.loadAsync(`${base}styles/ground/mossy_cobblestone_diff_1k.jpg`),
    tex.loadAsync(`${base}styles/ground/mossy_cobblestone_nor_gl_1k.jpg`),
    tex.loadAsync(`${base}styles/ground/mossy_cobblestone_arm_1k.jpg`),
  ]);
  const aniso = renderer.capabilities.getMaxAnisotropy();

  // Ground: a wide cobbled court.
  for (const t of [gDiff, gNor, gArm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 1);
    t.anisotropy = aniso;
  }
  gDiff.colorSpace = THREE.SRGBColorSpace;
  const groundGeo = new THREE.CircleGeometry(70, 96);
  const uv = groundGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * 46, (uv.getY(i) - 0.5) * 46);
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ map: gDiff, normalMap: gNor, roughnessMap: gArm, metalnessMap: gArm, metalness: 1, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.userData.styleRole = 'ground';
  ground.receiveShadow = true;
  scene.add(ground);

  // Set dressing.
  for (const g of [statue, rocks, fort]) {
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) for (const t of [(m.material as THREE.MeshStandardMaterial).map, (m.material as THREE.MeshStandardMaterial).normalMap]) if (t) t.anisotropy = aniso;
    });
  }
  const node = (g: GLTF, name: string) => g.scene.getObjectByName(name)!;
  const set = new THREE.Group();
  scene.add(set);
  const P = (n: THREE.Object3D, x: number, z: number, r = 0, s = 1, y = 0) => set.add(place(scene, n, x, z, r, s, y));
  P(node(statue, 'gothic_statue'), -3.3, -3.4, 0.55, 1.9);
  const R = (i: number) => node(rocks, `rock_moss_set_01_rock0${i}`);
  P(R(2), -3.3, -3.5, 0.3, 1.25, -0.25); // statue plinth
  P(R(1), -5.6, -1.6, 1.2, 1.3);
  P(R(4), -1.4, -5.0, 2.2, 1.0);
  P(R(6), 3.6, -3.2, 0.4, 1.5);
  P(R(3), 4.9, -0.9, 1.9, 0.9);
  P(R(5), 2.3, -6.0, 3.0, 1.2);
  P(R(3), -3.8, 2.4, 0.7, 0.6);
  P(R(1), 9.5, -6.5, 2.6, 2.4);
  P(R(4), -11.0, -9.0, 0.2, 2.8);
  const F = (n: string) => node(fort, `modular_fort_01_${n}`);
  P(F('wall_thin_gate_01'), 7.5, -13.0, Math.PI / 2);
  P(F('wall_thick_straight_02'), 18.4, -13.0, Math.PI / 2);
  P(F('tower_round'), 13.0, -24.0, 0.4, 0.9);
  P(F('wall_thin_straight_02'), 24.0, -3.5, 0);
  P(F('wall_thick_corner_01'), 24.4, -12.6, Math.PI);
  P(F('wall_thick_straight_01'), -22.0, -20.0, 0.5);
  tag(set, 'env');

  // Hero. The VRoid model faces -Z; turn it inside a wrapper so the wrapper faces +Z like the
  // animation source, which is what the retargeter compares.
  const hero = new THREE.Group();
  vita.scene.rotation.y = Math.PI;
  hero.add(vita.scene);
  scene.add(hero);
  tag(hero, vitaRole);
  hero.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    const mat = m.material as THREE.MeshStandardMaterial;
    const queue = (mat.userData.renderQueue as number | undefined) ?? 2000;
    if (mat.transparent) m.renderOrder = (queue - 2000) / 100;
    if (mat.transparent && m.userData.styleRole !== 'hair') m.castShadow = false;
  });
  const head = hero.getObjectByName('J_Bip_C_Head') ?? null;
  const hand = hero.getObjectByName('J_Bip_R_Hand') ?? null;

  const clips = new Map(anims.animations.map((c) => [c.name, c]));
  const retargeter = new Retargeter(anims.scene, hero, clips.get('A_TPose')!);
  let current: THREE.AnimationAction | null = null;
  const play = (name: string) => {
    const clip = clips.get(name);
    if (!clip) return;
    const next = retargeter.mixer.clipAction(clip);
    next.reset().play();
    if (current && current !== next) current.crossFadeTo(next, 0.35, false);
    current = next;
  };

  return { scene, hero, head, hand, env: { day, dusk }, retargeter, clips, play };
}
