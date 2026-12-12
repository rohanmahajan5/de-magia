import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { loadHeightfield, gridGeometry, sampler, type Heightfield } from './heightfield';
import { loadTextureArray, makeTerrainMaterial, terrainGlobals, type LayerDef } from './terrainMaterial';

const BASE = '/terrain/';
const TEX = ['grass_ground', 'aerial_grass_rock', 'rock_face_03', 'mossy_rock', 'coast_sand_01', 'forest_leaves_04', 'rocky_trail', 'rock_boulder_dry', 'cliff_side'] as const;
type TexName = (typeof TEX)[number];
const L = (name: TexName, tile: number, tint: THREE.ColorRepresentation): LayerDef => ({ tex: TEX.indexOf(name), tile, tint });

interface Env {
  skyTop: string; skyHorizon: string; sunColor: string; sunDir: [number, number, number]; sunIntensity: number;
  hemiSky: string; hemiGround: string; hemiIntensity: number;
  fog: string; fogDensity: number; exposure: number; toneMapping: THREE.ToneMapping;
  mist?: { top: number; fall: number; strength: number; rate: number; color: string };
  glow?: number;
}
interface Cam { name: string; pos: [number, number, number]; target: [number, number, number]; }
interface Built { group: THREE.Group; heightAt: (x: number, z: number) => number; cams: Cam[]; defaults?: Partial<Toggles>; }
interface Exhibit { id: string; title: string; kind: 'landscape' | 'technique'; info: string; env: Env; build: () => Promise<Built>; }
interface Toggles { paint: number; triplanar: boolean; antitile: boolean; heightblend: boolean; }

// ---------------------------------------------------------------- environments
const ENV_GENSHIN: Env = {
  skyTop: '#2f7fe0', skyHorizon: '#bfe6f5', sunColor: '#fff3d6', sunDir: [0.45, 0.72, 0.35], sunIntensity: 3.2,
  hemiSky: '#bfe0ff', hemiGround: '#7fae5a', hemiIntensity: 1.5, fog: '#b9def2', fogDensity: 0.0016, exposure: 1.0,
  toneMapping: THREE.NeutralToneMapping,
};
const ENV_KARST: Env = {
  ...ENV_GENSHIN, skyTop: '#3b8be0', skyHorizon: '#d9f0f4', sunDir: [-0.5, 0.62, 0.4], fog: '#cfeaf0', fogDensity: 0.0022,
  mist: { top: 16, fall: 22, strength: 0.92, rate: 0.012, color: '#eef8f8' },
};
const ENV_ALTUS: Env = {
  skyTop: '#c9a23a', skyHorizon: '#ffe9a8', sunColor: '#ffd98a', sunDir: [-0.55, 0.42, -0.5], sunIntensity: 3.6,
  hemiSky: '#ffe2a0', hemiGround: '#8a7a4a', hemiIntensity: 1.2, fog: '#f1d68e', fogDensity: 0.0036, exposure: 1.0,
  toneMapping: THREE.ACESFilmicToneMapping, glow: 1,
  mist: { top: 6, fall: 20, strength: 0.7, rate: 0.01, color: '#f6e3a6' },
};
const ENV_LIURNIA: Env = {
  skyTop: '#4a5fae', skyHorizon: '#c3cdf0', sunColor: '#fff0cf', sunDir: [0.5, 0.5, -0.45], sunIntensity: 2.8,
  hemiSky: '#aebcf5', hemiGround: '#5a6a8c', hemiIntensity: 1.4, fog: '#aab8e6', fogDensity: 0.0042, exposure: 1.0,
  toneMapping: THREE.ACESFilmicToneMapping, glow: 0.6,
  mist: { top: 9, fall: 12, strength: 0.85, rate: 0.014, color: '#cfd8f6' },
};
const ENV_NEUTRAL: Env = { ...ENV_GENSHIN, fogDensity: 0.0008 };

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 6000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.6;

const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.camera.left = sun.shadow.camera.bottom = -150;
sun.shadow.camera.right = sun.shadow.camera.top = 150;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 900;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
const hemi = new THREE.HemisphereLight();
scene.add(sun, sun.target, hemi);
const fog = new THREE.FogExp2(0xffffff, 0.002);

