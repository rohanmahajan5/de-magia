import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GUI } from 'three/examples/jsm/libs/lil-gui.module.min.js';

export interface Demo {
  update(dt: number): void;
  dispose(): void;
}

export interface DemoDef {
  id: string;
  group: string;
  title: string;
  tag: string;
  blurb: string;
  keys: string;
  create(ctx: Ctx): Promise<Demo>;
}

export interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  gui: GUI;
  keys: Set<string>;
  hud(lines: string[]): void;
  /** Click on the canvas without dragging. */
  onClick(fn: (ray: THREE.Ray, ev: PointerEvent) => void): void;
  onKey(fn: (code: string) => void): void;
}

export const BASE = import.meta.env.BASE_URL;

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();

export function tex(name: string, repeat = 1, srgb = false): THREE.Texture {
  const key = `${name}|${repeat}`;
  let t = texCache.get(key);
  if (!t) {
    t = texLoader.load(`${BASE}physics/textures/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return t;
}

// The scanned albedos are weathered and grey; lift them so stone reads sunlit rather than grim.
const BRIGHT = { marble_01: 1.25, stone_tiles_02: 1.7, large_sandstone_blocks_01: 1.7 };

/** Poly Haven PBR set (CC0): diffuse + GL normal + roughness. */
export function pbr(set: 'marble_01' | 'stone_tiles_02' | 'large_sandstone_blocks_01', repeat = 1, tint = 0xffffff): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex(`${set}_diffuse`, repeat, true),
    normalMap: tex(`${set}_nor_gl`, repeat),
    roughnessMap: tex(`${set}_rough`, repeat),
    color: new THREE.Color(tint).multiplyScalar(BRIGHT[set]),
  });
}

/** Bright daylight stage: sky, sun with shadows, tiled stone floor. */
export function buildStage(ctx: Ctx, floorSize = 60): THREE.Mesh {
  const { scene, renderer } = ctx;
  const sky = new Sky();
  sky.scale.setScalar(4000);
  const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(52), THREE.MathUtils.degToRad(215));
  const u = sky.material.uniforms;
  u.turbidity.value = 0.6;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.copy(sun);
  // The analytic sky only lights the scene (environment map). What the camera sees is a saturated gradient dome,
  // because the analytic sky tone-maps to near white.
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { top: { value: new THREE.Color(0x2f86ea) }, mid: { value: new THREE.Color(0x8fd0ff) }, low: { value: new THREE.Color(0xe6f6ff) } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 d; void main(){ float h = clamp(d.y, 0.0, 1.0); vec3 c = mix(low, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.12, 0.75, h)); gl_FragColor = vec4(c, 1.0); }',
    }),
  );
  scene.add(dome);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = sky.clone();
  envScene.add(envSky);
  const env = pmrem.fromScene(envScene, 0, 1, 5000).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
  scene.fog = new THREE.Fog(0xcdeaff, 90, 420);

  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0xd9c79a, 0.55);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xfff1d6, 2.6);
  dir.position.copy(sun).multiplyScalar(40);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  const c = dir.shadow.camera;
  c.left = c.bottom = -22;
  c.right = c.top = 22;
  c.near = 1;
  c.far = 120;
  dir.shadow.bias = -0.0004;
  dir.shadow.normalBias = 0.03;
  scene.add(dir);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), pbr('stone_tiles_02', floorSize / 4, 0xfff0d2));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // Meadow beyond the plaza.
  const grass = new THREE.Mesh(new THREE.CircleGeometry(400, 48), new THREE.MeshStandardMaterial({ color: 0x6fc24a, roughness: 1 }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.03;
  grass.receiveShadow = true;
  scene.add(grass);
  return floor;
}

export function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return o;
}

export function disposeScene(scene: THREE.Scene): void {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
  scene.clear();
  scene.environment = null;
  scene.fog = null;
}

// ---------------------------------------------------------------- mannequin

const gltfLoader = new GLTFLoader();
type Gltf = Awaited<ReturnType<GLTFLoader['loadAsync']>>;
const gltfCache = new Map<string, Promise<Gltf>>();

export function loadGltf(url: string): Promise<Gltf> {
  let p = gltfCache.get(url);
  if (!p) {
    p = gltfLoader.loadAsync(url);
    gltfCache.set(url, p);
  }
  return p;
}

export interface Mannequin {
  root: THREE.Object3D;
  bones: Map<string, THREE.Bone>;
  mixer: THREE.AnimationMixer;
  clips: Map<string, THREE.AnimationClip>;
  current: THREE.AnimationAction | null;
  play(name: string, fade?: number, once?: boolean): THREE.AnimationAction;
}

/** Quaternius UAL mannequin (CC0), recoloured so several can be told apart. */
export async function loadMannequin(tint = 0xf2efe6, accent = 0x3f8fe0): Promise<Mannequin> {
  const gltf = await loadGltf(`${BASE}models/AnimationLibrary_Godot_Standard.gltf`);
  const root = SkeletonUtils.clone(gltf.scene);
  const bones = new Map<string, THREE.Bone>();
  root.traverse((o) => {
    // GLTFLoader strips dots from node names; the original is kept in userData.name.
    if ((o as THREE.Bone).isBone) bones.set((o.userData.name as string) ?? o.name, o as THREE.Bone);
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.frustumCulled = false;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map((mat) => {
        const c = (mat as THREE.MeshStandardMaterial).clone();
        c.color.set(mat.name === 'M_Joints' ? accent : tint);
        c.roughness = 0.6;
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    }
  });
  const mixer = new THREE.AnimationMixer(root);
  const clips = new Map(gltf.animations.map((c) => [c.name, c]));
  const man: Mannequin = {
    root,
    bones,
    mixer,
    clips,
    current: null,
    play(name, fade = 0.15, once = false) {
      const clip = clips.get(name);
      if (!clip) throw new Error(`no clip ${name}`);
      const a = mixer.clipAction(clip);
      if (man.current === a && !once) return a;
      a.reset();
      a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.setEffectiveWeight(1);
      if (fade > 0) a.fadeIn(fade);
      a.play();
      if (man.current && man.current !== a) {
        if (fade > 0) man.current.fadeOut(fade);
        else man.current.stop();
      }
      man.current = a;
      return a;
    },
  };
  return man;
}

// ------------------------------------------------------------------- misc

export function glowMaterial(color: number, intensity = 3): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
}

export class Timer {
  private samples: number[] = [];
  last = 0;
  push(ms: number): void {
    this.last = ms;
    this.samples.push(ms);
    if (this.samples.length > 120) this.samples.shift();
  }
  get avg(): number {
    return this.samples.length ? this.samples.reduce((a, b) => a + b, 0) / this.samples.length : 0;
  }
  get max(): number {
    return this.samples.length ? Math.max(...this.samples) : 0;
  }
}

/** Deterministic PRNG so layouts are the same on every load. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
