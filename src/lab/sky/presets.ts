export type SkyType = 'stylised' | 'preetham' | 'hdri-day' | 'hdri-sunset' | 'hdri-night';
export type CloudType = 'none' | 'layer2d' | 'volumetric' | 'cards' | 'meshes';
export type FogType = 'none' | 'exp2' | 'height';
export type FlakeType = 'sakura' | 'leaves' | 'snow' | 'motes';

export const DEFAULTS = {
  // sky
  skyType: 'stylised' as SkyType, cycle: false, time: 13,
  zenith: '#1f5fd0', mid: '#3f97ea', horizon: '#a9e0f5', ground: '#86b6d6', horizonWidth: 0.28,
  sunTint: '#fff3d0', sunTintAmt: 0.25,
  // sun / moon / light
  sunElev: 52, sunAzim: 35, sunColor: '#fff6e0', sunSize: 1.3, sunIntensity: 30, sunGlow: 0.55,
  moonElev: -40, moonAzim: 220, moonSize: 2.2, moonPhase: 0.8, moonColor: '#dfe8ff', moonGlow: 0.25,
  lightColor: '#fff4dc', lightIntensity: 2.6, ambSky: '#9cc4ff', ambGround: '#7a9a5a', ambIntensity: 1.1,
  stars: 0, twinkle: 0.6, nebula: 0, nebulaA: '#4a3aa0', nebulaB: '#a04a9a',
  // clouds
  cloudType: 'cards' as CloudType, cover: 0.5, cloudLit: '#ffffff', cloudShade: '#9dbcf0', cloudScale: 1.0, cloudSoft: 0.22,
  cloudToon: 0.6, cloudHeight: 420, cirrus: 0.25, volDensity: 1.0, volSteps: 40, cloudShadows: 0.45,
  // fog
  fogType: 'height' as FogType, fogColor: '#a8d4f2', fogSunColor: '#fff0cf', fogDist: 0.00014, fogHeight: 0.0006,
  fogFalloff: 0.012, fogBase: 0, fogMax: 0.92, fogSunPow: 8,
  // shafts
  godrays: 0.25, shaftCards: 0, shaftColor: '#fff2c8',
  // weather
  rain: 0, flakes: 0, flakeType: 'sakura' as FlakeType, lightning: 0, rainbow: 0, windSpeed: 6, windDir: 70, gust: 0.4,
  exposure: 1.0,
};
export type Params = typeof DEFAULTS;
type Preset = Partial<Params>;

const DAY: Preset = {};
const GOLDEN: Preset = {
  zenith: '#2b62b8', mid: '#6fa6dc', horizon: '#ffd9a0', ground: '#c9a880', sunTint: '#ffb25e', sunTintAmt: 0.85, sunColor: '#ffd9a0',
  lightColor: '#ffc98a', lightIntensity: 2.4, ambSky: '#a8b4ea', ambGround: '#a08a5a', ambIntensity: 0.95,
  cloudLit: '#fff0d2', cloudShade: '#b48fb0', fogColor: '#f0cfa8', fogSunColor: '#ffc27a', stars: 0, nebula: 0, sunGlow: 0.8,
};
const SUNSET: Preset = {
  zenith: '#2a3f8f', mid: '#7a68b8', horizon: '#ff9a6a', ground: '#8a5a6a', sunTint: '#ff6a3a', sunTintAmt: 1, sunColor: '#ffb070',
  lightColor: '#ff9a5a', lightIntensity: 1.8, ambSky: '#8a7ad0', ambGround: '#6a5060', ambIntensity: 0.9,
  cloudLit: '#ffb48a', cloudShade: '#6a4f8f', fogColor: '#d99a9a', fogSunColor: '#ff8a4a', stars: 0.1, nebula: 0, sunGlow: 1.0,
};
const DUSK: Preset = {
  zenith: '#141d55', mid: '#3a3a8a', horizon: '#b06a9a', ground: '#3a3050', sunTint: '#ff6a5a', sunTintAmt: 0.7, sunColor: '#ff9a70',
  lightColor: '#8fa0ff', lightIntensity: 0.7, ambSky: '#5a5ab0', ambGround: '#3a3a55', ambIntensity: 0.85,
  cloudLit: '#c08ab0', cloudShade: '#2c2a66', fogColor: '#5a4a8a', fogSunColor: '#c06a8a', stars: 0.6, nebula: 0.3, sunGlow: 0.6,
};
const NIGHT: Preset = {
  zenith: '#0a1445', mid: '#162a75', horizon: '#3a5aa8', ground: '#1c2c5a', sunTint: '#3a5aa8', sunTintAmt: 0, sunColor: '#ffb070',
  lightColor: '#a8c0ff', lightIntensity: 1.1, ambSky: '#3558b0', ambGround: '#22305a', ambIntensity: 0.9,
  cloudLit: '#8aa0e0', cloudShade: '#1c2860', fogColor: '#2a4488', fogSunColor: '#6a8ae0', stars: 1, nebula: 0.5, sunGlow: 0.3,
};
const DAWN: Preset = {
  zenith: '#2a4a9a', mid: '#8a8ad0', horizon: '#ffc0a0', ground: '#8a7088', sunTint: '#ff9a7a', sunTintAmt: 0.9, sunColor: '#ffc0a0',
  lightColor: '#ffb090', lightIntensity: 1.6, ambSky: '#8a90d8', ambGround: '#6a6070', ambIntensity: 0.9,
  cloudLit: '#ffd0c0', cloudShade: '#7a80c0', fogColor: '#d8b0c0', fogSunColor: '#ffb090', stars: 0.15, nebula: 0, sunGlow: 0.8,
};
/** Day-cycle keyframes (hour -> palette). Colours and numbers are interpolated between neighbours. */
export const CYCLE: [number, Preset][] = [
  [0, NIGHT], [4.6, NIGHT], [5.8, DAWN], [7.2, GOLDEN], [9.5, { ...DEFAULTS }], [15.5, { ...DEFAULTS }], [17.4, GOLDEN],
  [18.5, SUNSET], [19.6, DUSK], [21, NIGHT], [24, NIGHT],
];