const skyUniforms = {
  top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunColor: { value: new THREE.Color() },
  sunDir: { value: new THREE.Vector3() }, glow: { value: 0 },
};
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(5000, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, horizon, sunColor, sunDir; uniform float glow; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float h = pow(1.0 - clamp(d.y, 0.0, 1.0), 3.0);
        vec3 c = mix(top, horizon, h); float s = max(dot(d, normalize(sunDir)), 0.0);
        c += sunColor * (pow(s, 600.0) * 4.0 + pow(s, 8.0) * (0.25 + glow * 0.6));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }),
);
sky.frustumCulled = false;
scene.add(sky);

const figure = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.24, 4, 12), new THREE.MeshStandardMaterial({ color: '#e04a3a', roughness: 0.6 }));
figure.castShadow = true;
scene.add(figure);

function applyEnv(e: Env) {
  skyUniforms.top.value.set(e.skyTop); skyUniforms.horizon.value.set(e.skyHorizon);
  skyUniforms.sunColor.value.set(e.sunColor); skyUniforms.sunDir.value.set(...e.sunDir).normalize();
  skyUniforms.glow.value = e.glow ?? 0;
  sun.color.set(e.sunColor); sun.intensity = e.sunIntensity;
  hemi.color.set(e.hemiSky); hemi.groundColor.set(e.hemiGround); hemi.intensity = e.hemiIntensity;
  fog.color.set(e.fog); fog.density = e.fogDensity;
  renderer.toneMapping = e.toneMapping; renderer.toneMappingExposure = e.exposure;
  const m = e.mist;
  terrainGlobals.uMist.value.set(m?.top ?? 0, m?.fall ?? 1, m?.strength ?? 0, m?.rate ?? 0.01);
  terrainGlobals.uMistColor.value.set(m?.color ?? '#ffffff').convertLinearToSRGB();
}

// ---------------------------------------------------------------- assets
const gltf = new GLTFLoader();
const geoCache = new Map<string, Promise<THREE.BufferGeometry>>();
function model(name: string) {
  if (!geoCache.has(name)) {
    geoCache.set(name, gltf.loadAsync(`${BASE}models/${name}.glb`).then((g) => {
      let geo: THREE.BufferGeometry | undefined;
      g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !geo) geo = (o as THREE.Mesh).geometry; });
      return geo!;
    }));
  }
  return geoCache.get(name)!;
}
const hfCache = new Map<string, Promise<Heightfield>>();
const heightfield = (n: string, splatFrom = n) => {
  const k = `${n}|${splatFrom}`;
  if (!hfCache.has(k)) hfCache.set(k, loadHeightfield(`${BASE}height/${n}`, splatFrom === n ? undefined : `${BASE}height/${splatFrom}`));
  return hfCache.get(k)!;
};

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

interface Placement { m: string; x: number; z: number; s?: number; r?: number; sink?: number; sy?: number; }
async function place(group: THREE.Group, list: Placement[], mat: THREE.Material, heightAt: (x: number, z: number) => number) {
  for (const p of list) {
    const mesh = new THREE.Mesh(await model(p.m), mat);
    const s = p.s ?? 1;
    mesh.scale.set(s, s * (p.sy ?? 1), s);
    mesh.rotation.y = p.r ?? 0;
    mesh.position.set(p.x, heightAt(p.x, p.z) - (p.sink ?? 0.4) * s, p.z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/** Far silhouettes: the same kit scaled up and pushed into the fog (both games layer haze-faded ridges). */
async function backdrop(group: THREE.Group, models: string[], mat: THREE.Material, seed: number, n: number, r0: number, r1: number, s0: number, s1: number, y = -6) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.4, d = r0 + r() * (r1 - r0), s = s0 + r() * (s1 - s0);
    const mesh = new THREE.Mesh(await model(models[Math.floor(r() * models.length)]), mat);
    mesh.scale.setScalar(s); mesh.rotation.y = r() * 6.28;
    mesh.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
    group.add(mesh);
  }
}

function water(y: number, radius: number, color: string, x = 0, z = 0, opacity = 0.78) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), new THREE.MeshStandardMaterial({ color, roughness: 0.08, metalness: 0.1, transparent: true, opacity }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
  return m;
}

function apron(y: number, color: string) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(4000, 48), new THREE.MeshBasicMaterial({ color }));
  m.rotation.x = -Math.PI / 2; m.position.y = y;
  return m;
}

