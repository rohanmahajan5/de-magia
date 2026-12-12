import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DISTORT_LAYER } from '../vfx/core/post';

export type PostQuality = 'off' | 'low' | 'high';
export type WorldMoodId = 'teyvat' | 'erdtree' | 'glintstone';

interface MoodPostConfig {
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  saturation: number;
  contrast: number;
  lift: [number, number, number];
  gain: [number, number, number];
  vignette: number;
  raysStrength: number;
  raysColor: string;
  raysLo: number;
  raysHi: number;
  distortStrength: number;
}

/**
 * Per-mood post-processing presets calibrated against Genshin Impact (daylight clarity + hot spell cores)
 * and Elden Ring (Erdtree golden shafts / Glintstone night bloom + refraction).
 */
const MOOD_POST: Record<WorldMoodId, MoodPostConfig> = {
  teyvat: {
    bloomStrength: 0.34,
    bloomRadius: 0.44,
    bloomThreshold: 1.1,
    saturation: 1.13,
    contrast: 1.03,
    lift: [0.001, 0.004, 0.009],
    gain: [1.03, 1.02, 0.99],
    vignette: 0.08,
    raysStrength: 0.34,
    raysColor: '#fff0c2',
    raysLo: 1.6,
    raysHi: 3.4,
    distortStrength: 1.0,
  },
  erdtree: {
    bloomStrength: 0.44,
    bloomRadius: 0.54,
    bloomThreshold: 0.98,
    saturation: 1.11,
    contrast: 1.06,
    lift: [-0.001, 0.003, 0.005],
    gain: [1.09, 1.01, 0.89],
    vignette: 0.16,
    raysStrength: 0.82,
    raysColor: '#ffe09c',
    raysLo: 1.3,
    raysHi: 2.8,
    distortStrength: 1.05,
  },
  glintstone: {
    bloomStrength: 0.48,
    bloomRadius: 0.52,
    bloomThreshold: 0.92,
    saturation: 1.16,
    contrast: 1.05,
    lift: [0.002, 0.005, 0.015],
    gain: [0.93, 1.0, 1.12],
    vignette: 0.22,
    raysStrength: 0.32,
    raysColor: '#a8ccff',
    raysLo: 1.25,
    raysHi: 2.4,
    distortStrength: 1.15,
  },
};

/**
 * Renders DISTORT_LAYER meshes into a downsampled RG offset buffer and refracts the HDR frame
 * with subtle chromatic dispersion. Skips the scene pass completely when no distortion effects are active.
 */
class WorldDistortPass extends Pass {
  rt: THREE.WebGLRenderTarget;
  strength = 1;
  downsample = 2;
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  private black = new THREE.Color(0);
  private prev = new THREE.Color();
  private width = 4;
  private height = 4;

