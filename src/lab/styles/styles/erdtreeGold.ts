import * as THREE from 'three';
import { hdr } from '../shared/celKit';
import { COLOR, EQUIRECT, NOISE, SCREEN } from '../shared/glsl';
import { createPbr } from '../shared/pbrKit';
import type { RenderStyle } from './types';

const SKY = /* glsl */ `
${EQUIRECT}
uniform vec3 uSunDir; uniform vec3 uGlowColor; uniform float uSkyGain;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 col = envSample(vec3(d.x, max(d.y, 0.0), d.z), 0.0) * uSkyGain;
  // A radiance far larger than the sun itself, like the Erdtree's crown lighting the whole sky.
  float s = max(dot(d, uSunDir), 0.0);
  col += uGlowColor * (pow(s, 5.0) * 0.06 + pow(s, 40.0) * 0.15 + pow(s, 600.0) * 4.0);
  gl_FragColor = vec4(col, 1.0);
}`;

/** Sun-scattering height fog and screen-space light shafts. */
const COMPOSITE = /* glsl */ `
${SCREEN}
${COLOR}
${NOISE}
uniform vec3 uSunDir; uniform vec3 uFogColor; uniform vec3 uScatterColor; uniform float uFog; uniform float uFogFall; uniform vec3 uRayColor; uniform float uRays;
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  vec3 ray = viewRay(vUv);
  float toSun = max(dot(ray, uSunDir), 0.0);
  if (!isSky(vUv)) {
    vec3 wp = worldPosAt(vUv);
    float dist = length(wp - uCamPos);
    // Analytic exponential height fog integrated along the view ray.
    float dy = wp.y - uCamPos.y;
    float k = abs(dy) > 0.01 ? (exp(-uCamPos.y * uFogFall) - exp(-wp.y * uFogFall)) / (dy * uFogFall) : exp(-uCamPos.y * uFogFall);
    float f = 1.0 - exp(-dist * uFog * max(k, 0.0));
    col = mix(col, mix(uFogColor, uScatterColor, pow(toSun, 3.0)), clamp(f, 0.0, 1.0));
  }
  // Light shafts: march towards the sun on screen, gathering unoccluded sky.
  vec4 sp = uViewProj * vec4(uCamPos + uSunDir * 100.0, 1.0);
  if (sp.w > 0.0) {
    vec2 sun = sp.xy / sp.w * 0.5 + 0.5;
    vec2 stepv = (sun - vUv) / 28.0;
    float jitter = hash12(gl_FragCoord.xy);
    float acc = 0.0, w = 1.0;
    vec2 p = vUv + stepv * jitter;
    for (int i = 0; i < 28; i++) {
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) acc += (isSky(p) ? 1.0 : 0.0) * w;
      w *= 0.955; p += stepv;
    }
    float facing = smoothstep(0.0, 0.5, dot(normalize((uInvView * vec4(0.0, 0.0, -1.0, 0.0)).xyz), uSunDir));
    col += uRayColor * acc / 28.0 * uRays * facing * (0.25 + 0.75 * pow(toSun, 2.0));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const erdtreeGold: RenderStyle = {
  id: 'erdtree-gold',
  label: 'Erdtree Gold',
  description: 'Elden Ring\'s golden side: physically based surfaces under a radiant gold sky, light shafts through haze, incantation-gold magic.',
  techniques: [
    'Custom PBR: GGX specular, wrapped subsurface diffuse',
    'HDR sky image-based lighting (roughness mip chain)',
    'Shadow-mapped sun aligned to the HDR sky',
    'Analytic height fog with sun in-scattering',
    'Screen-space light shafts',
    'HDR bloom, filmic tone map, gold/teal split grade',
  ],
  create(ctx) {
    return createPbr(ctx, {
      env: ctx.env!.dusk!,
      sunAzimuth: new THREE.Vector2(-1.0, -0.62),
      minElevation: 0.26,
      sunColor: hdr(3.6, 2.5, 1.15),
      envTint: hdr(1.0, 0.95, 0.85),
      envIntensity: 1.25,
      ambient: hdr(0.02, 0.025, 0.03),
      look: { saturation: 1.05, rim: hdr(0.9, 0.6, 0.22), rimPower: 3.2, skinSss: hdr(0.9, 0.3, 0.15) },
      sky: SKY,
      skyUniforms: { uGlowColor: { value: hdr(1.0, 0.72, 0.28) }, uSkyGain: { value: 0.2 } },
      composite: COMPOSITE,
      uniforms: {
        uFogColor: { value: hdr(0.2, 0.2, 0.2) }, uScatterColor: { value: hdr(0.6, 0.43, 0.2) }, uFog: { value: 0.011 }, uFogFall: { value: 0.16 },
        uRayColor: { value: hdr(1.0, 0.72, 0.3) }, uRays: { value: 0.12 },
      },
      bloom: { threshold: 1.1, knee: 0.6, radius: 1.2 },
      finish: { bloom: 0.45, exposure: 0.8, tonemap: 'filmic', saturation: 1.1, contrast: 1.04, shadowTint: hdr(0.9, 1.0, 1.08), highlightTint: hdr(1.06, 1.0, 0.9), vignette: 0.22, grain: 0.012, aberration: 0.0 },
      fx: { core: hdr(4.0, 2.7, 0.9), glow: hdr(1.8, 0.85, 0.12), intensity: 0.5, light: hdr(2.2, 1.4, 0.4) },
    });
  },
};