const noWeather: Preset = { rain: 0, flakes: 0, lightning: 0, rainbow: 0, shaftCards: 0 };

export const MOODS: Record<string, Preset> = {
  'Teyvat noon (Genshin: Windrise / Starfell)': { ...DAY, cloudType: 'cards', cover: 0.55, cloudToon: 0.6 },
  'Teyvat day cycle (time slider)': { cycle: true, time: 9, cloudType: 'cards', cover: 0.5 },
  'Liyue golden hour (Genshin: Dragonspine / Jueyun)': { ...GOLDEN, sunElev: 14, sunAzim: 20, cloudType: 'volumetric', cover: 0.5, cloudToon: 0.2, godrays: 0.5, fogHeight: 0.003 },
  'Sakura dusk (Genshin: Narukami)': { ...SUNSET, sunElev: 5, sunAzim: 10, zenith: '#3a3a9a', mid: '#9a6ac0', horizon: '#ffa0a8', cloudType: 'cards', cover: 0.6, cloudLit: '#ffc0b0', cloudShade: '#7a58a8', flakes: 0.7, flakeType: 'sakura', windSpeed: 5, gust: 0.7, godrays: 0.45 },
  'Seirai thunderstorm (Genshin)': { zenith: '#160d3a', mid: '#35206e', horizon: '#c0508f', ground: '#2a1a4a', sunTint: '#ff7ab0', sunTintAmt: 0.6, sunElev: 4, sunAzim: 0, sunIntensity: 0, sunGlow: 0.25, sunColor: '#ff8ac0',
    lightColor: '#b0a0ff', lightIntensity: 0.9, ambSky: '#6a58c8', ambGround: '#3a2a60', ambIntensity: 1.0, cloudType: 'layer2d', cover: 0.86, cloudLit: '#7a58b8', cloudShade: '#1c123f', cloudToon: 0.15, cloudSoft: 0.4, cirrus: 0,
    fogColor: '#4a3080', fogSunColor: '#c0508f', fogDist: 0.0007, fogHeight: 0.004, rain: 1, lightning: 1, windSpeed: 16, gust: 1, cloudShadows: 0, godrays: 0, exposure: 1.1 },
  'After rain + rainbow (Genshin weather)': { ...DAY, zenith: '#2a66c8', sunElev: 24, sunAzim: 200, cloudType: 'volumetric', cover: 0.55, rain: 0.25, rainbow: 1, fogDist: 0.0004, cloudShade: '#8aa4d8' },
  'Snowfall (Genshin: Dragonspine)': { zenith: '#5f7fb8', mid: '#9ab4dc', horizon: '#e3ecf8', ground: '#c8d4e8', sunTintAmt: 0.1, sunElev: 30, sunIntensity: 6, sunGlow: 0.9, lightColor: '#e8f0ff', lightIntensity: 1.5, ambSky: '#c0d4ff', ambGround: '#a8b8d0', ambIntensity: 1.3,
    cloudType: 'layer2d', cover: 0.8, cloudLit: '#ffffff', cloudShade: '#a8b8d8', cloudToon: 0, cloudSoft: 0.45, fogColor: '#dbe6f5', fogSunColor: '#ffffff', fogDist: 0.0005, fogHeight: 0.003, flakes: 1, flakeType: 'snow', windSpeed: 4, cloudShadows: 0 },
  'Teyvat starry night (Genshin)': { ...NIGHT, sunElev: -40, moonElev: 38, moonAzim: 25, cloudType: 'cards', cover: 0.35, flakes: 0.25, flakeType: 'motes', godrays: 0.2 },
  'Erdtree gold (Elden Ring: Altus / Leyndell)': { zenith: '#35554a', mid: '#b3963a', horizon: '#ffe28c', ground: '#8a7a3a', horizonWidth: 0.4, sunTint: '#fff3a8', sunTintAmt: 1, sunElev: 26, sunAzim: 0, sunSize: 4.5, sunIntensity: 9, sunGlow: 2.2, sunColor: '#ffe9a0',
    lightColor: '#ffe6a0', lightIntensity: 2.3, ambSky: '#c8b860', ambGround: '#6a6a3a', ambIntensity: 0.95, cloudType: 'layer2d', cover: 0.62, cloudLit: '#ffeeb0', cloudShade: '#5f6238', cloudToon: 0, cloudSoft: 0.35, cirrus: 0.5,
    fogColor: '#cdb968', fogSunColor: '#fff2a8', fogDist: 0.00025, fogHeight: 0.003, fogFalloff: 0.02, godrays: 1.1, shaftCards: 0.7, shaftColor: '#ffe9a0', flakes: 0.6, flakeType: 'leaves', windSpeed: 3, cloudShadows: 0.3 },
  'Liurnia mist (Elden Ring)': { zenith: '#46549a', mid: '#8a94cc', horizon: '#d2d6ee', ground: '#9aa0c8', sunTint: '#fff0c8', sunTintAmt: 0.5, sunElev: 38, sunAzim: 15, sunGlow: 1.0, lightColor: '#fff0d8', lightIntensity: 1.7, ambSky: '#a0a8e8', ambGround: '#6a7090', ambIntensity: 1.1,
    cloudType: 'volumetric', cover: 0.68, cloudLit: '#eeeef8', cloudShade: '#565c90', cloudToon: 0, fogColor: '#b4bce2', fogSunColor: '#fff2d0', fogDist: 0.0002, fogHeight: 0.014, fogFalloff: 0.06, fogBase: 0, shaftCards: 0.85, shaftColor: '#fff0c0', godrays: 0.5 },
  'Caelid crimson (Elden Ring)': { zenith: '#4a0a10', mid: '#b8201a', horizon: '#ff7040', ground: '#5a1a14', sunTint: '#ffb060', sunTintAmt: 0.8, sunElev: 12, sunAzim: 0, sunIntensity: 0, sunGlow: 0.9, sunColor: '#ff9050',
    lightColor: '#ffb090', lightIntensity: 1.5, ambSky: '#c05038', ambGround: '#5a2a20', ambIntensity: 0.95, cloudType: 'layer2d', cover: 0.8, cloudLit: '#ff5a30', cloudShade: '#4a0814', cloudToon: 0, cloudSoft: 0.5, cirrus: 0.4,
    fogColor: '#a8483a', fogSunColor: '#ff8a50', fogDist: 0.0005, fogHeight: 0.008, fogFalloff: 0.03, flakes: 0.5, flakeType: 'motes', godrays: 0.3, cloudShadows: 0.2 },
  'Eternal City stars (Elden Ring: Siofra / Nokron)': { ...NIGHT, zenith: '#080830', mid: '#191a5c', horizon: '#3c3c90', stars: 1.6, nebula: 1.7, nebulaA: '#5848d8', nebulaB: '#e0489a', sunElev: -50, moonElev: -30,
    lightColor: '#9a9aff', lightIntensity: 0.9, ambSky: '#5a5ad0', ambIntensity: 1.4, cloudType: 'none', fogColor: '#2c2c74', fogHeight: 0.006, flakes: 0.35, flakeType: 'motes', godrays: 0 },
  'Moonlight Altar (Elden Ring)': { ...NIGHT, zenith: '#06183a', mid: '#103a5e', horizon: '#2c6680', stars: 0.9, nebula: 0.25, sunElev: -45, moonElev: 24, moonAzim: 352, moonSize: 11, moonPhase: 0.42, moonColor: '#d8e8ff', moonGlow: 0.5,
    lightColor: '#a8d0ff', lightIntensity: 1.2, cloudType: 'layer2d', cover: 0.3, cloudToon: 0, cirrus: 0.5, cloudLit: '#7ab0d8', cloudShade: '#102848', fogColor: '#1c4666', fogSunColor: '#7ab8e8', fogHeight: 0.005,
    shaftCards: 0.45, shaftColor: '#6aa8ff', godrays: 0.5 },
  'Baseline: three.js Sky (Preetham)': { ...noWeather, skyType: 'preetham', cloudType: 'none', godrays: 0, cloudShadows: 0, sunElev: 20 },
  'Baseline: Poly Haven HDRI day': { ...noWeather, skyType: 'hdri-day', cloudType: 'none', godrays: 0, cloudShadows: 0, fogColor: '#b9cfe6', lightIntensity: 2.4 },
  'Baseline: Poly Haven HDRI sunset': { ...GOLDEN, ...noWeather, skyType: 'hdri-sunset', cloudType: 'none', godrays: 0, cloudShadows: 0, fogColor: '#c9b0a0', fogSunColor: '#ffb070', lightIntensity: 1.6 },
  'Baseline: Poly Haven HDRI night': { ...NIGHT, ...noWeather, skyType: 'hdri-night', cloudType: 'none', godrays: 0, cloudShadows: 0, fogColor: '#10141f', fogSunColor: '#10141f', lightIntensity: 0.3, ambIntensity: 0.3, exposure: 1 },
};

