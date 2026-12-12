import * as THREE from 'three';
import { createCel, hdr } from '../shared/celKit';
import { COLOR, NOISE, SCREEN } from '../shared/glsl';
import { ANIME_SKY } from './teyvatCel';
import type { RenderStyle } from './types';

/** The world drops to one saturated element colour; the caster stays cel-lit with a hot rim. */
const COMPOSITE = /* glsl */ `
${SCREEN}
${COLOR}
${NOISE}
uniform vec3 uSunView; uniform vec3 uRimColor; uniform float uRimWidth; uniform vec3 uHeroPos; uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uHot;
void main(){
  float aspect = uTexel.y / uTexel.x;
  vec3 col = texture2D(tScene, vUv).rgb;
  vec4 g = texture2D(tGbuf, vUv);
  float z = viewZ(vUv);
  vec4 hp = uViewProj * vec4(uHeroPos, 1.0);
  vec2 d = (vUv - (hp.xy / hp.w * 0.5 + 0.5)) * vec2(aspect, 1.0);
  float r = length(d), a = atan(d.y, d.x);
  if (g.a > 0.7) {
    vec3 n = g.xyz * 2.0 - 1.0;
    // Rim from both sides: the burst lights the caster from behind.
    float rim = 0.0;
    for (int i = 0; i < 2; i++) {
      vec2 dir = normalize(vec2(i == 0 ? 1.0 : -1.0, 0.35) + n.xy * 0.8);
      vec2 o = dir * uRimWidth * vec2(1.0 / aspect, 1.0) / z;
      rim = max(rim, smoothstep(0.12, 0.4, viewZ(vUv + o) - z));
    }
    col = col * mix(vec3(1.0), uMid * 2.2, 0.16) + uRimColor * rim;
  } else {
    float l = luma(col);
    // Duotone the world: darks to the deep colour, lights to the mid colour.
    vec3 bg = mix(uDeep, uMid, smoothstep(0.02, 0.9, l));
    // Halo behind the caster and anime speed lines converging on them.
    bg += uHot * (exp(-r * 3.2) * 0.22 + exp(-r * 9.0) * 0.25);
    float seg = floor(a * 57.3) ;
    float streak = smoothstep(0.62, 0.98, hash12(vec2(seg, floor(uTime * 14.0)))) * smoothstep(0.02, 0.0, abs(fract(a * 57.3) - 0.5) - 0.5 + 0.42 * hash12(vec2(seg, 3.0)));
    bg += uHot * streak * smoothstep(0.22 + 0.25 * hash12(vec2(seg, 9.0)), 0.9, r) * 0.4;
    // Spell effects (anything already brighter than white) punch through untouched.
    col = mix(bg, col, smoothstep(0.75, 1.6, max(col.r, max(col.g, col.b))));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const elementalBurst: RenderStyle = {
  id: 'elemental-burst',
  label: 'Elemental Burst',
  description: 'The moment a Genshin burst fires: the world collapses to one element colour, speed lines converge, and the caster stays crisp with a hot double rim.',
  techniques: [
    'Mask-driven split grade: duotone world, untouched character',
    'Double screen-space rim light in the element colour',
    'Radial speed lines and halo anchored to the caster on screen',
    'HDR effect pass-through into heavy bloom',
    'Chromatic aberration and tinted vignette',
  ],
  create(ctx) {
    const sunDirection = new THREE.Vector3(-0.3, 0.55, 0.78).normalize();
    return createCel(ctx, {
      sunDirection,
      keyColor: hdr(1.0, 1.0, 0.98),
      shadeLight: hdr(0.62, 0.82, 0.86),
      skyLight: hdr(0.0, 0.05, 0.04),
      character: { rampEdge: 0.52, rampSoft: 0.03, shadowStrength: 0.9, terminator: hdr(0.0, 0.1, 0.08), shade: 0.72, spec: hdr(0.5, 0.7, 0.65), rim: hdr(0.05, 0.3, 0.22), rimPower: 2.5, saturation: 1.1 },
      skin: { rampEdge: 0.48, rampSoft: 0.04, shadowStrength: 0.6, terminator: hdr(0.2, 0.06, 0.03), shade: 0.85, spec: hdr(0, 0, 0), rim: hdr(0.05, 0.25, 0.2), rimPower: 2.5, saturation: 1.0 },
      environment: { rampEdge: 0.5, rampSoft: 0.1, shadowStrength: 1.0, terminator: hdr(0, 0, 0), shade: 0.45, spec: hdr(0, 0, 0), rim: hdr(0, 0, 0), rimPower: 4.0, saturation: 1.0, mapBias: 2.0, normalScale: 0.4 },
      hull: { width: 0.0046, darken: 0.22, tint: 0xffffff },
      sky: {
        fragment: ANIME_SKY,
        uniforms: {
          uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uTime: { value: 0 }, uCloudiness: { value: 0.6 },
          uZenith: { value: hdr(0.02, 0.05, 0.05) }, uHorizon: { value: hdr(0.12, 0.3, 0.26) },
          uCloudLit: { value: hdr(0.4, 0.75, 0.62) }, uCloudShade: { value: hdr(0.1, 0.3, 0.26) },
        },
      },
      composite: COMPOSITE,
      uniforms: {
        uSunView: { value: new THREE.Vector3() }, uRimColor: { value: hdr(0.5, 1.7, 1.2) }, uRimWidth: { value: 0.016 }, uHeroPos: { value: new THREE.Vector3() },
        uDeep: { value: hdr(0.004, 0.035, 0.035) }, uMid: { value: hdr(0.06, 0.42, 0.33) }, uHot: { value: hdr(0.2, 0.95, 0.62) },
      },
      bloom: { threshold: 1.0, knee: 0.4, radius: 1.3 },
      finish: { bloom: 0.55, exposure: 1.0, tonemap: 'soft', saturation: 1.15, contrast: 1.06, shadowTint: 0xffffff, highlightTint: 0xffffff, vignette: 0.5, vignetteColor: hdr(0.0, 0.03, 0.03), grain: 0.0, aberration: 0.06 },
      fx: { core: hdr(1.6, 4.5, 3.0), glow: hdr(0.15, 1.6, 0.9), intensity: 0.6, additive: true, light: hdr(0.15, 0.8, 0.5) },
    });
  },
};
