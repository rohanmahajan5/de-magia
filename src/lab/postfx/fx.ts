// Effect registry. Every entry is one technique from one library, buildable on its own.
// Two pipelines because the libraries do not mix: pmndrs `postprocessing` (plus n8ao,
// three-good-godrays, realism-effects which plug into it) and three.js' own addons EffectComposer.
import * as THREE from 'three';
import * as PP from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GodraysPass } from 'three-good-godrays';
import { EffectComposer as TEffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass as TRenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SAOPass } from 'three/addons/postprocessing/SAOPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { LUTPass } from 'three/addons/postprocessing/LUTPass.js';
import { FilmPass } from 'three/addons/postprocessing/FilmPass.js';
import { HalftonePass } from 'three/addons/postprocessing/HalftonePass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { SSAARenderPass } from 'three/addons/postprocessing/SSAARenderPass.js';
import { RenderPixelatedPass } from 'three/addons/postprocessing/RenderPixelatedPass.js';
import { RGBShiftShader } from 'three/addons/shaders/RGBShiftShader.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { World } from './world';
import { HeightFogEffect } from './heightfog';
import { GRADES, makeLUT } from './luts';

export type Pipe = 'pmndrs' | 'three';
export type PVal = number | string | boolean;
export type ParamSpec = { v: number; min: number; max: number; step?: number } | { v: string; options: string[] } | { v: boolean };
export interface Ctx { renderer: THREE.WebGLRenderer; world: World; camera: THREE.PerspectiveCamera; w: number; h: number; composer: any; warn(s: string): void }
export interface Built { passes: any[]; update?(dt: number): void; dispose?(): void; replacesRender?: boolean }
export interface FxDef {
  id: string; label: string; pipe: Pipe; lib: string; params: Record<string, ParamSpec>;
  /** 'pre' passes run in HDR before tone mapping, 'post' after. */
  stage: 'pre' | 'post';
  build(c: Ctx, p: Record<string, PVal>): Built | Promise<Built>;
}

const n = (v: number, min: number, max: number, step?: number): ParamSpec => ({ v, min, max, step });
const fx = (c: Ctx, ...effects: PP.Effect[]) => new PP.EffectPass(c.camera, ...effects);
const lutNames = Object.keys(GRADES);

// realism-effects 1.1.2 was installed and tried: it imports WebGLMultipleRenderTargets, which three removed in
// r162, so it cannot even be bundled against this repo's three r172 (and it is unmaintained). The entries stay
// in the list so the result of the attempt is visible in the lab; the dependency was removed again.
const realismDead = (c: Ctx): Built => {
  c.warn(`realism-effects 1.1.2 does not load on three r${THREE.REVISION} (needs WebGLMultipleRenderTargets, removed in r162). Nothing is applied.`);
  return { passes: [] };
};

