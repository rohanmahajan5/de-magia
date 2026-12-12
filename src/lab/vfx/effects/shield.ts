import * as THREE from 'three';
import type { Tradition } from '../core/assets';
import { fxMaterial } from '../core/glsl';
import { Particles, rand, randDir } from '../core/particles';
import { disposeTree, type Effect, type EffectDef, type FxContext, type FxParams } from '../core/types';
import { applyParams, clamp01, driveLight, ease, fxUniforms, sparkShape, V } from './util';

const VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vO;
void main(){
  vUv = uv; vO = normalize(position);
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor, uColor2, uHit; uniform float uIntensity, uStyle, uOpacity, uReveal, uHitT;
varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vO;
vec3 hex(vec2 p){
  vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
  vec2 a = mod(p, r) - h, b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  float e = 0.5 - max(abs(g.x), dot(abs(g), normalize(r)));
  return vec3(e, hash21(floor((p - g) * 2.0 + 0.5)), 0.0);
}
void main(){
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float ang = acos(clamp(dot(vO, normalize(uHit)), -1.0, 1.0));
  float rip = exp(-pow((ang - uHitT * 2.6) * 5.0, 2.0)) * (1.0 - uHitT) + exp(-ang * ang * 6.0) * pow(1.0 - uHitT, 4.0);
  float rev = smoothstep(0.0, 0.15, uReveal * 1.2 - (vO.y * 0.5 + 0.5));
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    // radiant: honeycomb plates that flicker, bright seams, thick rim
    vec3 h = hex(vec2(vUv.x * 22.0, vUv.y * 12.0));
    float seam = smoothstep(0.06, 0.02, h.x);
    float plate = step(0.72, fract(h.y + uTime * 0.25 + rip)) * 0.35;
    a = fres * 0.95 + seam * (0.3 + 0.7 * rip + 0.3 * fres) + plate * (0.4 + fres) + rip * 0.5 + 0.07;
    c = mix(uColor, uColor2, sat(seam + fres * 0.6)) * uIntensity * 1.3;
    c = mix(c, vec3(2.2), sat(rip * seam + pow(fres, 3.0) * 0.6));
  } else if (uStyle < 1.5) {
    // glintstone: thin glass shell, slow caustic veins, glitter, ripple of light on hit
    float v = pow(nz(vUv * vec2(3.0, 1.5) + vec2(uTime * 0.02, -uTime * 0.03)).b, 3.0) * 1.6;
    float glit = pow(nz(vUv * vec2(14.0, 7.0)).g, 8.0) * 8.0 * (0.5 + 0.5 * sin(uTime * 6.0 + vUv.x * 80.0));
    a = fres * 0.8 + v * 0.35 + rip * 0.9 + 0.03;
    c = uColor * uIntensity * (0.8 + v + rip * 2.0) + vec3(2.0) * (glit * 0.25 + pow(fres, 4.0) + rip * rip);
    body *= 0.4;
  } else {
    // ink: a brushed enso wrapped round the sphere
    float st = nz(vec2(vUv.x * 1.0 - uTime * 0.04 + vUv.y * 0.4, vUv.y * 5.0)).b;
    a = smoothstep(0.42, 0.6, st + fres * 0.45 + rip * 0.5) * 0.9;
    c = mix(uColor * 0.12, uColor2 * uIntensity, rip);
    body = 1.0;
  }
  gl_FragColor = fx(c, a * rev * uOpacity, body);
}`;

const BAND_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uIntensity, uStyle, uOpacity;
varying vec2 vUv;
void main(){
  float n = 18.0; float i = floor(vUv.x * n); vec2 f = vec2(fract(vUv.x * n), vUv.y);
  float id = floor(hash11(i + 3.0) * 16.0);
  vec2 cuv = (vec2(mod(id, 4.0), floor(id / 4.0)) + vec2(f.x, 1.0 - f.y) * vec2(0.9, 0.9) + 0.05) / 4.0;
  float g = texture2D(uMap, vec2(cuv.x, 1.0 - cuv.y)).r;
  float rail = smoothstep(0.03, 0.0, abs(abs(vUv.y - 0.5) - 0.47));
  float a = max(g, rail);
  vec3 c = uStyle > 1.5 ? uColor * 0.12 : mix(uColor2, vec3(1.6), g) * uIntensity * 1.5;
  gl_FragColor = fx(c, a * uOpacity, uStyle > 1.5 ? 1.0 : uBody);
}`;

