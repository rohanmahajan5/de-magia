import * as THREE from 'three';
import { U } from './shared';
import { heightAt } from './landscape';

/**
 * Light shafts, variant A: big additive beam cards aligned with the light direction and
 * billboarded around their axis (the look of the Erdtree rays over Limgrave/Liurnia).
 */
export function createShaftCards(n = 34) {
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const a = new Float32Array(n * 4), b = new Float32Array(n * 3);
  let s = 99; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2, r = 70 + Math.pow(rnd(), 0.8) * 950;
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    a.set([x, Math.max(heightAt(x, z), 0) - 5, z, 12 + rnd() * 55 + r * 0.05], i * 4);
    b.set([420 + rnd() * 500, rnd(), 0.35 + rnd() * 0.65], i * 3);
  }
  geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(a, 4));
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(b, 3));
  geo.instanceCount = n;
  const uniforms = { ...U, uColor: { value: new THREE.Color() }, uIntensity: { value: 0 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aBase; attribute vec3 aInfo; uniform vec3 uLightDir; varying vec2 vUv; varying vec3 vInfo; varying float vFade;
      void main(){
        vec3 axis = uLightDir; vec3 base = aBase.xyz;
        vec3 side = normalize(cross(axis, cameraPosition - base));
        vec3 wp = base + axis * aInfo.x * position.y + side * position.x * aBase.w * (1. + position.y * .6);
        vUv = uv; vInfo = aInfo;
        vFade = smoothstep(20., 90., length(cameraPosition - base));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity, uTime; varying vec2 vUv; varying vec3 vInfo; varying float vFade;
      void main(){
        float x = 1. - abs(vUv.x * 2. - 1.);
        float streak = .6 + .4 * sin(vUv.x * 37. + vInfo.y * 60.) * sin(vUv.x * 13. + vInfo.y * 20. + uTime * .15);
        float a = pow(x, 1.6) * streak * smoothstep(0., .12, vUv.y) * smoothstep(1., .35, vUv.y);
        a *= .6 + .4 * sin(uTime * .25 + vInfo.y * 30.);
        gl_FragColor = vec4(uColor * a * uIntensity * vInfo.z * vFade * .5, 1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  return { mesh, uniforms };
}

/**
 * Final pass: light shafts variant B (screen-space radial god rays from sky pixels, after GPU Gems 3 ch. 13),
 * exposure, Khronos PBR Neutral tone map and sRGB encode.
 */
export function createComposite() {
  const uniforms = {
    tScene: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uSunUv: { value: new THREE.Vector2(0.5, 0.5) }, uRays: { value: 0 }, uRayColor: { value: new THREE.Color() },
    uExposure: { value: 1 }, uAspect: { value: 1 }, uFlash: U.uFlash,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tScene, tDepth; uniform vec2 uSunUv; uniform float uRays, uExposure, uAspect, uFlash; uniform vec3 uRayColor;
      vec3 neutral(vec3 c){
        const float start = .8 - .04, desat = .15;
        float x = min(c.r, min(c.g, c.b)); float off = x < .08 ? x - 6.25 * x * x : .04; c -= off;
        float peak = max(c.r, max(c.g, c.b)); if (peak < start) return c;
        float d = 1. - start; float np = 1. - d * d / (peak + d - start); c *= np / peak;
        float g = 1. - 1. / (desat * (peak - np) + 1.); return mix(c, vec3(np), g);
      }
      void main(){
        vec3 col = texture2D(tScene, vUv).rgb;
        if (uRays > 0.) {
          const int N = 56;
          vec2 delta = (vUv - uSunUv) * (.92 / float(N));
          float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          vec2 p = vUv - delta * jit; float w = 1.; float acc = 0.;
          for (int i = 0; i < N; i++) {
            p -= delta;
            float sky = step(.999999, texture2D(tDepth, p).r);
            vec3 s = texture2D(tScene, p).rgb;
            vec2 q = (p - uSunUv) * vec2(uAspect, 1.);
            acc += sky * min(dot(s, vec3(.3333)), 4.) * exp(-dot(q, q) * 5.) * w;
            w *= .972;
          }
          col += uRayColor * acc / float(N) * uRays * 2.2;
        }
        col *= uExposure * (1. + uFlash * 1.5);
        col = neutral(col);
        gl_FragColor = vec4(pow(clamp(col, 0., 1.), vec3(1. / 2.2)), 1.);
      }`,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false; scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { scene, camera, uniforms };
}