export const DEFS: FxDef[] = [
  // ───────────── pmndrs postprocessing pipeline ─────────────
  {
    id: 'n8ao', label: 'N8AO ambient occlusion', pipe: 'pmndrs', lib: 'n8ao', stage: 'pre',
    params: { radius: n(1.6, 0.1, 6), intensity: n(3.5, 0, 10), falloff: n(1, 0.1, 4), tintedShadow: { v: true }, halfRes: { v: true }, showAOOnly: { v: false } },
    build(c, p) {
      const pass = new N8AOPostPass(c.world.scene, c.camera, c.w, c.h);
      const cf = pass.configuration;
      cf.aoRadius = +p.radius; cf.intensity = +p.intensity; cf.distanceFalloff = +p.falloff; cf.halfRes = !!p.halfRes;
      // Genshin-style: occlusion tints towards blue-violet instead of going black.
      cf.color = p.tintedShadow ? new THREE.Color(0.1, 0.13, 0.32) : new THREE.Color(0, 0, 0);
      pass.setDisplayMode(p.showAOOnly ? 'AO' : 'Combined');
      return { passes: [pass] };
    },
  },
  {
    id: 'ssao', label: 'SSAO (pmndrs SSAOEffect)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { radius: n(0.08, 0.01, 0.4), intensity: n(3, 0, 8), samples: n(16, 4, 32, 1) },
    build(c, p) {
      const normal = new PP.NormalPass(c.world.scene, c.camera);
      const e = new PP.SSAOEffect(c.camera, normal.texture, {
        samples: +p.samples, rings: 7, radius: +p.radius, intensity: +p.intensity, luminanceInfluence: 0.5,
        worldDistanceThreshold: 80, worldDistanceFalloff: 20, worldProximityThreshold: 0.6, worldProximityFalloff: 0.3,
      });
      return { passes: [normal, fx(c, e)] };
    },
  },
  {
    id: 'ssgi', label: 'SSGI (realism-effects)', pipe: 'pmndrs', lib: 'realism-effects', stage: 'pre', params: {},
    build: realismDead,
  },
  {
    id: 'motionblur', label: 'Motion blur (realism-effects)', pipe: 'pmndrs', lib: 'realism-effects', stage: 'pre', params: {},
    build: realismDead,
  },
  {
    id: 'goodrays', label: 'Volumetric god rays (three-good-godrays)', pipe: 'pmndrs', lib: 'three-good-godrays', stage: 'pre',
    params: { density: n(0.03, 0.001, 0.1, 0.001), maxDensity: n(0.75, 0.1, 1), attenuation: n(1.2, 0, 4), steps: n(50, 20, 120, 1), blur: { v: true } },
    build(c, p) {
      const sun = c.world.sun;
      if (!sun.visible || !sun.castShadow || !c.renderer.shadowMap.enabled) {
        c.warn('three-good-godrays needs the single shadow-casting sun: set shadows to basic/pcfsoft (not off/csm).');
        return { passes: [] };
      }
      if (c.renderer.shadowMap.type === THREE.VSMShadowMap) {
        c.warn('three-good-godrays cannot read a VSM shadow map: set shadows to basic/pcfsoft.');
        return { passes: [] };
      }
      const pass = new GodraysPass(sun, c.camera, {
        density: +p.density, maxDensity: +p.maxDensity, distanceAttenuation: +p.attenuation,
        color: c.world.fogSunColor, raymarchSteps: +p.steps, blur: !!p.blur, gammaCorrection: false,
      });
      return { passes: [pass] };
    },
  },
  {
    id: 'sunshafts', label: 'Screen-space sun shafts (pmndrs GodRaysEffect)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { density: n(0.96, 0.5, 1), decay: n(0.94, 0.8, 1), weight: n(0.5, 0, 1), exposure: n(0.6, 0, 1.5), samples: n(60, 20, 120, 1) },
    build(c, p) {
      const m = c.world.sunMesh;
      m.visible = true;
      const e = new PP.GodRaysEffect(c.camera, m, { density: +p.density, decay: +p.decay, weight: +p.weight, exposure: +p.exposure, samples: +p.samples, clampMax: 1, blur: true });
      return { passes: [fx(c, e)], dispose: () => { m.visible = false; } };
    },
  },
  {
    id: 'heightfog', label: 'Height fog with sun in-scatter (custom Effect)', pipe: 'pmndrs', lib: 'in-house (iq fog)', stage: 'pre',
    params: { density: n(0.006, 0, 0.08, 0.001), falloff: n(0.14, 0.01, 0.5, 0.01) },
    build(c, p) {
      const e = new HeightFogEffect(c.camera, { color: c.world.fogColor, sunColor: c.world.fogSunColor, sunDir: c.world.sunDir, density: +p.density, falloff: +p.falloff });
      return { passes: [fx(c, e)], update: () => e.update() };
    },
  },
  {
    id: 'outline', label: 'Outline (pmndrs OutlineEffect)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { strength: n(8, 0, 20), blur: { v: false }, xRay: { v: true }, msaa: n(0, 0, 4, 2) },
    build(c, p) {
      const e = new PP.OutlineEffect(c.world.scene, c.camera, {
        blendFunction: PP.BlendFunction.ALPHA, edgeStrength: +p.strength, visibleEdgeColor: 0x2fd0ff, hiddenEdgeColor: 0x4a3aff,
        blur: !!p.blur, xRay: !!p.xRay, multisampling: +p.msaa, resolutionScale: 1,
      });
      // Without this the HDRI background is drawn into the selection mask and no outline appears.
      (e as any).maskPass.ignoreBackground = true;
      for (const o of c.world.outlineTargets) o.traverse((m) => { if ((m as THREE.Mesh).isMesh) e.selection.add(m); });
      return { passes: [fx(c, e)] };
    },
  },
  {
    id: 'bloom', label: 'Bloom (pmndrs mipmap blur)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { intensity: n(1.1, 0, 4), threshold: n(0.9, 0, 2), smoothing: n(0.25, 0, 1), radius: n(0.75, 0.1, 1) },
    build(c, p) {
      return { passes: [fx(c, new PP.BloomEffect({ mipmapBlur: true, intensity: +p.intensity, luminanceThreshold: +p.threshold, luminanceSmoothing: +p.smoothing, radius: +p.radius }))] };
    },
  },
  {
    id: 'dof', label: 'Depth of field (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { focusRange: n(4, 0.5, 30), bokehScale: n(4, 0, 10) },
    build(c, p) {
      const e = new PP.DepthOfFieldEffect(c.camera, { worldFocusRange: +p.focusRange, bokehScale: +p.bokehScale, resolutionScale: 0.75 });
      e.target = c.world.focus; // autofocus on the mannequin
      return { passes: [fx(c, e)] };
    },
  },
  {
    id: 'shockwave', label: 'Shock wave distortion (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'pre',
    params: { speed: n(7, 1, 20), maxRadius: n(9, 1, 20), waveSize: n(1.4, 0.1, 4), amplitude: n(0.14, 0, 0.5), every: n(2, 0.5, 6) },
    build(c, p) {
      const e = new PP.ShockWaveEffect(c.camera, new THREE.Vector3(0, 1, 0), { speed: +p.speed, maxRadius: +p.maxRadius, waveSize: +p.waveSize, amplitude: +p.amplitude });
      let t = 1e9;
      return { passes: [fx(c, e)], update: (dt) => { if ((t += dt) > +p.every) { t = 0; e.explode(); } } };
    },
  },
  {
    id: 'tonemap', label: 'Tone mapping (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { mode: { v: 'NEUTRAL', options: ['NEUTRAL', 'AGX', 'ACES_FILMIC', 'REINHARD2', 'UNCHARTED2', 'CINEON', 'LINEAR'] } },
    build(c, p) {
      return { passes: [fx(c, new PP.ToneMappingEffect({ mode: PP.ToneMappingMode[p.mode as keyof typeof PP.ToneMappingMode] }))] };
    },
  },
  {
    id: 'lut', label: 'Colour grading 3D LUT (pmndrs LUT3DEffect)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { grade: { v: lutNames[0], options: lutNames }, amount: n(1, 0, 1) },
    build(c, p) {
      const e = new PP.LUT3DEffect(makeLUT(String(p.grade)), { blendFunction: PP.BlendFunction.NORMAL });
      e.blendMode.opacity.value = +p.amount;
      return { passes: [fx(c, e)] };
    },
  },
  {
    id: 'colour', label: 'Hue/saturation + brightness/contrast (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { saturation: n(0.2, -1, 1), brightness: n(0.02, -0.5, 0.5), contrast: n(0.05, -0.5, 0.5) },
    build(c, p) {
      return { passes: [fx(c, new PP.HueSaturationEffect({ saturation: +p.saturation }), new PP.BrightnessContrastEffect({ brightness: +p.brightness, contrast: +p.contrast }))] };
    },
  },
  {
    id: 'tiltshift', label: 'Tilt shift (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { focusArea: n(0.35, 0, 1), feather: n(0.3, 0, 1) },
    build: (c, p) => ({ passes: [fx(c, new PP.TiltShiftEffect({ focusArea: +p.focusArea, feather: +p.feather, kernelSize: PP.KernelSize.LARGE }))] }),
  },
  {
    id: 'chromab', label: 'Chromatic aberration (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { offset: n(0.004, 0, 0.02, 0.0005) },
    build: (c, p) => ({ passes: [fx(c, new PP.ChromaticAberrationEffect({ offset: new THREE.Vector2(+p.offset, +p.offset), radialModulation: true, modulationOffset: 0.15 }))] }),
  },
  {
    id: 'vignette', label: 'Vignette (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { offset: n(0.3, 0, 1), darkness: n(0.55, 0, 1) },
    build: (c, p) => ({ passes: [fx(c, new PP.VignetteEffect({ offset: +p.offset, darkness: +p.darkness }))] }),
  },
  {
    id: 'grain', label: 'Film grain (pmndrs NoiseEffect)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { amount: n(0.35, 0, 1) },
    build(c, p) {
      const e = new PP.NoiseEffect({ blendFunction: PP.BlendFunction.OVERLAY, premultiply: false });
      e.blendMode.opacity.value = +p.amount;
      return { passes: [fx(c, e)] };
    },
  },
  {
    id: 'pixel', label: 'Pixelation (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post',
    params: { granularity: n(5, 1, 20, 1) },
    build: (c, p) => ({ passes: [fx(c, new PP.PixelationEffect(+p.granularity))] }),
  },
  {
    id: 'smaa', label: 'SMAA anti-aliasing (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post', params: {},
    build: (c) => ({ passes: [fx(c, new PP.SMAAEffect({ preset: PP.SMAAPreset.HIGH }))] }),
  },
  {
    id: 'fxaa', label: 'FXAA anti-aliasing (pmndrs)', pipe: 'pmndrs', lib: 'postprocessing', stage: 'post', params: {},
    build: (c) => ({ passes: [fx(c, new PP.FXAAEffect())] }),
  },

  // ───────────── three.js addons pipeline ─────────────
  {
    id: 't.ssaa', label: 'SSAA supersampling (reference AA)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { level: n(2, 0, 4, 1) },
    build(c, p) {
      const pass = new SSAARenderPass(c.world.scene, c.camera);
      pass.sampleLevel = +p.level;
      return { passes: [pass], replacesRender: true };
    },
  },
  {
    id: 't.pixelated', label: 'RenderPixelatedPass (pixel-art render)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { pixelSize: n(4, 1, 12, 1) },
    build: (c, p) => ({ passes: [new RenderPixelatedPass(+p.pixelSize, c.world.scene, c.camera)], replacesRender: true }),
  },
  {
    id: 't.ssao', label: 'SSAOPass', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { kernelRadius: n(0.7, 0.05, 4), minDistance: n(0.002, 0.0005, 0.02, 0.0005), maxDistance: n(0.06, 0.01, 0.3) },
    build(c, p) {
      const pass = new SSAOPass(c.world.scene, c.camera, c.w, c.h);
      pass.kernelRadius = +p.kernelRadius; pass.minDistance = +p.minDistance; pass.maxDistance = +p.maxDistance;
      return { passes: [pass] };
    },
  },
  {
    id: 't.gtao', label: 'GTAOPass (ground-truth AO)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { radius: n(0.7, 0.05, 4), scale: n(1.3, 0.1, 3), samples: n(16, 4, 32, 1) },
    build(c, p) {
      const pass = new GTAOPass(c.world.scene, c.camera, c.w, c.h);
      pass.updateGtaoMaterial({ radius: +p.radius, scale: +p.scale, samples: +p.samples, distanceExponent: 1, thickness: 1 });
      return { passes: [pass] };
    },
  },
  {
    id: 't.sao', label: 'SAOPass (scalable AO)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { intensity: n(0.02, 0, 0.2, 0.001), scale: n(6, 0.5, 30), kernelRadius: n(40, 1, 100) },
    build(c, p) {
      const pass = new SAOPass(c.world.scene, c.camera);
      Object.assign(pass.params, { saoIntensity: +p.intensity, saoScale: +p.scale, saoKernelRadius: +p.kernelRadius, saoBias: 0.5, saoBlur: true });
      return { passes: [pass] };
    },
  },
  {
    id: 't.ssr', label: 'SSRPass (screen-space reflections)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { opacity: n(0.8, 0, 1), maxDistance: n(8, 0.5, 30), thickness: n(0.08, 0.005, 0.5, 0.005), blur: { v: true } },
    build(c, p) {
      const pass = new SSRPass({ renderer: c.renderer, scene: c.world.scene, camera: c.camera, width: c.w, height: c.h, groundReflector: null, selects: c.world.reflective });
      pass.opacity = +p.opacity; pass.maxDistance = +p.maxDistance; pass.thickness = +p.thickness; pass.blur = !!p.blur;
      return { passes: [pass] };
    },
  },
  {
    id: 't.outline', label: 'OutlinePass', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { strength: n(4, 0, 10), glow: n(0.6, 0, 2), thickness: n(1.5, 0.5, 4) },
    build(c, p) {
      const pass = new OutlinePass(new THREE.Vector2(c.w, c.h), c.world.scene, c.camera, c.world.outlineTargets);
      pass.edgeStrength = +p.strength; pass.edgeGlow = +p.glow; pass.edgeThickness = +p.thickness;
      pass.visibleEdgeColor.set(0x7fe0ff); pass.hiddenEdgeColor.set(0x4a3aff);
      return { passes: [pass] };
    },
  },
  {
    id: 't.bloom', label: 'UnrealBloomPass', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { strength: n(0.35, 0, 3), radius: n(0.6, 0, 1), threshold: n(1.3, 0, 3) },
    build: (c, p) => ({ passes: [new UnrealBloomPass(new THREE.Vector2(c.w, c.h), +p.strength, +p.radius, +p.threshold)] }),
  },
  {
    id: 't.bokeh', label: 'BokehPass (depth of field)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { aperture: n(0.0012, 0, 0.01, 0.0001), maxblur: n(0.012, 0, 0.03, 0.001) },
    build(c, p) {
      const pass = new BokehPass(c.world.scene, c.camera, { focus: 8, aperture: +p.aperture, maxblur: +p.maxblur });
      return { passes: [pass], update: () => { (pass.uniforms as any).focus.value = c.camera.position.distanceTo(c.world.focus); } };
    },
  },
  {
    id: 't.afterimage', label: 'AfterimagePass (cheap motion trails)', pipe: 'three', lib: 'three/addons', stage: 'pre',
    params: { damp: n(0.82, 0.5, 0.98) },
    build: (_c, p) => ({ passes: [new AfterimagePass(+p.damp)] }),
  },
  {
    id: 't.lut', label: 'LUTPass (colour grading)', pipe: 'three', lib: 'three/addons', stage: 'post',
    params: { grade: { v: lutNames[0], options: lutNames }, amount: n(1, 0, 1) },
    build: (_c, p) => ({ passes: [new LUTPass({ lut: makeLUT(String(p.grade)), intensity: +p.amount })] }),
  },
  {
    id: 't.film', label: 'FilmPass (grain)', pipe: 'three', lib: 'three/addons', stage: 'post',
    params: { intensity: n(0.25, 0, 1.5) },
    build: (_c, p) => ({ passes: [new FilmPass(+p.intensity)] }),
  },
  {
    id: 't.halftone', label: 'HalftonePass', pipe: 'three', lib: 'three/addons', stage: 'post',
    params: { radius: n(5, 1, 20), blending: n(0.6, 0, 1) },
    build: (c, p) => ({ passes: [new HalftonePass(c.w, c.h, { radius: +p.radius, blending: +p.blending, blendingMode: 1, scatter: 0, shape: 1, greyscale: false })] }),
  },
  {
    id: 't.rgbshift', label: 'RGB shift (chromatic aberration)', pipe: 'three', lib: 'three/addons', stage: 'post',
    params: { amount: n(0.0025, 0, 0.02, 0.0005) },
    build(_c, p) {
      const pass = new ShaderPass(RGBShiftShader);
      pass.uniforms.amount.value = +p.amount;
      return { passes: [pass] };
    },
  },
  {
    id: 't.smaa', label: 'SMAAPass', pipe: 'three', lib: 'three/addons', stage: 'post', params: {},
    build: (c) => ({ passes: [new SMAAPass(c.w, c.h)] }),
  },
  {
    id: 't.fxaa', label: 'FXAA (ShaderPass)', pipe: 'three', lib: 'three/addons', stage: 'post', params: {},
    build(c) {
      const pass = new ShaderPass(FXAAShader);
      pass.uniforms.resolution.value.set(1 / c.w, 1 / c.h);
      return { passes: [pass] };
    },
  },
];

