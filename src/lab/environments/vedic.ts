import type { EnvironmentDef } from './types';

/**
 * Surya Kund: a red-sandstone temple courtyard around a stepped water tank at sunrise.
 * References: Genshin Chenyu Vale sunrise (pink-gold sky, warm rim light), Sumeru City / Pardis Dhyai
 * (lush green against pale stone, turquoise water); Elden Ring Leyndell gold and Erdtree-lit haze.
 */
export const vedic: EnvironmentDef = {
  id: 'vedic',
  name: 'Surya Kund',
  tradition: 'Vedic / Yogic',
  blurb: 'Sandstone mandapa courtyard around a lotus tank, shikhara towers catching the sunrise.',
  sky: {
    zenith: 0x3a86e8,
    horizon: 0xffd2a8,
    ground: 0xd9a37a,
    sunColor: 0xffb46a,
    clouds: 0.5,
    cloudColor: 0xfff0e0,
    cloudShade: 0xf2a0a8,
  },
  sun: { dir: [0.62, 0.42, 0.55], color: 0xffd9a6, intensity: 2.9 },
  hemi: { sky: 0xcfe0ff, ground: 0xc98a5a, intensity: 0.45 },
  fog: { color: 0xffd4b0, density: 0.0028 },
  exposure: 0.85,
  bloom: { strength: 0.4, radius: 0.7, threshold: 1.0 },
  envIntensity: 0.4,
  shaftColor: 0xffc27a,
  sigilColor: 0xff9a3c,
  waterColor: { deep: 0x0c6a7a, shallow: 0x8ff0e0 },
  motes: [
    { count: 420, color: 0xffa64a, size: 0.08, radius: 28, height: 12, rise: 0.4, kind: 'spark' },
    { count: 260, color: 0xff7fa8, size: 0.15, radius: 34, height: 15, rise: -0.45, kind: 'petal' },
  ],
  views: [
    { name: 'Approach', pos: [0, 2.4, 27], target: [0, 5.5, -20] },
    { name: 'Duel', pos: [1.6, 1.8, 9.5], target: [0, 4.5, -20] },
    { name: 'Overview', pos: [25, 22, 22], target: [0, 1, -2] },
    { name: 'Shrine', pos: [2.5, 2.2, -8.5], target: [-0.5, 7, -22] },
  ],
};
