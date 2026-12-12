import * as THREE from 'three';
import { ANCHOR, BURST_AT, EffectId, Palette, STREAM_FROM, STREAM_TO, TILE } from './types';

/**
 * One effect description consumed by the three in-house GPU techniques
 * (stateless shader, GPUComputationRenderer, WebGPU/TSL compute), so the
 * same spec can be compared across implementations.
 */
export interface SimPreset {
  count: number;
  life: [number, number];
  origin: THREE.Vector3;
  /** emitter: sphere radius, flattened vertically by `flatten` (1 = disc) */
  radius: number;
  flatten: number;
  dir: THREE.Vector3;
  speed: [number, number];
  /** 0 = straight along dir, 1 = any direction */
  spread: number;
  gravity: number; // +up / -down, m/s^2
  drag: number;
  turbAmp: number;
  turbFreq: number;
  /** pull toward `target` (energy stream) */
  target?: THREE.Vector3;
  attract: number;
  swirl: number;
  size: [number, number];
  tiles: [number, number];
  colors: (p: Palette) => [THREE.Color, THREE.Color, THREE.Color];
  alpha: number;
  fadeIn: number;
  fadeOut: number;
  /** 1 = pure additive glow, 0 = opaque alpha blend */
  additive: number;
  /** velocity stretch, 0 = round billboard */
  stretch: number;
  spin: number;
  twinkle: number;
  oneShot: boolean;
}

const up = new THREE.Vector3(0, 1, 0);
const hot = (p: Palette): [THREE.Color, THREE.Color, THREE.Color] => [p.core, p.mid, p.edge];
const base: SimPreset = {
  count: 500, life: [1, 2], origin: ANCHOR.clone(), radius: 0.1, flatten: 0, dir: up, speed: [1, 2],
  spread: 0.2, gravity: 0, drag: 0.5, turbAmp: 0, turbFreq: 1, attract: 0, swirl: 0,
  size: [0.2, 0.2], tiles: [TILE.glow, TILE.glow], colors: hot, alpha: 1, fadeIn: 0.1, fadeOut: 1,
  additive: 1, stretch: 0, spin: 0, twinkle: 0, oneShot: false,
};

export const PRESETS: Record<EffectId, SimPreset> = {
  fire: {
    ...base, count: 700, life: [0.5, 1.1], origin: new THREE.Vector3(0, 0.3, 0), radius: 0.28, flatten: 1, speed: [1.2, 2.4], spread: 0.12,
    gravity: 1.5, drag: 1.2, turbAmp: 0.5, turbFreq: 2.2, size: [0.75, 0.15],
    tiles: [TILE.flame1, TILE.flame4], alpha: 0.45, fadeIn: 0.08, fadeOut: 1.2, additive: 0.6, spin: 1.2,
  },
  smoke: {
    ...base, count: 140, life: [2.2, 3.6], origin: new THREE.Vector3(0, 0.35, 0), radius: 0.25, flatten: 1, speed: [0.5, 1.0], spread: 0.15,
    gravity: 0.25, drag: 0.6, turbAmp: 0.45, turbFreq: 0.9, size: [0.5, 1.9],
    tiles: [TILE.smoke1, TILE.smoke4],
    colors: (p) => [
      p.mid.clone().lerp(new THREE.Color('#d8d4e0'), 0.6),
      new THREE.Color('#a9a4b8').lerp(p.mid, 0.12),
      new THREE.Color('#6f6a84'),
    ],
    alpha: 0.3, fadeIn: 0.15, fadeOut: 1.4, additive: 0, spin: 0.5,
  },
  sparks: {
    ...base, count: 450, life: [0.35, 0.9], origin: new THREE.Vector3(0, 0.9, 0), radius: 0.04,
    dir: new THREE.Vector3(0.5, 0.85, 0).normalize(), speed: [3, 8], spread: 0.45, gravity: -9,
    drag: 0.9, size: [0.12, 0.03], tiles: [TILE.glow, TILE.glow], fadeIn: 0.02, fadeOut: 0.6,
    stretch: 0.09,
  },
  embers: {
    ...base, count: 500, life: [2.5, 5], radius: 0.9, flatten: 1, speed: [0.3, 1.1], spread: 0.3,
    gravity: 0.35, drag: 0.4, turbAmp: 0.9, turbFreq: 0.8, size: [0.07, 0.03],
    tiles: [TILE.glow, TILE.starSoft], fadeIn: 0.08, fadeOut: 0.8, twinkle: 0.6, stretch: 0.03,
  },
  dust: {
    ...base, count: 3000, life: [3, 6], origin: new THREE.Vector3(0, 1.2, 0), radius: 1.5, flatten: 0.35,
    speed: [0.0, 0.15], spread: 1, gravity: 0.05, drag: 0.8, turbAmp: 0.55, turbFreq: 1.3, swirl: 0.5,
    size: [0.05, 0.05], tiles: [TILE.starSoft, TILE.star4], fadeIn: 0.25, fadeOut: 1.0, twinkle: 1,
  },
  stream: {
    ...base, count: 2000, life: [0.7, 1.1], origin: STREAM_FROM.clone(), radius: 0.07,
    dir: new THREE.Vector3(1, 0.05, 0).normalize(), speed: [3.2, 4.2], spread: 0.08, drag: 0.2,
    turbAmp: 0.6, turbFreq: 2.5, target: STREAM_TO.clone(), attract: 9, swirl: 3,
    size: [0.1, 0.035], tiles: [TILE.glow, TILE.glow], alpha: 0.7, fadeIn: 0.05, fadeOut: 0.7, stretch: 0.06,
  },
  burst: {
    ...base, count: 900, life: [0.35, 0.85], origin: BURST_AT.clone(), radius: 0.05,
    speed: [2, 9], spread: 1, gravity: -3, drag: 3.2, size: [0.16, 0.04],
    tiles: [TILE.glow, TILE.star4], fadeIn: 0.01, fadeOut: 0.8, stretch: 0.07, oneShot: true,
  },
};

/** seconds between automatic re-fires of one-shot effects */
export const RETRIGGER = 1.4;
