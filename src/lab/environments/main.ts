import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ENVIRONMENTS, loadEnvironment, type EnvironmentInstance } from './index';

const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, Number(params.get('dpr') ?? 2)));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('canvas-root').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 3000);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.maxDistance = 120;
orbit.maxPolarAngle = Math.PI * 0.52;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.6, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---- free-fly camera (WASD + QE, drag to look, shift = fast)
let mode: 'orbit' | 'fly' = 'orbit';
const keys = new Set<string>();
let yaw = 0;
let pitch = 0;
let dragging = false;
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
renderer.domElement.addEventListener('pointerdown', () => (dragging = true));
addEventListener('pointerup', () => (dragging = false));
addEventListener('pointermove', (e) => {
  if (mode !== 'fly' || !dragging) return;
  yaw -= e.movementX * 0.0032;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0032, -1.5, 1.5);
});
function setMode(m: 'orbit' | 'fly') {
  mode = m;
  orbit.enabled = m === 'orbit';
  if (m === 'fly') {
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    yaw = e.y;
    pitch = e.x;
  } else {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    orbit.target.copy(camera.position).addScaledVector(fwd, 12);
  }
  $('mode-orbit').classList.toggle('on', m === 'orbit');
  $('mode-fly').classList.toggle('on', m === 'fly');
  $('hint').textContent = m === 'orbit' ? 'Drag to orbit, right-drag to pan, wheel to zoom' : 'Drag to look, WASD move, Q/E down/up, Shift fast';
}
function fly(dt: number) {
  camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  const v = new THREE.Vector3(
    Number(keys.has('KeyD')) - Number(keys.has('KeyA')),
    Number(keys.has('KeyE')) - Number(keys.has('KeyQ')),
    Number(keys.has('KeyS')) - Number(keys.has('KeyW')),
  );
  if (v.lengthSq() === 0) return;
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 24 : 8;
  const up = v.y;
  v.y = 0;
  v.applyQuaternion(camera.quaternion);
  v.y += up;
  camera.position.addScaledVector(v.normalize(), speed * dt);
}

// ---- environment switching
let current: EnvironmentInstance | null = null;
let loadToken = 0;
const cache = new Map<string, Promise<EnvironmentInstance>>();

function setView(i: number) {
  if (!current) return;
  const v = current.def.views[i % current.def.views.length];
  camera.position.set(...v.pos);
  orbit.target.set(...v.target);
  camera.lookAt(orbit.target);
  orbit.update();
  if (mode === 'fly') setMode('fly');
}

async function show(id: string, view = 0) {
  const def = ENVIRONMENTS.find((e) => e.id === id) ?? ENVIRONMENTS[0];
  const token = ++loadToken;
  document.body.dataset.ready = '0';
  $('loading').style.opacity = '1';
  $('loading-text').textContent = `Loading ${def.name}…`;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#envs button')) b.classList.toggle('on', b.dataset.id === def.id);
  let p = cache.get(def.id);
  if (!p) {
    p = loadEnvironment(def, renderer, (f) => {
      if (token === loadToken) $('loading-text').textContent = `Loading ${def.name}… ${Math.round(f * 100)}%`;
    });
    cache.set(def.id, p);
  }
  const inst = await p;
  if (token !== loadToken) return;
  if (current) scene.remove(current.root);
  current = inst;
  scene.add(inst.root);
  inst.apply(scene, renderer);
  bloom.strength = def.bloom.strength;
  bloom.radius = def.bloom.radius;
  bloom.threshold = def.bloom.threshold;
  $('title').textContent = def.name;
  $('tradition').textContent = def.tradition;
  $('blurb').textContent = def.blurb;
  const views = $('views');
  views.innerHTML = '';
  def.views.forEach((v, i) => {
    const b = document.createElement('button');
    b.textContent = v.name;
    b.onclick = () => setView(i);
    views.appendChild(b);
  });
  setView(view);
  $('loading').style.opacity = '0';
  history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(params), env: def.id })}`);
  // let shaders compile and shadows settle before flagging ready (used by screenshot tooling)
  let frames = 0;
  const wait = () => (++frames > 8 ? (document.body.dataset.ready = '1') : requestAnimationFrame(wait));
  wait();
}

const envs = $('envs');
for (const def of ENVIRONMENTS) {
  const b = document.createElement('button');
  b.dataset.id = def.id;
  b.innerHTML = `<small>${def.tradition}</small>${def.name}`;
  b.onclick = () => show(def.id);
  envs.appendChild(b);
}
$('mode-orbit').onclick = () => setMode('orbit');
$('mode-fly').onclick = () => setMode('fly');
if (params.get('ui') === '0') document.body.classList.add('no-ui');
addEventListener('keydown', (e) => {
  if (e.code === 'KeyH') document.body.classList.toggle('no-ui');
  const n = Number(e.key);
  if (n >= 1 && n <= ENVIRONMENTS.length) show(ENVIRONMENTS[n - 1].id);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
const fixedTime = params.has('t') ? Number(params.get('t')) : null;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = fixedTime ?? clock.elapsedTime;
  if (mode === 'orbit') orbit.update();
  else fly(dt);
  current?.update(dt, t, camera);
  composer.render();
});

setMode('orbit');
show(params.get('env') ?? ENVIRONMENTS[0].id, Number(params.get('view') ?? 0));
