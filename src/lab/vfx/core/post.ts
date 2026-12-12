import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { COMMON, G } from './glsl';

/** Meshes on this layer are not drawn to the screen; they write screen-space UV offsets (rg) that refract the frame. */
export const DISTORT_LAYER = 2;

class DistortPass extends Pass {
  rt: THREE.WebGLRenderTarget;
  strength = 1;
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  private black = new THREE.Color(0);
  private prev = new THREE.Color();

  constructor(private scene: THREE.Scene, private camera: THREE.Camera) {
    super();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tDist: { value: this.rt.texture }, uStrength: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tDist; uniform float uStrength; varying vec2 vUv;
        void main(){
          vec2 d = texture2D(tDist, vUv).rg * uStrength;
          vec2 uv = vUv + d;
          // slight chromatic split along the offset, like a real refraction
          gl_FragColor = vec4(texture2D(tDiffuse, uv + d * 0.12).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d * 0.12).b, 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(w: number, h: number): void { this.rt.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const mask = this.camera.layers.mask;
    this.camera.layers.set(DISTORT_LAYER);
    renderer.getClearColor(this.prev);
    const pa = renderer.getClearAlpha();
    renderer.setClearColor(this.black, 0);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(this.prev, pa);
    this.camera.layers.mask = mask;
    this.mat.uniforms.tDiffuse.value = read.texture;
    this.mat.uniforms.uStrength.value = this.strength;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }
}

const FINAL = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.8) },
    uRays: { value: 0 },
    uRayColor: { value: new THREE.Color('#fff2cc') },
    uSaturation: { value: 1.12 },
    uVignette: { value: 0.18 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uRays, uSaturation, uVignette; uniform vec3 uRayColor;
    varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uRays > 0.001) {
        // screen-space light shafts: march towards the sun, accumulating only very bright (sun disc / HDR) pixels
        vec2 d = (uSun - vUv) / 28.0 * 0.9;
        vec2 uv = vUv; float w = 1.0; vec3 acc = vec3(0.0);
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        uv += d * j;
        for (int i = 0; i < 28; i++) {
          vec3 s = texture2D(tDiffuse, uv).rgb;
          float l = max(max(s.r, s.g), s.b);
          acc += s * smoothstep(1.2, 2.6, l) * w;
          w *= 0.955; uv += d;
        }
        c += acc / 28.0 * uRays * uRayColor;
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(l), c, uSaturation), 0.0);
      vec2 q = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(q, q) * 2.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/** HDR chain: scene → refraction (distortion layer) → bloom (only > 1.0 lights bloom) → light shafts + grade → tone map. */
export class PostPipeline {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private distort: DistortPass;
  private final: ShaderPass;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const size = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.distort = new DistortPass(scene, camera);
    this.composer.addPass(this.distort);
    this.bloom = new UnrealBloomPass(size, 0.7, 0.55, 1.0);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FINAL);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
    this.setSize(size.x, size.y);
  }

  setSize(w: number, h: number): void { this.composer.setSize(w, h); this.distort.setSize(w, h); }
  set distortion(v: number) { this.distort.strength = v; }
  set bloomStrength(v: number) { this.bloom.strength = v; }
  set saturation(v: number) { this.final.uniforms.uSaturation.value = v; }
  set vignette(v: number) { this.final.uniforms.uVignette.value = v; }
  /** Screen-space shafts from a world-space sun position; strength 0 disables them. */
  setRays(strength: number, sunScreen?: THREE.Vector2, color?: THREE.Color): void {
    this.final.uniforms.uRays.value = strength;
    if (sunScreen) (this.final.uniforms.uSun.value as THREE.Vector2).copy(sunScreen);
    if (color) (this.final.uniforms.uRayColor.value as THREE.Color).copy(color);
  }
  render(): void { this.composer.render(); }
}

/** Material for meshes on DISTORT_LAYER. `body` must set `vec2 off` (screen-space UV offset) from vUv / vN / vDir. */
export function distortMaterial(body: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...G, uAmount: { value: 1 }, ...uniforms },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec2 vDir;
      void main(){
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        // screen-space direction of "outwards from the mesh origin"
        vec4 c0 = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 c1 = projectionMatrix * mv;
        vDir = c1.xy / c1.w - c0.xy / c0.w;
        gl_Position = c1;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform float uAmount; ${Object.keys(uniforms).map((k) => `uniform float ${k};`).join(' ')}
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec2 vDir;
      void main(){ vec2 off = vec2(0.0); ${body} gl_FragColor = vec4(off * uAmount, 0.0, 1.0); }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
}
