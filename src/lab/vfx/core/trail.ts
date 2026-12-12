import * as THREE from 'three';
import { fxMaterial } from './glsl';

const VERT = /* glsl */ `
attribute vec3 aTan;
attribute vec2 aSU; // side (-1/1), u (0 head .. 1 tail)
uniform float uWidth, uTaper;
varying vec2 vUv;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec2 t = (modelViewMatrix * vec4(aTan, 0.0)).xy;
  float l = length(t);
  vec2 n = l > 1e-5 ? vec2(-t.y, t.x) / l : vec2(0.0, 1.0);
  float w = uWidth * mix(1.0, pow(1.0 - aSU.y, 0.7), uTaper) * smoothstep(0.0, 0.04, aSU.y + 0.02);
  mv.xy += n * aSU.x * w * 0.5;
  vUv = vec2(aSU.y, aSU.x * 0.5 + 0.5);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uIntensity, uStyle, uOpacity, uFlow, uTaper;
varying vec2 vUv;
void main(){
  float v = abs(vUv.y * 2.0 - 1.0);
  float u = vUv.x * uTaper; // uTaper 0 = uniform strip (lightning), 1 = fading tail
  vec3 n = nz(vec2(u * 1.5 - uTime * uFlow, vUv.y * 0.5 + 0.2));
  float a; float hot;
  if (uStyle < 0.5) {            // radiant: clean two-tone ribbon with a hard core
    a = smoothstep(1.0, 0.8, v) * (1.0 - u);
    hot = smoothstep(0.5, 0.3, v + u * 0.6);
    a *= smoothstep(0.0, 0.25, 1.0 - u - n.g * 0.35);
  } else if (uStyle < 1.5) {     // glintstone: thin hot filament inside a soft glow, eroded by veins
    a = exp(-v * v * 3.5) * (1.0 - u) * (0.55 + 0.9 * n.b);
    hot = exp(-v * v * 60.0) * (1.0 - u * 0.8) * 1.5;
  } else {                       // ink: dry-brush streaks
    float st = nz(vec2(u * 0.4 - uTime * 0.05, vUv.y * 3.0)).b;
    a = smoothstep(1.0, 0.7, v) * smoothstep(u * 1.1, u * 1.1 + 0.25, st + 0.35);
    hot = 0.0;
  }
  vec3 c = mix(uColor, uColor2, sat(u * 1.3)) * uIntensity;
  c = mix(c, vec3(1.8) * max(1.0, uIntensity), sat(hot));
  gl_FragColor = fx(c, a * uOpacity, uStyle > 1.5 ? 1.0 : uBody);
}
`;

/** Camera-facing ribbon. Either feed it a moving head each frame (push) or a whole polyline (setPoints). */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private n: number;
  private pts: THREE.Vector3[] = [];
  private pos: THREE.BufferAttribute;
  private tan: THREE.BufferAttribute;

  constructor(segments = 48) {
    this.n = segments;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(segments * 2 * 3), 3);
    this.tan = new THREE.BufferAttribute(new Float32Array(segments * 2 * 3), 3);
    const su = new Float32Array(segments * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < segments; i++) {
      su.set([-1, i / (segments - 1), 1, i / (segments - 1)], i * 4);
      if (i < segments - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    g.setAttribute('position', this.pos);
    g.setAttribute('aTan', this.tan);
    g.setAttribute('aSU', new THREE.BufferAttribute(su, 2));
    g.setIndex(idx);
    this.material = fxMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uWidth: { value: 0.4 }, uTaper: { value: 1 }, uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() },
        uIntensity: { value: 1 }, uStyle: { value: 0 }, uOpacity: { value: 1 }, uFlow: { value: 1 },
      },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  get u() { return this.material.uniforms; }

  reset(p: THREE.Vector3): void { this.pts = []; for (let i = 0; i < this.n; i++) this.pts.push(p.clone()); this.write(); }

  /** Add a new head position; older points shift towards the tail. */
  push(p: THREE.Vector3): void {
    if (!this.pts.length) { this.reset(p); return; }
    const last = this.pts.pop()!;
    last.copy(p);
    this.pts.unshift(last);
    this.write();
  }

  /** Resample an arbitrary polyline (head first) onto the ribbon. */
  setPoints(line: THREE.Vector3[]): void {
    if (this.pts.length !== this.n) this.reset(line[0]);
    for (let i = 0; i < this.n; i++) {
      const f = (i / (this.n - 1)) * (line.length - 1);
      const a = Math.floor(f), b = Math.min(a + 1, line.length - 1);
      this.pts[i].lerpVectors(line[a], line[b], f - a);
    }
    this.write();
  }

  private write(): void {
    const P = this.pts, n = this.n;
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, n - 1)], p = P[i];
      const tx = a.x - b.x, ty = a.y - b.y, tz = a.z - b.z;
      for (let s = 0; s < 2; s++) {
        this.pos.setXYZ(i * 2 + s, p.x, p.y, p.z);
        this.tan.setXYZ(i * 2 + s, tx, ty, tz);
      }
    }
    this.pos.needsUpdate = this.tan.needsUpdate = true;
  }
}
