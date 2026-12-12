/** Reusable VFX library entry point. Import effects from here; the lab page is only one consumer. */
export * from './core/types';
export { loadAssets, TRADITIONS, type Assets, type Tradition } from './core/assets';
export { G as sharedUniforms, fxMaterial } from './core/glsl';
export { Particles } from './core/particles';
export { Ribbon } from './core/trail';
export { PostPipeline, DISTORT_LAYER, distortMaterial } from './core/post';
export { Stage } from './core/stage';
export { EFFECTS } from './effects';
