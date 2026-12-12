// Stock three.js water addons, dropped into the same shore scene for a like-for-like comparison.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { Water as Water2 } from 'three/addons/objects/Water2.js';
import { buildEnv, loadTex, makeRock, makeTerrain, PALETTES } from '../env';
import { Ctx, DemoDef, DemoInstance, disposeScene } from '../types';
import { shoreHeight } from './inhouse';

function baseScene() {
  const scene = new THREE.Scene();
  const env = buildEnv(scene, PALETTES.teyvat);
  scene.add(makeTerrain({ size: 220, segs: 220, height: shoreHeight, waterY: 0, env, caustics: 0.45 }));
  ([[-6, -5, 1.6], [-2.5, -7.5, 0.9], [9, -9, 2.4], [14, -3, 1.1], [-18, -10, 2.0], [3, 3, 1.2]] as const).forEach(([x, z, r], i) => {
    const rock = makeRock(r, i * 3.7 + 1, env, 0);
    rock.position.set(x, shoreHeight(x, z) + r * 0.15, z); rock.rotation.y = i * 1.9; scene.add(rock);
  });
  return { scene, env };
}
const plain = (scene: THREE.Scene, update: (dt: number) => void): DemoInstance => ({
  scene, update, render: (r, c) => r.render(scene, c), dispose: () => disposeScene(scene),
});

export const addonDemos: DemoDef[] = [
  {
    id: 'three-water', title: 'three.js Water (ocean)', kind: 'three.js addon',
    blurb: 'examples/jsm/objects/Water.js: planar mirror reflection + scrolling normal map + sun specular. Opaque: no depth colour, no refraction, no shore treatment.',
    camera: { pos: [-13, 3.4, 9], target: [6, 0, -9] },
    create(ctx: Ctx) {
      const { scene, env } = baseScene();
      const water = new Water(new THREE.PlaneGeometry(1800, 1800), {
        textureWidth: 1024, textureHeight: 1024, waterNormals: loadTex('three_waternormals.jpg'),
        sunDirection: env.sunDir.clone(), sunColor: 0xffffff, waterColor: 0x0a78c8, distortionScale: 3.7, fog: true,
      });
      water.rotation.x = -Math.PI / 2;
      scene.add(water);
      const u = water.material.uniforms;
      u.size.value = 4;
      ctx.gui.add(u.distortionScale, 'value', 0, 8).name('distortion');
      ctx.gui.add(u.size, 'value', 0.1, 10).name('wave size');
      ctx.gui.addColor({ c: '#0a78c8' }, 'c').name('water colour').onChange((v: string) => u.waterColor.value.set(v));
      return plain(scene, (dt) => { u.time.value += dt * 0.6; });
    },
  },
  {
    id: 'three-water2', title: 'three.js Water2 (flow)', kind: 'three.js addon',
    blurb: 'examples/jsm/objects/Water2.js: planar reflection + refraction passes blended by Fresnel, two normal maps advected along a flow direction. Clear water, but no depth colour or foam.',
    camera: { pos: [-13, 3.4, 9], target: [6, 0, -9] },
    create(ctx: Ctx) {
      const { scene } = baseScene();
      const water = new Water2(new THREE.PlaneGeometry(600, 600), {
        color: 0x9fe8ff, scale: 60, flowDirection: new THREE.Vector2(0.6, 0.4), flowSpeed: 0.04, reflectivity: 0.25,
        textureWidth: 1024, textureHeight: 1024,
        normalMap0: loadTex('three_Water_1_M_Normal.jpg'), normalMap1: loadTex('three_Water_2_M_Normal.jpg'),
      });
      water.rotation.x = -Math.PI / 2;
      scene.add(water);
      const u = (water.material as THREE.ShaderMaterial).uniforms;
      ctx.gui.add(u.reflectivity, 'value', 0, 1).name('reflectivity');
      ctx.gui.add(u.config.value, 'w', 1, 200).name('scale');
      ctx.gui.addColor({ c: '#9fe8ff' }, 'c').name('tint').onChange((v: string) => u.color.value.set(v));
      return plain(scene, () => {});
    },
  },
];