const SOLO_BASE: Preset = { ...noWeather, cloudType: 'none', godrays: 0, cloudShadows: 0, fogType: 'none', cirrus: 0 };
export const SOLOS: Record<string, Preset> = {
  'Gradient sky + sun only': {},
  'Stars, nebula, moon': { ...NIGHT, sunElev: -40, moonElev: 35, moonAzim: 20, moonSize: 5, nebula: 1.2, stars: 1.3 },
  'Clouds A: 2D fbm layer (soft)': { cloudType: 'layer2d', cloudToon: 0, cover: 0.55, cirrus: 0.3 },
  'Clouds A: 2D fbm layer (toon)': { cloudType: 'layer2d', cloudToon: 1, cover: 0.55 },
  'Clouds B: raymarched volumetric': { cloudType: 'volumetric', cloudToon: 0, cover: 0.55 },
  'Clouds B: raymarched volumetric (toon bands)': { cloudType: 'volumetric', cloudToon: 1, cover: 0.55 },
  'Clouds C: Blender six-way cards': { cloudType: 'cards', cloudToon: 0, cover: 0.6 },
  'Clouds C: Blender six-way cards (toon)': { cloudType: 'cards', cloudToon: 1, cover: 0.6 },
  'Clouds D: Blender meshes (toon)': { cloudType: 'meshes', cloudToon: 1, cover: 0.6 },
  'Cloud shadows on the ground': { cloudType: 'layer2d', cover: 0.5, cloudShadows: 0.8, sunElev: 60 },
  'Fog: three.js-style exp2': { fogType: 'exp2', fogDist: 0.0009 },
  'Fog: height fog + sun in-scatter': { fogType: 'height', fogHeight: 0.02, fogFalloff: 0.04, fogDist: 0.0003, sunElev: 18, sunAzim: 0, fogSunColor: '#ffd9a0' },
  'Shafts A: beam cards': { shaftCards: 1, sunElev: 35, sunAzim: 0, fogType: 'height' },
  'Shafts B: screen-space god rays': { godrays: 1.2, cloudType: 'layer2d', cover: 0.6, cloudToon: 0, sunElev: 18, sunAzim: 0 },
  'Rain': { rain: 1, windSpeed: 10, zenith: '#5a6f96', mid: '#8a9cba', horizon: '#c4cedc', lightIntensity: 1.2 },
  'Lightning': { lightning: 3, cloudType: 'layer2d', cover: 0.85, cloudLit: '#7a58b8', cloudShade: '#1c123f', zenith: '#160d3a', mid: '#35206e', horizon: '#6a4a9a', lightIntensity: 0.8, sunIntensity: 0 },
  'Rainbow': { rainbow: 1.5, sunElev: 22, sunAzim: 180 },
  'Flakes: sakura petals': { flakes: 1, flakeType: 'sakura', gust: 0.7 },
  'Flakes: golden leaves': { flakes: 1, flakeType: 'leaves', gust: 0.5 },
  'Flakes: snow': { flakes: 1, flakeType: 'snow' },
  'Flakes: glowing motes': { ...NIGHT, sunElev: -40, moonElev: 40, flakes: 1, flakeType: 'motes', stars: 0.5, nebula: 0 },
};
for (const k of Object.keys(SOLOS)) SOLOS[k] = { ...SOLO_BASE, ...SOLOS[k] };
