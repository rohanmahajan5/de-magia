import * as THREE from 'three';
import { COMMON, G } from './glsl';

export type ParticleShape = 'dot' | 'star' | 'shard' | 'petal' | 'streak' | 'flipbook' | 'glyph' | 'ring';
const SHAPES: ParticleShape[] = ['dot', 'star', 'shard', 'petal', 'streak', 'flipbook', 'glyph', 'ring'];

export interface ParticleOpts {
  capacity?: number;
  shape?: ParticleShape;
  /** flipbook / glyph atlas */
  map?: THREE.Texture;
  /** atlas is grid x grid cells */
  grid?: number;
  /** flipbook: play the sheet once over the lifetime (false) or loop it (true) */
  loopFrames?: boolean;
  gravity?: THREE.Vector3;
  drag?: number;
  turbulence?: number;
  turbFreq?: number;
  /** size multiplier at birth / death */
  size0?: number;
  size1?: number;
  /** velocity-aligned stretch (0 = camera-facing with spin) */
  stretch?: number;
  spin?: number;
  /** 0..1 pull towards `target` over the lifetime (charge-ups) */
  attract?: number;
  /** override the shared body value (-1 = follow the stage) */
  body?: number;
  /** lifetime fraction where fade-out starts */
  fade?: number;
}

const VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aData; // birth, life, size, seed
uniform float uTime;
uniform vec3 uGravity, uTarget;
uniform float uDrag, uTurb, uTurbFreq, uSize0, uSize1, uStretch, uSpin, uAttract;
varying vec2 vUv;
varying float vT;
varying float vSeed;
void main(){
  float age = uTime - aData.x;
  float t = age / max(aData.y, 1e-4);
  if (aData.y <= 0.0 || t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = max(uDrag, 1e-3);
  float e = exp(-k * age);
  vec3 p = aPos + aVel * (1.0 - e) / k + uGravity * age * age * 0.5;
  vec3 v = aVel * e + uGravity * age;
  float s = aData.w * 61.3;
  vec3 q = p * uTurbFreq + s;
  vec3 tb = vec3(sin(q.y * 1.7 + uTime * 1.3) + sin(q.z * 2.3 + s),
                 sin(q.z * 1.9 + uTime * 1.1) + sin(q.x * 2.1 + s * 1.3),
                 sin(q.x * 1.5 + uTime * 1.7) + sin(q.y * 2.7 + s * 0.7));
  p += tb * uTurb * t;
  if (uAttract > 0.0) { vec3 p0 = p; p = mix(p, uTarget, uAttract * t * t); v = mix(v, (uTarget - p0) * 2.0, uAttract); }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = aData.z * mix(uSize0, uSize1, t);
  vec2 c = position.xy;
  vec2 dir = (modelViewMatrix * vec4(v, 0.0)).xy;
  float sp = length(dir);
  if (uStretch > 0.0 && sp > 1e-4) {
    dir /= sp;
    mv.xy += (vec2(-dir.y, dir.x) * c.x + dir * c.y * (1.0 + uStretch * sp)) * size;
  } else {
    float a = uSpin * age * (fract(s) * 2.0 - 1.0) + s;
    float ca = cos(a), sa = sin(a);
    mv.xy += vec2(c.x * ca - c.y * sa, c.x * sa + c.y * ca) * size;
  }
  vUv = uv; vT = t; vSeed = aData.w;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform int uShape;
uniform vec3 uColorA, uColorB;
uniform float uIntensity, uFade, uGrid, uLoop, uPBody, uOpacity;
uniform sampler2D uMap;
varying vec2 vUv;
varying float vT;
varying float vSeed;
vec3 cell(float f){
  f = mod(f, uGrid * uGrid);
  vec2 c = vec2(mod(f, uGrid), floor(f / uGrid));
  return texture2D(uMap, (c + vec2(vUv.x, 1.0 - vUv.y)) / uGrid * vec2(1.0, -1.0) + vec2(0.0, 1.0)).rgb;
}
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p);
  float a = 0.0; float hot = 0.0;
  if (uShape == 0) { a = exp(-d * d * 5.0) * smoothstep(1.0, 0.6, d); hot = exp(-d * d * 40.0); }
  else if (uShape == 1) {
    float tw = 0.6 + 0.4 * sin(uTime * (8.0 + vSeed * 9.0) + vSeed * 40.0);
    a = glint(p, 1.0) * tw + exp(-d * d * 30.0); hot = exp(-d * d * 60.0);
  }
  else if (uShape == 2) {
    // crystal shard: a kite, faceted in two tones
    float k = abs(p.x) * 2.6 + abs(p.y - 0.15 * sign(p.y)) * 1.05;
    a = smoothstep(1.0, 0.92, k);
    hot = a * (0.25 + 0.75 * step(0.0, p.x * (p.y + 0.2))) * 0.8;
  }
  else if (uShape == 3) {
    // petal / leaf: pointed ellipse with a lighter midrib
    float w = 0.55 * sqrt(sat(1.0 - p.y * p.y)) * (0.75 + 0.25 * p.y);
    a = smoothstep(w, w - 0.08, abs(p.x)) * step(abs(p.y), 0.98);
    hot = a * smoothstep(0.12, 0.0, abs(p.x)) * 0.6;
  }
  else if (uShape == 4) {
    float w = (1.0 - abs(p.y)) ;
    a = exp(-p.x * p.x * 26.0) * smoothstep(0.0, 0.5, w); hot = exp(-p.x * p.x * 200.0) * w;
  }
  else if (uShape == 5) {
    float n = uGrid * uGrid;
    float f = uLoop > 0.5 ? fract(vT * uLoop + vSeed) * n : vT * (n - 1.0);
    vec3 s0 = cell(floor(f)); vec3 s1 = cell(floor(f) + 1.0);
    vec3 s = mix(s0, s1, fract(f));
    a = s.r; hot = s.g;
  }
  else if (uShape == 6) { a = cell(floor(vSeed * uGrid * uGrid)).r; hot = a * 0.5; }
  else { a = smoothstep(0.12, 0.0, abs(d - 0.8)); hot = a * 0.3; }
  float fade = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(uFade, 1.0, vT));
  vec3 c = mix(uColorA, uColorB, vT) * uIntensity;
  c = mix(c, vec3(1.0) * max(uIntensity, 1.0) * 1.6, sat(hot) * (1.0 - vT * 0.7));
  float body = uPBody < 0.0 ? uBody : uPBody;
  gl_FragColor = fx(c, a * fade * uOpacity, body);
}
`;

export interface EmitOpts { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }

/**
 * Stateless GPU particles: the CPU only writes spawn records (position, velocity, birth time) into a ring buffer;
 * motion (drag, gravity, turbulence, attraction), size, colour and fade are evaluated in the vertex shader.
 */
export class Particles {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private aPos: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aData: THREE.InstancedBufferAttribute;
  private head = 0;
  private cap: number;
  private carry = 0;

  constructor(o: ParticleOpts = {}) {
    this.cap = o.capacity ?? 1024;
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index;
    g.setAttribute('position', q.getAttribute('position'));
    g.setAttribute('uv', q.getAttribute('uv'));
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
    for (const a of [this.aPos, this.aVel, this.aData]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos);
    g.setAttribute('aVel', this.aVel);
    g.setAttribute('aData', this.aData);
    g.instanceCount = this.cap;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...G,
        uShape: { value: SHAPES.indexOf(o.shape ?? 'dot') },
        uMap: { value: o.map ?? null },
        uGrid: { value: o.grid ?? 8 },
        uLoop: { value: o.loopFrames ? 1 : 0 },
        uGravity: { value: o.gravity ?? new THREE.Vector3() },
        uTarget: { value: new THREE.Vector3() },
        uDrag: { value: o.drag ?? 0 },
        uTurb: { value: o.turbulence ?? 0 },
        uTurbFreq: { value: o.turbFreq ?? 1 },
        uSize0: { value: o.size0 ?? 1 },
        uSize1: { value: o.size1 ?? 0 },
        uStretch: { value: o.stretch ?? 0 },
        uSpin: { value: o.spin ?? 0 },
        uAttract: { value: o.attract ?? 0 },
        uPBody: { value: o.body ?? -1 },
        uFade: { value: o.fade ?? 0.6 },
        uColorA: { value: new THREE.Color('#ffffff') },
        uColorB: { value: new THREE.Color('#ffffff') },
        uIntensity: { value: 1 },
        uOpacity: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: COMMON + FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  get u() { return this.material.uniforms; }

  setShape(s: ParticleShape): void { this.u.uShape.value = SHAPES.indexOf(s); }

  setColors(a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, intensity = 1): void {
    (this.u.uColorA.value as THREE.Color).set(a);
    (this.u.uColorB.value as THREE.Color).set(b);
    this.u.uIntensity.value = intensity;
  }

  emit(e: EmitOpts): void {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.aPos.setXYZ(i, e.pos.x, e.pos.y, e.pos.z);
    this.aVel.setXYZ(i, e.vel.x, e.vel.y, e.vel.z);
    this.aData.setXYZW(i, G.uTime.value, e.life, e.size, Math.random());
    this.aPos.needsUpdate = this.aVel.needsUpdate = this.aData.needsUpdate = true;
  }

  /** Emit `rate` particles per second using a generator; call every frame. */
  stream(rate: number, dt: number, gen: (e: EmitOpts) => void): void {
    this.carry += rate * dt;
    const n = Math.min(Math.floor(this.carry), this.cap);
    this.carry -= Math.floor(this.carry);
    for (let i = 0; i < n; i++) { gen(TMP); this.emit(TMP); }
  }

  burst(n: number, gen: (e: EmitOpts) => void): void {
    for (let i = 0; i < n; i++) { gen(TMP); this.emit(TMP); }
  }

  clear(): void {
    (this.aData.array as Float32Array).fill(0);
    this.aData.needsUpdate = true;
  }
}

const TMP: EmitOpts = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 1, size: 1 };

export const rand = (a = 1, b?: number): number => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
/** Random unit vector. */
export function randDir(out: THREE.Vector3): THREE.Vector3 {
  const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return out.set(s * Math.cos(a), u, s * Math.sin(a));
}
