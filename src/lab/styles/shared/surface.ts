import * as THREE from 'three';
import type { SurfaceRole } from '../styles/types';

/** What a style can learn about a mesh from its original (glTF) material. */
export interface SurfaceInfo {
  role: SurfaceRole;
  isCharacter: boolean;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  /** glTF metallic-roughness texture (g = roughness, b = metalness). */
  ormMap: THREE.Texture | null;
  roughness: number;
  metalness: number;
  color: THREE.Color;
  alphaTest: number;
  /** Alpha-blended decal such as eyelashes or brows. */
  blended: boolean;
  doubleSided: boolean;
  source: THREE.Material;
}

const CHARACTER_ROLES: SurfaceRole[] = ['skin', 'face', 'hair', 'cloth', 'eye'];

export function describeSurface(mesh: THREE.Mesh): SurfaceInfo {
  // While a style is active the mesh carries the style's material; the original is kept here.
  const current = (mesh.userData.styleSource as THREE.Material | undefined) ?? mesh.material;
  const source = (Array.isArray(current) ? current[0] : current) as THREE.MeshStandardMaterial;
  const role: SurfaceRole =
    (mesh.userData.styleRole as SurfaceRole) ?? ((mesh as THREE.SkinnedMesh).isSkinnedMesh ? 'cloth' : 'env');
  // VRoid exports hair as alpha-blended; treat it as cut-out so it writes depth and takes outlines.
  const blended = source.transparent === true && role !== 'hair';
  return {
    role,
    isCharacter: CHARACTER_ROLES.includes(role),
    map: source.map ?? null,
    normalMap: source.normalMap ?? null,
    ormMap: source.roughnessMap ?? null,
    roughness: source.roughness ?? 0.8,
    metalness: source.metalness ?? 0,
    color: source.color ?? new THREE.Color(1, 1, 1),
    alphaTest: source.alphaTest > 0 ? source.alphaTest : source.transparent ? (blended ? 0.02 : 0.5) : 0,
    blended,
    doubleSided: source.side === THREE.DoubleSide,
    source,
  };
}

export const ROLE_INDEX: Record<SurfaceRole, number> = { env: 0, skin: 1, face: 2, hair: 3, cloth: 4, eye: 5, ground: 6 };

/** Meshes a style should restyle: visible geometry not flagged as a style-owned helper. */
export function styleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.userData.styleHelper) out.push(m);
  });
  return out;
}

/** Swaps materials on a scene and remembers how to undo it. */
export class MaterialSwap {
  private originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private created = new Set<THREE.Material>();
  private cache = new Map<string, THREE.Material>();

  constructor(private root: THREE.Object3D) {}

  /** `make` is called once per (source material, role) pair. Return null to leave the mesh alone. */
  apply(make: (info: SurfaceInfo, mesh: THREE.Mesh) => THREE.Material | null) {
    for (const mesh of styleMeshes(this.root)) {
      const info = describeSurface(mesh);
      const key = `${info.source.uuid}:${info.role}`;
      let mat = this.cache.get(key);
      if (!mat) {
        const made = make(info, mesh);
        if (!made) continue;
        mat = made;
        this.cache.set(key, mat);
        this.created.add(mat);
      }
      this.originals.set(mesh, mesh.material);
      mesh.userData.styleSource = mesh.material;
      mesh.material = mat;
    }
  }

  get materials(): THREE.Material[] {
    return [...this.created];
  }

  restore() {
    for (const [mesh, mat] of this.originals) {
      mesh.material = mat;
      delete mesh.userData.styleSource;
    }
    for (const mat of this.created) mat.dispose();
    this.originals.clear();
    this.created.clear();
    this.cache.clear();
  }
}

/**
 * Vertex shader used by every custom surface material in the gallery. Supports skinning and
 * morph targets, optionally shadow-map coordinates and an inverted-hull extrusion (`HULL`).
 * Varyings: vUv, vWorldNormal, vViewNormal, vWorldPos, vViewPos.
 */
export function surfaceVertex(opts: { shadows?: boolean } = {}): string {
  return /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
${opts.shadows ? '#include <shadowmap_pars_vertex>' : ''}
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;
varying vec3 vWorldPos;
varying vec3 vViewPos;
#ifdef HULL
uniform float uHullWidth;
#endif
void main(){
  vUv = uv;
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  ${opts.shadows ? '#include <shadowmap_vertex>' : ''}
  vViewNormal = normalize(transformedNormal);
  vWorldNormal = normalize((vec4(vViewNormal, 0.0) * viewMatrix).xyz);
  #ifdef HULL
    // Width grows with distance so the line keeps a readable thickness, within limits.
    float hullScale = clamp(-mvPosition.z, 0.6, 9.0) * 0.4;
    mvPosition.xyz += vViewNormal * uHullWidth * hullScale;
    gl_Position = projectionMatrix * mvPosition;
    gl_Position.z += 0.0004 * gl_Position.w;
  #endif
  vViewPos = mvPosition.xyz;
  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
}
`;
}
