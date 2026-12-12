import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { MOTIONS, Rig } from './rig';
import { GROUPS, makeSheets, ornamentMesh, type Ctx, type Env, type Technique } from './garments';
import { createSpringBone, springBoneParams } from './tech/springbone';
import { createWiggle, wiggleParams, wiggleSpringParams } from './tech/wiggle';
import { createVerlet, verletParams } from './tech/verlet';
import { createAmmo, ammoParams } from './tech/ammo';
import { createRapier, rapierParams } from './tech/rapier';
import { createShaderWind, rigidParams, shaderWindParams } from './tech/shaderwind';
import { createVrm, vrmParams } from './tech/vrm';

interface TechDef {
  id: string; label: string; verdict: 'keep' | 'maybe' | 'drop';
  create: (ctx: Ctx) => Promise<Technique>;
  params: Record<string, number>;
  /** params are only read at build time */
  rebuild?: boolean;
  source: string; licence: string; blurb: string;
}

const TECHS: TechDef[] = [
  {
    id: 'verlet', label: 'Verlet / PBD cloth', verdict: 'keep', create: createVerlet, params: verletParams,
    source: 'https://threejs.org/examples/#webgl_animation_cloth', licence: 'MIT (three.js example scheme, own code)',
    blurb: 'Particles + distance constraints on the CPU, capsule collision against the body, long-range attachments, per-vertex air drag and lift. Real folds and billow.',
  },
  {
    id: 'springbone', label: 'Spring bones (three-vrm solver)', verdict: 'keep', create: createSpringBone, params: springBoneParams,
    source: 'https://github.com/pixiv/three-vrm', licence: 'MIT',
    blurb: 'VRM spring-bone solver on bone chains built in code, skinned sheets. Each chain is independent; capsule colliders on the body.',
  },
  {
    id: 'vrm', label: 'Authored VRM character (three-vrm)', verdict: 'keep', create: createVrm('/cloth/HairSample_Female.vrm'), params: vrmParams,
    source: 'https://github.com/madjin/vrm-samples', licence: 'CC0 (model), MIT (three-vrm)',
    blurb: 'An artist-made anime character whose hair, skirt and sleeve spring bones are authored in the file. Mannequin animation is retargeted onto it live.',
  },
  {
    id: 'ammo', label: 'Bullet soft body (ammo.js)', verdict: 'maybe', create: createAmmo, params: ammoParams, rebuild: true,
    source: 'https://threejs.org/examples/#physics_ammo_cloth', licence: 'zlib (ammo.js / Bullet)',
    blurb: 'Physics-engine cloth: every garment is a Bullet soft body, the body is kinematic spheres.',
  },
  {
    id: 'rapier', label: 'Rapier joint chains', verdict: 'drop', create: createRapier, params: rapierParams, rebuild: true,
    source: 'https://rapier.rs/docs/user_guides/javascript/joints', licence: 'Apache-2.0',
    blurb: 'Rigid-body balls linked by spherical and rope joints drive the same bone chains. Rapier has no cloth solver.',
  },
  {
    id: 'wiggle', label: 'Wiggle bones', verdict: 'drop', create: createWiggle(false), params: wiggleParams,
    source: 'https://wiggle.three.tools/', licence: 'MIT',
    blurb: 'Each bone lags behind its rest pose. No gravity, no collision, no wind.',
  },
  {
    id: 'wigglespring', label: 'Wiggle bones (spring mode)', verdict: 'drop', create: createWiggle(true), params: wiggleSpringParams, rebuild: true,
    source: 'https://wiggle.three.tools/', licence: 'MIT',
    blurb: 'Same library, overshooting spring per bone. Bouncy jelly, good for ears and tails rather than cloth.',
  },
  {
    id: 'shader', label: 'Vertex-shader sway', verdict: 'maybe', create: createShaderWind, params: shaderWindParams,
    source: 'https://threejs.org/docs/#api/en/materials/Material.onBeforeCompile', licence: 'MIT (own shader chunk)',
    blurb: 'No simulation. The vertex shader swings each column towards gravity + lag + wind and adds sine flutter. Nearly free, no collision.',
  },
  {
    id: 'rigid', label: 'Baseline: rigid attach', verdict: 'drop', create: createShaderWind, params: rigidParams,
    source: '', licence: '',
    blurb: 'Garments glued to their bone with no secondary motion, for comparison.',
  },
];

