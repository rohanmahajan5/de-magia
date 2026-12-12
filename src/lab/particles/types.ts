import * as THREE from 'three';

export type EffectId = 'fire' | 'smoke' | 'sparks' | 'embers' | 'dust' | 'stream' | 'burst';

export const EFFECTS: { id: EffectId; label: string }[] = [
  { id: 'fire', label: 'Fire' },
  { id: 'smoke', label: 'Smoke' },
  { id: 'sparks', label: 'Sparks' },
  { id: 'embers', label: 'Embers' },
  { id: 'dust', label: 'Magic dust' },
  { id: 'stream', label: 'Energy stream' },
  { id: 'burst', label: 'Hit burst' },
];

export interface Palette {
  id: string;
  label: string;
  core: THREE.Color;
  mid: THREE.Color;
  edge: THREE.Color;
}

const pal = (id: string, label: string, core: string, mid: string, edge: string): Palette => ({
  id,
  label,
  core: new THREE.Color(core),
  mid: new THREE.Color(mid),
  edge: new THREE.Color(edge),
});

// Sampled by eye from reference footage: Genshin Pyro/Electro/Dendro bursts,
// Elden Ring glintstone sorceries and Golden Order incantations.
export const PALETTES: Palette[] = [
  pal('pyro', 'Pyro orange', '#fff3c4', '#ff9a1f', '#e8320a'),
  pal('glintstone', 'Glintstone blue', '#f2fbff', '#5cc8ff', '#2b55ff'),
  pal('gold', 'Erdtree gold', '#fffbe0', '#ffd24a', '#e0901a'),
  pal('electro', 'Electro violet', '#fbeaff', '#b56cff', '#5a2bd6'),
  pal('dendro', 'Dendro green', '#f6ffd9', '#9be84a', '#2fae4f'),
];

export interface Ctx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  palette: Palette;
  /** particle-count multiplier chosen in the UI */
  mult: number;
}

export interface Instance {
  update(dt: number, time: number): void;
  /** live particle count (or capacity for GPU techniques) */
  count(): number;
  dispose(): void;
  /** re-fire a one-shot effect */
  trigger?(): void;
  note?: string;
}

export interface Technique {
  id: string;
  label: string;
  /** one line shown under the title */
  blurb: string;
  effects: EffectId[];
  mults: number[];
  backend: 'webgl' | 'webgpu';
  create(effect: EffectId, ctx: Ctx): Instance | Promise<Instance>;
}

/** World-space anchors shared by every technique so the comparisons line up. */
export const ANCHOR = new THREE.Vector3(0, 0.05, 0);
export const STREAM_FROM = new THREE.Vector3(-1.05, 1.35, 0.25);
export const STREAM_TO = new THREE.Vector3(2.4, 1.2, 0);
export const BURST_AT = new THREE.Vector3(0.2, 1.2, 0);

export const ATLAS_URL = '/particles/kenney/atlas4x4.png';
/** Tile indices in atlas4x4.png, row-major from the top-left. */
export const TILE = {
  glow: 0, starSoft: 1, star4: 2, star8: 3,
  flame1: 4, flame2: 5, flame3: 6, flame4: 7,
  smoke1: 8, smoke2: 9, smoke3: 10, smoke4: 11,
  fire: 12, magic: 13, trace: 14, lightning: 15,
} as const;

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
export function loadTexture(url: string): THREE.Texture {
  let t = cache.get(url);
  if (!t) {
    t = loader.load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    cache.set(url, t);
  }
  return t;
}
