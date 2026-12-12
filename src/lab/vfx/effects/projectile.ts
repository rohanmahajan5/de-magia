import * as THREE from 'three';
import { Particles, rand, randDir } from '../core/particles';
import { Ribbon } from '../core/trail';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, driveLight, makeBurst, makeOrb, sparkShape, V } from './util';

/** Spell projectile: glowing head, camera-facing ribbon tail, GPU particle wake, small burst on arrival. */
export function createProjectile(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const head = makeOrb(1.2);
  const tail = new Ribbon(40);
  const wake = new Particles({ capacity: 600, drag: 2.5, turbulence: 0.15, turbFreq: 3, size1: 0, spin: 3 });
  const hit = new Particles({ capacity: 200, drag: 3, gravity: V(0, -4, 0), stretch: 0.25, shape: 'streak' });
  const burst = makeBurst(ctx.assets.burst, 2.4);
  burst.visible = false;
  root.add(tail.mesh, wake.mesh, hit.mesh, burst, head);
  let p: FxParams; let t = 99; const dur = 1.25;
  const from = V(-6.5, 1.5, 0), to = V(6.5, 1.5, 0), pos = V(), tmp = V();
  let speed = 1;
  return {
    object: root,
    trigger() { t = 0; tail.reset(from); head.visible = true; burst.visible = false; },
    set(np) {
      p = np; speed = Number(np.speed ?? 1);
      for (const m of [head.material, tail.material, burst.material]) applyParams(m, p);
      head.material.uniforms.uScale.value = 2.4 * p.scale;
      burst.material.uniforms.uScale.value = 2.6 * p.scale;
      tail.u.uWidth.value = (p.style === 'glintstone' ? 0.7 : 0.6) * p.scale;
      wake.setShape(sparkShape(p.style)); wake.setColors(p.style === 'ink' ? '#111' : p.color2, p.color, p.style === 'ink' ? 1 : 1.6 * p.intensity);
      wake.u.uPBody.value = p.style === 'ink' ? 1 : -1;
      hit.setColors('#ffffff', p.color, 2 * p.intensity);
    },
    update(dt) {
      const k = t / (dur / speed);
      if (k < 1) {
        pos.lerpVectors(from, to, k);
        pos.y += Math.sin(k * Math.PI * 3) * 0.12; pos.z += Math.cos(k * Math.PI * 2.5) * 0.25;
        head.position.copy(pos);
        if (dt > 0) tail.push(pos);
        wake.stream(p.style === 'ink' ? 60 : 130, dt, (e) => {
          e.pos.copy(pos).add(randDir(tmp).multiplyScalar(0.12 * p.scale));
          randDir(e.vel).multiplyScalar(rand(0.2, 1.2)).x -= 2.5;
          e.life = rand(0.35, 0.9); e.size = rand(0.12, 0.32) * p.scale;
        });
        driveLight(ctx, pos, p.color, 14 * p.intensity);
        if ((t + dt) / (dur / speed) >= 1) {
          head.visible = false; burst.visible = true; burst.position.copy(to);
          hit.burst(60, (e) => { e.pos.copy(to); randDir(e.vel).multiplyScalar(rand(2, 8)); e.vel.x -= 3; e.life = rand(0.3, 0.7); e.size = rand(0.05, 0.12) * p.scale; });
        }
      } else {
        const b = (t - dur / speed) / 0.6;
        burst.material.uniforms.uFrame.value = b * 63;
        if (b > 1) burst.visible = false;
        if (dt > 0) tail.push(to);
      }
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const projectile: EffectDef = {
  id: 'projectile', name: 'Spell projectile', category: 'Combat',
  blurb: 'Billboard shader head, camera-facing ribbon tail, GPU particle wake, flipbook pop on arrival.',
  ref: 'ER Glintstone Pebble / Cometshard (white-hot point, teal light, shard wake); Genshin catalyst normal attacks (flat bright orb, star flare).',
  period: 2.1,
  loopPeriod: (p) => 1.25 / Number(p.speed ?? 1) + 0.85,
  camera: { pos: [0, 2.2, 9], target: [0, 1.4, 0] },
  defaults: { style: 'glintstone', color: '#39d0ff', color2: '#b8fff4', scale: 1, intensity: 1, speed: 1 },
  palettes: { radiant: ['#ff8a2a', '#ffe36b'], glintstone: ['#39d0ff', '#b8fff4'], ink: ['#1c2a4a', '#ff4a3a'] },
  extra: [{ key: 'speed', label: 'Speed', type: 'range', min: 0.4, max: 2.5, step: 0.05 }],
  create: createProjectile,
};
