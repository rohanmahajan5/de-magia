import * as THREE from 'three';
import { hdr } from '../shared/celKit';
import { COLOR, EQUIRECT, NOISE, SCREEN } from '../shared/glsl';
import { createPbr } from '../shared/pbrKit';
import type { RenderStyle } from './types';

const SKY = /* glsl */ `
${EQUIRECT}
${NOISE}
uniform vec3 uSunDir; uniform vec3 uMoonColor; uniform float uTime;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 env = envSample(vec3(d.x, max(d.y, 0.0), d.z), 0.0);
  float cloud = smoothstep(0.012, 0.05, dot(env, vec3(0.33)));
  vec3 col = env * 1.6;
  // Deep star field: jittered points on a direction grid, hidden by cloud.
  vec2 sp = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 90.0;
  vec2 cell = floor(sp); vec2 f = fract(sp) - 0.5;
  vec2 jit = hash22(cell) - 0.5; float mag = hash12(cell + 9.0);
  float star = smoothstep(0.09, 0.0, length(f - jit * 0.7)) * pow(mag, 7.0) * (0.7 + 0.3 * sin(uTime * 2.0 + mag * 60.0));
  col += mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.9, 0.8), hash12(cell + 3.0)) * star * 14.0 * (1.0 - cloud * 0.85);
  // Nebular band.
  col += vec3(0.05, 0.08, 0.2) * pow(fbm(d.xy * 3.0 + d.z), 3.0) * 2.0 * (1.0 - cloud * 0.7);
  // The moon, large and cold, where the HDR's sun was.
  float m = dot(d, uSunDir);
  float disc = smoothstep(0.9965, 0.9972, m);
  vec3 up = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))); vec2 mu = vec2(dot(d, up), dot(d, cross(up, uSunDir))) * 14.0;
  float maria = 0.72 + 0.28 * fbm(mu * 3.0 + 4.0);
  col = mix(col, uMoonColor * maria * 2.6, disc);
  col += uMoonColor * (pow(max(m, 0.0), 220.0) * 0.5 + pow(max(m, 0.0), 14.0) * 0.07);
  gl_FragColor = vec4(col, 1.0);
}`;

/** Moonlit ground mist, glowing spirit blossoms and spell light scattering in the air. */
const COMPOSITE = /* glsl */ `
${SCREEN}
${COLOR}
${NOISE}
uniform vec3 uSunDir; uniform vec3 uFogColor; uniform float uFog; uniform float uFogFall; uniform vec3 uBlossom; uniform vec3 uGlowPos; uniform vec3 uGlowColor;
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  vec4 g = texture2D(tGbuf, vUv);
  vec3 ray = viewRay(vUv);
  float dist = 200.0;
  if (!isSky(vUv)) {
    vec3 wp = worldPosAt(vUv);
    dist = length(wp - uCamPos);
    if (abs(g.a - 0.25) < 0.1) {
      // Spirit blossoms: sparse glowing points in the cracks of the ground, clustered by noise.
      vec2 q = wp.xz * 5.0; vec2 c = floor(q); vec2 f = fract(q) - 0.5;
      vec2 j = hash22(c) - 0.5; float pick = hash12(c + 2.7);
      float clump = smoothstep(0.42, 0.7, fbm(wp.xz * 0.22 + 3.0));
      float tw = 0.6 + 0.4 * sin(uTime * (1.0 + pick * 2.0) + pick * 30.0);
      float dot_ = smoothstep(0.13, 0.0, length(f - j * 0.6)) * step(0.72, pick) * clump * tw;
      col += uBlossom * dot_ * 6.0 + uBlossom * clump * 0.02;
    }
    float dy = wp.y - uCamPos.y;
    float k = abs(dy) > 0.01 ? (exp(-uCamPos.y * uFogFall) - exp(-wp.y * uFogFall)) / (dy * uFogFall) : exp(-uCamPos.y * uFogFall);
    float f = 1.0 - exp(-dist * uFog * max(k, 0.0));
    col = mix(col, uFogColor * (1.0 + 2.0 * pow(max(dot(ray, uSunDir), 0.0), 6.0)), clamp(f, 0.0, 1.0));
  }
  // In-scattering of the spell light: closed-form integral of 1/d^2 along the view ray.
  vec3 q = uGlowPos - uCamPos; float b = dot(q, ray); float h = sqrt(max(dot(q, q) - b * b, 1e-4));
  float tmax = min(dist, 60.0);
  float scatter = (atan((tmax - b) / h) + atan(b / h)) / h;
  col += uGlowColor * scatter * 0.0012;
  gl_FragColor = vec4(col, 1.0);
}`;

export const glintstoneNight: RenderStyle = {
  id: 'glintstone-night',
  label: 'Glintstone Night',
  description: 'Elden Ring\'s sorcery side: a full moon and star field, cold blue image-based light, and glintstone magic that actually lights the caster and the air.',
  techniques: [
    'Custom PBR with a local spell light (diffuse + GGX)',
    'Analytic in-scattering of the spell light through air',
    'Night sky: HDR clouds re-lit, procedural stars, moon, nebula',
    'Emissive spirit blossoms scattered in world space',
    'Height mist, strong HDR bloom, cool grade',
  ],
  create(ctx) {
    const glow = hdr(0.5, 1.5, 3.4);
    return createPbr(ctx, {
      env: ctx.env!.day!,
      sunAzimuth: new THREE.Vector2(-0.55, -1.0),
      minElevation: 0.42,
      sunColor: hdr(0.5, 0.72, 1.25),
      envTint: hdr(0.035, 0.07, 0.19),
      envIntensity: 1.0,
      ambient: hdr(0.004, 0.006, 0.014),
      look: { saturation: 0.95, rim: hdr(0.22, 0.2, 0.75), rimPower: 3.0, skinSss: hdr(0.3, 0.25, 0.5) },
      sky: SKY,
      skyUniforms: { uMoonColor: { value: hdr(0.8, 0.9, 1.1) } },
      composite: COMPOSITE,
      uniforms: {
        uFogColor: { value: hdr(0.02, 0.04, 0.1) }, uFog: { value: 0.02 }, uFogFall: { value: 0.3 },
        uBlossom: { value: hdr(0.2, 0.75, 2.2) }, uGlowPos: { value: new THREE.Vector3() }, uGlowColor: { value: glow },
      },
      bloom: { threshold: 0.95, knee: 0.5, radius: 1.3 },
      finish: { bloom: 0.6, exposure: 1.1, tonemap: 'filmic', saturation: 1.15, contrast: 1.03, shadowTint: hdr(0.92, 0.98, 1.1), highlightTint: hdr(1.0, 1.0, 1.02), vignette: 0.3, vignetteColor: 0x02030a, grain: 0.012, aberration: 0.0 },
      fx: { core: hdr(2.0, 4.5, 8.0), glow: hdr(0.15, 0.6, 2.6), intensity: 0.4, light: glow },
    });
  },
};
