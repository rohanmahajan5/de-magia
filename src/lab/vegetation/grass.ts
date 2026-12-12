// Instanced grass: one draw call, per-instance offset/yaw/size, wind bend and colouring in the shader.
import * as THREE from 'three';
import { GLSL_COMMON, commonUniforms, groundHeight, shared } from './env';

export const grassParams = { uGrassHeight: { value: 1.0 }, uGrassSheen: { value: 1.0 }, uFaceCamera: { value: 0.6 } };

/** Single tapered, slightly curved blade. UV.y = height fraction. */
export function bladeGeometry(segs = 4): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; const w = 0.5 * Math.pow(1 - t, 0.75) * (1 - 0.15 * t);
    const z = 0.22 * t * t;
    if (i === segs) { pos.push(0, t, z); uv.push(0.5, t); }
    else { pos.push(-w, t, z, w, t, z); uv.push(0, t, 1, t); }
  }
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const a = (segs - 1) * 2; idx.push(a, a + 1, a + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export interface GrassOpts {
  count: number; radius: number;
  height?: [number, number]; width?: [number, number];
  /** 0..1 keep probability at a position; lets exhibits carve paths / clearings. */
  mask?: (x: number, z: number) => number;
  base?: THREE.BufferGeometry; // blade (default) or a tuft mesh standing on y = 0
  centreBias?: number; // <1 packs more instances near the middle where the camera is
  seed?: number;
}

function mulberry(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const rng = mulberry;

export function makeGrass(o: GrassOpts): THREE.Mesh {
  const rnd = mulberry(o.seed ?? 1);
  const base = o.base ?? bladeGeometry();
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.setAttribute('position', base.attributes.position);
  if (o.base) {
    // glTF flips V, so take the height fraction from the mesh itself instead of trusting its UVs
    const p = base.attributes.position; let top = 1e-6; for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    const uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) uv[i * 2 + 1] = Math.max(0, p.getY(i) / top);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  } else g.setAttribute('uv', base.attributes.uv);
  const off = new Float32Array(o.count * 3), par = new Float32Array(o.count * 4);
  const [h0, h1] = o.height ?? [0.35, 0.8]; const [w0, w1] = o.width ?? [0.05, 0.09];
  let n = 0;
  for (let i = 0; i < o.count * 3 && n < o.count; i++) {
    const r = o.radius * Math.pow(rnd(), o.centreBias ?? 0.62), a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    // clumping: taller, denser patches
    const clump = 0.5 + 0.5 * Math.sin(x * 0.35 + Math.sin(z * 0.27) * 2.0) * Math.cos(z * 0.31 + 1.3);
    if (o.mask && rnd() > o.mask(x, z)) continue;
    off[n * 3] = x; off[n * 3 + 1] = groundHeight(x, z); off[n * 3 + 2] = z;
    par[n * 4] = rnd() * Math.PI * 2; par[n * 4 + 1] = (h0 + (h1 - h0) * rnd()) * (0.7 + 0.6 * clump);
    par[n * 4 + 2] = w0 + (w1 - w0) * rnd(); par[n * 4 + 3] = rnd();
    n++;
  }
  g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
  g.setAttribute('aParams', new THREE.InstancedBufferAttribute(par, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...commonUniforms(), ...grassParams, uGrassTipA: shared.uGrassTipA, uGrassTipB: shared.uGrassTipB, uGustTint: shared.uGustTint, uIsTuft: { value: o.base ? 1 : 0 } },
    vertexShader: /* glsl */ `
      ${GLSL_COMMON}
      attribute vec3 aOffset; attribute vec4 aParams;
      uniform float uGrassHeight, uFaceCamera, uIsTuft;
      varying float vH; varying float vG; varying float vR; varying vec3 vW; varying vec3 vRoot;
      void main(){
        float h = uv.y; float H = aParams.y * uGrassHeight;
        vec3 p = position; p.y *= H;
        float yaw = aParams.x;
        if (uIsTuft < 0.5) {
          // turn single blades part-way toward the camera so the field never thins out edge-on
          vec3 toCam = cameraPosition - aOffset; float camYaw = atan(toCam.x, toCam.z);
          yaw = mix(yaw, camYaw + (aParams.w - 0.5) * 1.2, uFaceCamera);
          p.x *= aParams.z; p.z *= H;
        } else { p.xz *= H / 0.55; }
        float c = cos(yaw), s = sin(yaw); p.xz = vec2(p.x*c + p.z*s, -p.x*s + p.z*c);
        float g = gust(aOffset.xz);
        vec3 wind = vec3(uWindDir.x, 0.0, uWindDir.y);
        float lean = (0.12 + g * 0.9) * uWindStrength; float hh = h * h;
        p += wind * lean * hh * H * 0.85; p.y -= min(lean * lean * 0.3, 0.7) * hh * H; // never push the tip below the root
        p.x += sin(uTime * 3.1 + aParams.w * 31.0) * 0.035 * hh * uWindStrength;
        vec3 wp = aOffset + p;
        vH = h; vG = g; vR = aParams.w; vW = wp; vRoot = aOffset;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform vec3 uGrassTipA, uGrassTipB, uGustTint; uniform float uGrassSheen;
      varying float vH; varying float vG; varying float vR; varying vec3 vW; varying vec3 vRoot;
      void main(){
        if (uShadowPass > 0.5) discard;
        // root takes the ground colour so blades melt into the terrain (the Genshin grass read)
        vec3 root = groundColor(vRoot.xz) * 0.86;
        float patchN = vnoise(vRoot.xz * 0.045 + 3.0) * 0.7 + vnoise(vRoot.xz * 0.17) * 0.3;
        vec3 tip = mix(uGrassTipA, uGrassTipB, smoothstep(0.3, 0.75, patchN));
        vec3 col = mix(root, tip, smoothstep(0.0, 0.9, vH));
        col *= 0.94 + 0.12 * vR;
        col += uGustTint * smoothstep(0.45, 0.95, vG) * vH * vH * 0.22 * uGrassSheen * uWindStrength;
        col = shade(col, shadowAt(vRoot));
        col = applyFog(col, distance(cameraPosition, vW));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.userData.noShadow = true; m.userData.ownsMaterial = true;
  return m;
}
