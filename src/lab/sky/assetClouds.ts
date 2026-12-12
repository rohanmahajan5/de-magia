import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { U } from './shared';

const BASE = '/sky/clouds/';
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function placements(n: number) {
  const out: { x: number; y: number; z: number; s: number; flip: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = 900 + Math.pow(rnd(), 0.7) * 3300;
    out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: 160 + rnd() * 380 + r * 0.05, s: (0.55 + rnd() * 0.9) * (0.5 + r / 2600), flip: rnd() < 0.5 ? -1 : 1 });
  }
  return out.sort((p, q) => (q.x * q.x + q.z * q.z) - (p.x * p.x + p.z * p.z));
}

const common = () => ({
  ...U,
  uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() }, uCover: { value: 0.5 }, uToon: { value: 0 }, uAerial: { value: 0.00018 },
});

/**
 * Billboard cumulus cards baked in Blender (Cycles volume) with six-way lighting:
 * map A = light from right / top / front in RGB (+ alpha), map B = left / bottom / back.
 */
export function createCloudCards() {
  const group = new THREE.Group();
  const uniforms = common();
  const loader = new THREE.TextureLoader();
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.42, 0);
  for (let k = 0; k < 4; k++) {
    const tex = (s: string) => { const t = loader.load(`${BASE}cloud_card_${k}_${s}.png`); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t; };
    const P = placements(16);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
    const inst = new Float32Array(P.length * 4), inst2 = new Float32Array(P.length * 2);
    P.forEach((p, i) => { inst.set([p.x, p.y, p.z, p.s * 950], i * 4); inst2.set([p.flip, rnd()], i * 2); });
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
    geo.setAttribute('aInst2', new THREE.InstancedBufferAttribute(inst2, 2));
    geo.instanceCount = P.length;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uA: { value: tex('a') }, uB: { value: tex('b') } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aInst; attribute vec2 aInst2;
        uniform vec3 uLightDir; uniform float uCover;
        varying vec2 vUv; varying vec3 vL; varying float vDist; varying float vRnd; varying vec3 vRd;
        void main(){
          vec3 c = aInst.xyz + modelMatrix[3].xyz + vec3(cameraPosition.x, 0., cameraPosition.z) * .9;   // far layer: near-infinite parallax
          vec3 toCam = normalize(vec3(cameraPosition.x - c.x, 0., cameraPosition.z - c.z));
          vec3 right = cross(vec3(0., 1., 0.), toCam);
          vec3 wp = c + right * position.x * aInst.w * aInst2.x + vec3(0., 1., 0.) * position.y * aInst.w;
          vUv = uv; vRnd = aInst2.y;
          vL = vec3(dot(uLightDir, right) * aInst2.x, uLightDir.y, dot(uLightDir, toCam));
          vDist = length(wp - cameraPosition); vRd = (wp - cameraPosition) / vDist;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uA, uB; uniform vec3 uLit, uShade, uHaze, uSunColor, uSunDir; uniform float uCover, uToon, uAerial, uFlash;
        varying vec2 vUv; varying vec3 vL; varying float vDist; varying float vRnd; varying vec3 vRd;
        void main(){
          vec4 a = texture2D(uA, vUv); vec4 b = texture2D(uB, vUv);
          float keep = step(vRnd, uCover * 1.6);           // cover slider thins the population
          float erode = mix(.75, .02, clamp(uCover * 1.3, 0., 1.));
          float alpha = smoothstep(erode, erode + mix(.5, .08, uToon), a.a) * keep;
          if (alpha < .004) discard;
          float l = a.r * max(vL.x, 0.) + b.r * max(-vL.x, 0.) + a.g * max(vL.y, 0.) + b.g * max(-vL.y, 0.) + a.b * max(vL.z, 0.) + b.b * max(-vL.z, 0.);
          l = clamp(l * 1.5 + .12 * (a.g + a.b), 0., 1.);
          l = mix(l, smoothstep(.0, .08, l - .3) * .55 + smoothstep(0., .08, l - .62) * .45, uToon);
          vec3 c = mix(uShade, uLit, l);
          c += uSunColor * b.b * max(-vL.z, 0.) * pow(max(dot(vRd, uSunDir), 0.), 4.) * 2.;   // back-lit rim
          c += vec3(.7, .6, 1.) * uFlash * 2.;
          c = mix(c, uHaze, 1. - exp(-vDist * uAerial));
          gl_FragColor = vec4(c, alpha);
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = -40;
    group.add(m);
  }
  return { group, uniforms };
}

/** The same Blender puff clusters as solid meshes with a toon ramp, rim light and fresnel-soft silhouettes. */
export function createCloudMeshes() {
  const group = new THREE.Group();
  const uniforms = common();
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: /* glsl */ `
      uniform float uTime, uCover;
      varying vec3 vN; varying vec3 vW; varying float vH;
      void main(){
        vec3 p = position; vH = p.y;
        p += normal * (sin(p.x * 3. + uTime * .3) + sin(p.z * 2.3 - uTime * .23)) * .035;
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.);
        w.xz += cameraPosition.xz * .9;
        vW = w.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLit, uShade, uHaze, uSunColor, uLightDir, uSunDir; uniform float uToon, uAerial, uFlash;
      varying vec3 vN; varying vec3 vW; varying float vH;
      void main(){
        vec3 n = normalize(vN); vec3 v = cameraPosition - vW; float dist = length(v); v /= dist;
        float l = dot(n, uLightDir) * .5 + .5;
        l = l * (.55 + .45 * smoothstep(0., 1.4, vH));
        float lt = smoothstep(.36, .42, l) * .5 + smoothstep(.6, .66, l) * .5;
        l = mix(smoothstep(.15, .85, l), lt, uToon);
        vec3 c = mix(uShade, uLit, l);
        float fr = 1. - abs(dot(n, v));
        c += uSunColor * pow(fr, 3.) * pow(max(dot(-v, uSunDir), 0.), 3.) * 1.5;
        c += vec3(.7, .6, 1.) * uFlash * 2.;
        c = mix(c, uHaze, 1. - exp(-dist * uAerial));
        gl_FragColor = vec4(c, smoothstep(1., .55, fr));
      }`,
  });
  new GLTFLoader().load(`${BASE}cloud_meshes.glb`, (gltf) => {
    const geos: THREE.BufferGeometry[] = [];
    gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) geos.push((o as THREE.Mesh).geometry); });
    const d = new THREE.Object3D();
    geos.forEach((g) => {
      const P = placements(14);
      const im = new THREE.InstancedMesh(g, mat, P.length);
      P.forEach((p, i) => {
        const s = p.s * 170;
        d.position.set(p.x, p.y, p.z); d.scale.set(s, s, s); d.rotation.set(0, rnd() * 6.28, 0); d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
      });
      im.frustumCulled = false; im.renderOrder = -40;
      group.add(im);
    });
  });
  return { group, uniforms };
}