const url = new URLSearchParams(location.search);
const state = {
  tech: url.get('t') ?? 'verlet',
  motion: url.get('m') ?? 'jog',
  timeScale: Number(url.get('speed') ?? 1),
  wind: Number(url.get('wind') ?? 2),
  windDir: Number(url.get('winddir') ?? 200),
  gust: 0.6,
  colliders: url.get('colliders') === '1',
  debug: url.get('debug') === '1',
  paused: false,
  follow: true,
  groups: Object.fromEntries(GROUPS.map((g) => [g, !url.get('groups') || url.get('groups')!.split(',').includes(g)])) as Record<string, boolean>,
};
if (url.get('ui') === '0') document.body.classList.add('shot');

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#4fa8f0'); grad.addColorStop(0.5, '#a9dcff'); grad.addColorStop(0.72, '#eaf8ff'); grad.addColorStop(1, '#eaf8ff');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}
scene.fog = new THREE.Fog(0xe4f5ff, 30, 90);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const CAMS: Record<string, [number, number, number]> = { back: [-1.3, 1.6, -2.9], side: [3.1, 1.4, 0.3], front: [1.2, 1.5, 2.9], close: [-0.8, 1.75, -1.4] };
camera.position.set(...(CAMS[url.get('cam') ?? 'back'] ?? CAMS.back));
controls.target.set(0, 1.0, 0);

scene.add(new THREE.HemisphereLight(0xeaf6ff, 0xbfe3a8, 1.25));
const sun = new THREE.DirectionalLight(0xfff2d6, 1.9);
sun.position.set(4, 8, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
{
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a8de8c'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#b7e79b'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(100, 100); tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ map: tex }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

const rig = new Rig();
const env: Env = { wind: new THREE.Vector3(), time: 0, params: {} };
const allSheets = makeSheets();
let tech: Technique | null = null;
let building = false, pending = false;
const ornaments = new Map<string, THREE.Mesh>();
const gui = new GUI({ title: 'Controls' });
let paramFolder: GUI | null = null;
const statsEl = document.getElementById('stats')!, labelEl = document.getElementById('label')!;
let lastError = '';

function dressMannequin(): void {
  const grad = new THREE.DataTexture(new Uint8Array([165, 225, 255]), 3, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  rig.model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((old) =>
      new THREE.MeshToonMaterial({ color: old.name === 'M_Joints' ? 0x24506e : 0xe9b796, gradientMap: grad }));
    m.material = Array.isArray(m.material) ? mats : mats[0];
  });
  const attach = (boneName: string, mesh: THREE.Mesh) => {
    mesh.updateMatrix();
    mesh.matrix.premultiply(rig.restInvOf(boneName));
    mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = true;
    rig.bone(boneName).add(mesh);
  };
  const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: grad, side: THREE.DoubleSide });
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.122, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), toon(0xe9f2ff));
  cap.position.set(0, 1.685, 0.0); cap.rotation.x = -0.55;
  attach('DEF-head', cap);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), toon(0xf6c244));
  knot.position.set(0, 1.745, -0.115);
  attach('DEF-head', knot);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 8, 32), toon(0xf6c244));
  belt.rotation.x = Math.PI / 2; belt.position.set(0, 1.03, -0.03); belt.scale.set(1.09, 1, 1.0);
  attach('DEF-hips', belt);
  const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.235, 0.1, 24, 1, true), toon(0xfff6e6));
  mantle.position.set(0, 1.47, -0.02); mantle.scale.set(1, 1, 0.72);
  attach('DEF-spine.003', mantle);
}