function terrainMesh(geo: THREE.BufferGeometry, mat: THREE.Material) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- palettes (painted look)
const G = {
  grass: '#6aad48', grassLight: '#a8c456', sand: '#d9bd86', dirt: '#a08a5c', rock: '#7d8fa6', rockWarm: '#9a8f86',
};

// ---------------------------------------------------------------- exhibits
async function buildMeadow(): Promise<Built> {
  const hf = await heightfield('meadow');
  const group = new THREE.Group();
  const ground = makeTerrainMaterial({
    mode: 'splat', splat: hf.splat, size: hf.meta.size,
    layers: [L('grass_ground', 5, G.grass), L('aerial_grass_rock', 9, G.grassLight), L('coast_sand_01', 4, G.sand), L('rocky_trail', 5, G.dirt)],
    cliff: L('mossy_rock', 14, G.rock), cliffRange: [0.24, 0.3],
  });
  const rock = makeTerrainMaterial({
    mode: 'auto', layers: [L('grass_ground', 5, G.grass), L('aerial_grass_rock', 9, G.grassLight), L('coast_sand_01', 4, G.sand), L('mossy_rock', 8, G.rock)],
    cliff: L('mossy_rock', 12, G.rock), cliffRange: [0.03, 0.1],
  });
  const bare = makeTerrainMaterial({ mode: 'auto', layers: [L('mossy_rock', 5, G.rock), L('mossy_rock', 5, G.rock), L('mossy_rock', 5, G.rock), L('mossy_rock', 5, G.rock)], cliff: L('mossy_rock', 5, '#8697ad'), cliffRange: [-1, -0.5] });
  group.add(terrainMesh(hf.geometry, ground), apron(-2, '#9ccf9a'));
  group.add(water(hf.meta.water!, 70, '#39c6c9', -62, 58));
  await place(group, [
    { m: 'butte_a', x: -20, z: -70, s: 1.3, r: 0.4 }, { m: 'butte_b', x: 62, z: 62, s: 1.0, r: 2.0 },
    { m: 'butte_a', x: 96, z: -52, s: 0.8, r: 3.3 }, { m: 'arch_a', x: 58, z: -22, s: 1.5, r: 0.5 },
    { m: 'pillar_b', x: -112, z: 6, s: 0.55, r: 1.0 }, { m: 'butte_b', x: -36, z: 98, s: 0.7, r: 4.4 },
  ], rock, hf.heightAt);
  const r = rng(5); const bl: Placement[] = [];
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.28, d = 12 + r() * 120;
    bl.push({ m: ['boulder_a', 'boulder_b', 'boulder_c'][i % 3], x: Math.cos(a) * d, z: Math.sin(a) * d, s: 0.35 + r() * r() * 1.5, r: r() * 6.28, sink: 0.5 });
  }
  await place(group, bl, bare, hf.heightAt);
  await backdrop(group, ['butte_a', 'pillar_a', 'pillar_c', 'butte_b'], rock, 3, 22, 330, 900, 3, 8);
  return {
    group, heightAt: hf.heightAt, defaults: { paint: 1 },
    cams: [
      { name: 'path', pos: [94, 3.2, 8], target: [40, 9, -22] },
      { name: 'pond', pos: [-8, 9, 40], target: [-62, 0, 62] },
      { name: 'over', pos: [120, 60, 120], target: [0, 0, 0] },
    ],
  };
}

