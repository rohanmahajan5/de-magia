import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GUI } from 'three/examples/jsm/libs/lil-gui.module.min.js';
import type { Ctx, Demo, DemoDef } from './common';
import { disposeScene } from './common';
import { DEMOS } from './demos';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const stage = document.getElementById('stage') as HTMLElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// ?pr=1 lowers the pixel ratio for slow or software-rendered machines.
renderer.setPixelRatio(Number(new URLSearchParams(location.search).get('pr')) || Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.72;

// One scene per demo, so a demo that is still loading when another is picked cannot add objects to the new one.
let scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;

const keys = new Set<string>();
const hudEl = document.getElementById('hud') as HTMLElement;
const loadingEl = document.getElementById('loading') as HTMLElement;

let demo: Demo | null = null;
let gui: GUI | null = null;
let clickFns: ((ray: THREE.Ray, ev: PointerEvent) => void)[] = [];
let keyFns: ((code: string) => void)[] = [];
let token = 0;
let current: DemoDef | null = null;
let fps = 0;

function resize(): void {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (!keys.has(e.code)) keyFns.forEach((f) => f(e.code));
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const down = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
canvas.addEventListener('pointerdown', (e) => down.set(e.clientX, e.clientY));
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || down.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 5) return;
  const r = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  clickFns.forEach((f) => f(raycaster.ray.clone(), e));
});

async function select(def: DemoDef): Promise<void> {
  const mine = ++token;
  current = def;
  loadingEl.classList.add('on');
  demo?.dispose();
  demo = null;
  gui?.destroy();
  disposeScene(scene);
  scene = new THREE.Scene();
  clickFns = [];
  keyFns = [];
  hudEl.textContent = '';
  gui = new GUI({ container: stage, title: 'Options', width: 250 });
  camera.position.set(7, 4.5, 9);
  controls.target.set(0, 1.2, 0);
  controls.enabled = true;
  document.querySelectorAll('#demos button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === def.id));
  (document.getElementById('title') as HTMLElement).textContent = def.title;
  (document.getElementById('blurb') as HTMLElement).textContent = def.blurb;
  (document.getElementById('keys') as HTMLElement).textContent = def.keys;
  history.replaceState(null, '', `#${def.id}`);
  const ctx: Ctx = {
    renderer,
    scene,
    camera,
    controls,
    gui,
    keys,
    hud: (lines) => {
      if (mine !== token) return;
      hudEl.textContent = [`${fps.toFixed(0)} fps`, ...lines].join('\n');
    },
    onClick: (fn) => void (mine === token && clickFns.push(fn)),
    onKey: (fn) => void (mine === token && keyFns.push(fn)),
  };
  try {
    const d = await def.create(ctx);
    if (mine !== token) {
      d.dispose();
      return;
    }
    demo = d;
  } catch (err) {
    console.error(err);
    hudEl.textContent = `failed to start: ${(err as Error).message}`;
  }
  loadingEl.classList.remove('on');
}

const nav = document.getElementById('demos') as HTMLElement;
let lastGroup = '';
for (const def of DEMOS) {
  if (def.group !== lastGroup) {
    const h = document.createElement('h3');
    h.textContent = def.group;
    nav.appendChild(h);
    lastGroup = def.group;
  }
  const b = document.createElement('button');
  b.dataset.id = def.id;
  b.innerHTML = `${def.title}<small>${def.tag}</small>`;
  b.addEventListener('click', () => void select(def));
  nav.appendChild(b);
}

const clock = new THREE.Clock();
let frames = 0;
let fpsT = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  frames++;
  fpsT += dt;
  if (fpsT >= 0.5) {
    fps = frames / fpsT;
    frames = 0;
    fpsT = 0;
  }
  demo?.update(dt);
  controls.update();
  renderer.render(scene, camera);
});

void select(DEMOS.find((d) => d.id === location.hash.slice(1)) ?? DEMOS[0]);
window.addEventListener('hashchange', () => {
  const def = DEMOS.find((d) => d.id === location.hash.slice(1));
  if (def && def !== current) void select(def);
});
// Exposed for screenshots and debugging from the console.
Object.assign(window, { lab: { select: (id: string) => select(DEMOS.find((d) => d.id === id)!), camera, controls, keys, get scene() { return scene; } } });
