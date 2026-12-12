import type * as THREE from 'three';

export type Vec3 = [number, number, number];

export interface SkyParams {
  zenith: number;
  horizon: number;
  ground: number;
  sunColor: number;
  /** 0..1 cloud coverage */
  clouds: number;
  cloudColor: number;
  cloudShade: number;
  /** 0..1 star visibility near the zenith */
  stars?: number;
  /** Erdtree-style column of light on the horizon: compass direction (x, z), colour, strength */
  beacon?: { dir: [number, number]; color: number; strength: number };
  /** Coloured aurora ribbons (Raya Lucaria glintstone sky) */
  aurora?: { color: number; strength: number };
}

export interface MoteParams {
  count: number;
  color: number;
  size: number;
  radius: number;
  height: number;
  rise: number;
  /** 'spark' = additive glow dots, 'petal' = opaque drifting petals */
  kind: 'spark' | 'petal';
}

export interface CameraView {
  name: string;
  pos: Vec3;
  target: Vec3;
}

export interface EnvironmentDef {
  id: string;
  name: string;
  tradition: string;
  blurb: string;
  /** GLB + manifest live in `${base}environments/<id>/` */
  sky: SkyParams;
  /** direction TOWARDS the sun */
  sun: { dir: Vec3; color: number; intensity: number };
  hemi: { sky: number; ground: number; intensity: number };
  fog: { color: number; density: number };
  exposure: number;
  bloom: { strength: number; radius: number; threshold: number };
  envIntensity: number;
  motes: MoteParams[];
  views: CameraView[];
  /** sea of clouds below the arena (Daoist peak) */
  cloudSea?: { y: number; color: number; shade: number };
  /** light-shaft colour for manifest `shaft` anchors */
  shaftColor?: number;
  /** magic-circle colour for manifest `sigil` anchors */
  sigilColor?: number;
  waterColor?: { deep: number; shallow: number };
}

export interface Cover {
  name: string;
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface Anchor {
  p: Vec3;
  [k: string]: unknown;
}

export interface EnvironmentManifest {
  id: string;
  name: string;
  radius: number;
  covers: Cover[];
  spawns: { x: number; z: number }[];
  flames: { p: Vec3; size: number; intensity: number; color: Vec3; light: boolean }[];
  anchors: Record<string, Anchor[]>;
}

/** A loaded arena. Add `root` to a scene, call `apply`, tick `update`, and `dispose` when done. */
export interface EnvironmentInstance {
  def: EnvironmentDef;
  manifest: EnvironmentManifest;
  root: THREE.Group;
  fog: THREE.FogExp2;
  environmentMap: THREE.Texture;
  sun: THREE.DirectionalLight;
  apply(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void;
  update(dt: number, time: number, camera: THREE.Camera): void;
  dispose(): void;
}