async function buildKarst(): Promise<Built> {
  const hf = await heightfield('karst');
  const group = new THREE.Group();
  const layers: [LayerDef, LayerDef, LayerDef, LayerDef] = [L('grass_ground', 5, '#5fb04a'), L('aerial_grass_rock', 9, '#b5c84a'), L('coast_sand_01', 4, '#cdb98c'), L('rocky_trail', 5, '#8f8a70')];
  const ground = makeTerrainMaterial({ mode: 'splat', splat: hf.splat, size: hf.meta.size, layers, cliff: L('rock_face_03', 12, '#7f8ea6'), cliffRange: [0.24, 0.32] });
  const rock = makeTerrainMaterial({
    mode: 'auto', layers: [layers[0], layers[1], layers[2], L('rock_face_03', 10, '#74839c')],
    cliff: L('rock_face_03', 16, '#7c8ca8'), cliffRange: [0.03, 0.1],
  });
  group.add(terrainMesh(hf.geometry, ground), apron(-1, '#dff0f0'));
  group.add(water(hf.meta.water!, 400, '#4fc9c2'));
  const r = rng(11); const list: Placement[] = [];
  const spots: [number, number][] = [[-30, -6], [36, 44], [78, -34], [-92, 48], [-70, -96], [22, -104], [124, 62], [-140, -20], [150, -70], [-16, 110], [84, 124], [-128, 120], [0, 40], [112, -130]];
  spots.forEach(([x, z], i) => list.push({ m: ['pillar_a', 'pillar_b', 'pillar_c'][i % 3], x, z, s: 0.75 + r() * 0.7, r: r() * 6.28, sink: 3 }));
  await place(group, list, rock, hf.heightAt);
  await place(group, [{ m: 'butte_b', x: -52, z: -44, s: 0.6, r: 1 }, { m: 'boulder_b', x: 8, z: -56, s: 1.2 }, { m: 'boulder_a', x: 44, z: -34, s: 1 }, { m: 'boulder_c', x: -8, z: -70, s: 0.8 }], rock, hf.heightAt);
  await backdrop(group, ['pillar_a', 'pillar_b', 'pillar_c'], rock, 8, 40, 260, 1100, 1.6, 5, -20);
  return {
    group, heightAt: hf.heightAt, defaults: { paint: 1 },
    cams: [
      { name: 'path', pos: [-44, 2.6, -54], target: [20, 34, 10] },
      { name: 'pillar top', pos: [-60, 78, 70], target: [40, 30, -20] },
      { name: 'over', pos: [-190, 120, -190], target: [0, 20, 0] },
    ],
  };
}

async function plateauBase(name: string, splatFrom: string): Promise<Built> {
  const hf = await heightfield(name, splatFrom);
  const group = new THREE.Group();
  const layers: [LayerDef, LayerDef, LayerDef, LayerDef] = [L('forest_leaves_04', 5, '#c9a440'), L('aerial_grass_rock', 8, '#8f9b3c'), L('rocky_trail', 5, '#b39a6c'), L('rock_boulder_dry', 7, '#b9ac93')];
  const ground = makeTerrainMaterial({ mode: 'splat', splat: hf.splat, size: hf.meta.size, layers, cliff: L('cliff_side', 18, '#a08a6a'), cliffRange: [0.2, 0.36] });
  group.add(terrainMesh(hf.geometry, ground), apron(-14, '#e9cf8c'));
  if (name === 'plateau') {
    const rock = makeTerrainMaterial({ mode: 'auto', layers: [layers[0], layers[1], layers[2], L('rock_boulder_dry', 7, '#b9ac93')], cliff: L('cliff_side', 14, '#9c8a70'), cliffRange: [0.05, 0.2] });
    const bare = makeTerrainMaterial({ mode: 'auto', layers, cliff: L('rock_boulder_dry', 6, '#b0a48e'), cliffRange: [-1, -0.5] });
    await place(group, [
      { m: 'shards_a', x: -40, z: 30, s: 1.2, r: 1 }, { m: 'shards_b', x: 70, z: 110, s: 1.4, r: 2 }, { m: 'shards_a', x: 120, z: -10, s: 0.9, r: 4 },
      { m: 'arch_a', x: 20, z: 96, s: 1.6, r: 1.2 }, { m: 'shards_b', x: -110, z: 130, s: 1.1, r: 5 },
    ], rock, hf.heightAt);
    const r = rng(9); const bl: Placement[] = [];
    for (let i = 0; i < 60; i++) bl.push({ m: ['boulder_a', 'boulder_b', 'boulder_c'][i % 3], x: (r() - 0.5) * 360, z: (r() - 0.5) * 360, s: 0.3 + r() * r() * 1.8, r: r() * 6.28, sink: 0.5 });
    await place(group, bl, bare, hf.heightAt);
    await backdrop(group, ['butte_a', 'butte_b', 'shards_a', 'pillar_c'], rock, 4, 26, 300, 1000, 3, 9, -10);
  }
  return {
    group, heightAt: hf.heightAt, defaults: { paint: 0 },
    cams: [
      { name: 'trail', pos: [-70, 3, 112], target: [10, 14, 60] },
      { name: 'ravine', pos: [-30, 14, -8], target: [50, -4, -70] },
      { name: 'over', pos: [-170, 110, 190], target: [0, 10, 0] },
    ],
  };
}

