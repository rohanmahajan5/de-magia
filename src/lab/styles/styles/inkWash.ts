import * as THREE from 'three';
import { createCel, hdr } from '../shared/celKit';
import { COLOR, KUWAHARA, NOISE, SCREEN } from '../shared/glsl';
import type { RenderStyle } from './types';

/** Ink-and-wash on paper: brush lines from depth/normal edges, granulating washes, misty peaks. */
const COMPOSITE = /* glsl */ `
${SCREEN}
${COLOR}
${NOISE}
${KUWAHARA}
uniform vec3 uPaper; uniform vec3 uInk; uniform vec3 uSeal; uniform vec3 uSunDir;
void main(){
  float aspect = uTexel.y / uTexel.x;
  vec2 puv = vUv * vec2(aspect, 1.0);
  float fibre = fbm(puv * vec2(220.0, 60.0)) * 0.5 + fbm(puv * 340.0) * 0.5;
  vec3 paper = uPaper * (0.9 + 0.14 * fibre);
  // Hand wobble: every lookup is nudged by low-frequency noise so no line is ruler-straight.
  vec2 uv = vUv + (vec2(vnoise(puv * 34.0), vnoise(puv * 34.0 + 7.3)) - 0.5) * uTexel * 5.0;
  vec4 g = texture2D(tGbuf, uv);
  bool chr = g.a > 0.7;
  vec3 col;
  float lineFade = 1.0;
  if (isSky(uv)) {
    vec3 ray = viewRay(uv); float az = atan(ray.z, ray.x); float el = ray.y;
    col = paper;
    // Pale sun disc.
    col = mix(col, uSeal * 1.05, smoothstep(0.9982, 0.9986, dot(ray, normalize(vec3(-uSunDir.x, 0.22, -uSunDir.z)))) * 0.75);
    // Three ranges of peaks, each fading into mist at its foot (shan shui "level distance").
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float ridge = (fbm(vec2(az * (2.2 + fi * 1.7) + fi * 13.0, fi * 3.0)) - 0.32) * (0.36 - fi * 0.09) + 0.015;
      ridge += pow(vnoise(vec2(az * (9.0 + fi * 6.0), fi)), 3.0) * 0.07;
      float m = smoothstep(ridge + 0.003, ridge - 0.003, el);
      float body = smoothstep(ridge - 0.16 - fi * 0.03, ridge, el);
      float tone = (0.16 + 0.17 * fi) * (0.75 + 0.5 * fbm(vec2(az * 30.0, el * 60.0)));
      col = mix(col, mix(paper, uInk, tone), m * body);
    }
    lineFade = 0.0;
  } else {
    vec3 sc = kuwahara(tScene, uv, uTexel * 1.4);
    vec3 wp = worldPosAt(uv); float dist = length(wp - uCamPos);
    float l = luma(sc);
    // Washes: luminance pooled into a few values with noisy boundaries, pigment kept as a tint.
    float n = fbm(puv * 7.0) - 0.5;
    float v = clamp(l * 1.25 + n * 0.16, 0.0, 1.0) * 3.0;
    float lv = (floor(v) + smoothstep(0.35, 0.65, fract(v))) / 3.0;
    vec3 hue = clamp(sc / max(l, 0.06), 0.0, 1.8);
    vec3 pigment = mix(vec3(1.0), hue, chr ? 0.85 : 0.42);
    vec3 wash = mix(uInk * 1.6 + 0.08, vec3(1.0), pow(lv, 0.8));
    col = paper * wash * pigment;
    // Pigment settles into paper grain and darkens at the rim of each wash.
    col *= 0.93 + 0.14 * fibre;
    col *= 1.0 - 0.25 * clamp(fwidth(lv) * 6.0, 0.0, 1.0);
    // Distance dissolves into bare paper.
    float mist = smoothstep(7.0, 42.0, dist) * 0.92;
    col = mix(col, paper, mist);
    lineFade = 1.0 - mist;
  }
  // Brush line: heavier on silhouettes, lighter on creases, breaking up like a dry brush.
  vec2 e = edgesAt(uv, chr ? 1.0 : 1.5);
  float line = max(e.x, e.y * 0.55) * lineFade;
  float dry = smoothstep(0.15, 0.7, vnoise(puv * 110.0) + 0.3 * vnoise(puv * 13.0));
  col = mix(col, uInk, line * mix(0.45, 0.95, dry));
  // Seal stamp, bottom right.
  vec2 sp = (vUv - vec2(1.0 - 0.07 / aspect, 0.2)) * vec2(aspect, 1.0) / 0.04;
  float box = max(abs(sp.x), abs(sp.y));
  if (box < 1.0) {
    vec2 c = floor((sp * 0.5 + 0.5) * 2.0); vec2 f = fract((sp * 0.5 + 0.5) * 2.0) - 0.5;
    float glyph = step(abs(f.x - (hash12(c) - 0.5) * 0.4), 0.07) + step(abs(f.y - (hash12(c + 5.0) - 0.5) * 0.5), 0.07) * step(abs(f.x), 0.36) + step(abs(f.y + 0.3), 0.06) * step(abs(f.x), 0.3);
    float border = step(0.84, box);
    float stamp = clamp(border + glyph * step(box, 0.74), 0.0, 1.0) * smoothstep(0.25, 0.5, fbm(puv * 160.0) + 0.25);
    col = mix(col, uSeal, stamp * 0.9);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const inkWash: RenderStyle = {
  id: 'ink-wash',
  label: 'Ink & Wash',
  description: 'Shan shui ink painting for the Daoist thread: brush lines found from depth and normals, granulating colour washes on paper, peaks dissolving into mist.',
  techniques: [
    'Screen-space line art from depth + normal discontinuities',
    'Noise-wobbled lookups and dry-brush line breakup',
    'Kuwahara filter, then luminance pooled into washes',
    'Paper fibre, pigment granulation, wash-edge darkening',
    'Procedural mountain ranges and mist; seal stamp',
  ],
  create(ctx) {
    const flat = { rampEdge: 0.5, rampSoft: 0.12, shadowStrength: 0.7, terminator: hdr(0, 0, 0), shade: 0.75, spec: hdr(0, 0, 0), rim: hdr(0, 0, 0), rimPower: 3, saturation: 1.1 };
    return createCel(ctx, {
      sunDirection: new THREE.Vector3(-0.55, 0.62, 0.56),
      keyColor: hdr(1, 1, 1),
      shadeLight: hdr(0.8, 0.8, 0.85),
      skyLight: hdr(0.03, 0.03, 0.03),
      character: flat,
      skin: { ...flat, shade: 0.95, rampSoft: 0.08 },
      environment: { ...flat, rampSoft: 0.3, shade: 0.6, saturation: 0.9, mapBias: 2.5, normalScale: 0.5 },
      hull: null,
      sky: null,
      composite: COMPOSITE,
      uniforms: { uPaper: { value: hdr(0.9, 0.85, 0.72) }, uInk: { value: hdr(0.035, 0.04, 0.05) }, uSeal: { value: hdr(0.62, 0.07, 0.04) }, uSunDir: { value: new THREE.Vector3() } },
      bloom: { threshold: 4, knee: 0.1, radius: 1 },
      finish: { bloom: 0.0, exposure: 1.0, tonemap: 'soft', saturation: 1.0, contrast: 1.0, shadowTint: 0xffffff, highlightTint: 0xffffff, vignette: 0.18, vignetteColor: hdr(0.55, 0.47, 0.33), grain: 0.0, aberration: 0.0 },
      fx: { core: hdr(0.62, 0.07, 0.04), glow: hdr(0.62, 0.07, 0.04), intensity: 0.9, additive: false, light: hdr(0, 0, 0) },
    });
  },
};
