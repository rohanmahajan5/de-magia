// Stylised foliage shading: soft-normal toon ramp on billboarded leaf cards, plus bark / vertex-colour plant materials.
import * as THREE from 'three';
import { GLSL_COMMON, commonUniforms, leafKinds, shared, type LeafKind } from './env';

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
const pending: Promise<unknown>[] = [];
/** Resolves once every texture requested so far has loaded (impostor bakes need real pixels). */
export const texturesReady = () => Promise.all(pending.splice(0));
export function tex(url: string, srgb = true): THREE.Texture {
  let t = texCache.get(url);
  if (!t) {
    const made = texLoader.load(url, () => done()); let done = () => {}; pending.push(new Promise<void>((r) => (done = r))); t = made; t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4;
    texCache.set(url, t);
  }
  return t;
}

/** Tunables shared by every foliage material so the GUI drives them all. */
export const foliageParams = {
  uBillboard: { value: 1.0 }, uBandSoft: { value: 0.06 }, uFlutter: { value: 0.12 }, uPuff: { value: 0.0 },
  uCardScale: { value: 1.0 }, uToon: { value: 1.0 }, uDebug: { value: 0 },
};

const INSTANCE_M = `
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = modelMatrix * instanceMatrix;
  #endif`;

export function foliageMaterial(opts: { map: string; kind?: string | LeafKind; billboard?: boolean; alphaTest?: number }): THREE.ShaderMaterial {
  const k = typeof opts.kind === 'object' ? opts.kind : leafKinds[opts.kind ?? 'leaf'];
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, alphaToCoverage: true,
    uniforms: {
      ...commonUniforms(), ...foliageParams,
      uMap: { value: tex(opts.map) }, uColShadow: k.shadow, uColMid: k.mid, uColLight: k.light, uEmissive: k.emissive,
      uAllowBillboard: { value: opts.billboard === false ? 0 : 1 }, uAlphaTest: { value: opts.alphaTest ?? 0.45 },
    },
    vertexShader: /* glsl */ `
      ${GLSL_COMMON}
      attribute vec3 _center; attribute vec4 color;
      uniform float uBillboard, uAllowBillboard, uFlutter, uPuff, uCardScale;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vCol;
      void main(){
        ${INSTANCE_M}
        vec3 off = position - _center;
        vec3 wc = (M * vec4(_center, 1.0)).xyz;
        vec3 origin = M[3].xyz;
        float g = gust(origin.xz);
        vec3 wind = vec3(uWindDir.x, 0.0, uWindDir.y);
        float sway = (g*0.8 + 0.2*sin(uTime*1.3 + origin.x*0.3 + origin.z*0.2)) * uWindStrength * color.b;
        vec3 wdisp = wind * sway * 0.3;
        float fl = sin(uTime*(3.0 + color.g*3.0) + color.g*40.0 + wc.y) * uFlutter * uWindStrength * (0.35 + g);
        vec3 wn = normalize(mat3(M) * normal);
        vec3 woff = mat3(M) * off * uCardScale;
        vec3 base = wc + wdisp + wn * uPuff;
        vec4 mvStatic = viewMatrix * vec4(base + woff + wn * fl * 0.12, 1.0);
        float size = length(woff) * 1.41421;
        float a = color.g * 6.2831 + fl;
        vec2 q = (uv - 0.5) * size; q = vec2(q.x*cos(a) - q.y*sin(a), q.x*sin(a) + q.y*cos(a));
        vec4 mvBB = viewMatrix * vec4(base, 1.0) + vec4(q, 0.0, 0.0);
        vec4 mv = mix(mvStatic, mvBB, uBillboard * uAllowBillboard);
        vUv = uv; vN = wn; vCol = color.rgb; vW = (inverse(viewMatrix) * mv).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform sampler2D uMap; uniform vec3 uColShadow, uColMid, uColLight, uEmissive;
      uniform float uBandSoft, uAlphaTest, uToon; uniform int uDebug;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vCol;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        if (t.a < uAlphaTest) discard;
        if (uShadowPass > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec3 N = normalize(vN);
        float ndl = dot(N, uSunDir) * 0.5 + 0.5;
        float occ = vCol.r;
        float l = ndl * (0.4 + 0.6 * occ) + (t.r - 0.6) * 0.10;
        float s = mix(0.45, uBandSoft, uToon);
        float b1 = smoothstep(0.34 - s, 0.34 + s, l), b2 = smoothstep(0.60 - s, 0.60 + s, l);
        vec3 col = mix(uColShadow, uColMid, b1); col = mix(col, uColLight, b2);
        col *= mix(0.86, 1.06, t.r) * (1.0 + (vCol.g - 0.5) * 0.14);
        vec3 V = normalize(cameraPosition - vW);
        float back = pow(max(dot(-V, uSunDir), 0.0), 3.0) * occ;
        col += uColLight * uSunColor * back * 0.35;
        col += uEmissive * (0.35 + 0.65 * occ);
        if (uDebug == 1) col = N * 0.5 + 0.5;
        if (uDebug == 2) col = vec3(occ);
        col = applyFog(col, distance(cameraPosition, vW));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Bark, vertex-coloured plants (flowers, ferns, ivy) and emissive "glow" plants. */
export function plantMaterial(opts: { mode: 'bark' | 'vcol' | 'glow'; map?: string; tint?: THREE.Color | { value: THREE.Color }; emissive?: number; sway?: number }): THREE.ShaderMaterial {
  const tint = opts.tint instanceof THREE.Color ? { value: opts.tint } : (opts.tint ?? (opts.mode === 'bark' ? shared.uBark : { value: new THREE.Color(0xffffff) }));
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    defines: { ...(opts.map ? { USE_BARKMAP: 1 } : {}), ...(opts.mode === 'bark' ? { MODE_BARK: 1 } : {}), ...(opts.mode === 'glow' ? { MODE_GLOW: 1 } : {}) },
    uniforms: {
      ...commonUniforms(), uMap: { value: opts.map ? tex(opts.map) : null }, uTint: tint,
      uEmissive: { value: opts.emissive ?? (opts.mode === 'glow' ? 1 : 0) }, uSway: { value: opts.sway ?? 0.3 },
    },
    vertexShader: /* glsl */ `
      ${GLSL_COMMON}
      attribute vec4 color; uniform float uSway;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec4 vCol;
      void main(){
        ${INSTANCE_M}
        vec3 wp = (M * vec4(position, 1.0)).xyz; vec3 origin = M[3].xyz;
        #if defined(MODE_BARK) || defined(MODE_GLOW)
          float w = color.b;
        #else
          float w = color.a;
        #endif
        float g = gust(origin.xz);
        float sway = (g*0.8 + 0.2*sin(uTime*1.3 + origin.x*0.3 + origin.z*0.2)) * uWindStrength * w;
        #if !defined(MODE_BARK) && !defined(MODE_GLOW)
          sway += sin(uTime*2.6 + origin.x*1.7 + origin.z*1.3) * 0.25 * w * uWindStrength;
        #endif
        wp += vec3(uWindDir.x, 0.0, uWindDir.y) * sway * uSway;
        vUv = uv; vN = normalize(mat3(M) * normal); vW = wp; vCol = color;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform sampler2D uMap; uniform vec3 uTint; uniform float uEmissive;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec4 vCol;
      void main(){
        if (uShadowPass > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
        float ndl = dot(N, uSunDir) * 0.5 + 0.5;
        #ifdef MODE_BARK
          vec3 albedo = uTint;
          #ifdef USE_BARKMAP
            albedo *= mix(0.55, 1.35, texture2D(uMap, vUv).r);
          #endif
          float l = smoothstep(0.38, 0.52, ndl);
          vec3 col = mix(albedo * uShadowTint * 1.6, albedo * 1.15, l);
        #elif defined(MODE_GLOW)
          vec3 V = normalize(cameraPosition - vW);
          float rim = pow(1.0 - abs(dot(N, V)), 1.5);
          vec3 col = uTint * (1.0 + rim * 0.6) * uEmissive;
        #else
          vec3 albedo = vCol.rgb * uTint;
          vec3 col = albedo * mix(0.62, 1.12, smoothstep(0.25, 0.75, ndl)) + albedo * uEmissive;
        #endif
        col = applyFog(col, distance(cameraPosition, vW));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Adds the shared gust sway to a built-in three material (used for sourced packs and ez-tree). */
export function addWind<T extends THREE.Material>(mat: T, height: number, amount = 0.25): T {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: shared.uTime, uWindDir: shared.uWindDir, uWindStrength: shared.uWindStrength, uWH: { value: height }, uWA: { value: amount } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform float uTime, uWindStrength, uWH, uWA; uniform vec2 uWindDir;
      float wHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(wHash(i), wHash(i+vec2(1,0)), f.x), mix(wHash(i+vec2(0,1)), wHash(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        mat4 wM = modelMatrix;
        #ifdef USE_INSTANCING
          wM = modelMatrix * instanceMatrix;
        #endif
        vec2 o = wM[3].xz; vec2 wp_ = o*0.05 - uWindDir*uTime*0.45;
        float g = wNoise(wp_)*0.65 + wNoise(wp_*2.9+7.3)*0.35;
        float w = pow(clamp(position.y / uWH, 0.0, 1.0), 2.0);
        float sw = (g*0.8 + 0.2*sin(uTime*1.3 + o.x*0.3 + o.y*0.2) + 0.1*sin(uTime*3.0 + position.x*2.0 + position.z*2.0)) * uWindStrength * w * uWA;
        vec3 wl = inverse(mat3(wM)) * vec3(uWindDir.x, 0.0, uWindDir.y);
        transformed += wl * sw;
      }`);
  };
  mat.customProgramCacheKey = () => 'wind';
  return mat;
}
