import * as THREE from 'three';
import { BILLBOARD_VERT, fxMaterial, QUAD } from '../core/glsl';
import type { ParticleShape } from '../core/particles';
import { STYLE_INDEX, type FxContext, type FxParams, type FxStyle } from '../core/types';

export const sparkShape = (s: FxStyle): ParticleShape => (s === 'radiant' ? 'star' : s === 'glintstone' ? 'shard' : 'dot');

/** Push the common params into any material that declares the matching uniforms. */
export function applyParams(m: THREE.ShaderMaterial, p: FxParams): void {
  const u = m.uniforms;
  if (u.uColor) (u.uColor.value as THREE.Color).set(p.color);
  if (u.uColor2) (u.uColor2.value as THREE.Color).set(p.color2);
  if (u.uIntensity) u.uIntensity.value = p.intensity;
  if (u.uStyle) u.uStyle.value = STYLE_INDEX[p.style];
}

export function fxUniforms(extra: Record<string, THREE.IUniform> = {}): Record<string, THREE.IUniform> {
  return {
    uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() },
    uIntensity: { value: 1 }, uStyle: { value: 0 }, uOpacity: { value: 1 }, ...extra,
  };
}

export function driveLight(ctx: FxContext, pos: THREE.Vector3, color: string, intensity: number): void {
  intensity *= 0.35;
  if (intensity < ctx.light.intensity) return;
  ctx.light.position.copy(pos);
  ctx.light.color.set(color);
  ctx.light.intensity = intensity;
}

const ORB_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uIntensity, uStyle, uOpacity, uSpin;
varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p), ang = atan(p.y, p.x);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    // radiant: flat white core, banded saturated body, rotating 4-point flare
    float n = nz(vec2(ang / TAU * 2.0 + uTime * 0.35, d * 0.9 - uTime * 0.5)).g;
    float disc = smoothstep(0.5, 0.46, d + (n - 0.5) * 0.08);
    float core = smoothstep(0.27, 0.23, d);
    float fl = glint(rot(uTime * uSpin) * p, 1.0);
    c = mix(uColor2, uColor, bands(n * 0.8 + (1.0 - d * 2.0) * 0.5, 3.0)) * uIntensity * 1.3;
    c = mix(c, vec3(2.2) * max(1.0, uIntensity), max(core, sat(fl * 1.5 - 0.5)));
    a = max(disc, max(fl, exp(-d * d * 5.0) * 0.55)) * smoothstep(1.0, 0.85, d);
  } else if (uStyle < 1.5) {
    // glintstone: white-hot point, soft halo, needle rays and an anamorphic streak
    float rays = pow(nz(vec2(ang / TAU * 3.0, uTime * 0.25)).b, 3.0) * exp(-d * 3.2) * 2.5;
    float glow = exp(-d * d * 7.0);
    float core = exp(-d * d * 90.0) * 3.0;
    float streak = exp(-p.y * p.y * 900.0) * exp(-p.x * p.x * 2.5) * 1.6;
    c = uColor * uIntensity * (glow * 1.4 + rays) + mix(uColor2, vec3(1.0), 0.6) * uIntensity * (core + streak) * 1.5;
    a = sat(glow + rays + core + streak) * smoothstep(1.0, 0.8, d);
    body *= 0.6;
  } else {
    // ink: dark wet blot with a ragged edge and a thin coloured rim
    float n = nz(vec2(ang / TAU * 2.0 + 0.3, uTime * 0.12)).r;
    float r = 0.42 + (n - 0.5) * 0.22;
    float blot = smoothstep(r, r - 0.05, d);
    float rim = smoothstep(0.07, 0.0, abs(d - r)) ;
    c = mix(uColor2 * uIntensity * 1.4, uColor * 0.12, blot);
    a = max(blot * 0.94, rim * 0.9);
    body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}
`;

/** Camera-facing glowing head used by projectiles, charge cores, muzzle flares. */
export function makeOrb(size = 1): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(QUAD(), fxMaterial({
    vertexShader: BILLBOARD_VERT, fragmentShader: ORB_FRAG,
    uniforms: fxUniforms({ uScale: { value: size }, uSpin: { value: 0.6 } }),
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

const BURST_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor, uColor2;
uniform float uIntensity, uStyle, uOpacity, uFrame;
varying vec2 vUv;
vec3 cell(float f){
  vec2 c = vec2(mod(f, 8.0), floor(f / 8.0));
  return texture2D(uMap, vec2((c.x + vUv.x) / 8.0, 1.0 - (c.y + 1.0 - vUv.y) / 8.0)).rgb;
}
void main(){
  float f = clamp(uFrame, 0.0, 62.999);
  vec3 s = mix(cell(floor(f)), cell(floor(f) + 1.0), fract(f));
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    a = smoothstep(0.22, 0.34, s.r);
    c = mix(uColor2, uColor, bands(sat(s.g * 1.6), 3.0)) * uIntensity * 1.2;
    c = mix(c, vec3(1.7), smoothstep(0.72, 0.8, s.g));
    a = max(a, s.b * 0.5);
  } else if (uStyle < 1.5) {
    c = uColor * uIntensity * (s.r * 1.2 + s.b) + vec3(2.5) * s.g * s.g * uIntensity;
    a = sat(s.r * 0.9 + s.b); body *= 0.5;
  } else {
    a = smoothstep(0.15, 0.5, s.r);
    c = mix(uColor * 0.12, uColor2 * uIntensity, smoothstep(0.5, 0.9, s.g) * 0.8);
    body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}
`;

