import * as THREE from 'three';
import type { Assets } from './assets';
import type { PostPipeline } from './post';

/** Visual style shared by every effect. 0 radiant (cel, saturated), 1 glintstone (crystalline, glittering), 2 ink (brush wash). */
export type FxStyle = 'radiant' | 'glintstone' | 'ink';
export const STYLE_INDEX: Record<FxStyle, number> = { radiant: 0, glintstone: 1, ink: 2 };

export interface FxParams {
  color: string;
  color2: string;
  scale: number;
  intensity: number;
  style: FxStyle;
  [extra: string]: string | number | boolean;
}

export type ParamDef =
  | { key: string; label: string; type: 'color' }
  | { key: string; label: string; type: 'range'; min: number; max: number; step: number }
  | { key: string; label: string; type: 'select'; options: string[] }
  | { key: string; label: string; type: 'bool' };

export interface FxContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  assets: Assets;
  post: PostPipeline;
  /** One shared dynamic light effects can drive to light the stage. */
  light: THREE.PointLight;
  /** The mannequin (may be null while loading). */
  dummy: THREE.Object3D | null;
}

export interface Effect {
  object: THREE.Object3D;
  /** (Re)start a one-shot, or pulse a continuous effect. */
  trigger(): void;
  update(dt: number, t: number): void;
  set(p: FxParams): void;
  dispose(): void;
}

export interface EffectDef {
  id: string;
  name: string;
  category: string;
  blurb: string;
  /** Game reference this effect was checked against. */
  ref: string;
  /** Seconds between automatic re-triggers when looping; 0 = continuous. */
  period: number;
  /** Loop interval when it depends on the parameters; falls back to `period`. */
  loopPeriod?: (p: FxParams) => number;
  dummy?: boolean;
  camera?: { pos: [number, number, number]; target: [number, number, number] };
  defaults: FxParams;
  /** Recommended colours per style, applied when the style select changes. */
  palettes?: Partial<Record<FxStyle, [string, string]>>;
  extra?: ParamDef[];
  create(ctx: FxContext): Effect;
}

export const COMMON_PARAMS: ParamDef[] = [
  { key: 'style', label: 'Style', type: 'select', options: ['radiant', 'glintstone', 'ink'] },
  { key: 'color', label: 'Colour', type: 'color' },
  { key: 'color2', label: 'Accent', type: 'color' },
  { key: 'scale', label: 'Scale', type: 'range', min: 0.3, max: 2.5, step: 0.05 },
  { key: 'intensity', label: 'Intensity', type: 'range', min: 0.1, max: 3, step: 0.05 },
];

export function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) mat.dispose();
  });
  o.removeFromParent();
}