async function buildShardlake(): Promise<Built> {
  const geo = await model('shardlake');
  const group = new THREE.Group();
  const mat = makeTerrainMaterial({
    mode: 'auto', sandY: 0.4,
    layers: [L('aerial_grass_rock', 7, '#7f9a66'), L('forest_leaves_04', 5, '#b09a52'), L('coast_sand_01', 4, '#9aa0b8'), L('rocky_trail', 5, '#8a8fa6')],
    cliff: L('rock_face_03', 12, '#6f7896'), cliffRange: [0.1, 0.3],
  });
  group.add(terrainMesh(geo, mat), apron(-3, '#b8c4ee'));
  group.add(water(0, 600, '#7f9fe0', 0, 0, 0.7));
  // heights by raycasting the authored mesh (no heightmap exists for it)
  const ray = new THREE.Raycaster();
  const tmp = new THREE.Mesh(geo);
  const heightAt = (x: number, z: number) => {
    ray.set(new THREE.Vector3(x, 500, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(tmp, false).pop();
    return Math.max(hit ? hit.point.y : 0, 0);
  };
  await backdrop(group, ['shards_a', 'pillar_c', 'butte_a'], mat, 6, 24, 300, 1000, 2.5, 7, -6);
  return {
    group, heightAt, defaults: { paint: 0.6 },
    cams: [
      { name: 'shallows', pos: [44, 2.2, 8], target: [-30, 22, 20] },
      { name: 'shore', pos: [-150, 8, -110], target: [-30, 10, 10] },
      { name: 'over', pos: [190, 110, 170], target: [0, 5, 0] },
    ],
  };
}

async function buildKit(): Promise<Built> {
  const group = new THREE.Group();
  const names = ['boulder_a', 'boulder_b', 'boulder_c', 'butte_b', 'butte_a', 'arch_a', 'shards_b', 'shards_a', 'pillar_b', 'pillar_a', 'pillar_c'];
  const layers: [LayerDef, LayerDef, LayerDef, LayerDef] = [L('grass_ground', 5, G.grass), L('aerial_grass_rock', 9, G.grassLight), L('coast_sand_01', 4, G.sand), L('mossy_rock', 8, G.rock)];
  const rock = makeTerrainMaterial({ mode: 'auto', layers, cliff: L('mossy_rock', 12, G.rock), cliffRange: [0.03, 0.1] });
  const flat = new THREE.Mesh(new THREE.PlaneGeometry(600, 300, 1, 1).rotateX(-Math.PI / 2), rock);
  flat.receiveShadow = true;
  group.add(flat);
  let x = -130;
  const list: Placement[] = [];
  const widths = [6, 8, 6, 34, 30, 34, 26, 40, 26, 30, 36];
  names.forEach((m, i) => { x += widths[i] / 2; list.push({ m, x, z: 0, sink: 0 }); x += widths[i] / 2 + 6; });
  await place(group, list, rock, () => 0);
  return {
    group, heightAt: () => 0, defaults: { paint: 1 },
    cams: [
      { name: 'small', pos: [-118, 6, 26], target: [-90, 6, 0] },
      { name: 'big', pos: [40, 30, 120], target: [80, 30, 0] },
      { name: 'all', pos: [0, 60, 230], target: [20, 25, 0] },
    ],
  };
}

async function buildSwatches(): Promise<Built> {
  const group = new THREE.Group();
  TEX.forEach((t, i) => {
    const tints = ['#63b83a', '#a9cf3f', '#7f8ea6', '#7d8fa6', '#d9bd86', '#c9a440', '#a08a5c', '#b9ac93', '#a08a6a'];
    const l = L(t, 4, tints[i]);
    const mat = makeTerrainMaterial({ mode: 'auto', layers: [l, l, l, l], cliff: l, cliffRange: [2, 3] });
    const geo = new THREE.SphereGeometry(5, 48, 24);
    const ball = new THREE.Mesh(geo, makeTerrainMaterial({ mode: 'auto', layers: [l, l, l, l], cliff: l, cliffRange: [-1, -0.5] }));
    ball.position.set((i - 4) * 22, 6, -8); ball.castShadow = true;
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), mat);
    tile.position.set((i - 4) * 22, 0.02, 12); tile.receiveShadow = true;
    group.add(ball, tile);
  });
  return { group, heightAt: () => 0, cams: [{ name: 'all', pos: [0, 40, 95], target: [0, 2, 4] }, { name: 'close', pos: [-80, 5, 30], target: [-60, 3, 4] }, { name: 'top', pos: [0, 120, 20], target: [0, 0, 6] }] };
}

