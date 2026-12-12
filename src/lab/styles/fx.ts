import * as THREE from 'three';
import { NOISE } from './shared/glsl';
import type { FxPalette } from './styles/types';

const PLANE_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Circular seal: concentric rings, a band of glyph cells, counter-rotating star polygons, petals. */
const SEAL_FRAG = /* glsl */ `
uniform vec3 uCore; uniform vec3 uGlow; uniform float uIntensity; uniform float uTime; uniform float uAdditive; uniform float uDetail;
varying vec2 vUv;
${NOISE}
float ring(float r, float at, float w){ return smoothstep(w, 0.0, abs(r - at)); }
float ngon(vec2 p, float n, float rot, float R, float w){
  float a = atan(p.y, p.x) + rot; float seg = 6.2831853 / n;
  float d = cos(3.14159265 / n) / cos(mod(a, seg) - seg * 0.5);
  return smoothstep(w, 0.0, abs(length(p) - R * d));
}
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
  if (r > 1.0) discard;
  float t = uTime;
  float lines = 0.0;
  lines += ring(r, 0.96, 0.012) + ring(r, 0.90, 0.006) + ring(r, 0.66, 0.008) + ring(r, 0.62, 0.004) + ring(r, 0.30, 0.008);
  // glyph band
  float ga = a + t * 0.12; float cells = 28.0;
  vec2 gc = vec2(ga / 6.2831853 * cells, (r - 0.69) / 0.18);
  if (gc.y > 0.0 && gc.y < 1.0) {
    float id = floor(gc.x); vec2 f = vec2(fract(gc.x), gc.y) * 2.0 - 1.0; f.x *= 1.25;
    // Each cell is a rune built from thin strokes: a stem, two bars and a diagonal, randomly kept.
    float h1 = hash12(vec2(id, 1.0)), h2 = hash12(vec2(id, 2.0)), h3 = hash12(vec2(id, 3.0)), h4 = hash12(vec2(id, 4.0));
    float w = 0.09;
    float g = smoothstep(w, w * 0.4, abs(f.x - (h1 - 0.5) * 0.5)) * step(abs(f.y), 0.62);
    g = max(g, smoothstep(w, w * 0.4, abs(f.y - (h2 - 0.5) * 1.0)) * step(abs(f.x), 0.5) * step(0.25, h3));
    g = max(g, smoothstep(w, w * 0.4, abs(f.y + 0.55 - h4 * 0.3)) * step(abs(f.x + 0.2), 0.35) * step(h4, 0.6));
    g = max(g, smoothstep(w, w * 0.4, abs(f.x * 0.7 + f.y * (h3 > 0.5 ? 0.7 : -0.7))) * step(abs(f.y), 0.5) * step(0.45, h2));
    lines += g * step(abs(f.x), 0.8);
  }
  lines += ngon(p, 3.0, t * 0.2, 0.60, 0.01) + ngon(p, 3.0, t * 0.2 + 3.14159265, 0.60, 0.01);
  lines += ngon(p, 4.0, -t * 0.15, 0.30, 0.008) * uDetail + ngon(p, 4.0, -t * 0.15 + 0.7853982, 0.30, 0.008) * uDetail;
  // lotus petals between the inner rings
  float petal = 0.36 + 0.20 * pow(abs(sin(a * 4.0 - t * 0.1)), 0.6);
  lines += smoothstep(0.012, 0.0, abs(r - petal)) * uDetail;
  // spokes
  lines += smoothstep(0.02, 0.0, abs(sin(a * 12.0 + t * 0.12))) * step(0.90, r) * step(r, 0.96) ;
  lines = clamp(lines, 0.0, 1.0);
  float pulse = 0.8 + 0.2 * sin(t * 2.0 - r * 9.0);
  float haze = exp(-r * 2.6) * 0.12 + (1.0 - smoothstep(0.6, 1.0, r)) * 0.03;
  vec3 col = mix(uGlow, uCore, lines) * (lines * pulse + haze) * uIntensity;
  float alpha = clamp(lines * 0.9 + haze, 0.0, 1.0) * min(uIntensity, 1.0) * (1.0 - smoothstep(0.93, 1.0, r));
  gl_FragColor = mix(vec4(uCore, alpha * 0.85), vec4(col * (1.0 - smoothstep(0.96, 1.0, r)), 1.0), uAdditive);
}`;

const ORB_FRAG = /* glsl */ `
uniform vec3 uCore; uniform vec3 uGlow; uniform float uIntensity; uniform float uTime; uniform float uAdditive;
varying vec2 vUv;
${NOISE}
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float core = exp(-r * r * 90.0) * 4.0 + exp(-r * 11.0) * 0.8;
  float rays = pow(max(vnoise(vec2(a * 5.0, uTime * 0.7)), 0.0), 3.0) * exp(-r * 4.0) * 2.0;
  float v = (core + rays) * (1.0 - smoothstep(0.7, 1.0, r));
  vec3 col = mix(uGlow, uCore, clamp(core * 0.3, 0.0, 1.0)) * v * uIntensity;
  gl_FragColor = mix(vec4(uCore, clamp(v * 0.5, 0.0, 1.0) * min(uIntensity, 1.0)), vec4(col, 1.0), uAdditive);
}`;

