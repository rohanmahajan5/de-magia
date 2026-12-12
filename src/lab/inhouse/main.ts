/// <reference types="vite/client" />
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import './style.css';

interface AssetDef {
  id: string;
  name: string;
  blurb: string;
  file: string;
  about: string;
  /** Camera framing: look-at height, distance and elevation as fractions of the asset height. */
  frame: { target: number; dist: number; elev: number };
  /** Extra rotation so thin props present their broad side. */
  tilt?: [number, number, number];
  lift?: number;
}

const ASSETS: AssetDef[] = [
  { id: 'fighter', name: 'Adept fighter', blurb: 'Rigged character, UAL animations', file: 'fighter.glb',
    about: 'Sculpted as signed-distance fields, meshed, decimated, vertex-painted and skinned to the Universal Animation Library rig, so every UAL clip plays on her directly.',
    frame: { target: 0.52, dist: 1.45, elev: 0.1 } },
  { id: 'sword', name: 'Moonwater jian', blurb: 'Ritual sword', file: 'sword.glb',
    about: 'Straight sword with a crescent guard, a glintstone rune channel in the fuller, ring pommel and tassel.',
    frame: { target: 0.5, dist: 1.15, elev: 0.08 }, tilt: [0, 0, -0.5], lift: 0.42 },
  { id: 'staff', name: 'Glintstone focus', blurb: 'Casting staff', file: 'staff.glb',
    about: 'Crescent arms cradle a faceted crystal with a broken sigil ring around it.',
    frame: { target: 0.56, dist: 1.15, elev: 0.08 }, lift: 0.05 },
  { id: 'talisman', name: 'Jade bi talisman', blurb: 'Bagua disc, knot and tassel', file: 'talisman.glb',
    about: 'Jade disc engraved with the eight trigrams, gold mount, glowing core, knotted cord and tassel.',
    frame: { target: 0.5, dist: 1.2, elev: 0.05 }, lift: 0.3 },
  { id: 'gate', name: 'Moon gate', blurb: 'Shrine gate architecture', file: 'gate.glb',
    about: 'Paifang gate with a tiled upswept roof, lantern holding a crystal, and a spell sigil standing in the gateway.',
    frame: { target: 0.5, dist: 1.25, elev: 0.12 } },
];

const ANIMS = ['Idle_Loop', 'Sword_Idle', 'Sword_Attack', 'Spell_Simple_Enter', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot',
  'Punch_Jab', 'Punch_Cross', 'Roll', 'Jog_Fwd_Loop', 'Walk_Formal_Loop', 'Dance_Loop'];

const params = new URLSearchParams(location.search);
const zoom = Number(params.get('zoom') ?? 1); const ty0 = params.has('ty') ? Number(params.get('ty')) : null;
if (params.has('shot')) document.body.classList.add('shot');

const stage = document.getElementById('stage')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

// Sky backdrop: a bright vertical gradient, in the daylight key of the Genshin references.
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d')!; const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#7fb6e6'); grad.addColorStop(0.55, '#cfe6f5'); grad.addColorStop(1, '#f6efe2');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}

const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const hemi = new THREE.HemisphereLight(0xeaf4ff, 0xc9b79a, 0.75); scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff3df, 1.9); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x9fd8ff, 1.0); scene.add(rim, rim.target);
const fill = new THREE.DirectionalLight(0xffe6f0, 0.5); scene.add(fill, fill.target);

// Presentation floor: soft disc that fades out, receives the shadow.
const floorMat = new THREE.ShadowMaterial({ opacity: 0.28, color: 0x2a3d66 });
const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const discTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!;
  const r = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  r.addColorStop(0, 'rgba(255,255,255,0.85)'); r.addColorStop(0.6, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 512, 512); return new THREE.CanvasTexture(c);
})();
const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false }));
disc.rotation.x = -Math.PI / 2; disc.position.y = -0.002; scene.add(disc);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.5, 1.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const loader = new GLTFLoader();
const base = import.meta.env.BASE_URL;
const turntable = new THREE.Group(); scene.add(turntable);
const cache = new Map<string, THREE.Object3D>();
let clips: THREE.AnimationClip[] = [];
let mixer: THREE.AnimationMixer | null = null;
let action: THREE.AnimationAction | null = null;
let current: AssetDef = ASSETS[0];
let heldSword: THREE.Object3D | null = null;

