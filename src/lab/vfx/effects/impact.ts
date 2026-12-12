import * as THREE from 'three';
import { Particles, rand, randDir } from '../core/particles';
import { DISTORT_LAYER, distortMaterial } from '../core/post';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, makeBurst, makeOrb, makeRing, V } from './util';

/** Impact burst: flash, flipbook fireball, expanding ring, velocity-stretched sparks, style debris and a refraction pulse. */
export function createImpact(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const at = V(0, 1.5, 0);
  const flash = makeOrb(1), burst = makeBurst(ctx.assets.burst, 1), ring = makeRing(1), ring2 = makeRing(1);
  for (const m of [flash, burst, ring, ring2]) m.position.copy(at);
  const sparks = new Particles({ capacity: 300, shape: 'streak', stretch: 0.3, drag: 3.2, gravity: V(0, -5, 0), fade: 0.5 });
  const debris = new Particles({ capacity: 200, drag: 1.6, gravity: V(0, -6, 0), spin: 6, size1: 0.6, fade: 0.7 });
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), distortMaterial(
    'float f = pow(1.0 - abs(dot(vN, vV)), 1.5); off = normalize(vDir + 1e-5) * f * (1.0 - f) * 0.04;'));
  lens.layers.set(DISTORT_LAYER); lens.position.copy(at);
  root.add(burst, ring, ring2, sparks.mesh, debris.mesh, flash, lens);
  let p: FxParams; let t = 99;
  return {
    object: root,
    trigger() {
      t = 0;
      const s = p.scale;
      sparks.burst(110, (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(4, 16) * s); e.life = rand(0.25, 0.7); e.size = rand(0.04, 0.1) * s; });
      debris.burst(p.style === 'ink' ? 30 : 55, (e) => { e.pos.copy(at); randDir(e.vel).multiplyScalar(rand(1.5, 7) * s); e.vel.y += 2; e.life = rand(0.6, 1.3); e.size = rand(0.1, 0.3) * s; });
    },
    set(np) {
      p = np;
      for (const m of [flash.material, burst.material, ring.material, ring2.material]) applyParams(m, p);
      sparks.setColors('#ffffff', p.style === 'ink' ? '#111111' : p.color, 2.2 * p.intensity);
      sparks.u.uPBody.value = debris.u.uPBody.value = p.style === 'ink' ? 1 : -1;
      debris.setShape(p.style === 'radiant' ? 'petal' : p.style === 'glintstone' ? 'shard' : 'dot');
      debris.setColors(p.style === 'ink' ? '#161616' : p.color2, p.style === 'ink' ? '#161616' : p.color, 1.5 * p.intensity);
    },
    update(dt) {
      const s = p.scale;
      const k = clamp01(t / 0.75), f = clamp01(t / 0.16);
      flash.material.uniforms.uScale.value = s * (1.2 + 3.2 * ease.out3(f));
      flash.material.uniforms.uOpacity.value = t < 0.3 ? 1 - clamp01((t - 0.06) / 0.24) : 0;
      burst.material.uniforms.uScale.value = s * (2.6 + 2.0 * ease.out3(k));
      burst.material.uniforms.uFrame.value = k * 63;
      burst.visible = k < 1;
      const r = clamp01(t / 0.5), r2 = clamp01((t - 0.08) / 0.6);
      ring.lookAt(ctx.camera.position); ring2.lookAt(ctx.camera.position);
      ring.scale.setScalar(5.5 * s); ring2.scale.setScalar(7.5 * s);
      ring.material.uniforms.uRadius.value = 0.08 + 0.8 * ease.out5(r); ring.material.uniforms.uWidth.value = 0.14 * (1 - r) + 0.02;
      ring.material.uniforms.uOpacity.value = t < 0.5 ? 1 - r * r : 0;
      ring2.material.uniforms.uRadius.value = 0.05 + 0.85 * ease.out3(r2); ring2.material.uniforms.uWidth.value = 0.05;
      ring2.material.uniforms.uOpacity.value = r2 > 0 && r2 < 1 ? (1 - r2) * 0.7 : 0;
      lens.scale.setScalar(s * (0.6 + 4.5 * ease.out3(r)));
      lens.material.uniforms.uAmount.value = t < 0.5 ? (1 - r) * 1.2 : 0;
      if (t < 0.4) driveLight(ctx, at, p.color, 60 * p.intensity * (1 - t / 0.4));
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const impact: EffectDef = {
  id: 'impact', name: 'Impact burst', category: 'Combat',
  blurb: 'Flash, generated 64-frame explosion flipbook, two shock rings, stretched sparks, petals/shards, screen refraction pulse.',
  ref: 'ER Carian Grandeur / Loretta\'s Greatbow impact (white core, blue needle rays, glitter); Genshin elemental-skill hits (hard two-tone shapes, petal debris).',
  period: 1.7,
  camera: { pos: [3.5, 2.4, 8], target: [0, 1.5, 0] },
  defaults: { style: 'radiant', color: '#ff7a1a', color2: '#ffd84a', scale: 1, intensity: 1 },
  palettes: { radiant: ['#ff7a1a', '#ffd84a'], glintstone: ['#4aa8ff', '#cfe8ff'], ink: ['#181820', '#e8452e'] },
  create: createImpact,
};
