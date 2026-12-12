/// <reference types="vite/client" />
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { bakeSkyEnvironment, createSky } from './sky';
import {
  createCloudSea,
  createFlames,
  createMotes,
  createShafts,
  createSigils,
  createVeilMaterial,
  createWaterMaterial,
  type Fx,
} from './fx';
import type { EnvironmentDef, EnvironmentInstance, EnvironmentManifest } from './types';

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Root URL of the shipped assets; override when hosting the arenas from another page or base path. */
export function environmentAssetUrl(id: string, file: string, base = import.meta.env.BASE_URL): string {
  return `${base}environments/${id}/${file}`;
}

/**
 * Load one arena: GLB (authored in Blender, see art/environments), manifest (cover, spawns, anchors),
 * painted sky + matching image-based lighting, sun with shadows, fog and the ambient magic effects.
 */
export async function loadEnvironment(
  def: EnvironmentDef,
  renderer: THREE.WebGLRenderer,
  onProgress?: (fraction: number) => void,
): Promise<EnvironmentInstance> {
  const [gltf, manifest] = await Promise.all([
    gltfLoader.loadAsync(environmentAssetUrl(def.id, `${def.id}.glb`), (e) => {
      if (onProgress && e.total) onProgress(e.loaded / e.total);
    }),
    fetch(environmentAssetUrl(def.id, 'manifest.json')).then((r) => r.json() as Promise<EnvironmentManifest>),
  ]);

  const root = new THREE.Group();
  root.name = `environment:${def.id}`;
  const fx: Fx[] = [];
  const sunDir = new THREE.Vector3(...def.sun.dir).normalize();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const sky = createSky(def.sky, def.sun.dir);
  root.add(sky);
  const environmentMap = bakeSkyEnvironment(renderer, sky);

  const timed: THREE.ShaderMaterial[] = [];
  const replaced = new Map<THREE.Material, THREE.Material>();
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const name = mat.name ?? '';
    if (name.includes('fx_water') || name.includes('fx_veil')) {
      let m = replaced.get(mat);
      if (!m) {
        const sm = name.includes('fx_water')
          ? createWaterMaterial(def.waterColor?.deep ?? 0x0b4f6c, def.waterColor?.shallow ?? 0x7fe0e0, sunDir)
          : createVeilMaterial(mat.emissive);
        timed.push(sm);
        m = sm;
        replaced.set(mat, m);
      }
      mesh.material = m;
      mesh.renderOrder = 2;
      return;
    }
    const distant = name.includes('far_');
    mesh.castShadow = !distant && !name.includes('ground');
    mesh.receiveShadow = !distant;
    mat.envMapIntensity = def.envIntensity;
    if (mat.map && mat.roughnessMap && mat.metalness < 0.5) {
      // Scanned stone reads as wet plastic under a bright stylised sky; keep it matte.
      mat.roughnessMap = null;
      mat.metalnessMap = null;
      mat.metalness = 0;
      mat.roughness = 0.82;
    }
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = Math.min(8, maxAniso);
    if (mat.emissiveIntensity > 1) mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 4);
  });
  root.add(gltf.scene);

  const sun = new THREE.DirectionalLight(def.sun.color, def.sun.intensity);
  sun.position.copy(sunDir).multiplyScalar(80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -30;
  sc.right = sc.top = 30;
  sc.near = 10;
  sc.far = 170;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  root.add(sun, sun.target);
  root.add(new THREE.HemisphereLight(def.hemi.sky, def.hemi.ground, def.hemi.intensity));

  fx.push(createFlames(manifest));
  def.motes.forEach((m, i) => fx.push(createMotes(m, i + 1)));
  if (manifest.anchors.shaft?.length) fx.push(createShafts(manifest.anchors.shaft, def.shaftColor ?? def.sun.color));
  if (manifest.anchors.sigil?.length) fx.push(createSigils(manifest.anchors.sigil, def.sigilColor ?? 0xffd27a));
  if (def.cloudSea) fx.push(createCloudSea(def.cloudSea.y, def.cloudSea.color, def.cloudSea.shade));
  for (const f of fx) root.add(f.object);

  const fog = new THREE.FogExp2(def.fog.color, def.fog.density);
  const skyMat = sky.material as THREE.ShaderMaterial;

  return {
    def,
    manifest,
    root,
    fog,
    environmentMap,
    sun,
    apply(scene, r) {
      scene.fog = fog;
      scene.environment = environmentMap;
      scene.background = null;
      r.toneMappingExposure = def.exposure;
    },
    update(dt, time, camera) {
      skyMat.uniforms.uTime.value = time;
      sky.position.copy(camera.position);
      for (const m of timed) m.uniforms.uTime.value = time;
      for (const f of fx) f.update(dt, time, camera);
    },
    dispose() {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) {
          for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
          m.dispose();
        }
      });
      sun.shadow.map?.dispose();
      environmentMap.dispose();
    },
  };
}
