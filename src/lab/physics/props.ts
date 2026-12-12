import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASE, loadGltf, pbr } from './common';
import { G, Phys, RAPIER } from './phys';

export type PropName = 'marble_bust_01' | 'antique_ceramic_vase_01' | 'wine_barrel_01';

export interface PropAsset {
  /** Single merged geometry, scaled, origin at the centre of its bounding box. */
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  size: THREE.Vector3;
}

/** Poly Haven scanned props (CC0), flattened to one geometry so they can be fractured and hulled. */
export async function loadProp(name: PropName, scale = 1): Promise<PropAsset> {
  const gltf = await loadGltf(`${BASE}physics/models/${name}/${name}_1k.gltf`);
  const geos: THREE.BufferGeometry[] = [];
  let material: THREE.Material | null = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    geos.push(g);
    material ??= m.material as THREE.Material;
  });
  let geometry = geos.length > 1 ? BufferGeometryUtils.mergeGeometries(geos) : geos[0];
  geometry = BufferGeometryUtils.mergeVertices(geometry);
  geometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  const c = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-c.x, -c.y, -c.z);
  geometry.computeBoundingBox();
  return { geometry, material: material!, size: geometry.boundingBox!.getSize(new THREE.Vector3()) };
}

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const crateMats = [0xe9b96e, 0xd98a5f, 0x8fc7b5, 0xf0d58a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 }));

/** Dynamic box. */
export function crate(phys: Phys, scene: THREE.Scene, x: number, y: number, z: number, s = 0.7, density = 0.5): RAPIER.RigidBody {
  const m = mesh(new THREE.BoxGeometry(s, s, s), crateMats[Math.floor(Math.abs(x * 7 + z * 13 + y * 3)) % crateMats.length], x, y, z);
  scene.add(m);
  return phys.box(m, { density });
}

/** Static box that is also a collider. */
export function block(phys: Phys, scene: THREE.Scene, size: [number, number, number], pos: [number, number, number], mat: THREE.Material, rot?: [number, number, number]): THREE.Mesh {
  const m = mesh(new THREE.BoxGeometry(...size), mat, ...pos);
  if (rot) m.rotation.set(...rot);
  scene.add(m);
  phys.box(m, { type: 'fixed', member: G.WORLD });
  return m;
}

export function columnGeometry(radius: number, height: number, segs = 20): THREE.BufferGeometry {
  // Closed (capped) cylinder: the fracture library needs watertight input.
  return new THREE.CylinderGeometry(radius, radius * 1.08, height, segs, 1, false);
}

export function stairs(phys: Phys, scene: THREE.Scene, x: number, z: number, steps: number, rise = 0.22, run = 0.45, width = 3, mat?: THREE.Material): void {
  const m = mat ?? pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
  for (let i = 0; i < steps; i++) {
    block(phys, scene, [width, rise * (i + 1), run], [x, (rise * (i + 1)) / 2, z - i * run], m);
  }
}

export function barrelShape(a: PropAsset): RAPIER.ColliderDesc {
  return RAPIER.ColliderDesc.cylinder(a.size.y / 2, a.size.x / 2 - 0.03);
}
