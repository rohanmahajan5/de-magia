import type { EnvironmentDef } from './types';

/**
 * Cloud-Gate Terrace: a Daoist shrine platform on a karst summit above a sea of clouds.
 * References: Genshin Qingyun Peak / Jueyun Karst (blue-grey karst pillars, pines, saturated sky, cloud sea),
 * Chenyu Vale (jade greens, teal water), Dwelling in the Clouds; Elden Ring glintstone-blue magic light.
 */
export const daoist: EnvironmentDef = {
  id: 'daoist',
  name: 'Cloud-Gate Terrace',
  tradition: 'Daoist / Neidan',
  blurb: 'Bagua terrace and vermilion shrine on a karst summit, pines and peaks rising from a sea of clouds.',
  sky: {
    zenith: 0x1f62d0,
    horizon: 0xa9e6f5,
    ground: 0xd8f1ff,
    sunColor: 0xfff4d6,
    clouds: 0.45,
    cloudColor: 0xffffff,
    cloudShade: 0x9fc4ec,
  },
  sun: { dir: [0.45, 0.78, 0.44], color: 0xfff6e0, intensity: 2.9 },
  hemi: { sky: 0xbfe2ff, ground: 0x7fae9a, intensity: 0.45 },
  fog: { color: 0xc4e8f7, density: 0.0036 },
  exposure: 0.85,
  bloom: { strength: 0.35, radius: 0.6, threshold: 1.0 },
  envIntensity: 0.4,
  cloudSea: { y: -16, color: 0xffffff, shade: 0xa9c9ee },
  shaftColor: 0xbff3ff,
  sigilColor: 0x6fe8ff,
  waterColor: { deep: 0x0d6f86, shallow: 0x9ff5ea },
  motes: [
    { count: 380, color: 0x8fefff, size: 0.08, radius: 26, height: 12, rise: 0.35, kind: 'spark' },
    { count: 240, color: 0xffa9c4, size: 0.14, radius: 32, height: 14, rise: -0.4, kind: 'petal' },
  ],
  views: [
    { name: 'Approach', pos: [9, 4.5, 30], target: [0, 5, -10] },
    { name: 'Duel', pos: [3, 1.7, 10], target: [0, 3.2, -12] },
    { name: 'Overview', pos: [-26, 22, 22], target: [0, 1, -2] },
    { name: 'Shrine', pos: [-2.5, 2.0, -2], target: [0, 6.5, -22] },
  ],
};