  constructor(private scene: THREE.Scene, private camera: THREE.Camera) {
    super();
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDist: { value: this.rt.texture },
        uStrength: { value: 1 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tDist;
        uniform float uStrength;
        varying vec2 vUv;
        void main(){
          vec2 d = texture2D(tDist, vUv).rg * uStrength;
          vec2 uv = clamp(vUv + d, 0.001, 0.999);
          if (dot(d, d) < 1e-8) {
            gl_FragColor = texture2D(tDiffuse, vUv);
            return;
          }
          vec2 uvR = clamp(uv + d * 0.14, 0.001, 0.999);
          vec2 uvB = clamp(uv - d * 0.14, 0.001, 0.999);
          gl_FragColor = vec4(
            texture2D(tDiffuse, uvR).r,
            texture2D(tDiffuse, uv).g,
            texture2D(tDiffuse, uvB).b,
            1.0
          );
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setDownsample(factor: number): void {
    if (this.downsample === factor) return;
    this.downsample = factor;
    this.setSize(this.width, this.height);
  }

  setSize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.rt.setSize(Math.max(1, Math.floor(w / this.downsample)), Math.max(1, Math.floor(h / this.downsample)));
  }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const mask = this.camera.layers.mask;
    this.camera.layers.set(DISTORT_LAYER);
    renderer.getClearColor(this.prev);
    const pa = renderer.getClearAlpha();
    const prevFog = this.scene.fog;
    this.scene.fog = null;
    renderer.setClearColor(this.black, 0);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.scene.fog = prevFog;
    renderer.setClearColor(this.prev, pa);
    this.camera.layers.mask = mask;

    this.mat.uniforms.tDiffuse.value = read.texture;
    this.mat.uniforms.uStrength.value = this.strength;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
    this.quad.dispose();
  }
}

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.8) },
    uRays: { value: 0 },
    uRayColor: { value: new THREE.Color('#fff2cc') },
    uRayRange: { value: new THREE.Vector2(1.4, 3.0) },
    uSaturation: { value: 1.12 },
    uContrast: { value: 1.04 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uVignette: { value: 0.14 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun, uRayRange;
    uniform float uRays, uSaturation, uContrast, uVignette;
    uniform vec3 uRayColor, uLift, uGain;
    varying vec2 vUv;

    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;

      if (uRays > 0.001) {
        // Screen-space radial shafts marching toward the sun/moon in linear HDR space.
        // Only HDR-bright sky disc pixels (> uRayRange.x) contribute, so terrain/trees/gate cut shafts.
        const int STEPS = 20;
        vec2 delta = (uSun - vUv) * (0.85 / float(STEPS));
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec2 uv = vUv + delta * jitter;
        float w = 1.0;
        vec3 acc = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
          if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
            vec3 s = texture2D(tDiffuse, uv).rgb;
            float hi = max(max(s.r, s.g), s.b);
            acc += min(s, vec3(4.0)) * smoothstep(uRayRange.x, uRayRange.y, hi) * w;
          }
          w *= 0.935;
          uv += delta;
        }
        c += (acc / float(STEPS)) * uRays * uRayColor;
      }

      // Linear colour grade: shadow lift + highlight gain + midtone contrast + saturation
      c = max(c * uGain + uLift * (1.0 / (1.0 + c * 4.0)), 0.0);
      c = max((c - 0.18) * uContrast + 0.18, 0.0);
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(lum), c, uSaturation), 0.0);

      vec2 q = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.26, 0.88, dot(q, q) * 2.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export interface WorldPostOpts {
  /** Safe default is 'low' so laptops/integrated GPUs stay responsive while spells still bloom & refract. */
  initialQuality?: PostQuality;
  /** Optional fast check returning whether any VFX with DISTORT_LAYER meshes may be active. */
  hasActiveFx?: () => boolean;
}

/**
 * World post-processing pipeline for /lab/world/.
 * Implements the PostPipeline interface expected by lab/vfx effects (setRays, bloomStrength, distortion, etc.)
 * with three quality tiers:
 * - 'off':  direct renderer.render(scene, camera) — zero composer overhead
 * - 'low':  half-res bloom + quarter-res on-demand distortion + mood grade (no god-ray march)
 * - 'high': full-res bloom + half-res on-demand distortion + mood grade + screen-space god rays
 */
export class WorldPost {
  readonly supported: boolean;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private distort: WorldDistortPass;
  private grade: ShaderPass;
  private quality: PostQuality;
  private mood: WorldMoodId = 'teyvat';
  private hasActiveFx?: () => boolean;
  private width = 1;
  private height = 1;
  private manualRayOverride = false;
  private tmpDir = new THREE.Vector3();
  private tmpWorld = new THREE.Vector3();
  private tmpProj = new THREE.Vector3();
  private tmpForward = new THREE.Vector3();

