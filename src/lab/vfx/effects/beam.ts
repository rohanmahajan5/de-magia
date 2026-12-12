import * as THREE from 'three';
import { fxMaterial } from '../core/glsl';
import { Particles, rand, randDir } from '../core/particles';
import { DISTORT_LAYER, distortMaterial } from '../core/post';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, makeOrb, sparkShape, V } from './util';

const VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv; vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity, uLen, uCore;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float l = vUv.y * uLen;
  float facing = pow(abs(dot(normalize(vN), normalize(vV))), mix(1.6, 0.6, uCore));
  float n = nz(vec2(vUv.x * 2.0, l * 0.12 - uTime * 1.6)).b;
  float m = nz(vec2(vUv.x * 3.0 + 0.5, l * 0.25 - uTime * 2.6)).g;
  float ends = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float ringp = smoothstep(0.75, 0.8, fract(l * 0.5 - uTime * 4.0));
    float cut = smoothstep(0.35, 0.42, n + 0.25 + uCore);
    a = facing * cut * (0.75 + 0.25 * ringp);
    c = mix(uColor, uColor2, sat(ringp + uCore * 0.7)) * uIntensity * 1.4;
    c = mix(c, vec3(1.8), uCore * 0.9);
  } else if (uStyle < 1.5) {
    a = facing * (0.2 + n * n * 1.4 + pow(m, 4.0) * 2.0 + uCore);
    c = uColor * uIntensity * (0.7 + n * 0.9) + mix(uColor2, vec3(1.0), 0.5) * uIntensity * (pow(m, 5.0) * 3.0 + uCore * 1.3);
    body *= 0.8;
  } else {
    a = facing * smoothstep(0.3, 0.55, n + 0.32 + uCore * 0.3) * 0.95;
    c = mix(uColor * 0.12, uColor2 * uIntensity, uCore * step(0.6, m) * 0.7);
    body = 1.0;
  }
  gl_FragColor = fx(c, a * ends * uOpacity, body);
}`;

function tube(core: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true);
  g.translate(0, 0.5, 0); g.rotateZ(-Math.PI / 2);
  const m = new THREE.Mesh(g, fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: fxUniforms({ uLen: { value: 12 }, uCore: { value: core } }) }));
  m.renderOrder = 4;
  return m;
}

/** Sustained beam: nested scrolling tubes around a white core, muzzle and end flares, shards riding the stream, heat refraction. */
export function createBeam(ctx: FxContext): Effect {
  const root = new THREE.Group();
  const from = V(-5.5, 1.5, 0);
  const rig = new THREE.Group(); rig.position.copy(from);
  const outer = tube(0), mid = tube(0.35), core = tube(1);
  const muzzle = makeOrb(1), end = makeOrb(1);
  const haze = new THREE.Mesh(outer.geometry, distortMaterial('off = (nz(vec2(vUv.x * 2.0, vUv.y * 3.0 - uTime * 1.5)).rg - 0.5) * 0.02;'));
  haze.layers.set(DISTORT_LAYER);
  rig.add(outer, mid, core, haze);
  const ride = new Particles({ capacity: 600, drag: 0.4, turbulence: 0.25, turbFreq: 2, spin: 5, size1: 0.3 });
  const splash = new Particles({ capacity: 400, shape: 'streak', stretch: 0.3, drag: 3, gravity: V(0, -4, 0) });
  root.add(rig, ride.mesh, splash.mesh, muzzle, end);
  muzzle.position.copy(from);
  let p: FxParams; let t = 99; const L = 11.5; const tip = V(), tmp = V();
  return {
    object: root,
    trigger() { t = 0; },
    set(np) {
      p = np;
      for (const m of [outer, mid, core, muzzle, end]) applyParams(m.material, p);
      const ink = p.style === 'ink';
      ride.setShape(sparkShape(p.style));
      ride.setColors(ink ? '#111' : p.color2, ink ? '#111' : p.color, 1.8 * p.intensity);
      splash.setColors(ink ? '#111' : '#ffffff', ink ? '#111' : p.color, 2 * p.intensity);
      ride.u.uPBody.value = splash.u.uPBody.value = ink ? 1 : -1;
    },
    update(dt) {
      const s = p.scale;
      const charge = clamp01(t / 0.3), ext = ease.out3(clamp01((t - 0.25) / 0.18)), off = clamp01((t - 2.0) / 0.35);
      const on = t > 0.25 && off < 1;
      const w = (1 - off) * (1 + 0.08 * Math.sin(t * 50)) * (0.6 + 0.4 * ext) * s;
      const len = Math.max(0.001, L * ext);
      outer.scale.set(len, 0.55 * w, 0.55 * w); mid.scale.set(len, 0.32 * w, 0.32 * w); core.scale.set(len, 0.13 * w, 0.13 * w);
      haze.scale.set(len, 0.9 * w, 0.9 * w);
      for (const m of [outer, mid, core]) { m.material.uniforms.uLen.value = len; m.visible = on; }
      haze.visible = on;
      muzzle.material.uniforms.uScale.value = s * (0.6 + 1.6 * charge + (on ? 1.2 : 0)) * (1 - off);
      muzzle.material.uniforms.uOpacity.value = off < 1 && t < 3 ? 1 : 0;
      tip.copy(from); tip.x += len;
      end.position.copy(tip);
      end.material.uniforms.uScale.value = s * 2.6 * ext * (1 - off); end.material.uniforms.uOpacity.value = on ? 1 : 0;
      if (on) {
        ride.stream(170, dt, (e) => {
          randDir(tmp).multiplyScalar(0.35 * s); tmp.x = 0;
          e.pos.copy(from).add(tmp); e.pos.x += rand(len);
          e.vel.set(rand(8, 16), tmp.y * 2, tmp.z * 2); e.life = rand(0.3, 0.8); e.size = rand(0.07, 0.2) * s;
        });
        if (ext >= 1) splash.stream(150, dt, (e) => { e.pos.copy(tip); randDir(e.vel).multiplyScalar(rand(2, 9)); e.vel.x -= 4; e.life = rand(0.25, 0.6); e.size = rand(0.04, 0.09) * s; });
        driveLight(ctx, V(from.x + len * 0.5, 1.2, 0.5), p.color, 45 * p.intensity * (1 - off));
      } else if (t < 0.3) driveLight(ctx, from, p.color, 20 * charge * p.intensity);
      t += dt;
    },
    dispose() { disposeTree(root); },
  };
}

export const beam: EffectDef = {
  id: 'beam', name: 'Beam', category: 'Combat',
  blurb: 'Three nested shader tubes (scrolling veins, fresnel-faded edges) around a white core; flares at both ends, particles in the stream, refraction haze.',
  ref: 'ER Comet Azur (wide teal torrent, white heart, shards streaming along it); Genshin Ningguang / Yae burst beams (flat fill with travelling ring pulses).',
  period: 3.1,
  camera: { pos: [2, 2.6, 10], target: [0, 1.4, 0] },
  defaults: { style: 'glintstone', color: '#22d3c5', color2: '#c8fff6', scale: 1, intensity: 1 },
  palettes: { radiant: ['#ff4f9a', '#ffe0f0'], glintstone: ['#22d3c5', '#c8fff6'], ink: ['#15151c', '#d8402a'] },
  create: createBeam,
};
