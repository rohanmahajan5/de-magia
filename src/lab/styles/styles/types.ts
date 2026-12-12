import type * as THREE from 'three';

/** Everything a style needs from its host page. Styles own lights, sky, materials and post. */
export interface StyleContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Optional equirectangular HDR environments (linear, EquirectangularReflectionMapping). */
  env?: { day?: EnvMap; dusk?: EnvMap };
  /** Optional head bone: lets toon styles flatten face shading around it. */
  head?: THREE.Object3D;
  /** Optional root of the hero character (used for effects that follow it). */
  hero?: THREE.Object3D;
  /** Optional shared magic-effect palette; styles recolour the host's effects through it. */
  fx?: FxPalette;
  /** Optional world position of the caster's spell light; styles light surfaces from it. */
  fxLight?: THREE.Vector3;
}

export interface FxPalette {
  /** Linear HDR colours; values above 1 feed bloom. */
  core: THREE.Color;
  glow: THREE.Color;
  /** 0 hides the effects. */
  intensity: number;
  /** Additive light (default) or opaque pigment for light-background styles. */
  additive: boolean;
}

export interface EnvMap {
  texture: THREE.Texture;
  /** Unit vector pointing at the brightest texel (the sun) in the map's own frame. */
  sunDirection: THREE.Vector3;
}

export interface StyleInstance {
  /** Draw one frame to the canvas. `time` is seconds since the page started. */
  render(dt: number, time: number): void;
  /** Drawing-buffer size in physical pixels. */
  resize(width: number, height: number): void;
  /** Put the scene back exactly as it was found and free GPU resources. */
  dispose(): void;
}

export interface RenderStyle {
  id: string;
  label: string;
  /** One-line pitch shown in the gallery. */
  description: string;
  /** Techniques used, shown in the gallery so reviewers know what is reusable. */
  techniques: string[];
  create(ctx: StyleContext): StyleInstance;
}

/**
 * How a mesh should be treated by a style. Host pages tag meshes with
 * `mesh.userData.styleRole`; untagged meshes are guessed (skinned = cloth, static = env).
 */
export type SurfaceRole = 'env' | 'ground' | 'skin' | 'face' | 'hair' | 'cloth' | 'eye';