/** No authored data at all: fBm from three's ImprovedNoise at load time, shaded by slope/height only. */
async function buildRuntime(): Promise<Built> {
  const res = 384, size = 400;
  const n = new ImprovedNoise();
  const data = new Float32Array(res * res);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = (i / (res - 1) - 0.5) * size, z = (j / (res - 1) - 0.5) * size;
    let h = 0, a = 1, f = 0.006;
    for (let o = 0; o < 6; o++) { h += (1 - Math.abs(n.noise(x * f, z * f, o * 7.3))) * a; a *= 0.5; f *= 2; }
    data[j * res + i] = Math.pow(h / 2, 2.2) * 60 - 8;
  }
  const group = new THREE.Group();
  const mat = makeTerrainMaterial({
    mode: 'auto', sandY: 1.2,
    layers: [L('grass_ground', 5, G.grass), L('aerial_grass_rock', 9, G.grassLight), L('coast_sand_01', 4, G.sand), L('rocky_trail', 5, G.dirt)],
    cliff: L('mossy_rock', 14, G.rock), cliffRange: [0.2, 0.32],
  });
  group.add(terrainMesh(gridGeometry(data, res, size), mat), water(0, 800, '#39c6c9'), apron(-10, '#2aa3a8'));
  const heightAt = sampler(data, res, size);
  return { group, heightAt: (x, z) => Math.max(heightAt(x, z), 0), cams: [{ name: 'ground', pos: [30, 3, 60], target: [-30, 20, -20] }, { name: 'ridge', pos: [-90, 40, 20], target: [20, 10, -40] }, { name: 'over', pos: [190, 130, 190], target: [0, 10, 0] }] };
}

const EXHIBITS: Exhibit[] = [
  { id: 'meadow', title: '1. Windrise meadow (Genshin)', kind: 'landscape', env: ENV_GENSHIN, build: buildMeadow,
    info: 'Ref: Genshin Windrise / Starfell Valley / Starsnatch Cliff.\nHeightmap (numpy fBm + light droplet erosion) + generated splat map (grass, sunlit grass, sand path, dirt). Painted look: flat art-directed colours, textures only as faint detail. Blue-grey plane-cut Blender buttes with grass caps, mesa rim, turquoise pond.\nVerdict: keep.' },
  { id: 'karst', title: '2. Karst stone forest (Genshin)', kind: 'landscape', env: ENV_KARST, build: buildKarst,
    info: 'Ref: Genshin Jueyun Karst / Huaguang Stone Forest / Qingyun Peak.\nLow valley heightmap with a river, 14 Blender plane-cut pillars (3 meshes, scaled/rotated) rising out of height mist, more pillars as fog-faded backdrop.\nVerdict: keep (pillars need vegetation + a more varied silhouette).' },
  { id: 'plateau', title: '3. Golden plateau (Elden Ring)', kind: 'landscape', env: ENV_ALTUS, build: () => plateauBase('plateau', 'plateau'),
    info: 'Ref: Elden Ring Altus Plateau / Limgrave (First Step).\nTerraced ridged fBm with a ravine, 110k-droplet hydraulic erosion; splat from the erosion delta (gullies = rock, deposits = gravel). Photo PBR look: Poly Haven CC0 scans, triplanar strata cliffs, golden haze.\nVerdict: keep.' },
  { id: 'shardlake', title: '4. Shard lake (Elden Ring)', kind: 'landscape', env: ENV_LIURNIA, build: buildShardlake,
    info: 'Ref: Elden Ring Liurnia of the Lakes / Mt. Gelmir spikes.\nWhole landscape is one Blender-authored mesh (scripted bpy): terraced shore + leaning shard clusters with real overhangs, which a heightmap cannot hold. Shaded by slope/height only (no splat map), blue mist, flat water.\nVerdict: maybe.' },
  { id: 'kit', title: 'Rock kit (Blender, in-house)', kind: 'technique', env: ENV_NEUTRAL, build: buildKit,
    info: '11 plane-cut rocks from src/lab/terrain/tools/build_rocks.py: irregular prism sliced by random planes, bevel, weighted normals. 270 to 2.4k tris each, no UVs (triplanar). Grass appears on any up-facing face.\nVerdict: keep the technique; pieces are first-pass.' },
  { id: 'raw', title: 'Erosion off (plateau before)', kind: 'technique', env: ENV_ALTUS, build: () => plateauBase('plateau_raw', 'plateau'),
    info: 'Same plateau before droplet erosion (same splat map, no props). Flip between this and landscape 3 with the same camera to see what erosion adds: gullies, talus fans, softened terrace lips.\nVerdict: erosion keep.' },
  { id: 'runtime', title: 'Runtime fBm, slope shading only', kind: 'technique', env: ENV_GENSHIN, build: buildRuntime,
    info: 'No authored data: ridged fBm from three ImprovedNoise at load, layers chosen in the shader from slope and height. Cheap and infinite, but no paths, no composition, reads as generic noise.\nVerdict: drop for hero areas, maybe for far background.' },
  { id: 'swatches', title: 'Ground texture set (Poly Haven)', kind: 'technique', env: ENV_NEUTRAL, build: buildSwatches,
    info: 'The 9 CC0 Poly Haven sets in the texture array (1k albedo + normal), each on a sphere (triplanar) and a 20 m tile. Slide Look to compare the photo PBR read against the painted read; toggle anti-tiling on the tiles.' },
];