/** Billboard that plays the generated 8x8 explosion flipbook with a per-style colour ramp. */
export function makeBurst(map: THREE.Texture, size = 1): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(QUAD(), fxMaterial({
    vertexShader: BILLBOARD_VERT, fragmentShader: BURST_FRAG,
    uniforms: fxUniforms({ uScale: { value: size }, uMap: { value: map }, uFrame: { value: 0 } }),
  }));
  m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

const RING_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uIntensity, uStyle, uOpacity, uRadius, uWidth;
varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p), ang = atan(p.y, p.x);
  vec3 n = nz(vec2(ang / TAU * 3.0, d * 0.6 - uTime * 0.2));
  float x = (d - uRadius) / uWidth;      // -1 inner edge .. 0 front
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float front = smoothstep(0.0, -0.12, x) * smoothstep(-1.0, -0.75, x);
    float thin = smoothstep(0.06, 0.0, abs(x + 2.2 + 0.0)) ;
    float teeth = step(0.5, fract(ang / TAU * 36.0)) * smoothstep(0.0, -0.1, x - 0.22) * smoothstep(-0.02, 0.05, x) ;
    a = max(front * (0.75 + 0.25 * step(0.45, n.g)), max(thin, teeth) * 0.9);
    c = mix(uColor2, uColor, sat(-x)) * uIntensity * 1.3;
    c = mix(c, vec3(2.0), smoothstep(-0.25, -0.05, x) * front);
  } else if (uStyle < 1.5) {
    float front = exp(-x * x * 6.0) * step(x, 0.3);
    float wake = smoothstep(-4.0, 0.0, x) * step(x, 0.0) * pow(n.b, 1.5) * 0.9;
    a = front + wake;
    c = uColor * uIntensity * (front * 1.6 + wake) + vec3(2.0) * exp(-x * x * 60.0) * uIntensity;
    body *= 0.5;
  } else {
    float st = nz(vec2(ang / TAU * 1.0, d * 4.0)).b;
    float front = smoothstep(0.0, -0.1, x) * smoothstep(-1.4, -0.4, x);
    a = front * smoothstep(0.15, 0.45, st + 0.25);
    c = mix(uColor * 0.12, uColor2 * uIntensity, smoothstep(-0.2, 0.0, x) * 0.5);
    body = 1.0;
  }
  a *= smoothstep(1.0, 0.9, d);
  gl_FragColor = fx(c, a * uOpacity, body);
}
`;

/** Flat expanding ring (lay it on the ground or face it to the camera). uRadius in 0..1 of the quad half-size. */
export function makeRing(size = 1): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), fxMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: RING_FRAG,
    uniforms: fxUniforms({ uRadius: { value: 0.5 }, uWidth: { value: 0.12 } }),
  }));
  m.renderOrder = 3;
  return m;
}

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ease = { out3: (t: number) => 1 - Math.pow(1 - t, 3), out5: (t: number) => 1 - Math.pow(1 - t, 5), inOut: (t: number) => t * t * (3 - 2 * t) };
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

const WALL_FRAG = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uIntensity, uStyle, uOpacity, uRep, uFlow, uFall;
varying vec2 vUv;
void main(){
  float y = vUv.y;
  float n = nz(vec2(vUv.x * uRep, y * 0.35 - uTime * uFlow)).b;
  float m = nz(vec2(vUv.x * uRep * 2.0 + 0.37, y * 0.8 - uTime * uFlow * 1.6)).r;
  float fall = pow(1.0 - y, uFall) * smoothstep(0.0, 0.04, y);
  vec3 c; float a; float body = uBody;
  if (uStyle < 0.5) {
    float s = smoothstep(0.5, 0.56, n * 0.8 + m * 0.4 + (1.0 - y) * 0.25);
    a = (s * 0.6 + 0.05) * fall;
    c = mix(uColor, uColor2, s) * uIntensity * 1.4;
    c = mix(c, vec3(2.0), smoothstep(0.12, 0.0, y));
  } else if (uStyle < 1.5) {
    float s = pow(n, 2.5) * 2.2 + pow(m, 3.0);
    a = (s * 0.8 + 0.04) * fall;
    c = uColor * uIntensity * (0.6 + s) + vec3(1.6) * pow(n, 6.0) * 4.0 * uIntensity;
    body *= 0.4;
  } else {
    float s = smoothstep(0.35, 0.6, n + m * 0.3);
    a = s * fall * 0.85;
    c = uColor * 0.14;
    body = 1.0;
  }
  gl_FragColor = fx(c, a * uOpacity, body);
}
`;

/** Open cylinder with upward-scrolling streaks: light pillars, aura columns, shockwave walls. Unit radius/height; scale the mesh. */
export function makeWall(rep = 2, flow = 0.4, fall = 1.5): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true);
  g.translate(0, 0.5, 0);
  const m = new THREE.Mesh(g, fxMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: WALL_FRAG,
    uniforms: fxUniforms({ uRep: { value: rep }, uFlow: { value: flow }, uFall: { value: fall } }),
  }));
  m.renderOrder = 3;
  return m;
}
