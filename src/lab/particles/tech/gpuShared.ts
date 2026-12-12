import * as THREE from 'three';
import { SimPreset } from '../presets';
import { ATLAS_URL, Palette, loadTexture } from '../types';

export const GLSL_COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uOrigin;
uniform float uRadius;
uniform float uFlatten;
uniform vec3 uDir;
uniform vec2 uSpeed;
uniform float uSpread;
uniform vec2 uLife;
uniform float uGravity;
uniform float uDrag;
uniform float uTurbAmp;
uniform float uTurbFreq;
uniform vec3 uTarget;
uniform float uAttract;
uniform float uSwirl;
uniform float uOneShot;

vec3 h33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Arnold-Beltrami-Childress flow: cheap, divergence-free swirl field.
vec3 abc(vec3 p) {
  return vec3(sin(p.z) + cos(p.y), sin(p.x) + cos(p.z), sin(p.y) + cos(p.x));
}
vec3 sphereDir(vec2 r) {
  float z = r.x * 2.0 - 1.0;
  float a = r.y * 6.2831853;
  float s = sqrt(max(0.0, 1.0 - z * z));
  return vec3(s * cos(a), z, s * sin(a));
}
vec3 spawnPos(vec3 r) {
  vec3 d = sphereDir(r.xy) * sqrt(r.z) * uRadius;
  d.y *= 1.0 - uFlatten;
  return uOrigin + d;
}
vec3 spawnVel(vec3 r) {
  vec3 d = normalize(mix(uDir, sphereDir(r.xy), uSpread) + 1e-4);
  return d * mix(uSpeed.x, uSpeed.y, r.z);
}
`;

/** Billboard expansion + colour/alpha over life. Expects P, V, age01, tSec, seed, dead. */
export const GLSL_BILLBOARD = /* glsl */ `
uniform vec2 uSize;
uniform vec2 uTiles;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uAlpha;
uniform float uFadeIn;
uniform float uFadeOut;
uniform float uStretch;
uniform float uSpin;
uniform float uTwinkle;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vHot;

void billboard(vec3 P, vec3 V, float a, float tSec, vec4 seed, bool dead) {
  vec4 mv = modelViewMatrix * vec4(P, 1.0);
  float size = mix(uSize.x, uSize.y, a) * (0.6 + 0.8 * seed.w);
  vec2 corner = position.xy;
  vec2 c;
  if (uStretch > 0.0) {
    vec3 vv = (modelViewMatrix * vec4(V, 0.0)).xyz;
    vec2 d = length(vv.xy) > 1e-4 ? normalize(vv.xy) : vec2(0.0, 1.0);
    float len = 1.0 + uStretch * length(vv) / max(size, 1e-3);
    c = d * corner.y * len + vec2(d.y, -d.x) * corner.x;
  } else {
    float rot = seed.z * 6.2831853 + uSpin * (seed.w - 0.5) * 2.0 * tSec;
    float cs = cos(rot), sn = sin(rot);
    c = vec2(corner.x * cs - corner.y * sn, corner.x * sn + corner.y * cs);
  }
  mv.xy += c * size;
  gl_Position = dead ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;

  float tile = floor(mix(uTiles.x, uTiles.y + 0.999, seed.x));
  vec2 cell = vec2(mod(tile, 4.0), 3.0 - floor(tile / 4.0));
  vUv = (cell + corner + 0.5) / 4.0;

  vColor = a < 0.35 ? mix(uC0, uC1, a / 0.35) : mix(uC1, uC2, (a - 0.35) / 0.65);
  float tw = 0.5 + 0.5 * sin(uTime * (5.0 + seed.y * 9.0) + seed.z * 40.0);
  vAlpha = uAlpha * smoothstep(0.0, uFadeIn, a) * pow(max(1.0 - a, 0.0), uFadeOut)
    * mix(1.0, 0.15 + 0.85 * tw * tw, uTwinkle);
  vHot = 1.0 - a;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uAdditive;
uniform float uWhiten;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vHot;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float a = t.a * vAlpha;
  if (a < 0.002) discard;
  // hot white core where the sprite is densest, like the reference spell cores
  vec3 col = mix(vColor, vec3(1.0), smoothstep(0.5, 1.0, t.a) * uWhiten * vHot);
  // encode first, premultiply after: encoding a premultiplied colour over-brightens faint pixels
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - uAdditive));
}
`;

export function simUniforms(p: SimPreset) {
  return {
    uTime: { value: 0 },
    uOrigin: { value: p.origin },
    uRadius: { value: p.radius },
    uFlatten: { value: p.flatten },
    uDir: { value: p.dir },
    uSpeed: { value: new THREE.Vector2(...p.speed) },
    uSpread: { value: p.spread },
    uLife: { value: new THREE.Vector2(...p.life) },
    uGravity: { value: p.gravity },
    uDrag: { value: p.drag },
    uTurbAmp: { value: p.turbAmp },
    uTurbFreq: { value: p.turbFreq },
    uTarget: { value: p.target ?? new THREE.Vector3() },
    uAttract: { value: p.attract },
    uSwirl: { value: p.swirl },
    uOneShot: { value: p.oneShot ? 1 : 0 },
  };
}

export function makeBillboardMaterial(
  p: SimPreset,
  palette: Palette,
  vertexMain: string,
  extraUniforms: Record<string, THREE.IUniform> = {},
): THREE.ShaderMaterial {
  const [c0, c1, c2] = p.colors(palette);
  return new THREE.ShaderMaterial({
    uniforms: {
      ...simUniforms(p),
      uSize: { value: new THREE.Vector2(...p.size) },
      uTiles: { value: new THREE.Vector2(...p.tiles) },
      uC0: { value: c0 },
      uC1: { value: c1 },
      uC2: { value: c2 },
      uAlpha: { value: p.alpha },
      uFadeIn: { value: p.fadeIn },
      uFadeOut: { value: p.fadeOut },
      uStretch: { value: p.stretch },
      uSpin: { value: p.spin },
      uTwinkle: { value: p.twinkle },
      uAtlas: { value: loadTexture(ATLAS_URL) },
      uAdditive: { value: p.additive },
      uWhiten: { value: Math.max(0, p.additive - 0.5) * 1.2 },
      ...extraUniforms,
    },
    vertexShader: GLSL_COMMON + GLSL_BILLBOARD + vertexMain,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    // premultiplied "additive-to-alpha" blend: one material covers glow and smoke
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Unit quad instanced `count` times with a vec4 random seed per instance. */
export function makeQuadGeometry(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  return g;
}
