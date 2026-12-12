import * as THREE from 'three';
import { createCel, hdr } from '../shared/celKit';
import { COLOR, KUWAHARA, NOISE, SCREEN } from '../shared/glsl';
import type { RenderStyle } from './types';

/** Stylised daytime sky: clean gradient, a soft sun and banded cumulus, after Genshin's skies. */
export const ANIME_SKY = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uTime; uniform float uCloudiness;
varying vec3 vDir;
${NOISE}
float cloudField(vec2 p){ return fbm(p) + 0.35 * vnoise(p * 0.35 + 4.0); }
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
  float s = max(dot(d, uSunDir), 0.0);
  col += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 14.0 + pow(s, 40.0) * 0.5 + pow(s, 6.0) * 0.18);
  // Cumulus banks: project onto a dome so they pile up towards the horizon.
  vec2 p = d.xz / (d.y + 0.22) * 1.1 + vec2(uTime * 0.006, 0.0);
  float n = cloudField(p * 1.3);
  float cover = smoothstep(uCloudiness, uCloudiness + 0.05, n) * smoothstep(-0.02, 0.1, d.y);
  // Two flat tones plus a bright sun-side cap: painted, not volumetric.
  float n2 = cloudField(p * 1.3 + uSunDir.xz * 0.12 + vec2(0.0, 0.07));
  float lit = smoothstep(-0.02, 0.06, n - n2 + 0.02);
  vec3 cloud = mix(uCloudShade, uCloudLit, lit);
  cloud = mix(cloud, uCloudLit * 1.15, smoothstep(uCloudiness + 0.2, uCloudiness + 0.3, n) * 0.6);
  col = mix(col, cloud, cover * 0.96);
  col = mix(col, uHorizon * 1.05, smoothstep(0.08, -0.02, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Depth-offset rim light on characters plus soft aerial haze. */
export const CEL_COMPOSITE = /* glsl */ `
${SCREEN}
${COLOR}
${KUWAHARA}
uniform float uPaint;
uniform vec3 uSunView; uniform vec3 uRimColor; uniform float uRimWidth; uniform vec3 uHazeColor; uniform float uHaze;
void main(){
  vec4 g = texture2D(tGbuf, vUv);
  // Environment only: melt photo-scanned texture into painted patches. Characters stay crisp.
  vec3 col = g.a < 0.7 && g.a > 0.1 && uPaint > 0.0 ? kuwahara(tScene, vUv, uTexel * uPaint) : texture2D(tScene, vUv).rgb;
  float z = viewZ(vUv);
  if (g.a > 0.7) {
    // Screen-space rim: step towards the light in screen space; if the scene falls away behind
    // that step, this pixel is on the lit silhouette. Uniform width, independent of mesh normals.
    vec3 n = g.xyz * 2.0 - 1.0;
    vec2 dir = normalize(uSunView.xy + n.xy * 0.6 + vec2(0.0, 0.25));
    vec2 o = dir * uRimWidth * vec2(uTexel.x / uTexel.y, 1.0) / z;
    float rim = smoothstep(0.12, 0.4, viewZ(vUv + o) - z);
    col += uRimColor * rim * (0.35 + 0.65 * luma(col));
  }
  if (!isSky(vUv)) {
    vec3 wp = worldPosAt(vUv);
    float dist = length(wp - uCamPos);
    float f = (1.0 - exp(-dist * uHaze)) * (1.0 - smoothstep(0.0, 14.0, wp.y) * 0.5);
    col = mix(col, uHazeColor, f);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const teyvatCel: RenderStyle = {
  id: 'teyvat-cel',
  label: 'Teyvat Cel',
  description: 'Genshin-style cel shading: flat two-tone forms with a warm terminator, coloured linework, a clean rim light and a bright painted sky.',
  techniques: [
    'Two-tone ramp with tinted terminator and authored shade colours',
    'Face normals bent to a head sphere (no nose/brow shadows)',
    'Inverted-hull outlines tinted from the albedo',
    'Screen-space depth rim light',
    'Hair band ("angel ring") highlight',
    'Procedural painted cumulus sky, aerial haze, bloom',
  ],
  create(ctx) {
    const sunDirection = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();
    return createCel(ctx, {
      sunDirection,
      keyColor: hdr(1.0, 0.97, 0.92),
      shadeLight: hdr(0.86, 0.88, 1.0),
      skyLight: hdr(0.015, 0.025, 0.04),
      character: { rampEdge: 0.5, rampSoft: 0.035, shadowStrength: 0.85, terminator: hdr(0.1, 0.02, 0.06), shade: 0.82, spec: hdr(0.55, 0.55, 0.6), rim: hdr(0.05, 0.06, 0.08), rimPower: 3.0, saturation: 1.08 },
      skin: { rampEdge: 0.46, rampSoft: 0.05, shadowStrength: 0.6, terminator: hdr(0.28, 0.07, 0.03), shade: 0.92, spec: hdr(0, 0, 0), rim: hdr(0.06, 0.05, 0.05), rimPower: 3.0, saturation: 1.05 },
      environment: { rampEdge: 0.48, rampSoft: 0.22, shadowStrength: 1.0, terminator: hdr(0.05, 0.03, 0.0), shade: 0.7, spec: hdr(0, 0, 0), rim: hdr(0, 0, 0), rimPower: 4.0, saturation: 1.5, mapBias: 1.6, normalScale: 0.35 },
      hull: { width: 0.0042, darken: 0.32, tint: 0xffffff },
      sky: {
        fragment: ANIME_SKY,
        uniforms: {
          uSunDir: { value: sunDirection }, uTime: { value: 0 }, uCloudiness: { value: 0.66 },
          uZenith: { value: hdr(0.07, 0.27, 0.8) }, uHorizon: { value: hdr(0.55, 0.8, 1.0) },
          uCloudLit: { value: hdr(1.0, 0.99, 0.96) }, uCloudShade: { value: hdr(0.62, 0.74, 0.96) },
        },
      },
      composite: CEL_COMPOSITE,
      uniforms: {
        uSunView: { value: new THREE.Vector3() }, uRimColor: { value: hdr(0.9, 0.88, 0.8) }, uRimWidth: { value: 0.014 },
        uPaint: { value: 0.75 }, uHazeColor: { value: hdr(0.6, 0.8, 1.0) }, uHaze: { value: 0.022 },
      },
      bloom: { threshold: 1.05, knee: 0.25, radius: 1.0 },
      finish: { bloom: 0.5, exposure: 1.0, tonemap: 'soft', saturation: 1.08, contrast: 1.03, shadowTint: 0xffffff, highlightTint: 0xffffff, vignette: 0.0, grain: 0.0, aberration: 0.0 },
      fx: { core: hdr(0.8, 2.4, 2.9), glow: hdr(0.1, 0.8, 1.3), intensity: 0.55, additive: true, light: hdr(0.2, 0.7, 0.9) },
    });
  },
};