export const DEF = new Map(DEFS.map((d) => [d.id, d]));

export interface Pipeline { render(dt: number): void; dispose(): void; setSize(w: number, h: number): void; composer: any }

/** Build a composer for one pipeline with the given enabled effects (in registry order). */
export async function buildPipeline(pipe: Pipe, enabled: { def: FxDef; p: Record<string, PVal> }[], base: Omit<Ctx, 'composer'>, msaa: number): Promise<Pipeline> {
  const built: Built[] = [];
  const { renderer, world, camera, w, h } = base;
  let composer: any;
  if (pipe === 'pmndrs') {
    composer = new PP.EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: msaa });
    composer.addPass(new PP.RenderPass(world.scene, camera));
  } else {
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: msaa });
    composer = new TEffectComposer(renderer, rt);
    composer.setPixelRatio(1);
    composer.setSize(w, h);
  }
  const ctx: Ctx = { ...base, composer };
  for (const e of enabled) built.push(await e.def.build(ctx, e.p));
  if (pipe === 'three') {
    const reps = built.filter((b) => b.replacesRender);
    const rep = reps[0];
    if (reps.length > 1) base.warn('SSAA and RenderPixelatedPass both replace the scene render; only the first one enabled is used.');
    if (rep) rep.passes.forEach((p) => composer.addPass(p));
    else composer.addPass(new TRenderPass(world.scene, camera));
    // SSRPass re-renders the scene and ignores its input, so it has to run before the passes that blend onto the frame.
    const pre = enabled.map((e, i) => ({ e, b: built[i] })).filter((x) => x.e.def.stage === 'pre' && !x.b.replacesRender);
    pre.sort((a, b) => +(b.e.def.id === 't.ssr') - +(a.e.def.id === 't.ssr'));
    pre.forEach((x) => x.b.passes.forEach((p) => composer.addPass(p)));
    composer.addPass(new OutputPass());
    enabled.forEach((e, i) => { if (e.def.stage === 'post') built[i].passes.forEach((p) => composer.addPass(p)); });
  } else {
    for (const b of built) b.passes.forEach((p) => composer.addPass(p));
  }
  return {
    composer,
    render(dt) { for (const b of built) b.update?.(dt); composer.render(dt); },
    setSize(nw, nh) { composer.setSize(nw, nh); },
    dispose() { for (const b of built) b.dispose?.(); composer.dispose?.(); composer.passes?.forEach((p: any) => p.dispose?.()); },
  };
}