const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed; uniform float uTime; uniform float uScale; varying float vFade; varying float vSeed;
void main(){
  float life = fract(aSeed.w + uTime * (0.03 + aSeed.z * 0.05));
  vec3 p = position;
  p.y = life * 4.5;
  float sw = uTime * (0.3 + aSeed.x) + aSeed.y * 6.28;
  p.xz += vec2(sin(sw), cos(sw * 0.8)) * (0.15 + life * 0.5);
  vFade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.6, 1.0, life));
  vSeed = aSeed.x;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uScale * (0.5 + aSeed.z) / max(-mv.z, 0.1);
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uCore; uniform vec3 uGlow; uniform float uIntensity; uniform float uAdditive; uniform float uTime;
varying float vFade; varying float vSeed;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard;
  float v = exp(-r * 5.0) * vFade * (0.6 + 0.4 * sin(uTime * 3.0 + vSeed * 40.0));
  vec3 col = mix(uGlow, uCore, vSeed) * v * 2.5 * uIntensity;
  gl_FragColor = mix(vec4(uCore, v * min(uIntensity, 1.0)), vec4(col, 1.0), uAdditive);
}`;

/**
 * Style-agnostic spell dressing: a ground seal under the caster, a casting seal and light at
 * the hand, and rising motes. Colours come from the shared FxPalette that styles write to.
 */
export class MagicFx {
  readonly group = new THREE.Group();
  /** World position of the casting light, for styles that light surfaces with it. */
  readonly lightPosition = new THREE.Vector3();
  private uniforms = {
    uCore: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uIntensity: { value: 1 },
    uTime: { value: 0 },
    uAdditive: { value: 1 },
  };
  private materials: THREE.ShaderMaterial[] = [];
  private handSeal: THREE.Mesh;
  private orb: THREE.Mesh;
  private motes: THREE.Points;
  private tmp = new THREE.Vector3();

  constructor(private palette: FxPalette, private hand: THREE.Object3D | null) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const mat = (frag: string, extra: Record<string, THREE.IUniform> = {}, vert = PLANE_VERT) => {
      const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { ...this.uniforms, ...extra }, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      this.materials.push(m);
      return m;
    };
    const ground = new THREE.Mesh(plane, mat(SEAL_FRAG, { uDetail: { value: 1 } }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.03;
    ground.scale.setScalar(5.2);
    this.handSeal = new THREE.Mesh(plane, mat(SEAL_FRAG, { uDetail: { value: 0 } }));
    this.handSeal.scale.setScalar(0.62);
    this.orb = new THREE.Mesh(plane, mat(ORB_FRAG));
    this.orb.scale.setScalar(0.9);

    const n = 150;
    const pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.4 + Math.sqrt(Math.random()) * 3.4;
      pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], i * 3);
      seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.motes = new THREE.Points(g, mat(MOTE_FRAG, { uScale: { value: 60 } }, MOTE_VERT));
    this.motes.frustumCulled = false;

    for (const o of [ground, this.handSeal, this.orb, this.motes]) {
      o.userData.styleHelper = true;
      o.renderOrder = 50;
      this.group.add(o);
    }
    this.group.userData.styleHelper = true;
  }

  update(time: number, camera: THREE.Camera, viewportHeight: number) {
    const u = this.uniforms, p = this.palette;
    u.uCore.value.copy(p.core);
    u.uGlow.value.copy(p.glow);
    u.uIntensity.value = p.intensity;
    u.uTime.value = time;
    u.uAdditive.value = p.additive ? 1 : 0;
    this.group.visible = p.intensity > 0;
    for (const m of this.materials) {
      const blending = p.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (m.blending !== blending) {
        m.blending = blending;
        m.needsUpdate = true;
      }
    }
    (this.motes.material as THREE.ShaderMaterial).uniforms.uScale.value = viewportHeight * 0.085;
    if (this.hand) {
      this.hand.getWorldPosition(this.lightPosition);
      // Hold the seal just past the palm, towards the camera-facing side of the hand.
      this.tmp.setFromMatrixColumn(this.hand.matrixWorld, 1).normalize();
      this.lightPosition.addScaledVector(this.tmp, 0.16);
    } else this.lightPosition.set(0.4, 1.3, 0.4);
    for (const o of [this.handSeal, this.orb]) {
      o.position.copy(this.lightPosition);
      o.quaternion.copy(camera.quaternion);
    }
    this.handSeal.rotateZ(time * 0.4);
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.materials) m.dispose();
  }
}