// ---------------------------------------------------------------- UI + state
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const status = $('status');
let current: Built | null = null;
let currentId = '';
let loadToken = 0;

const ui = {
  paint: $<HTMLInputElement>('paint'), triplanar: $<HTMLInputElement>('triplanar'), antitile: $<HTMLInputElement>('antitile'),
  heightblend: $<HTMLInputElement>('heightblend'), fog: $<HTMLInputElement>('fog'), wire: $<HTMLInputElement>('wire'),
  figure: $<HTMLInputElement>('figure'), debug: $<HTMLSelectElement>('debug'),
};
ui.triplanar.checked = ui.antitile.checked = ui.heightblend.checked = true;

function syncToggles() {
  terrainGlobals.uPaint.value = +ui.paint.value;
  terrainGlobals.uTriplanar.value = ui.triplanar.checked ? 1 : 0;
  terrainGlobals.uAntiTile.value = ui.antitile.checked ? 1 : 0;
  terrainGlobals.uHeightBlend.value = ui.heightblend.checked ? 1 : 0;
  terrainGlobals.uDebug.value = +ui.debug.value;
  scene.fog = ui.fog.checked ? fog : null;
  if (!ui.fog.checked) terrainGlobals.uMist.value.z = 0;
  else { const e = EXHIBITS.find((x) => x.id === currentId); if (e) terrainGlobals.uMist.value.z = e.env.mist?.strength ?? 0; }
  figure.visible = ui.figure.checked;
  current?.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && 'wireframe' in m && m.userData.uniforms) m.wireframe = ui.wire.checked; });
}
// true once the Look slider was set by the user or the URL; exhibit defaults then stop overriding it
let paintPinned = params.has('paint');
Object.values(ui).forEach((el) => el.addEventListener('input', () => {
  syncToggles();
  // keep the URL shareable: it always reflects the options currently shown
  if (el === ui.paint) paintPinned = true;
  params.set('paint', ui.paint.value);
  for (const k of ['triplanar', 'antitile', 'heightblend', 'fog', 'figure', 'wire'] as const) params.set(k, ui[k].checked ? '1' : '0');
  params.set('debug', ui.debug.value);
  history.replaceState(null, '', `?${params}`);
}));

function setCam(i: number) {
  if (!current) return;
  const c = current.cams[THREE.MathUtils.clamp(i | 0, 0, current.cams.length - 1)];
  const gy = (x: number, z: number) => current!.heightAt(x, z);
  camera.position.set(c.pos[0], gy(c.pos[0], c.pos[2]) + c.pos[1], c.pos[2]);
  controls.target.set(c.target[0], gy(c.pos[0], c.pos[2]) + c.target[1], c.target[2]);
  controls.update();
  // stand the scale figure a few metres in front of the camera
  const d = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0).normalize().multiplyScalar(c.pos[1] < 12 ? 9 : 30);
  const fx = camera.position.x + d.x, fz = camera.position.z + d.z;
  figure.position.set(fx, gy(fx, fz) + 0.9, fz);
}

