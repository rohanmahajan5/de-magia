import * as THREE from 'three';

/** Uniforms shared by every effect material (same object references, so one write updates all). */
export const G = {
  uTime: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
  /** 0 = pure additive light, 1 = alpha-blended "bodied" colour. Raised on bright stages so effects keep their hue against a daylight sky. */
  uBody: { value: 0.6 },
};

export const COMMON = /* glsl */ `
uniform float uTime;
uniform sampler2D uNoise;
uniform float uBody;
#define PI 3.14159265
#define TAU 6.2831853
float sat(float x){ return clamp(x, 0.0, 1.0); }
float hash11(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// noise.png: r = soft fbm, g = cellular, b = ridged veins
vec3 nz(vec2 uv){ return texture2D(uNoise, uv).rgb; }
// cel banding used by the radiant style: 3 soft-edged steps
float bands(float x, float n){ float f = x * n; float i = floor(f); return (i + smoothstep(0.35, 0.65, f - i)) / n; }
// 4-point glint (cross flare) around the origin of p in [-1,1]
float glint(vec2 p, float sharp){
  float d = length(p);
  float cross = 1.0 / (1.0 + sharp * abs(p.x) * abs(p.y) * 60.0);
  return cross * smoothstep(1.0, 0.0, d) ;
}
// premultiplied output: col is HDR light, a is coverage, body picks additive (0) .. alpha (1)
vec4 fx(vec3 col, float a, float body){ a = sat(a); return vec4(col * a, a * body); }
`;

export interface FxMatOpts {
  vertexShader: string;
  fragmentShader: string;
  uniforms?: Record<string, THREE.IUniform>;
  side?: THREE.Side;
  depthTest?: boolean;
}

/** ShaderMaterial with premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA) and the shared uniforms. */
export function fxMaterial(o: FxMatOpts): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...G, ...(o.uniforms ?? {}) },
    vertexShader: o.vertexShader,
    fragmentShader: COMMON + o.fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: o.depthTest ?? true,
    side: o.side ?? THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

export const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/** Camera-facing quad: the mesh's origin is the anchor, uScale its world size. */
export const BILLBOARD_VERT = /* glsl */ `
uniform float uScale;
varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uScale;
  gl_Position = projectionMatrix * mv;
}
`;

export const col = (hex: string | number): THREE.Color => new THREE.Color(hex);
export const QUAD = () => new THREE.PlaneGeometry(1, 1);
