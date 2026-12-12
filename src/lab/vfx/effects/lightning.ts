import * as THREE from 'three';
import { Particles, rand, randDir } from '../core/particles';
import { Ribbon } from '../core/trail';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, makeOrb, makeRing, V } from './util';

/** Midpoint-displaced polyline from a to b. */
function bolt(a: THREE.Vector3, b: THREE.Vector3, jitter: number, depth: number): THREE.Vector3[] {
  let pts = [a.clone(), b.clone()];
  for (let d = 0; d < depth; d++) {
    const next: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const m = pts[i].clone().lerp(pts[i + 1], rand(0.35, 0.65));
      m.x += rand(-jitter, jitter); m.z += rand(-jitter, jitter); m.y += rand(-jitter, jitter) * 0.3;
      next.push(pts[i], m);
    }
    next.push(pts[pts.length - 1]);
    pts = next; jitter *= 0.52;
  }
  return pts;
}

/** Lightning strike: re-generated jagged ribbons (main bolt + forks), ground flash, ring and sparks. */
export function createLightning(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const main = new Ribbon(96), glow = new Ribbon(96);
  const forks = [new Ribbon(32), new Ribbon(32), new Ribbon(32), new Ribbon(32)];
  for (const r of [main, glow, ...forks]) { r.u.uTaper.value = 0; root.add(r.mesh); }
  const flash = makeOrb(1), ring = makeRing(1);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; flash.position.y = 1.0;
  const sparks = new Particles({ capacity: 400, shape: 'streak', stretch: 0.3, drag: 2.5, gravity: V(0, -9, 0) });
  root.add(flash, ring, sparks.mesh);
  let p: FxParams; let t = 99; let strikes = 0;
  const top = V(0.5, 14, -1), hitp = V(0, 0, 0);
  const strike = () => {
    const s = p.scale;
    const line = bolt(top, hitp, 1.6 * s, 6);
    main.setPoints(line); glow.setPoints(line);
    forks.forEach((f) => {
      const i = Math.floor(rand(6, line.length - 12));
      const end = line[i].clone().add(V(rand(-3, 3), rand(-3.5, -1), rand(-2, 2)).multiplyScalar(s));
      f.setPoints(bolt(line[i], end, 0.6 * s, 4));
    });
    sparks.burst(60, (e) => { e.pos.set(0, 0.1, 0); randDir(e.vel).multiplyScalar(rand(3, 12) * s); e.vel.y = Math.abs(e.vel.y) + 2; e.life = rand(0.3, 0.8); e.size = rand(0.04, 0.1) * s; });
  };
  return {
    object: root,
    trigger() { t = 0; strikes = 0; },
    set(np) {
      p = np;
      for (const m of [main.material, glow.material, flash.material, ring.material, ...forks.map((f) => f.material)]) applyParams(m, p);
      const s = p.scale;
      main.u.uWidth.value = (p.style === 'radiant' ? 0.5 : p.style === 'ink' ? 0.45 : 0.3) * s;
      glow.u.uWidth.value = 2.2 * s; glow.u.uStyle.value = 1;
      forks.forEach((f) => { f.u.uWidth.value = main.u.uWidth.value * 0.5; });
      sparks.setColors(p.style === 'ink' ? '#111' : '#ffffff', p.style === 'ink' ? '#111' : p.color, 2.5 * p.intensity);
      sparks.u.uPBody.value = p.style === 'ink' ? 1 : -1;
    },
    update(dt) {
      const s = p.scale;
      if ((strikes === 0 && t >= 0) || (strikes === 1 && t > 0.09) || (strikes === 2 && t > 0.2)) { strikes++; strike(); }
      const since = t - [0, 0, 0.09, 0.2][strikes];
      const vis = t < 0.55 ? Math.exp(-since * (strikes === 3 ? 7 : 3)) : 0;
      main.u.uOpacity.value = vis; glow.u.uOpacity.value = p.style === 'ink' ? 0 : vis * 0.35;
      forks.forEach((f, i) => { f.u.uOpacity.value = vis * (i < strikes + 1 ? 0.8 : 0); });
      const k = clamp01(t / 0.6);
      flash.material.uniforms.uScale.value = s * (1.5 + 3 * ease.out3(clamp01(t / 0.2)));
      flash.material.uniforms.uOpacity.value = t < 0.5 ? 1 - clamp01(t / 0.5) : 0;
      ring.scale.setScalar(10 * s);
      ring.material.uniforms.uRadius.value = 0.05 + 0.85 * ease.out5(k); ring.material.uniforms.uWidth.value = 0.1;
      ring.material.uniforms.uOpacity.value = k < 1 ? 1 - k : 0;
      if (t < 0.5) driveLight(ctx, V(0, 2, 0), p.color, 90 * p.intensity * vis);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const lightning: EffectDef = {
  id: 'lightning', name: 'Lightning strike', category: 'Combat',
  blurb: 'Midpoint-displacement bolts rebuilt three times per strike on camera-facing ribbons, with forks, wide glow strip, ground ring and sparks.',
  ref: 'ER Ancient Dragons\' Lightning Strike / Thunderbolt (thin gold-red bolt, long afterglow); Genshin Electro (Raiden, Keqing: thick violet bolt with white core).',
  period: 1.6,
  camera: { pos: [5, 2.5, 13], target: [0, 4.5, 0] },
  defaults: { style: 'radiant', color: '#a04bff', color2: '#f0d8ff', scale: 1, intensity: 1 },
  palettes: { radiant: ['#a04bff', '#f0d8ff'], glintstone: ['#ffb02e', '#ff5a2a'], ink: ['#15151c', '#d8402a'] },
  create: createLightning,
};
