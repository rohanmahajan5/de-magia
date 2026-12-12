import * as THREE from 'three';
import { COLOR, NOISE } from './glsl';
import { FullscreenPass } from './post';

const FRAG = /* glsl */ `
uniform sampler2D tColor; uniform sampler2D tBloom; uniform vec2 uTexel; uniform float uTime;
uniform float uBloom; uniform float uExposure; uniform int uTonemap; uniform float uSaturation; uniform float uContrast;
uniform vec3 uShadowTint; uniform vec3 uHighlightTint; uniform float uVignette; uniform vec3 uVignetteColor; uniform float uGrain; uniform float uAberration;
varying vec2 vUv;
${COLOR}
${NOISE}
vec3 softClip(vec3 c){ c = min(c, vec3(6.0)); vec3 k = vec3(0.8); return mix(c, k + (1.0 - k) * tanh((c - k) / (1.0 - k)), step(k, c)); }
void main(){
  vec2 d = vUv - 0.5;
  vec3 c;
  if (uAberration > 0.0) {
    vec2 o = d * dot(d, d) * uAberration;
    c = vec3(texture2D(tColor, vUv + o).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv - o).b);
  } else c = texture2D(tColor, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  if (uTonemap == 0) c = acesFilm(c * 1.6); else c = softClip(c);
  float l = luma(c);
  c *= mix(uShadowTint, uHighlightTint, smoothstep(0.0, 0.7, l));
  c = saturateColor(c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  c = mix(c, uVignetteColor, smoothstep(0.35, 1.0, length(d * vec2(1.0, 0.8)) * 1.25) * uVignette);
  c = toSRGB(c);
  c += (hash12(gl_FragCoord.xy + fract(uTime) * 311.0) - 0.5) * (uGrain + 1.0 / 255.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export interface FinishParams {
  bloom: number;
  exposure: number;
  /** 'filmic' (ACES) for realistic HDR scenes, 'soft' keeps anime colours unshifted. */
  tonemap: 'filmic' | 'soft';
  saturation: number;
  contrast: number;
  shadowTint: THREE.ColorRepresentation;
  highlightTint: THREE.ColorRepresentation;
  vignette: number;
  vignetteColor?: THREE.ColorRepresentation;
  grain: number;
  aberration: number;
}

/** Last pass: adds bloom, tone-maps, grades, vignettes, dithers and encodes to sRGB. */
export class Finish {
  private pass: FullscreenPass;

  constructor(p: FinishParams) {
    this.pass = new FullscreenPass(FRAG, {
      tColor: { value: null },
      tBloom: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 },
      uBloom: { value: p.bloom },
      uExposure: { value: p.exposure },
      uTonemap: { value: p.tonemap === 'filmic' ? 0 : 1 },
      uSaturation: { value: p.saturation },
      uContrast: { value: p.contrast },
      // Tints are grading multipliers, not display colours: keep them out of colour management.
      uShadowTint: { value: new THREE.Color().setRGB(...rgb(p.shadowTint), THREE.LinearSRGBColorSpace) },
      uHighlightTint: { value: new THREE.Color().setRGB(...rgb(p.highlightTint), THREE.LinearSRGBColorSpace) },
      uVignette: { value: p.vignette },
      uVignetteColor: { value: new THREE.Color().setRGB(...rgb(p.vignetteColor ?? 0x000000), THREE.LinearSRGBColorSpace) },
      uGrain: { value: p.grain },
      uAberration: { value: p.aberration },
    });
  }

  get uniforms() {
    return this.pass.uniforms;
  }

  render(renderer: THREE.WebGLRenderer, color: THREE.Texture, bloom: THREE.Texture, w: number, h: number, time: number) {
    const u = this.pass.uniforms;
    u.tColor.value = color;
    u.tBloom.value = bloom;
    u.uTexel.value.set(1 / w, 1 / h);
    u.uTime.value = time;
    this.pass.render(renderer, null);
  }

  dispose() {
    this.pass.dispose();
  }
}

function rgb(c: THREE.ColorRepresentation): [number, number, number] {
  const col = new THREE.Color();
  if (typeof c === 'number') col.setHex(c, THREE.LinearSRGBColorSpace);
  else col.set(c);
  return [col.r, col.g, col.b];
}
