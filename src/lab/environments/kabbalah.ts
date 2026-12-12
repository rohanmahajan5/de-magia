import type { EnvironmentDef } from './types';

/**
 * Heikhal of the Ten Emanations: a roofless limestone sanctuary laid out on the Tree of Life.
 * References: Genshin Favonius Cathedral (cream stone, gilt, teal shade); Elden Ring Erdtree light over
 * Liurnia, Raya Lucaria glintstone blue, Church of Vows (ruin overgrown under a bright sky).
 */
export const kabbalah: EnvironmentDef = {
  id: 'kabbalah',
  name: 'Heikhal of the Ten Emanations',
  tradition: 'Kabbalah',
  blurb: 'Roofless limestone sanctuary on a lapis Tree of Life, golden boughs, the Ark veil alight.',
  sky: {
    zenith: 0x2f6fd6,
    horizon: 0xbfe3ff,
    ground: 0x8fb6c9,
    sunColor: 0xffe2a8,
    clouds: 0.55,
    cloudColor: 0xffffff,
    cloudShade: 0x9db9e6,
    beacon: { dir: [0.25, -1], color: 0xffd98a, strength: 0.7 },
  },
  sun: { dir: [-0.5, 0.72, 0.48], color: 0xfff0d2, intensity: 3.0 },
  hemi: { sky: 0xbcd9ff, ground: 0x9a8f6a, intensity: 0.45 },
  fog: { color: 0xbfdcf5, density: 0.003 },
  exposure: 0.85,
  bloom: { strength: 0.35, radius: 0.6, threshold: 0.9 },
  envIntensity: 0.4,
  shaftColor: 0xffe6a8,
  sigilColor: 0xffd070,
  motes: [
    { count: 500, color: 0xffd27a, size: 0.09, radius: 30, height: 14, rise: 0.25, kind: 'spark' },
    { count: 220, color: 0xffb53a, size: 0.16, radius: 36, height: 16, rise: -0.5, kind: 'petal' },
  ],
  views: [
    { name: 'Approach', pos: [0, 4.5, 31], target: [0, 3.5, -10] },
    { name: 'Duel', pos: [3.2, 1.7, 9.5], target: [0, 2.6, -12] },
    { name: 'Overview', pos: [-24, 22, 24], target: [0, 1, -2] },
    { name: 'Ark', pos: [-4.5, 2.2, -6], target: [0, 4.6, -17] },
  ],
};
