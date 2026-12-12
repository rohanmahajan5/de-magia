import * as THREE from 'three';
import { fxMaterial, UV_VERT } from '../core/glsl';
import { Particles, rand } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, driveLight, fxUniforms, makeWall, V } from './util';

const SWIRL = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity;
varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float d = length(p), ang = atan(p.y, p.x) / TAU;
  vec3 n = nz(vec2(ang * 2.0 + d * 1.2 - uTime * 0.25, d * 0.9 - uTime * 0.18));
  float edge = smoothstep(1.0, 0.8, d);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float s = smoothstep(0.5, 0.56, n.b + (1.0 - d) * 0.35);
    float rim = smoothstep(0.03, 0.01, abs(d - 0.82)) + smoothstep(0.02, 0.005, abs(d - 0.9)) * step(0.5, fract(ang * 24.0 + uTime * 0.2));
    a = max(s * 0.8 * edge, rim);
    c = mix(uColor, uColor2, s * (1.0 - d)) * uIntensity * 1.3; c = mix(c, vec3(2.0), rim * 0.7);
  } else if (uStyle < 1.5) {
    a = (pow(n.b, 2.0) * 1.8 * (1.0 - d) + exp(-d * d * 5.0) * 0.5) * edge;
    c = uColor * uIntensity * 1.5 + vec3(1.5) * pow(n.b, 5.0) * 3.0; body *= 0.35;
  } else {
    a = smoothstep(0.42, 0.6, n.b + (1.0 - d) * 0.3) * edge * 0.9; c = uColor * 0.13; body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Character aura: ground swirl, two counter-flowing columns of streaks, style particles rising around the body. */
export function createAura(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const swirl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fxMaterial({ vertexShader: UV_VERT, fragmentShader: SWIRL, uniforms: fxUniforms() }));
  swirl.rotation.x = -Math.PI / 2; swirl.position.y = 0.04; swirl.renderOrder = 2;
  const outer = makeWall(2, 0.5, 1.3), inner = makeWall(3, 0.9, 2.2);
  const rise = new Particles({ capacity: 500, drag: 0.5, turbulence: 0.35, turbFreq: 1.5, spin: 3, size0: 0.4, size1: 1, fade: 0.6 });
  const streaks = new Particles({ capacity: 300, shape: 'streak', stretch: 0.5, drag: 0.1, size1: 0.3 });
  root.add(swirl, outer, inner, rise.mesh, streaks.mesh);
  let p: FxParams; let pulse = 0;
  return {
    object: root,
    trigger() { pulse = 1; },
    set(np) {
      p = np;
      for (const m of [swirl.material, outer.material, inner.material]) applyParams(m, p);
      const ink = p.style === 'ink';
      rise.setShape(p.style === 'radiant' ? 'petal' : p.style === 'glintstone' ? 'shard' : 'dot');
      rise.setColors(ink ? '#141414' : p.color2, ink ? '#141414' : p.color, ink ? 1 : 1.5 * p.intensity);
      streaks.setColors(ink ? '#141414' : '#ffffff', ink ? '#141414' : p.color, 1.6 * p.intensity);
      rise.u.uPBody.value = streaks.u.uPBody.value = ink ? 1 : -1;
    },
    update(dt) {
      const s = p.scale, b = 1 + pulse * 0.8;
      swirl.scale.setScalar(4.2 * s * b);
      outer.scale.set(1.15 * s * b, 3.4 * s * b, 1.15 * s * b);
      inner.scale.set(0.7 * s, 2.6 * s * b, 0.7 * s);
      outer.material.uniforms.uOpacity.value = 0.4 + pulse * 0.4; inner.material.uniforms.uOpacity.value = 0.3 + pulse * 0.4;
      rise.stream(45 + 200 * pulse, dt, (e) => {
        const a = rand(Math.PI * 2), r = rand(0.5, 1.4) * s;
        e.pos.set(Math.cos(a) * r, rand(0, 0.4), Math.sin(a) * r);
        e.vel.set(-Math.sin(a) * 0.8, rand(0.8, 2.2) * b, Math.cos(a) * 0.8);
        e.life = rand(1.2, 2.2); e.size = rand(0.1, 0.24) * s;
      });
      streaks.stream(30 + 150 * pulse, dt, (e) => {
        const a = rand(Math.PI * 2), r = rand(0.6, 1.1) * s;
        e.pos.set(Math.cos(a) * r, 0, Math.sin(a) * r); e.vel.set(0, rand(3, 6) * b, 0);
        e.life = rand(0.4, 0.8); e.size = rand(0.04, 0.08) * s;
      });
      driveLight(ctx, V(0, 1.2, 0.8), p.color, (8 + 30 * pulse) * p.intensity);
      pulse = Math.max(0, pulse - dt * 1.4);
    },
    dispose() { disposeTree(root); },
  };
}

export const aura: EffectDef = {
  id: 'aura', name: 'Aura / buff', category: 'Defence',
  blurb: 'Polar-noise ground swirl, two scrolling light columns, petals / shards / ink flecks spiralling up. Trigger = flare pulse.',
  ref: 'ER Golden Vow / Flame, Grant Me Strength (short column of light and rising sparks at the feet); Genshin Nahida / Bennett fields (leaf petals, bright ring).',
  period: 3, dummy: true,
  camera: { pos: [3.2, 2.6, 6.5], target: [0, 1.3, 0] },
  defaults: { style: 'radiant', color: '#5fd13a', color2: '#eaffb0', scale: 1, intensity: 1 },
  palettes: { radiant: ['#5fd13a', '#eaffb0'], glintstone: ['#ffbf3a', '#fff2c8'], ink: ['#15151c', '#d8402a'] },
  create: createAura,
};
