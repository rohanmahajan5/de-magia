import * as THREE from 'three';
import { Particles, rand } from '../core/particles';
import { DISTORT_LAYER, distortMaterial } from '../core/post';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, makeOrb, makeRing, makeWall, V } from './util';

/** Ground shockwave: two ground rings, a rising wall of light, rolling dust (flipbook), thrown shards and a refraction ring. */
export function createShockwave(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const ring = makeRing(1), ring2 = makeRing(1);
  for (const r of [ring, ring2]) { r.rotation.x = -Math.PI / 2; r.position.y = 0.03; }
  ring2.position.y = 0.05;
  const wall = makeWall(3, 0.9, 1.2);
  const flash = makeOrb(1); flash.position.y = 0.4;
  const dust = new Particles({ capacity: 160, shape: 'flipbook', map: ctx.assets.wisp, grid: 8, loopFrames: true, drag: 2.2, size0: 0.5, size1: 1.6, body: 1, fade: 0.3 });
  const chunks = new Particles({ capacity: 160, drag: 0.8, gravity: V(0, -14, 0), spin: 8, size1: 0.7, fade: 0.8 });
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), distortMaterial(
    'vec2 q = vUv * 2.0 - 1.0; float d = length(q); float w = (d - uR) / 0.12; off = normalize(vDir + 1e-5) * exp(-w * w) * 0.035 * smoothstep(1.0, 0.8, d);',
    { uR: { value: 0 } }));
  lens.rotation.x = -Math.PI / 2; lens.position.y = 0.3; lens.layers.set(DISTORT_LAYER);
  root.add(ring, ring2, wall, dust.mesh, chunks.mesh, flash, lens);
  let p: FxParams; let t = 99;
  return {
    object: root,
    trigger() {
      t = 0; const s = p.scale;
      dust.burst(70, (e) => {
        const a = rand(Math.PI * 2), r = rand(0.5, 1.2) * s;
        e.pos.set(Math.cos(a) * r, rand(0.2, 0.5), Math.sin(a) * r);
        e.vel.set(Math.cos(a), 0.06, Math.sin(a)).multiplyScalar(rand(7, 13) * s);
        e.life = rand(0.9, 1.6); e.size = rand(1.6, 3) * s;
      });
      chunks.burst(90, (e) => {
        const a = rand(Math.PI * 2), r = rand(0.3, 1.5) * s;
        e.pos.set(Math.cos(a) * r, 0.1, Math.sin(a) * r);
        e.vel.set(Math.cos(a) * rand(1, 5), rand(4, 11), Math.sin(a) * rand(1, 5)).multiplyScalar(s);
        e.life = rand(0.7, 1.3); e.size = rand(0.08, 0.26) * s;
      });
    },
    set(np) {
      p = np;
      for (const m of [ring.material, ring2.material, wall.material, flash.material]) applyParams(m, p);
      const ink = p.style === 'ink';
      dust.setColors(ink ? '#2a2a30' : new THREE.Color(p.color).lerp(new THREE.Color('#ffffff'), 0.75), ink ? '#55555c' : '#ffffff', ink ? 1 : 0.95);
      dust.u.uOpacity.value = ink ? 0.8 : 0.55;
      chunks.setShape(p.style === 'radiant' ? 'petal' : p.style === 'glintstone' ? 'shard' : 'dot');
      chunks.setColors(ink ? '#111' : p.color2, ink ? '#111' : p.color, 1.6 * p.intensity);
      chunks.u.uPBody.value = ink ? 1 : -1;
    },
    update(dt) {
      const s = p.scale, k = clamp01(t / 0.9), k2 = clamp01((t - 0.12) / 0.9);
      const R = 16 * s;
      ring.scale.setScalar(R); ring2.scale.setScalar(R);
      ring.material.uniforms.uRadius.value = 0.04 + 0.9 * ease.out3(k); ring.material.uniforms.uWidth.value = 0.11;
      ring.material.uniforms.uOpacity.value = k < 1 ? 1 - k * k * k : 0;
      ring2.material.uniforms.uRadius.value = 0.04 + 0.8 * ease.out3(k2); ring2.material.uniforms.uWidth.value = 0.05;
      ring2.material.uniforms.uOpacity.value = k2 > 0 && k2 < 1 ? 0.8 * (1 - k2) : 0;
      const wr = (0.04 + 0.9 * ease.out3(k)) * R * 0.5;
      wall.scale.set(wr, (2.6 - 1.8 * k) * s, wr);
      wall.material.uniforms.uOpacity.value = k < 1 ? (1 - k) * 0.9 : 0;
      const f = clamp01(t / 0.3);
      flash.material.uniforms.uScale.value = s * (2 + 7 * ease.out3(f));
      flash.material.uniforms.uOpacity.value = f < 1 ? 1 - f : 0;
      lens.scale.setScalar(R); lens.material.uniforms.uR.value = 0.04 + 0.9 * ease.out3(k);
      lens.material.uniforms.uAmount.value = k < 1 ? 1 - k : 0;
      if (t < 0.5) driveLight(ctx, V(0, 1, 0), p.color, 70 * p.intensity * (1 - t / 0.5));
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const shockwave: EffectDef = {
  id: 'shockwave', name: 'Ground shockwave', category: 'Combat',
  blurb: 'Two shader ground rings, rising wall of light, rolling flipbook dust, thrown debris, refraction ring on the distortion layer.',
  ref: 'ER Waves of Gold / Wrath of Gold (golden wall racing outward, spark fringe); Genshin plunge attacks and bursts (clean toothed ring, bright fill).',
  period: 2.2,
  camera: { pos: [7, 6, 12], target: [0, 0.8, 0] },
  defaults: { style: 'glintstone', color: '#ffc23a', color2: '#fff3c4', scale: 1, intensity: 1 },
  palettes: { radiant: ['#22b8ff', '#d4f6ff'], glintstone: ['#ffc23a', '#fff3c4'], ink: ['#17171d', '#d8402a'] },
  create: createShockwave,
};
