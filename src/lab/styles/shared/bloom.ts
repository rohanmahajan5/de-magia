import * as THREE from 'three';
import { FullscreenPass, makeTarget } from './post';

const PREFILTER = /* glsl */ `
uniform sampler2D tInput; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee;
varying vec2 vUv;
void main(){
  vec3 c = vec3(0.0);
  c += texture2D(tInput, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tInput, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tInput, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c = min(c * 0.25, vec3(40.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  gl_FragColor = vec4(c * max(soft, br - uThreshold) / max(br, 1e-4), 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tInput; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tInput, vUv).rgb * 4.0;
  c += texture2D(tInput, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tInput, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tInput, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tInput; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
void main(){
  vec2 o = uTexel * uRadius; vec3 c = vec3(0.0);
  c += texture2D(tInput, vUv + vec2(-o.x, -o.y)).rgb; c += texture2D(tInput, vUv + vec2(o.x, -o.y)).rgb;
  c += texture2D(tInput, vUv + vec2(-o.x, o.y)).rgb; c += texture2D(tInput, vUv + vec2(o.x, o.y)).rgb;
  c += 2.0 * (texture2D(tInput, vUv + vec2(o.x, 0.0)).rgb + texture2D(tInput, vUv - vec2(o.x, 0.0)).rgb + texture2D(tInput, vUv + vec2(0.0, o.y)).rgb + texture2D(tInput, vUv - vec2(0.0, o.y)).rgb);
  c += 4.0 * texture2D(tInput, vUv).rgb;
  gl_FragColor = vec4(c / 16.0 + texture2D(tBase, vUv).rgb, 1.0);
}`;

const LEVELS = 6;

/** HDR bloom: soft-knee threshold, mip-chain downsample, tent-filter upsample. */
export class Bloom {
  threshold = 1.0;
  knee = 0.5;
  radius = 1.0;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private prefilter = new FullscreenPass(PREFILTER, { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.5 } });
  private downPass = new FullscreenPass(DOWN, { tInput: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private upPass = new FullscreenPass(UP, { tInput: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } });

  constructor() {
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(makeTarget());
      this.up.push(makeTarget());
    }
  }

  get texture() {
    return this.up[0].texture;
  }

  resize(w: number, h: number) {
    for (let i = 0; i < LEVELS; i++) {
      const s = 2 ** (i + 1);
      const tw = Math.max(2, Math.round(w / s)), th = Math.max(2, Math.round(h / s));
      this.down[i].setSize(tw, th);
      this.up[i].setSize(tw, th);
    }
  }

  render(renderer: THREE.WebGLRenderer, input: THREE.Texture, w: number, h: number) {
    const pu = this.prefilter.uniforms;
    pu.tInput.value = input;
    pu.uTexel.value.set(1 / w, 1 / h);
    pu.uThreshold.value = this.threshold;
    pu.uKnee.value = this.knee;
    this.prefilter.render(renderer, this.down[0]);
    for (let i = 1; i < LEVELS; i++) {
      const src = this.down[i - 1];
      this.downPass.uniforms.tInput.value = src.texture;
      this.downPass.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.downPass.render(renderer, this.down[i]);
    }
    let prev = this.down[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      const uu = this.upPass.uniforms;
      uu.tInput.value = prev.texture;
      uu.tBase.value = this.down[i].texture;
      uu.uTexel.value.set(1 / prev.width, 1 / prev.height);
      uu.uRadius.value = this.radius;
      this.upPass.render(renderer, this.up[i]);
      prev = this.up[i];
    }
  }

  dispose() {
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.prefilter.dispose();
    this.downPass.dispose();
    this.upPass.dispose();
  }
}
