import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';
import { uTime } from './env';
import { inhouseDemos } from './demos/inhouse';
import { addonDemos } from './demos/addons';
import { DemoDef, DemoInstance } from './types';

const demos: DemoDef[] = [...inhouseDemos, ...addonDemos];
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(50, 1, 0.15, 2000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxDistance = 400;

let gui: GUI | null = null;
let current: DemoInstance | null = null;
let currentDef: DemoDef | null = null;

const list = document.getElementById('list')!;
const blurb = document.getElementById('blurb')!;
for (const kind of ['in-house', 'three.js addon'] as const) {
  const h = document.createElement('h3'); h.textContent = kind === 'in-house' ? 'In-house shader' : 'three.js addons'; list.appendChild(h);
  demos.filter((d) => d.kind === kind).forEach((d) => {
    const b = document.createElement('button'); b.textContent = d.title; b.dataset.id = d.id;
    b.onclick = () => { location.hash = d.id; };
    list.appendChild(b);
  });
}

function select(id: string) {
  const def = demos.find((d) => d.id === id) ?? demos[0];
  current?.dispose(); gui?.destroy();
  gui = new GUI({ title: 'Parameters' });
  if (new URLSearchParams(location.search).has('shot')) { gui.hide(); document.body.classList.add('shot'); }
  camera.position.set(...def.camera.pos); controls.target.set(...def.camera.target); controls.update();
  current = def.create({ renderer, camera, canvas, gui }); currentDef = def;
  blurb.innerHTML = `<b>${def.title}</b><span class="kind">${def.kind}</span><p>${def.blurb}</p>`;
  list.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === def.id));
}
window.addEventListener('hashchange', () => select(location.hash.slice(1)));

// free camera: orbit/pan/zoom with the mouse, fly with WASD + Q/E (Shift = fast)
const keys = new Set<string>();
window.addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLInputElement)) keys.add(e.code); });
window.addEventListener('keyup', (e) => keys.delete(e.code));
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
function fly(dt: number) {
  camera.getWorldDirection(fwd); right.crossVectors(fwd, camera.up).normalize();
  move.set(0, 0, 0);
  if (keys.has('KeyW')) move.add(fwd); if (keys.has('KeyS')) move.sub(fwd);
  if (keys.has('KeyD')) move.add(right); if (keys.has('KeyA')) move.sub(right);
  if (keys.has('KeyE')) move.y += 1; if (keys.has('KeyQ')) move.y -= 1;
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(dt * (keys.has('ShiftLeft') ? 40 : 12));
  camera.position.add(move); controls.target.add(move);
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
}
const fpsEl = document.getElementById('fps')!;
const clock = new THREE.Clock();
let frames = 0, acc = 0, last = performance.now();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  uTime.value += dt;
  resize(); fly(dt); controls.update();
  if (current) { current.update(dt, uTime.value); current.render(renderer, camera); }
  const now = performance.now(); frames++; acc += (now - last) / 1000; last = now;
  if (acc > 0.5) { fpsEl.textContent = `${Math.round(frames / acc)} fps · ${currentDef?.id ?? ''}`; frames = 0; acc = 0; }
});
select(location.hash.slice(1));