function prep(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.name === 'gem') { mat.emissiveIntensity = 4; mat.toneMapped = false; }
    if (mat.name === 'skin' || mat.name === 'hair') mat.envMapIntensity = 0.35;
  });
}

async function load(def: AssetDef): Promise<THREE.Object3D> {
  let o = cache.get(def.id);
  if (!o) {
    const g = await loader.loadAsync(`${base}inhouse/${def.file}`);
    o = g.scene; prep(o); cache.set(def.id, o);
  }
  return o;
}

function stats(root: THREE.Object3D) {
  let tris = 0; let bones = 0; const mats = new Set<string>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      mats.add((m.material as THREE.Material).name);
      if (m.isSkinnedMesh) bones = m.skeleton.bones.length;
    }
  });
  return { tris, bones, mats: mats.size };
}

async function show(def: AssetDef) {
  current = def;
  const obj = await load(def);
  if (current !== def) return;
  turntable.clear(); turntable.rotation.set(0, 0, 0);
  const holder = new THREE.Group(); holder.add(obj);
  if (def.tilt) holder.rotation.set(...def.tilt);
  turntable.add(holder);
  holder.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(holder);
  holder.position.y -= box.min.y; holder.position.x -= (box.min.x + box.max.x) / 2; holder.position.z -= (box.min.z + box.max.z) / 2;
  const h0 = box.max.y - box.min.y;
  holder.position.y += (def.lift ?? 0) * h0;
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const h = def.id === 'fighter' ? 1.83 : box.max.y;
  const size = box.getSize(new THREE.Vector3());
  const R = def.id === 'fighter' ? 0.95 : Math.max(size.x, size.z, h * 0.5);
  floor.scale.setScalar(R * 3); disc.scale.setScalar(Math.max(R * 1.25, h * 0.45));
  const ty = h * (ty0 ?? def.frame.target); const d = (1 / zoom) * Math.max(h, R) * def.frame.dist / Math.tan((camera.fov * Math.PI) / 360) * 0.5;
  controls.target.set(0, ty, 0);
  camera.position.set(Math.sin(0.5) * d, ty + d * def.frame.elev, Math.cos(0.5) * d);
  camera.near = h / 200; camera.far = h * 80; camera.updateProjectionMatrix();
  controls.minDistance = h * 0.15; controls.maxDistance = d * 4; controls.update();
  key.position.set(h * 1.4, h * 2.4, h * 1.8); key.target.position.set(0, ty, 0);
  const s = Math.max(h, R) * 1.3; const sc = key.shadow.camera;
  sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.near = h * 0.1; sc.far = h * 8; sc.updateProjectionMatrix();
  rim.position.set(-h * 1.5, h * 1.6, -h * 2); rim.target.position.set(0, ty, 0);
  fill.position.set(-h * 2, h * 0.6, h * 1.5); fill.target.position.set(0, ty, 0);

  mixer = null; action = null;
  if (def.id === 'fighter') {
    mixer = new THREE.AnimationMixer(obj);
    play(params.get('anim') ?? (document.querySelector('#anims button.active') as HTMLElement | null)?.dataset.anim ?? 'Idle_Loop');
    await equip((document.getElementById('equip') as HTMLInputElement).checked);
  }
  document.getElementById('anims')!.style.display = def.id === 'fighter' ? '' : 'none';
  document.getElementById('equip-wrap')!.style.display = def.id === 'fighter' ? '' : 'none';
  document.querySelectorAll('#assets button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.id === def.id));
  const st = stats(obj);
  document.getElementById('info')!.innerHTML = `<h2>${def.name}</h2><p>${def.about}</p><dl>
    <dt>Triangles</dt><dd>${Math.round(st.tris).toLocaleString()}</dd><dt>Materials</dt><dd>${st.mats}</dd>
    ${st.bones ? `<dt>Bones</dt><dd>${st.bones}</dd>` : ''}<dt>File</dt><dd>public/inhouse/${def.file}</dd></dl>`;
}

function play(name: string) {
  if (!mixer) return;
  const clip = clips.find((c) => c.name === name);
  if (!clip) return;
  const next = mixer.clipAction(clip);
  const loop = /Loop|Idle/.test(name);
  next.reset(); next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopRepeat, Infinity); next.play();
  if (action && action !== next) {
    // A pinned time never advances the mixer clock, so a cross-fade would never complete.
    if (fixedT !== null) action.stop(); else action.crossFadeTo(next, 0.25, false);
  }
  action = next;
  document.querySelectorAll('#anims button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.anim === name));
}

/** Parents a copy of the jian to the right hand so the sword clips read. */
async function equip(on: boolean) {
  const fighter = cache.get('fighter');
  if (!fighter) return;
  if (heldSword) { heldSword.removeFromParent(); heldSword = null; }
  if (!on) return;
  const sword = (await load(ASSETS[1])).clone(true);
  let hand: THREE.Object3D | undefined;
  fighter.traverse((o) => { if (/^DEF-hand\.?R$/.test(o.name)) hand = o; });
  if (!hand) return;
  heldSword = new THREE.Group();
  heldSword.add(sword);
  // Sword is authored blade-up with the grip at the origin; the hand bone's +Y runs along the fingers.
  sword.position.set(0, -0.06, 0);
  heldSword.position.set(0, 0.075, 0.028);
  heldSword.rotation.set(Math.PI / 2, 0, 0);
  hand.add(heldSword);
}

// UI
const nav = document.getElementById('assets')!;
for (const a of ASSETS) {
  const b = document.createElement('button'); b.dataset.id = a.id; b.innerHTML = `${a.name}<span>${a.blurb}</span>`;
  b.onclick = () => show(a); nav.appendChild(b);
}
const animBar = document.getElementById('anims')!;
for (const n of ANIMS) {
  const b = document.createElement('button'); b.dataset.anim = n; b.textContent = n.replace(/_Loop$/, '').replace(/_/g, ' ');
  b.onclick = () => play(n); animBar.appendChild(b);
}
const spin = document.getElementById('spin') as HTMLInputElement;
const bloomToggle = document.getElementById('bloom') as HTMLInputElement;
const equipToggle = document.getElementById('equip') as HTMLInputElement;
if (params.get('spin') === '0') spin.checked = false;
if (params.get('equip') === '1') equipToggle.checked = true;
equipToggle.onchange = () => equip(equipToggle.checked);
bloomToggle.onchange = () => { bloom.enabled = bloomToggle.checked; };

function resize() {
  const w = innerWidth; const h = innerHeight;
  renderer.setSize(w, h); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
const fixedT = params.has('t') ? Number(params.get('t')) : null;
const yaw = params.has('yaw') ? Number(params.get('yaw')) : null;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mixer) { if (fixedT !== null && action) { action.time = fixedT; mixer.update(0); } else mixer.update(dt); }
  if (yaw !== null) turntable.rotation.y = yaw; else if (spin.checked) turntable.rotation.y += dt * 0.5;
  controls.update();
  composer.render();
});

(async () => {
  const ual = await loader.loadAsync(`${base}models/AnimationLibrary_Godot_Standard.gltf`);
  clips = ual.animations;
  await show(ASSETS.find((a) => a.id === params.get('asset')) ?? ASSETS[0]);
  (window as unknown as { __ready: boolean }).__ready = true;
})();