/** Ward sphere with fresnel rim, per-style surface pattern, an orbiting glyph band and travelling hit ripples. */
export function createShield(ctx: FxContext): Effect {
  const root = new THREE.Group();
  root.position.y = 1.0;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), fxMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: fxUniforms({ uHit: { value: V(1, 0, 0) }, uHitT: { value: 1 }, uReveal: { value: 0 } }),
  }));
  shell.renderOrder = 4;
  const bg = new THREE.CylinderGeometry(1.06, 1.06, 0.26, 96, 1, true);
  const band = new THREE.Mesh(bg, fxMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: BAND_FRAG, uniforms: fxUniforms({ uMap: { value: null } }),
  }));
  band.renderOrder = 5;
  const sparks = new Particles({ capacity: 300, drag: 2.5, gravity: V(0, -3, 0), spin: 5, size1: 0.2 });
  const holder = new THREE.Group();
  holder.add(shell, band);
  root.add(holder);
  const world = new THREE.Group(); world.add(root, sparks.mesh);
  let p: FxParams; let t = 0; let hitAt = -9; let hits = 0; const hp = V(), tmp = V();
  const hit = () => {
    hitAt = t;
    randDir(hp); hp.y = Math.abs(hp.y) * 0.6; hp.z = Math.abs(hp.z); hp.normalize();
    (shell.material.uniforms.uHit.value as THREE.Vector3).copy(hp);
    const w = hp.clone().multiplyScalar(1.45 * p.scale).add(root.position);
    sparks.burst(50, (e) => { e.pos.copy(w); randDir(tmp); e.vel.copy(hp).multiplyScalar(rand(1, 5)).addScaledVector(tmp, rand(1, 4)); e.life = rand(0.3, 0.8); e.size = rand(0.08, 0.2); });
    driveLight(ctx, w, p.color, 40 * p.intensity);
  };
  return {
    object: world,
    trigger() { t = 0; hits = 0; hitAt = -9; },
    set(np) {
      p = np;
      for (const m of [shell.material, band.material]) applyParams(m, p);
      band.material.uniforms.uMap.value = ctx.assets.glyphs[(np.tradition as Tradition) ?? 'kabbalah'];
      sparks.setShape(sparkShape(p.style));
      sparks.setColors(p.style === 'ink' ? '#111' : '#ffffff', p.style === 'ink' ? '#111' : p.color, 2 * p.intensity);
      sparks.u.uPBody.value = p.style === 'ink' ? 1 : -1;
    },
    update(dt) {
      const up = ease.out3(clamp01(t / 0.6)), down = 1 - clamp01((t - 3.6) / 0.5);
      holder.scale.setScalar(1.45 * p.scale * (0.85 + 0.15 * up));
      shell.material.uniforms.uReveal.value = up;
      shell.material.uniforms.uOpacity.value = down;
      shell.material.uniforms.uHitT.value = clamp01((t - hitAt) / 0.8);
      band.rotation.y = t * 0.5; band.rotation.z = 0.18; 
      band.material.uniforms.uOpacity.value = up * down;
      if ((hits === 0 && t > 1.2) || (hits === 1 && t > 2.0) || (hits === 2 && t > 2.5)) { hits++; hit(); }
      driveLight(ctx, root.position, p.color, 6 * p.intensity * up * down);
      t += dt;
    },
    dispose() { disposeTree(world); },
  };
}

export const shield: EffectDef = {
  id: 'shield', name: 'Shield / ward', category: 'Defence',
  blurb: 'Fresnel shell with honeycomb / caustic / brush surface, orbiting glyph band from the tradition atlases, ripples and sparks where it is struck.',
  ref: 'Genshin Zhongli Jade Shield (amber honeycomb, bright rim); ER Thops\'s Barrier (near-invisible teal glass that flashes on contact).',
  period: 4.3, dummy: true,
  camera: { pos: [3, 2.2, 6.5], target: [0, 1.1, 0] },
  defaults: { style: 'radiant', color: '#ffb52e', color2: '#fff0b8', scale: 1, intensity: 1, tradition: 'daoist' },
  palettes: { radiant: ['#ffb52e', '#fff0b8'], glintstone: ['#35d6c8', '#d8fff8'], ink: ['#15151c', '#d8402a'] },
  extra: [{ key: 'tradition', label: 'Glyph set', type: 'select', options: ['kabbalah', 'vedic', 'daoist'] }],
  create: createShield,
};
