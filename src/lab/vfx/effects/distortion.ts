import * as THREE from 'three';
import { BILLBOARD_VERT, fxMaterial, QUAD } from '../core/glsl';
import { Particles, rand, randDir } from '../core/particles';
import { DISTORT_LAYER, distortMaterial } from '../core/post';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, driveLight, fxUniforms, sparkShape, V } from './util';

const DISC = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity;
varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float d = length(p), ang = atan(p.y, p.x) / TAU;
  vec3 n = nz(vec2(ang * 2.0 - d * 1.6 + uTime * 0.3, d * 0.8 + uTime * 0.12));
  float hole = smoothstep(0.26, 0.3, d);
  float rimr = smoothstep(0.06, 0.0, abs(d - 0.31));
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float arms = smoothstep(0.5, 0.56, n.b + (0.75 - d) * 0.6) * smoothstep(1.0, 0.7, d);
    a = max(arms * hole, max(rimr, 1.0 - hole));
    c = mix(uColor, uColor2, arms * (1.0 - d)) * uIntensity * 1.3;
    c = mix(c, vec3(2.2), rimr); c = mix(uColor * 0.25, c, hole + rimr);
  } else if (uStyle < 1.5) {
    float arms = pow(n.b, 2.0) * smoothstep(1.0, 0.3, d) * 2.2;
    a = sat(arms * hole + rimr + (1.0 - hole));
    c = uColor * uIntensity * (arms + rimr * 2.0) + vec3(2.0) * pow(rimr, 3.0);
    c = mix(vec3(0.02, 0.0, 0.05), c, sat(hole + rimr)); body = mix(1.0, uBody * 0.5, hole);
  } else {
    float arms = smoothstep(0.42, 0.6, n.b + (0.8 - d) * 0.5) * smoothstep(1.0, 0.75, d);
    a = max(arms * hole, 1.0 - hole) * 0.95; c = mix(uColor * 0.1, uColor2 * uIntensity, rimr); body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}`;

/** Screen-space refraction demo: a gravity well that bends the background, or a rising heat-haze column. */
export function createDistortion(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const at = V(0, 2.0, 0);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), distortMaterial(
    'float f = abs(dot(normalize(vN), normalize(vV))); float w = pow(1.0 - f, 1.2) * f * 4.0; vec2 dir = normalize(vDir + 1e-5); off = (-dir + vec2(-dir.y, dir.x) * 0.6) * w * 0.028;'));
  lens.layers.set(DISTORT_LAYER); lens.position.copy(at);
  const disc = new THREE.Mesh(QUAD(), fxMaterial({ vertexShader: BILLBOARD_VERT, fragmentShader: DISC, uniforms: fxUniforms({ uScale: { value: 3 } }) }));
  disc.position.copy(at); disc.frustumCulled = false; disc.renderOrder = 4;
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), distortMaterial(
    'vec2 q = vUv * 2.0 - 1.0; float m = smoothstep(1.0, 0.2, abs(q.x)) * smoothstep(-1.0, -0.7, q.y) * smoothstep(1.0, 0.0, q.y); off = (nz(vec2(vUv.x * 1.5, vUv.y * 2.0 - uTime * 0.6)).rg - 0.5) * 0.045 * m;'));
  haze.layers.set(DISTORT_LAYER);
  const fall = new Particles({ capacity: 500, attract: 1, drag: 0.2, spin: 4, size0: 1, size1: 0.2, fade: 0.9 });
  fall.u.uTarget.value = at;
  const embers = new Particles({ capacity: 300, drag: 0.4, turbulence: 0.3, spin: 3, size1: 0.2 });
  root.add(lens, disc, haze, fall.mesh, embers.mesh);
  let p: FxParams; let pulse = 0; const tmp = V();
  return {
    object: root,
    trigger() { pulse = 1; },
    set(np) {
      p = np; applyParams(disc.material, p);
      const ink = p.style === 'ink';
      for (const ps of [fall, embers]) { ps.setShape(sparkShape(p.style)); ps.setColors(ink ? '#111' : p.color2, ink ? '#111' : p.color, 1.8 * p.intensity); ps.u.uPBody.value = ink ? 1 : -1; }
    },
    update(dt) {
      const s = p.scale, well = p.mode !== 'heat haze';
      lens.visible = disc.visible = well; haze.visible = !well;
      const amt = Number(p.amount ?? 1) * (1 + pulse * 1.5);
      lens.scale.setScalar(2.6 * s * (1 + pulse * 0.4)); lens.material.uniforms.uAmount.value = amt;
      disc.material.uniforms.uScale.value = 4.2 * s * (1 + pulse * 0.3);
      haze.position.set(0, 2.5 * s, 0); haze.scale.set(5 * s, 5 * s, 1); haze.quaternion.copy(ctx.camera.quaternion);
      haze.material.uniforms.uAmount.value = amt;
      if (well) {
        fall.stream(110, dt, (e) => {
          randDir(tmp).multiplyScalar(rand(2, 3.6) * s);
          e.pos.copy(at).add(tmp); e.vel.set(-tmp.z, rand(-0.3, 0.3), tmp.x).multiplyScalar(1.6);
          e.life = rand(0.7, 1.3); e.size = rand(0.08, 0.2) * s;
        });
        driveLight(ctx, at, p.color, 12 * p.intensity);
      } else {
        embers.stream(50, dt, (e) => { e.pos.set(rand(-1.2, 1.2) * s, 0.1, rand(-0.6, 0.6)); e.vel.set(0, rand(1, 2.6), 0); e.life = rand(1, 2); e.size = rand(0.06, 0.14) * s; });
      }
      pulse = Math.max(0, pulse - dt * 1.5);
    },
    dispose() { disposeTree(root); },
  };
}

export const distortion: EffectDef = {
  id: 'distortion', name: 'Distortion', category: 'Screen',
  blurb: 'Meshes on a separate layer render UV offsets; a post pass refracts the frame with them (slight chromatic split). Gravity well or heat haze.',
  ref: 'ER Meteorite of Astel / gravity sorceries (violet vortex bending the sky behind it); Genshin Anemo vortices (Venti, Sucrose) for the pull-in read.',
  period: 2.5,
  camera: { pos: [2, 2.6, 8.5], target: [0, 2, 0] },
  defaults: { style: 'glintstone', color: '#b45cff', color2: '#ffd0ff', scale: 1, intensity: 1, mode: 'gravity well', amount: 1 },
  palettes: { radiant: ['#22c9b0', '#e0fff4'], glintstone: ['#b45cff', '#ffd0ff'], ink: ['#15151c', '#d8402a'] },
  extra: [
    { key: 'mode', label: 'Mode', type: 'select', options: ['gravity well', 'heat haze'] },
    { key: 'amount', label: 'Refraction', type: 'range', min: 0, max: 3, step: 0.05 },
  ],
  create: createDistortion,
};
