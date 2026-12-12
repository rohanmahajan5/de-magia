import * as THREE from 'three';
import { fxMaterial, UV_VERT } from '../core/glsl';
import { Particles, rand, randDir } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, makeOrb, makeRing, V } from './util';

const ARC_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uPhase;
varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float d = length(p), ang = atan(p.y, p.x) / TAU + 0.5;
  float line = smoothstep(0.035, 0.012, abs(d - 0.86));
  float dash = step(0.35, fract(ang * 3.0 + uPhase));
  float ticks = step(0.6, fract(ang * 48.0)) * smoothstep(0.03, 0.0, abs(d - 0.76) - 0.025);
  float inner = smoothstep(0.02, 0.006, abs(d - 0.62)) * step(0.5, fract(ang * 2.0 - uPhase * 1.7));
  float a = line * dash + ticks * 0.7 + inner;
  if (uStyle > 1.5) a *= smoothstep(0.2, 0.5, nz(vec2(ang * 2.0, d)).b + 0.25);
  vec3 c = mix(uColor, uColor2, inner) * uIntensity * 1.6;
  if (uStyle > 0.5 && uStyle < 1.5) c += vec3(1.5) * line * dash * pow(nz(vec2(ang * 6.0, uTime * 0.4)).g, 4.0) * 3.0;
  if (uStyle > 1.5) c = uColor * 0.15;
  gl_FragColor = fx(c, a * uOpacity, uStyle > 1.5 ? 1.0 : uBody);
}`;

/** Charge-up: particles pulled into a growing core, three gyroscope arcs, then a release flash. */
export function createCharge(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const at = V(0, 1.45, 0.9);
  const core = makeOrb(1);
  core.position.copy(at);
  const inflow = new Particles({ capacity: 500, attract: 1, stretch: 0.12, shape: 'streak', size0: 1, size1: 0.3, fade: 0.9 });
  inflow.u.uTarget.value = at;
  const motes = new Particles({ capacity: 300, attract: 1, shape: 'star', spin: 2, size0: 1, size1: 0.4, fade: 0.9 });
  motes.u.uTarget.value = at;
  const arcs: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fxMaterial({ vertexShader: UV_VERT, fragmentShader: ARC_FRAG, uniforms: fxUniforms({ uPhase: { value: i * 0.3 } }) }));
    m.position.copy(at); m.renderOrder = 4;
    arcs.push(m); root.add(m);
  }
  const flash = makeRing(1);
  flash.position.copy(at);
  root.add(inflow.mesh, motes.mesh, core, flash);
  let p: FxParams; let t = 0; const dur = 2.0, rel = 0.5; const tmp = V();
  return {
    object: root,
    trigger() { t = 0; },
    set(np) {
      p = np;
      for (const m of [core.material, flash.material, ...arcs.map((a) => a.material)]) applyParams(m, p);
      inflow.setColors(p.style === 'ink' ? '#141414' : p.color, p.style === 'ink' ? '#141414' : '#ffffff', 1.8 * p.intensity);
      inflow.u.uPBody.value = motes.u.uPBody.value = p.style === 'ink' ? 1 : -1;
      motes.setShape(p.style === 'radiant' ? 'star' : p.style === 'glintstone' ? 'shard' : 'dot');
      motes.setColors(p.color2, p.color, 1.8 * p.intensity);
    },
    update(dt) {
      const k = clamp01(t / dur), r = clamp01((t - dur) / rel);
      const s = p.scale;
      const grow = ease.inOut(k) * (1 - r) + (r > 0 ? (1 - r) * 0.6 : 0);
      core.material.uniforms.uScale.value = s * (0.35 + 1.5 * grow) * (1 + 0.06 * Math.sin(t * 40) * k) + s * 3 * Math.sin(Math.min(r, 1) * Math.PI) * 0.6;
      core.material.uniforms.uOpacity.value = r < 1 ? 1 : 0;
      arcs.forEach((a, i) => {
        const sz = s * (2.6 - 1.1 * ease.out3(k)) * (1 + r * 1.5);
        a.scale.setScalar(sz);
        a.rotation.set(0.5 + i * 1.1 + t * (0.6 + i * 0.3) * (1 + 2 * k), t * (1.1 - i * 0.5) * (1 + 2 * k), i * 2.1);
        a.material.uniforms.uPhase.value = t * (0.4 + i * 0.2);
        a.material.uniforms.uOpacity.value = Math.min(1, k * 4) * (1 - r);
      });
      if (k < 0.95) {
        const rate = 40 + 220 * k;
        inflow.stream(rate, dt, (e) => {
          randDir(tmp).multiplyScalar(rand(1.6, 3.2) * s); tmp.y = Math.abs(tmp.y) * 0.7 - 0.4;
          e.pos.copy(at).add(tmp); e.vel.set(-tmp.z, rand(-0.5, 0.5), tmp.x).multiplyScalar(0.8);
          e.life = rand(0.35, 0.7); e.size = rand(0.05, 0.1) * s;
        });
        motes.stream(rate * 0.3, dt, (e) => {
          randDir(tmp).multiplyScalar(rand(1.2, 2.6) * s);
          e.pos.copy(at).add(tmp); e.vel.set(-tmp.z, 0.4, tmp.x).multiplyScalar(1.2);
          e.life = rand(0.5, 0.9); e.size = rand(0.12, 0.26) * s;
        });
      }
      flash.lookAt(ctx.camera.position);
      flash.scale.setScalar(7 * s);
      flash.material.uniforms.uRadius.value = 0.05 + 0.85 * ease.out5(r);
      flash.material.uniforms.uWidth.value = 0.1;
      flash.material.uniforms.uOpacity.value = r > 0 && r < 1 ? 1 - r : 0;
      if (r < 1) driveLight(ctx, at, p.color, (6 + 30 * k) * p.intensity * (r > 0 ? 1.5 : 1));
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const charge: EffectDef = {
  id: 'charge', name: 'Charge-up', category: 'Combat',
  blurb: 'Attracted GPU streaks and motes converge on a swelling core inside three gyroscope arcs, then release.',
  ref: 'ER Glintstone Cometshard / Great Glintstone Shard cast (knot of light above the staff, floor lit teal); Genshin charged-attack gathers.',
  period: 2.9, dummy: true,
  camera: { pos: [3.2, 2.2, 5.2], target: [0, 1.4, 0.5] },
  defaults: { style: 'glintstone', color: '#3fe0d0', color2: '#d9fff6', scale: 1, intensity: 1 },
  palettes: { radiant: ['#a45bff', '#ffd1ff'], glintstone: ['#3fe0d0', '#d9fff6'], ink: ['#1a1a2a', '#e8452e'] },
  create: createCharge,
};
