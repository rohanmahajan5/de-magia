// Loading helpers: in-house Blender models get the lab shaders by material name; sourced packs keep three's
// built-in materials (plus the shared wind) so they can be judged as shipped.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { addWind, foliageMaterial, plantMaterial, tex, texturesReady } from './materials';

const BASE = '/vegetation/';
const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Group>>();

function load(url: string): Promise<THREE.Group> {
  let p = cache.get(url);
  if (!p) { p = loader.loadAsync(url).then((g) => g.scene); cache.set(url, p); }
  return p.then((s) => s.clone(true));
}

export interface InhouseOpts { leafKind?: string; leafMap?: string; billboard?: boolean; glowTint?: number; glow?: number; vcolEmissive?: number; }

const matCache = new Map<string, THREE.Material>();
function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined; if (!m) { m = make(); matCache.set(key, m); } return m;
}

export async function inhouse(name: string, o: InhouseOpts = {}): Promise<THREE.Group> {
  const g = await load(`${BASE}inhouse/${name}.glb`);
  g.traverse((obj) => {
    const m = obj as THREE.Mesh; if (!m.isMesh) return;
    const mn = (m.material as THREE.Material).name.split('.')[0];
    if (mn === 'leaves') {
      const map = o.leafMap ?? 'leaf_puff', kind = o.leafKind ?? 'leaf';
      m.material = cached(`leaf:${map}:${kind}:${o.billboard}`, () => foliageMaterial({ map: `${BASE}textures/${map}.png`, kind, billboard: o.billboard }));
    } else if (mn === 'blossom') {
      m.material = cached('blossom', () => foliageMaterial({ map: `${BASE}textures/leaf_blossom.png`, kind: 'blossom' }));
    } else if (mn === 'bark') {
      m.material = cached('bark', () => plantMaterial({ mode: 'bark', map: `${BASE}textures/bark.png` }));
    } else if (mn === 'glow') {
      m.material = cached(`glow:${o.glowTint}:${o.glow}`, () => plantMaterial({ mode: 'glow', tint: new THREE.Color(o.glowTint ?? 0xfff0b0), emissive: o.glow ?? 1.25 }));
    } else if (mn === 'stone') {
      m.material = cached('stone', () => new THREE.MeshLambertMaterial({ color: 0xb8b2a4 }));
    } else {
      m.material = cached(`vcol:${o.vcolEmissive}`, () => plantMaterial({ mode: 'vcol', emissive: o.vcolEmissive ?? 0, sway: 0.12 }));
    }
  });
  await texturesReady();
  return g;
}

/** First mesh geometry of an in-house model, baked to world space (for instancing). */
export async function inhouseGeometry(name: string): Promise<THREE.BufferGeometry> {
  const g = await load(`${BASE}inhouse/${name}.glb`);
  let geo: THREE.BufferGeometry | null = null;
  g.updateMatrixWorld(true);
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !geo) { geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); } });
  return geo!;
}

/** Flatten into the geometry so wind works in metres, Y-up. The FBX-converted meshes are -Z-up centimetres and the
 *  converted node rotations are inconsistent between files, so they are ignored in favour of one fixed transform. */
function bakeTransforms(src: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  const fix = new THREE.Matrix4().makeRotationX(Math.PI / 2).multiply(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
  src.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry.clone(); geo.applyMatrix4(fix); out.add(new THREE.Mesh(geo, m.material)); });
  const b = new THREE.Box3().setFromObject(out); out.children.forEach((c) => (c as THREE.Mesh).geometry.translate(0, -b.min.y, 0));
  return out;
}

export async function quaternius(name: string): Promise<THREE.Group> {
  const g = bakeTransforms(await load(`${BASE}quaternius/${name}.glb`));
  const box = new THREE.Box3().setFromObject(g); const h = box.max.y - box.min.y;
  g.traverse((obj) => {
    const m = obj as THREE.Mesh; if (!m.isMesh) return;
    const fix = (src: THREE.Material) => {
      const mn = src.name.split('.')[0];
      return cached(`q:${mn}:${h.toFixed(1)}`, () => {
        const cut = /Leaves|Flowers|Grass/.test(mn);
        if (!m.geometry.attributes.uv) return addWind(new THREE.MeshLambertMaterial({ color: 0x6fae3c, side: THREE.DoubleSide }), h, 0.25);
        return addWind(new THREE.MeshLambertMaterial({ map: tex(`${BASE}quaternius/textures/${mn}.png`), alphaTest: cut ? 0.5 : 0, side: cut ? THREE.DoubleSide : THREE.FrontSide }), h, /Bark/.test(mn) ? 0.12 : 0.25);
      });
    };
    m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
  });
  return g;
}

export async function polyhaven(name: string): Promise<THREE.Group> {
  const g = await load(`${BASE}polyhaven/${name}/${name}.gltf`);
  const box = new THREE.Box3().setFromObject(g); const h = box.max.y - box.min.y;
  g.traverse((obj) => {
    const m = obj as THREE.Mesh; if (!m.isMesh) return;
    const s = m.material as THREE.MeshStandardMaterial; s.side = THREE.DoubleSide; s.roughness = 0.9; s.metalness = 0;
    addWind(s, h, 0.08);
  });
  return g;
}

export interface Place { x: number; z: number; s: number; yaw: number; y?: number }
/** Turn a loaded model into InstancedMeshes (one per sub-mesh) at the given placements. */
export function instanced(model: THREE.Object3D, places: Place[], groundY: (x: number, z: number) => number): THREE.Group {
  const out = new THREE.Group(); model.updateMatrixWorld(true);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  model.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const im = new THREE.InstancedMesh(m.geometry, m.material, places.length);
    places.forEach((p, i) => {
      Q.setFromAxisAngle(up, p.yaw);
      M.compose(new THREE.Vector3(p.x, p.y ?? groundY(p.x, p.z), p.z), Q, new THREE.Vector3(p.s, p.s, p.s)).multiply(m.matrixWorld);
      im.setMatrixAt(i, M);
    });
    im.frustumCulled = false; im.userData.noShadow = m.userData.noShadow; out.add(im);
  });
  return out;
}