async function select(id: string, cam?: number) {
  const ex = EXHIBITS.find((e) => e.id === id) ?? EXHIBITS[0];
  const token = ++loadToken;
  status.textContent = 'loading ' + ex.title + '…';
  document.querySelectorAll('#panel button[data-id]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === ex.id));
  const built = await ex.build();
  if (token !== loadToken) return;
  if (current) {
    scene.remove(current.group);
    // free GPU buffers/programs; cached geometries re-upload if the exhibit is shown again
    current.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []) mat.dispose();
    });
  }
  current = built; currentId = ex.id;
  scene.add(built.group);
  applyEnv(ex.env);
  if (built.defaults?.paint !== undefined && !paintPinned) ui.paint.value = String(built.defaults.paint);
  if (params.has('paint')) params.set('paint', ui.paint.value);
  $('info').textContent = ex.info;
  const cams = $('cams'); cams.innerHTML = '';
  built.cams.forEach((c, i) => { const b = document.createElement('button'); b.textContent = `${i + 1} ${c.name}`; b.onclick = () => setCam(i); cams.appendChild(b); });
  syncToggles();
  setCam(cam ?? 0);
  params.set('e', ex.id);
  if (cam === undefined) params.delete('cam');
  history.replaceState(null, '', `?${params}`);
  status.textContent = '';
  (window as any).__labReady = ex.id;
}

for (const ex of EXHIBITS) {
  const b = document.createElement('button');
  b.textContent = ex.title; b.dataset.id = ex.id; b.onclick = () => select(ex.id);
  $(ex.kind === 'landscape' ? 'landscapes' : 'techniques').appendChild(b);
}

// ---------------------------------------------------------------- input + loop
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
  keys.add(e.code);
  if (e.code === 'KeyH') document.body.classList.toggle('noui');
  if (/^Digit[1-3]$/.test(e.code)) setCam(+e.code.slice(5) - 1);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 90 : 22) * dt;
  camera.getWorldDirection(fwd); right.crossVectors(fwd, camera.up).normalize();
  move.set(0, 0, 0);
  if (keys.has('KeyW')) move.add(fwd); if (keys.has('KeyS')) move.sub(fwd);
  if (keys.has('KeyD')) move.add(right); if (keys.has('KeyA')) move.sub(right);
  if (keys.has('KeyE')) move.y += 1; if (keys.has('KeyQ')) move.y -= 1;
  if (move.lengthSq() > 0) { move.normalize().multiplyScalar(speed); camera.position.add(move); controls.target.add(move); }
  controls.update();
  if (current) { // keep the camera above ground
    const g = current.heightAt(camera.position.x, camera.position.z) + 1.2;
    if (camera.position.y < g) camera.position.y = g;
  }
  sky.position.copy(camera.position);
  // shadow frustum follows the view
  const focus = camera.position.clone().addScaledVector(fwd, 70);
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(skyUniforms.sunDir.value, 400);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

(async () => {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const [diff, nor] = await Promise.all([
    loadTextureArray(TEX.map((t) => `${BASE}tex/${t}_diff.jpg`), 1024, true, aniso),
    loadTextureArray(TEX.map((t) => `${BASE}tex/${t}_nor.jpg`), 1024, false, aniso),
  ]);
  terrainGlobals.uDiff.value = diff; terrainGlobals.uNor.value = nor;
  if (params.get('ui') === '0') document.body.classList.add('noui');
  for (const k of ['paint'] as const) if (params.has(k)) ui[k].value = params.get(k)!;
  for (const k of ['triplanar', 'antitile', 'heightblend', 'fog', 'figure', 'wire'] as const) if (params.has(k)) ui[k].checked = params.get(k) === '1';
  if (params.has('debug')) ui.debug.value = params.get('debug')!;
  await select(params.get('e') ?? 'meadow', +(params.get('cam') ?? 1) - 1);
  frame();
})().catch((err) => { status.textContent = String(err); console.error(err); });