  // Rolling frame-time stats (ms) for diagnostics / benchmarking
  private frameTimes: number[] = [];
  private lastRenderMs = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    opts: WorldPostOpts = {}
  ) {
    // UnrealBloomPass and our HDR/distortion targets require renderable RGBA16F.
    // On WebGL 2 devices without EXT_color_buffer_float / EXT_color_buffer_half_float, fall back to direct rendering.
    this.supported =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');
    this.quality = this.supported ? (opts.initialQuality ?? 'low') : 'off';
    this.hasActiveFx = opts.hasActiveFx;

    const size = renderer.getSize(new THREE.Vector2());
    this.width = Math.max(1, size.x);
    this.height = Math.max(1, size.y);

    const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));

    this.distort = new WorldDistortPass(scene, camera);
    this.composer.addPass(this.distort);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.4, 0.5, 1.0);
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GRADE_SHADER);
    this.composer.addPass(this.grade);

    this.composer.addPass(new OutputPass());

    this.applyQuality(this.quality);
    this.setMood('teyvat');
  }

  getQuality(): PostQuality {
    return this.quality;
  }

  setQuality(q: PostQuality): void {
    this.quality = this.supported ? q : 'off';
    this.applyQuality(this.quality);
    this.setMood(this.mood);
  }

  private applyQuality(q: PostQuality): void {
    const pr = Math.min(devicePixelRatio || 1, q === 'high' ? 2 : 1.5);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    if (q === 'low') {
      this.distort.setDownsample(4);
    } else if (q === 'high') {
      this.distort.setDownsample(2);
    }
    this.setSize(this.width, this.height);
  }

  setMood(id: WorldMoodId): void {
    this.mood = id;
    const cfg = MOOD_POST[id];
    const lowScale = this.quality === 'low' ? 0.9 : 1.0;
    this.bloom.strength = cfg.bloomStrength * lowScale;
    this.bloom.radius = cfg.bloomRadius;
    this.bloom.threshold = cfg.bloomThreshold;
    this.distort.strength = cfg.distortStrength;

    const u = this.grade.uniforms;
    u.uSaturation.value = cfg.saturation;
    u.uContrast.value = cfg.contrast;
    (u.uLift.value as THREE.Vector3).set(cfg.lift[0], cfg.lift[1], cfg.lift[2]);
    (u.uGain.value as THREE.Vector3).set(cfg.gain[0], cfg.gain[1], cfg.gain[2]);
    u.uVignette.value = cfg.vignette;
    (u.uRayColor.value as THREE.Color).set(cfg.raysColor);
    (u.uRayRange.value as THREE.Vector2).set(cfg.raysLo, cfg.raysHi);
    if (!this.manualRayOverride) {
      u.uRays.value = this.quality === 'high' ? cfg.raysStrength : 0;
    }
  }

  /**
   * Projects the active sky light direction (sun in daytime, moon at night) into screen space
   * and fades god rays smoothly when the camera looks away from the light source.
   */
  updateLightShafts(lightDir: THREE.Vector3): void {
    if (this.manualRayOverride) return;
    if (this.quality !== 'high') {
      this.grade.uniforms.uRays.value = 0;
      return;
    }
    const cfg = MOOD_POST[this.mood];
    this.tmpDir.copy(lightDir).normalize();
    this.camera.getWorldDirection(this.tmpForward);
    const facing = this.tmpForward.dot(this.tmpDir);
    if (facing <= 0.15) {
      this.grade.uniforms.uRays.value = 0;
      return;
    }
    this.tmpWorld.copy(this.camera.position).addScaledVector(this.tmpDir, 2000);
    this.tmpProj.copy(this.tmpWorld).project(this.camera);
    const sx = this.tmpProj.x * 0.5 + 0.5;
    const sy = this.tmpProj.y * 0.5 + 0.5;
    // Fade smoothly as the sun approaches or exits the screen edges
    const edgeDist = Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5));
    const edgeFade = 1 - THREE.MathUtils.smoothstep(edgeDist, 0.45, 0.95);
    const dirFade = THREE.MathUtils.smoothstep(facing, 0.15, 0.55);
    (this.grade.uniforms.uSun.value as THREE.Vector2).set(sx, sy);
    this.grade.uniforms.uRays.value = cfg.raysStrength * edgeFade * dirFade;
  }

  setSize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.composer.setSize(this.width, this.height);
    if (this.quality === 'low') {
      // Half-resolution bloom mips cut fragment work by ~4x on low quality
      const pr = this.renderer.getPixelRatio();
      this.bloom.setSize(
        Math.max(1, Math.floor((this.width * pr) / 2)),
        Math.max(1, Math.floor((this.height * pr) / 2))
      );
    }
  }

  // PostPipeline-compatible accessors for lab/vfx effects
  set distortion(v: number) {
    this.distort.strength = v;
  }
  set bloomStrength(v: number) {
    this.bloom.strength = v;
  }
  set saturation(v: number) {
    this.grade.uniforms.uSaturation.value = v;
  }
  set vignette(v: number) {
    this.grade.uniforms.uVignette.value = v;
  }
  setRays(strength: number, sunScreen?: THREE.Vector2, color?: THREE.Color): void {
    this.manualRayOverride = strength > 0;
    this.grade.uniforms.uRays.value = this.quality === 'high' ? strength : 0;
    if (sunScreen) (this.grade.uniforms.uSun.value as THREE.Vector2).copy(sunScreen);
    if (color) (this.grade.uniforms.uRayColor.value as THREE.Color).copy(color);
  }

  render(): void {
    const t0 = performance.now();
    if (this.quality === 'off') {
      this.renderer.render(this.scene, this.camera);
    } else {
      // Skip the extra DISTORT_LAYER scene pass whenever no VFX are active
      this.distort.enabled = this.hasActiveFx ? this.hasActiveFx() : true;
      this.composer.render();
    }
    const ms = performance.now() - t0;
    this.lastRenderMs = ms;
    this.frameTimes.push(ms);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
  }

  getStats(): { quality: PostQuality; lastMs: number; avgMs: number } {
    const avg = this.frameTimes.length
      ? this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length
      : 0;
    return { quality: this.quality, lastMs: this.lastRenderMs, avgMs: avg };
  }

  dispose(): void {
    this.distort.dispose();
    this.bloom.dispose();
    this.composer.dispose();
  }
}
