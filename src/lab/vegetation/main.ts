import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { Environment, palettes, shared } from './env';
import { foliageParams } from './materials';
import { grassParams } from './grass';
import { exhibits, type Ctx } from './exhibits';

const q = new URLSearchParams(location.hash.slice(1));
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // palettes are authored as final colours
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.52;
const env = new Environment(scene);

const state = {
  exhibit: q.get('ex') ?? exhibits[0].id, palette: q.get('pal') ?? '', wind: 1, windAngle: 30, paused: false,
  density: Number(q.get('density') ?? 1), debug: 'shaded',
};
let root = new THREE.Group(); scene.add(root);
let needShadow = 0; let buildToken = 0;

function setPalette(id: string) { state.palette = id; env.setPalette(id); needShadow = 2; }

/** Free an exhibit's GPU buffers. Model materials are cached and reused across exhibits, so only per-exhibit ones go. */
function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh; if (!m.isMesh) return;
    m.geometry.dispose();
    if (m.userData.ownsMaterial) (m.material as THREE.Material).dispose();
    (m.userData.atlas as THREE.WebGLRenderTarget | undefined)?.dispose();
    if ((m as unknown as THREE.InstancedMesh).isInstancedMesh) (m as unknown as THREE.InstancedMesh).dispose();
  });
}

async function show(id: string, keepPalette = false) {
  const ex = exhibits.find((e) => e.id === id) ?? exhibits[0];
  state.exhibit = ex.id; const token = ++buildToken;
  document.querySelectorAll('#list button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === ex.id));
  document.getElementById('info')!.innerHTML = `<b>${ex.name}</b><span class="v ${ex.verdict}">${ex.verdict}</span><br>${ex.note}`;
  if (!keepPalette) setPalette(ex.palette ?? 'meadow');
  paletteCtl?.updateDisplay();
  const g = new THREE.Group();
  const ctx: Ctx = { root: g, renderer, env, density: state.density };
  await ex.build(ctx);
  if (token !== buildToken) { disposeTree(g); return; }
  scene.remove(root); disposeTree(root); root = g; scene.add(root);
  camera.position.set(ex.cam[0], ex.cam[1], ex.cam[2]); controls.target.set(ex.cam[3], ex.cam[4], ex.cam[5]); controls.update();
  needShadow = 3;
  history.replaceState(null, '', `#ex=${ex.id}&pal=${state.palette}${document.body.classList.contains('noui') ? '&ui=0' : ''}`);
  (window as any).__ready = true;
}

// ---- UI
const list = document.getElementById('list')!;
let section = '';
for (const ex of exhibits) {
  if (ex.section !== section) { section = ex.section; const h = document.createElement('h2'); h.textContent = section; list.appendChild(h); }
  const b = document.createElement('button'); b.textContent = ex.name; b.dataset.id = ex.id;
  b.onclick = () => { (window as any).__ready = false; show(ex.id); }; list.appendChild(b);
}
const gui = new GUI({ title: 'Look / wind' });
const paletteCtl = gui.add(state, 'palette', Object.fromEntries(Object.entries(palettes).map(([k, p]) => [p.label, k]))).name('palette').onChange((v: string) => { setPalette(v); });
gui.add(state, 'wind', 0, 3, 0.05).name('wind strength').onChange((v: number) => (shared.uWindStrength.value = v));
gui.add(state, 'windAngle', 0, 360, 1).name('wind direction').onChange((v: number) => shared.uWindDir.value.set(Math.cos(v * Math.PI / 180), Math.sin(v * Math.PI / 180)));
gui.add(state, 'paused').name('freeze time');
const f = gui.addFolder('Foliage shader');
f.add(foliageParams.uBillboard, 'value', 0, 1, 0.01).name('card billboarding');
f.add(foliageParams.uToon, 'value', 0, 1, 0.01).name('toon ramp (0 = smooth)');
f.add(foliageParams.uBandSoft, 'value', 0.005, 0.3, 0.005).name('band softness');
f.add(foliageParams.uFlutter, 'value', 0, 0.6, 0.01).name('leaf flutter');
f.add(foliageParams.uCardScale, 'value', 0.4, 2, 0.01).name('card scale');
f.add(foliageParams.uPuff, 'value', -0.3, 0.6, 0.01).name('inflate along normal');
f.add(state, 'debug', ['shaded', 'soft normals', 'occlusion']).name('view').onChange((v: string) => (foliageParams.uDebug.value = ['shaded', 'soft normals', 'occlusion'].indexOf(v)));
f.add(shared.uShadowStrength, 'value', 0, 1, 0.01).name('canopy shadow mask');
const gf = gui.addFolder('Grass');
gf.add(grassParams.uGrassHeight, 'value', 0.3, 2.5, 0.01).name('height');
gf.add(grassParams.uFaceCamera, 'value', 0, 1, 0.01).name('blade camera-facing');
gf.add(grassParams.uGrassSheen, 'value', 0, 3, 0.01).name('gust sheen');
gf.add(state, 'density', 0.1, 3, 0.1).name('density (rebuilds)').onFinishChange(() => show(state.exhibit, true));
if (q.get('ui') === '0') document.body.classList.add('noui');

const keys = new Set<string>();
addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('noui'); keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

function fly(dt: number) {
  if (!keys.size) return;
  const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 30 : 9) * dt;
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  const mv = new THREE.Vector3();
  if (keys.has('KeyW')) mv.add(fwd); if (keys.has('KeyS')) mv.sub(fwd);
  if (keys.has('KeyD')) mv.add(right); if (keys.has('KeyA')) mv.sub(right);
  if (keys.has('KeyE')) mv.y += 1; if (keys.has('KeyQ')) mv.y -= 1;
  mv.multiplyScalar(sp); camera.position.add(mv); controls.target.add(mv);
}

const clock = new THREE.Clock(); const stats = document.getElementById('stats')!;
let frames = 0, acc = 0;
const fixedT = q.get('t');
function tick() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (fixedT !== null) shared.uTime.value = Number(fixedT); else if (!state.paused) shared.uTime.value += dt;
  fly(dt); controls.update(); root.userData.tick?.(shared.uTime.value);
  if (needShadow > 0 && --needShadow === 0) env.bakeShadow(renderer);
  renderer.render(scene, camera);
  frames++; acc += dt;
  if (acc > 0.5) { stats.textContent = `${(frames / acc).toFixed(0)} fps · ${renderer.info.render.calls} calls · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tris`; frames = 0; acc = 0; }
  requestAnimationFrame(tick);
}
show(state.exhibit, !!state.palette && (setPalette(state.palette), true)).then(() => {});
tick();
