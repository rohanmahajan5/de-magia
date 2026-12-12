import * as THREE from 'three';
import { G } from '../core/glsl';
import { Particles, rand } from '../core/particles';
import { disposeTree, STYLE_INDEX, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { clamp01, driveLight, ease, V } from './util';

export interface DissolveUniforms { uCut: { value: number }; uEdge: { value: THREE.Color }; uEdge2: { value: THREE.Color }; uEdgeW: { value: number }; uDStyle: { value: number }; uHeight: { value: number }; uGlow: { value: number } }

/**
 * Patches any MeshStandardMaterial (skinned or not) with a world-space noise dissolve that sweeps up the body.
 * Returns the uniforms to animate: uCut 0 = intact, 1 = gone.
 */
export function patchDissolve(mat: THREE.MeshStandardMaterial): DissolveUniforms {
  const u: DissolveUniforms = {
    uCut: { value: 0 }, uEdge: { value: new THREE.Color() }, uEdge2: { value: new THREE.Color() },
    uEdgeW: { value: 0.06 }, uDStyle: { value: 0 }, uHeight: { value: 1.8 }, uGlow: { value: 1 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uNoise: G.uNoise });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFxPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFxPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFxPos; uniform sampler2D uNoise; uniform float uCut, uEdgeW, uDStyle, uHeight, uGlow; uniform vec3 uEdge, uEdge2;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fxN = texture2D(uNoise, vFxPos.xy * 0.8 + vFxPos.z * 0.31).r * 0.6 + texture2D(uNoise, vFxPos.zy * 1.7).g * 0.4;
        float fxM = vFxPos.y / uHeight + (fxN - 0.5) * 0.3 - (uCut * 1.5 - 0.25);
        if (fxM < 0.0) discard;
        float fxE = 1.0 - smoothstep(0.0, uEdgeW, fxM);
        if (uDStyle > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), smoothstep(0.0, 1.0, fxE * 1.4));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uDStyle < 0.5) totalEmissiveRadiance += mix(uEdge, uEdge2, step(0.55, fxE)) * step(0.15, fxE) * 2.2 * uGlow + vec3(3.0) * step(0.85, fxE) * uGlow;
        else if (uDStyle < 1.5) totalEmissiveRadiance += (uEdge * pow(fxE, 2.0) * 3.0 + vec3(4.0) * pow(fxE, 8.0)) * uGlow;
        else totalEmissiveRadiance += uEdge2 * smoothstep(0.9, 1.0, fxE) * uGlow;`);
  };
  mat.needsUpdate = true;
  return u;
}

/** Dissolve / materialise on the mannequin with matching particles shed from the cut line. */
export function createDissolve(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const shed = new Particles({ capacity: 900, drag: 0.8, turbulence: 0.45, turbFreq: 1.5, spin: 4, size0: 1, size1: 0.3, fade: 0.5 });
  root.add(shed.mesh);
  const uniforms: DissolveUniforms[] = [];
  const restore: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
  let height = 1.8;
  if (ctx.dummy) {
    height = new THREE.Box3().setFromObject(ctx.dummy).max.y || 1.8;
    ctx.dummy.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      restore.push([m, m.material]);
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      const u = patchDissolve(mat); u.uHeight.value = height;
      uniforms.push(u); m.material = mat;
    });
  }
  let p: FxParams; let t = 0;
  return {
    object: root,
    trigger() { t = 0; },
    set(np) {
      p = np;
      for (const u of uniforms) { u.uEdge.value.set(p.color); u.uEdge2.value.set(p.color2); u.uDStyle.value = STYLE_INDEX[p.style]; u.uGlow.value = p.intensity; u.uEdgeW.value = 0.05 * p.scale; }
      const ink = p.style === 'ink';
      shed.setShape(p.style === 'radiant' ? 'petal' : p.style === 'glintstone' ? 'star' : 'dot');
      shed.setColors(ink ? '#111' : p.color2, ink ? '#111' : p.color, ink ? 1 : 1.8 * p.intensity);
      shed.u.uPBody.value = ink ? 1 : -1;
    },
    update(dt) {
      const out = ease.inOut(clamp01((t - 0.5) / 1.7)), back = ease.inOut(clamp01((t - 2.9) / 1.7));
      const cut = out - back;
      for (const u of uniforms) u.uCut.value = cut;
      const moving = (t > 0.5 && t < 2.2) || (t > 2.9 && t < 4.6);
      const y = clamp01(cut * 1.5 - 0.25) * height;
      if (moving && cut > 0.1 && cut < 0.92) {
        shed.stream(260, dt, (e) => {
          const a = rand(Math.PI * 2), r = rand(0.05, 0.38);
          e.pos.set(Math.cos(a) * r, y + rand(-0.12, 0.12), Math.sin(a) * r);
          e.vel.set(Math.cos(a) * rand(0.2, 1), rand(0.6, 2.2), Math.sin(a) * rand(0.2, 1));
          e.life = rand(0.8, 1.8); e.size = rand(0.06, 0.18) * p.scale;
        });
        driveLight(ctx, V(0, y, 0.8), p.color, 14 * p.intensity);
      }
      t += dt;
    },
    dispose() { for (const [m, mat] of restore) { (m.material as THREE.Material).dispose(); m.material = mat; } disposeTree(root); },
  };
}

export const dissolve: EffectDef = {
  id: 'dissolve', name: 'Dissolve / materialise', category: 'Mesh',
  blurb: 'onBeforeCompile patch for any standard material (works on skinned meshes): world-space noise cut sweeping upward, emissive edge band, particles shed from the cut line.',
  ref: 'Genshin character swap / defeat (body breaks into bright motes from an edge line); ER enemy death and summon fade (gold-white ember edge).',
  period: 5.2, dummy: true,
  camera: { pos: [2.2, 1.8, 4.6], target: [0, 1.0, 0] },
  defaults: { style: 'glintstone', color: '#ffb637', color2: '#fff1c2', scale: 1, intensity: 1 },
  palettes: { radiant: ['#37c8ff', '#f4b8ff'], glintstone: ['#ffb637', '#fff1c2'], ink: ['#15151c', '#d8402a'] },
  create: createDissolve,
};
