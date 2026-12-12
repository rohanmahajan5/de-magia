import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createSkyDome } from '../sky/skyDome';
import { createCloudCards } from '../sky/assetClouds';
import { createFlakes } from '../sky/weather';
import { U as skyU } from '../sky/shared';
import { inhouse } from '../vegetation/assets';
import { leafKinds, palettes, shared as vegShared } from '../vegetation/env';

export const ARENA_RADIUS = 8.6;

/** Bright Teyvat-day courtyard built from the in-house Blender architecture kit and vegetation. */
export async function buildArena(scene: THREE.Scene, loader: GLTFLoader) {
  const fogColor = '#bfe6f8';
  scene.fog = new THREE.FogExp2(fogColor, 0.0042);

  const hemi = new THREE.HemisphereLight('#a8d2ff', '#8fae6a', 1.45);
  const sun = new THREE.DirectionalLight('#fff4dc', 2.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -14;
  sun.shadow.camera.right = sun.shadow.camera.top = 14;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);

  const el = THREE.MathUtils.degToRad(46);
  const az = THREE.MathUtils.degToRad(128);
  const sunVec = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  sun.position.copy(sunVec).multiplyScalar(30);

  const sky = createSkyDome();
  const clouds = createCloudCards();
  const flakes = createFlakes(1200);
  scene.add(sky.mesh, clouds.group, flakes.mesh);
  skyU.uSunDir.value.copy(sunVec);
  skyU.uMoonDir.value.set(-0.35, -0.58, -0.73).normalize();
  skyU.uLightDir.value.copy(sunVec);
  skyU.uLightColor.value.set('#fff4dc');
  skyU.uFogColor.value.set(fogColor);
  skyU.uFogSunColor.value.set('#fff2cc');
  const su = sky.uniforms;
  su.uZenith.value.set('#1f64d6');
  su.uMid.value.set('#4aa0ef');
  su.uHorizon.value.set('#b8e8fa');
  su.uGround.value.set('#8ab8d4');
  su.uSunTint.value.set('#fff2cc');
  su.uSunTintAmt.value = 0.3;
  su.uSunColor.value.set('#fff6e0');
  su.uSunGlow.value = 0.65;
  su.uCloudLit.value.set('#ffffff');
  su.uCloudShade.value.set('#9dbef0');
  su.uCloudToon.value = 0.6;
  const cu = clouds.uniforms;
  cu.uLit.value.set('#ffffff');
  cu.uShade.value.set('#9dbef0');
  cu.uHaze.value.set(fogColor);
  cu.uSunColor.value.set('#fff6e0');
  cu.uCover.value = 0.55;
  cu.uToon.value = 0.6;
  const fu = flakes.uniforms;
  fu.uType.value = 0;
  fu.uAmount.value = 0.5;
  fu.uWind.value.set(2.4, 0, 1.2);
  fu.uColA.value.set('#ffd8ea');
  fu.uColB.value.set('#fff6fa');

  const p = palettes.meadow;
  vegShared.uSkyTop.value.setHex(p.skyTop);
  vegShared.uSkyHorizon.value.setHex(p.skyHorizon);
  vegShared.uFogColor.value.set(fogColor);
  vegShared.uFogDensity.value = 0.0042;
  vegShared.uSunColor.value.set('#fff4dc');
  vegShared.uSunDir.value.copy(sunVec);
  vegShared.uShadowTint.value.setHex(p.shadowTint);
  vegShared.uShadowStrength.value = p.shadowStrength * 0.4;
  vegShared.uBark.value.setHex(p.bark);
  for (const k of Object.keys(leafKinds)) {
    const c = p.kinds[k];
    const lk = leafKinds[k];
    lk.shadow.value.setHex(c[0]);
    lk.mid.value.setHex(c[1]);
    lk.light.value.setHex(c[2]);
    lk.emissive.value.setHex(c[3] ?? 0);
  }

  // meadow beyond the courtyard
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(400, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#7fbf58', roughness: 1 }),
  );
  ground.position.y = -0.32;
  ground.receiveShadow = true;
  scene.add(ground);

  const kit = (await loader.loadAsync('/architecture/inhouse_kit.glb')).scene;
  const pieces = new Map<string, THREE.Object3D>();
  for (const c of kit.children) pieces.set(c.name, c);
  const place = (name: string, x: number, y: number, z: number, rotY = 0, s = 1) => {
    const src = pieces.get(name);
    if (!src) return;
    const o = src.clone();
    o.position.set(x, y, z);
    o.rotation.set(0, rotY, 0);
    o.scale.setScalar(s);
    o.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    scene.add(o);
  };

  // paved court: 6 x 6 tiles of the kit floor, round-ish
  for (let x = -3; x < 3; x++)
    for (let z = -3; z < 3; z++) {
      const cx = x * 4 + 2;
      const cz = z * 4 + 2;
      if (Math.hypot(cx, cz) > 13.5) continue;
      place('shared_floor_4x4', cx, 0, cz);
    }
  place('dao_medallion', 0, -0.2, 0);

  // ring of columns, some broken, with the gate behind the opponent
  const N = 12;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + Math.PI / N;
    const x = Math.sin(a) * 10.6;
    const z = Math.cos(a) * 10.6;
    place(i % 5 === 2 ? 'shared_column_broken' : 'shared_column', x, 0, z, a);
  }
  place('dao_paifang', 0, -0.3, 15.5, Math.PI);
  place('dao_stone_lantern', -4.2, -0.3, 13.2);
  place('dao_stone_lantern', 4.2, -0.3, 13.2);
  place('dao_pavilion', -19, -0.3, 6, Math.PI / 2);
  place('shared_wall_ruin', 14.5, -0.3, 4, -Math.PI / 2);
  place('shared_wall_arch', 14.5, -0.3, 0, -Math.PI / 2);
  place('shared_wall_ruin', 14.5, -0.3, -4, Math.PI / 2);
  place('dao_incense_ding', 9.2, 0, -7.2);
  place('dao_stele', -9.4, 0, -6.6, 0.9);
  place('kab_armillary', -9.2, 0, 7.0);
  place('ved_deepastambha', 9.4, 0, 7.4);
  place('shared_stairs', 0, -1.5, -13.2, Math.PI);

  const [puffyA, puffyB, erd, wisteria, bush, flower] = await Promise.all([
    inhouse('tree_puffy_a'),
    inhouse('tree_puffy_b'),
    inhouse('tree_erd', { leafKind: 'erd', glowTint: 0xffdf80, glow: 0.7 }),
    inhouse('vine_wisteria', { leafKind: 'blossom' }),
    inhouse('bush_a'),
    inhouse('flower_star'),
  ]);
  const spots: [number, number, THREE.Group, number, number][] = [
    [-17, 17, puffyA, 1.5, 0.4], [18, 18, puffyB, 1.5, 2.1], [-24, -6, puffyB, 1.6, 1.2], [23, -12, puffyA, 1.5, 3.8],
    [0, 34, erd, 2.2, 0.6], [-9, 20, wisteria, 1.3, 1.5], [10, 20, wisteria, 1.25, 4.2], [-16, -18, puffyA, 1.4, 5.1],
    [15, -20, puffyB, 1.4, 2.7], [-32, 22, erd, 1.6, 0.9], [32, 14, puffyA, 1.7, 3.3], [-14, 11, bush, 1.5, 0.2],
    [14.5, 9, bush, 1.4, 1.9], [-14, -11, bush, 1.3, 4.1], [13, -14, bush, 1.4, 2.4], [-13, 4, flower, 1.6, 0.5],
    [13.4, -8, flower, 1.6, 1.8], [-6, 15, flower, 1.5, 3.1], [6, 15.5, flower, 1.5, 4.4], [-5, -15, flower, 1.5, 1.1],
  ];
  for (const [x, z, proto, s, rot] of spots) {
    const o = proto.clone(true);
    o.position.set(x, -0.35, z);
    o.scale.setScalar(s);
    o.rotation.y = rot;
    scene.add(o);
  }

  return {
    sun,
    sunVec,
    update(elapsed: number, focus: THREE.Vector3, camera: THREE.Camera) {
      skyU.uTime.value = elapsed;
      vegShared.uTime.value = elapsed;
      skyU.uCloudOffset.value.set(elapsed * 0.004, elapsed * 0.0015);
      sky.mesh.position.copy(camera.position);
      flakes.mesh.position.set(0, 0, 0);
      sun.position.copy(focus).addScaledVector(sunVec, 30);
      sun.target.position.copy(focus);
    },
  };
}