async function rebuild(): Promise<void> {
  if (building) { pending = true; return; }
  building = true;
  const def = TECHS.find((t) => t.id === state.tech) ?? TECHS[0];
  try {
    tech?.dispose();
    tech = null;
    for (const m of ornaments.values()) scene.remove(m);
    ornaments.clear();
    env.params = def.params;
    const sheets = allSheets.filter((s) => state.groups[s.group]);
    tech = await def.create({ scene, rig, sheets, env });
    tech.setDebug?.(state.debug);
    for (const s of sheets) if (s.ornament) { const m = ornamentMesh(s); scene.add(m); ornaments.set(s.id, m); }
    lastError = '';
  } catch (e) {
    console.error(e);
    lastError = String(e);
  }
  paramFolder?.destroy();
  paramFolder = gui.addFolder("Technique parameters");
  for (const k of Object.keys(def.params)) {
    const v = def.params[k];
    const c = paramFolder.add(def.params, k, 0, Math.max(1, Math.abs(v) * 4));
    if (def.rebuild) c.onFinishChange(() => rebuild());
  }
  document.querySelectorAll('#techs button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === def.id));
  document.getElementById('blurb')!.innerHTML = `<p><span class="tag ${def.verdict}">${def.verdict}</span>${def.blurb}</p>` +
    (def.source ? `<p>Source: <a href="${def.source}" target="_blank">${def.source.replace('https://', '')}</a><br>Licence: ${def.licence}</p>` : '');
  labelEl.textContent = `${def.label} · ${rig.motion.label}`;
  building = false;
  if (pending) { pending = false; rebuild(); }
}

function buildUi(): void {
  const list = document.getElementById('techs')!;
  for (const t of TECHS) {
    const b = document.createElement('button');
    b.dataset.id = t.id;
    b.innerHTML = `<span class="tag ${t.verdict}">${t.verdict}</span>${t.label}`;
    b.onclick = () => { state.tech = t.id; rebuild(); };
    list.appendChild(b);
  }
  gui.add(state, 'motion', Object.fromEntries(MOTIONS.map((m) => [m.label, m.id]))).name('Motion').onChange((v: string) => {
    rig.setMotion(v);
    labelEl.textContent = `${TECHS.find((t) => t.id === state.tech)!.label} · ${rig.motion.label}`;
  });
  gui.add(state, 'timeScale', 0.1, 1.5).name('Time scale');
  gui.add(state, 'paused').name('Pause');
  gui.add(state, 'wind', 0, 12).name('Wind (m/s)');
  gui.add(state, 'windDir', 0, 360).name('Wind direction');
  gui.add(state, 'gust', 0, 1).name('Gustiness');
  gui.add(state, 'follow').name('Camera follows');
  gui.add(state, 'colliders').name('Show body colliders').onChange((v: boolean) => rig.showColliders(v));
  gui.add(state, 'debug').name('Show bones / wireframe').onChange((v: boolean) => tech?.setDebug?.(v));
  const gf = gui.addFolder('Garments');
  for (const g of GROUPS) gf.add(state.groups, g).onChange(() => rebuild());
}

const clock = new THREE.Clock();
const lastRoot = new THREE.Vector3(), delta = new THREE.Vector3(), tipPos = new THREE.Vector3();
let fps = 60, simMs = 0;

function frame(): void {
  requestAnimationFrame(frame);
  const raw = Math.min(clock.getDelta(), 1 / 20);
  const dt = state.paused ? 0 : raw * state.timeScale;
  env.time += dt;
  const t = env.time, a = THREE.MathUtils.degToRad(state.windDir);
  const gust = 1 - state.gust * (0.5 + 0.3 * Math.sin(t * 1.3) + 0.2 * Math.sin(t * 3.1 + 1.7));
  env.wind.set(Math.sin(a), 0.08 * Math.sin(t * 2.2), Math.cos(a)).multiplyScalar(state.wind * gust);

  rig.update(dt);
  if (tech && !building) {
    const t0 = performance.now();
    try { tech.update(dt); } catch (e) { console.error(e); lastError = String(e); try { tech.dispose(); } catch { /* already broken */ } tech = null; }
    simMs += (performance.now() - t0 - simMs) * 0.05;
    for (const [id, m] of ornaments) {
      m.visible = !!tech && tech.tip(id, tipPos);
      m.position.copy(tipPos);
    }
  }
  if (state.follow) {
    delta.subVectors(rig.root.position, lastRoot); delta.y = 0;
    camera.position.add(delta);
    controls.target.add(delta);
  }
  lastRoot.copy(rig.root.position);
  sun.position.copy(rig.root.position).add(new THREE.Vector3(4, 8, 3));
  sun.target.position.copy(rig.root.position);
  controls.update();
  renderer.render(scene, camera);
  if (raw > 0) fps += (1 / raw - fps) * 0.05;
  statsEl.textContent = lastError ? `ERROR: ${lastError}` : `${fps.toFixed(0)} fps · sim ${simMs.toFixed(2)} ms/frame · ${tech?.info?.() ?? ''}`;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

(async () => {
  await rig.load('/models/AnimationLibrary_Godot_Standard.gltf');
  scene.add(rig.root);
  dressMannequin();
  rig.setMotion(state.motion);
  rig.showColliders(state.colliders);
  buildUi();
  await rebuild();
  (window as any).__lab = { state, rig, rebuild, TECHS, camera, controls, setTech: (id: string) => { state.tech = id; return rebuild(); }, setMotion: (id: string) => { state.motion = id; rig.setMotion(id); } };
  frame();
})();
