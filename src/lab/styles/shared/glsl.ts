/** GLSL snippets shared by the style shaders. */

export const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.7; a *= 0.5; } return s; }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm3(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise3(p); p = p * 2.02 + 9.1; a *= 0.5; } return s; }
`;

export const COLOR = /* glsl */ `
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 saturateColor(vec3 c, float s){ return mix(vec3(luma(c)), c, s); }
vec3 toSRGB(vec3 c){ c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 acesFilm(vec3 x){ x *= 0.6; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
`;

/** Needs uniforms uNear, uFar. Returns positive view-space distance in metres. */
export const DEPTH = /* glsl */ `
uniform float uNear; uniform float uFar;
float linearDepth(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
`;

/**
 * Inputs every composite pass gets from the rig: lit scene colour, scene depth and the
 * G-buffer (view normal rgb + surface mask a), plus helpers to rebuild positions and find edges.
 */
export const SCREEN = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tGbuf;
uniform vec2 uTexel; uniform mat4 uInvProj; uniform mat4 uInvView; uniform vec3 uCamPos; uniform float uTime;
uniform mat4 uViewProj;
varying vec2 vUv;
${DEPTH}
vec3 viewPosAt(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
vec3 worldPosAt(vec2 uv){ return (uInvView * vec4(viewPosAt(uv), 1.0)).xyz; }
vec3 viewRay(vec2 uv){ vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0); return normalize((uInvView * vec4(normalize(p.xyz / p.w), 0.0)).xyz); }
float viewZ(vec2 uv){ return linearDepth(texture2D(tDepth, uv).x); }
bool isSky(vec2 uv){ return texture2D(tDepth, uv).x >= 0.99999; }
/** x: depth-discontinuity edge, y: normal-crease edge, both 0..1. */
vec2 edgesAt(vec2 uv, float width){
  vec2 o = uTexel * width;
  float zc = viewZ(uv);
  float z1 = viewZ(uv + vec2(o.x, 0.0)), z2 = viewZ(uv - vec2(o.x, 0.0)), z3 = viewZ(uv + vec2(0.0, o.y)), z4 = viewZ(uv - vec2(0.0, o.y));
  float dz = (abs(z1 + z2 - 2.0 * zc) + abs(z3 + z4 - 2.0 * zc)) / max(zc, 0.05);
  vec3 nc = texture2D(tGbuf, uv).xyz;
  vec3 n1 = texture2D(tGbuf, uv + vec2(o.x, 0.0)).xyz, n2 = texture2D(tGbuf, uv - vec2(o.x, 0.0)).xyz, n3 = texture2D(tGbuf, uv + vec2(0.0, o.y)).xyz, n4 = texture2D(tGbuf, uv - vec2(0.0, o.y)).xyz;
  float dn = length(n1 - nc) + length(n2 - nc) + length(n3 - nc) + length(n4 - nc);
  return vec2(smoothstep(0.02, 0.09, dz), smoothstep(0.7, 1.6, dn));
}
`;

/** Shared fragment preamble for surface materials: base colour with alpha test, normal mapping. */
export const SURFACE_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform bool uHasMap; uniform vec3 uColor; uniform float uAlphaTest; uniform float uMapBias;
uniform sampler2D uNormalMap; uniform bool uHasNormal; uniform float uNormalScale;
varying vec2 vUv; varying vec3 vWorldNormal; varying vec3 vViewNormal; varying vec3 vWorldPos; varying vec3 vViewPos;
vec4 baseColor(){
  vec4 c = vec4(uColor, 1.0);
  if (uHasMap) c *= texture2D(uMap, vUv, uMapBias);
  if (c.a < uAlphaTest) discard;
  return c;
}
/** World normal, flipped for back faces and perturbed by the normal map (no tangents needed). */
vec3 surfaceNormal(){
  vec3 N = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  if (uHasNormal) {
    vec3 q0 = dFdx(vWorldPos), q1 = dFdy(vWorldPos); vec2 st0 = dFdx(vUv), st1 = dFdy(vUv);
    vec3 q1p = cross(q1, N), q0p = cross(N, q0);
    vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
    float det = max(dot(T, T), dot(B, B));
    if (det > 0.0) {
      float s = inversesqrt(det);
      vec3 m = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0; m.xy *= uNormalScale;
      N = normalize(T * s * m.x + B * s * m.y + N * m.z);
    }
  }
  return N;
}
`;

/** Three.js shadow-map lookup for materials created with \`lights: true\`. */
export const SHADOW_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
`;

export const EQUIRECT = /* glsl */ `
uniform sampler2D uEnv; uniform float uEnvMaxLod; uniform float uEnvRot; uniform vec3 uEnvTint;
vec3 envSample(vec3 d, float lod){
  float c = cos(uEnvRot), s = sin(uEnvRot);
  d = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  return min(textureLod(uEnv, uv, lod).rgb, vec3(60.0)) * uEnvTint;
}
`;

/** 4-quadrant Kuwahara filter: flattens texture noise into brush-like patches, keeps edges. */
export const KUWAHARA = /* glsl */ `
vec3 kuwahara(sampler2D t, vec2 uv, vec2 stepSize){
  vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0), s0 = vec3(0.0), s1 = vec3(0.0), s2 = vec3(0.0), s3 = vec3(0.0);
  for (int j = 0; j <= 3; j++) for (int i = 0; i <= 3; i++) {
    vec2 o = vec2(float(i), float(j)) * stepSize; vec3 c;
    c = min(texture2D(t, uv + o * vec2(-1.0, -1.0)).rgb, vec3(4.0)); m0 += c; s0 += c * c;
    c = min(texture2D(t, uv + o * vec2(1.0, -1.0)).rgb, vec3(4.0)); m1 += c; s1 += c * c;
    c = min(texture2D(t, uv + o * vec2(-1.0, 1.0)).rgb, vec3(4.0)); m2 += c; s2 += c * c;
    c = min(texture2D(t, uv + o).rgb, vec3(4.0)); m3 += c; s3 += c * c;
  }
  const float n = 16.0;
  m0 /= n; m1 /= n; m2 /= n; m3 /= n;
  float v0 = dot(abs(s0 / n - m0 * m0), vec3(1.0)), v1 = dot(abs(s1 / n - m1 * m1), vec3(1.0)), v2 = dot(abs(s2 / n - m2 * m2), vec3(1.0)), v3 = dot(abs(s3 / n - m3 * m3), vec3(1.0));
  vec3 best = m0; float bv = v0;
  if (v1 < bv) { bv = v1; best = m1; }
  if (v2 < bv) { bv = v2; best = m2; }
  if (v3 < bv) { best = m3; }
  return best;
}
`;
