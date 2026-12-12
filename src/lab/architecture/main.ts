import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { INHOUSE, INHOUSE_GROUPS, PIECE_NOTES, SETS, SOURCED, type Kit, type SetDef, type Verdict } from './catalog';
import './style.css';

const BASE = '/architecture/';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe6f5, 260, 900);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Bright daylight backdrop: blue zenith fading to a warm haze, matching the Liyue/Sumeru references.
scene.add(new THREE.Mesh(
  new THREE.SphereGeometry(450, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 p; void main(){ float h = normalize(p).y;
      vec3 c = mix(vec3(0.80,0.90,0.97), vec3(0.20,0.50,0.92), smoothstep(0.0,0.45,h));
      c = mix(vec3(0.56,0.74,0.50), c, smoothstep(-0.02,0.01,h)); gl_FragColor = vec4(c,1.0); }`,
  }),
));
scene.add(new THREE.HemisphereLight(0xbfe0ff, 0x8fae6a, 0.85));
const sun = new THREE.DirectionalLight(0xfff0d6, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.CircleGeometry(420, 64), new THREE.MeshStandardMaterial({ color: 0x7fb069, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(96, 24, 0xffffff, 0xffffff);
(grid.material as THREE.Material).transparent = true;
(grid.material as THREE.Material).opacity = 0.45;
grid.visible = false;
scene.add(grid);

// Scale figure only; characters belong to another lab.
const human = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.24, 4, 12), new THREE.MeshStandardMaterial({ color: 0x3a6ea5, roughness: 0.7 }));
human.castShadow = true;
scene.add(human);

const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.52;

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.5, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

interface Item {
  id: string;
  label: string;
  kit: Kit;
  verdict: Verdict;
  why: string;
  build: () => THREE.Object3D;
  /** Ground offset below the item, for sets raised on a platform. */
  view?: [number, number];
}
const items = new Map<string, Item>();
const stage = new THREE.Group();
scene.add(stage);
let current: Item | undefined;
let radius = 5;

const clean = (n: string) => n.replace(/\.\d+$/, '');
function prep(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
  });
  return o;
}
function tris(o: THREE.Object3D) {
  let n = 0;
  o.traverse((c) => {
    const g = (c as THREE.Mesh).geometry;
    if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
}
/** Clone with the bounding box centred on the origin and resting on y = 0. */
function isolated(src: THREE.Object3D) {
  const o = src.clone();
  o.position.set(0, 0, 0);
  const g = new THREE.Group().add(o);
  const b = new THREE.Box3().setFromObject(g);
  const c = b.getCenter(new THREE.Vector3());
  o.position.set(-c.x, -b.min.y, -c.z);
  return g;
}

function buildSet(def: SetDef, pieces: Map<string, THREE.Object3D>) {
  const g = new THREE.Group();
  const H = 1.2;
  const [x0, x1, z0, z1] = def.floor;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const t = pieces.get('shared_floor_4x4')!.clone();
    t.position.set(x * 4, H, z * 4);
    g.add(t);
  }
  // Retaining wall under the platform, built from the kit's own wall module.
  const wall = pieces.get('shared_wall_4x4')!;
  const skirt = (x: number, z: number, r: number) => {
    const w = wall.clone();
    w.position.set(x, H - 0.3 - 4, z);
    w.rotation.y = r;
    g.add(w);
  };
  for (let x = x0; x <= x1; x++) { skirt(x * 4, z0 * 4 - 1.7, 0); skirt(x * 4, z1 * 4 + 1.7, 0); }
  for (let z = z0; z <= z1; z++) { skirt(x0 * 4 - 1.7, z * 4, Math.PI / 2); skirt(x1 * 4 + 1.7, z * 4, Math.PI / 2); }
  for (const [name, x, z, q = 0, y = 0] of def.parts) {
    const p = pieces.get(name);
    if (!p) { console.warn('missing piece', name); continue; }
    const c = p.clone();
    c.position.set(x, H + y, z);
    c.rotation.y = q * Math.PI / 2;
    g.add(c);
  }
  return g;
}

function add(item: Item) { items.set(item.id, item); return item; }

function frame() {
  const b = new THREE.Box3().setFromObject(stage);
  const s = b.getBoundingSphere(new THREE.Sphere());
  radius = Math.max(s.radius, 0.3);
  const size = b.getSize(new THREE.Vector3());
  const half = Math.min(THREE.MathUtils.degToRad(camera.fov / 2), Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
  const d = radius / Math.sin(half) * (size.y > 0.5 * Math.max(size.x, size.z) ? 1 : 0.72);
  controls.target.copy(s.center);
  camera.position.copy(s.center).add(new THREE.Vector3(0.6, 0.3, 0.9).normalize().multiplyScalar(d));
  camera.near = Math.max(0.02, radius / 200);
  camera.updateProjectionMatrix();
  sun.target.position.copy(s.center);
  sun.position.copy(s.center).add(new THREE.Vector3(-0.55, 0.9, 0.5).multiplyScalar(radius * 2.5));
  const c = sun.shadow.camera;
  c.left = c.bottom = -radius * 1.15;
  c.right = c.top = radius * 1.15;
  c.near = 0.1;
  c.far = radius * 6;
  c.updateProjectionMatrix();
  human.position.set(b.min.x - 0.7, 0.9, s.center.z);
}

function select(id: string, push = true) {
  const item = items.get(id) ?? items.get('set_all')!;
  current = item;
  stage.clear();
  stage.add(item.build());
  grid.position.y = /^set_(kab|ved|dao)$/.test(item.id) ? 1.22 : 0.01;
  frame();
  document.querySelectorAll('#list button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === item.id));
  const size = new THREE.Box3().setFromObject(stage).getSize(new THREE.Vector3());
  const src = item.kit.source.startsWith('http') ? `<a href="${item.kit.source}" target="_blank">${item.kit.source}</a>` : item.kit.source;
  $('info').innerHTML = `<b>${item.label}</b><span class="v ${item.verdict}">${item.verdict}</span>
    <p>${item.why}</p><p>${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} m · ${tris(stage).toLocaleString()} tris</p>
    <p>${item.kit.label} · ${item.kit.licence}<br>${src}</p>`;
  if (push) history.replaceState(null, '', '#' + item.id);
}

function button(parent: HTMLElement, item: Item, sub = false) {
  const b = document.createElement('button');
  b.textContent = item.label;
  b.dataset.id = item.id;
  if (sub) b.className = 'sub';
  b.onclick = () => select(item.id);
  parent.append(b);
}
function heading(parent: HTMLElement, text: string) {
  const h = document.createElement('h2');
  h.textContent = text;
  parent.append(h);
}
function fold(parent: HTMLElement, text: string, open = false) {
  const d = document.createElement('details');
  d.open = open;
  const s = document.createElement('summary');
  s.textContent = text;
  d.append(s);
  parent.append(d);
  return d;
}

async function main() {
  const loader = new GLTFLoader();
  const [kit, ...sourced] = await Promise.all([INHOUSE, ...SOURCED].map((k) => loader.loadAsync(BASE + k.file)));
  const list = $('list');

  const pieces = new Map<string, THREE.Object3D>();
  for (const o of kit.scene.children) pieces.set(o.name, prep(o));
  // Blender's exporter drops the emissive tint when an emissive texture is linked, so the
  // tradition colour is re-applied here; plain glow strength is pulled down to keep its hue.
  const GLOW: Record<string, number> = { kab: 0x73b8ff, ved: 0xff8c1f, dao: 0x40ffb8 };
  const seen = new Set<THREE.Material>();
  kit.scene.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || seen.has(m)) return;
    seen.add(m);
    const k = m.name.split('_').pop()!;
    if (m.emissiveMap && GLOW[k]) { m.emissive.setHex(GLOW[k]); m.emissiveIntensity = m.name.startsWith('medallion') ? 3.2 : 2.6; }
    else if (m.name.startsWith('glow_')) { m.color.multiplyScalar(0.35); m.emissiveIntensity = 1.0; }
  });

  heading(list, 'Assembled sets (in-house kit)');
  const sets = SETS.map((def) => add({ id: def.id, label: def.label, kit: INHOUSE, verdict: 'keep', why: def.note, build: () => buildSet(def, pieces) }));
  button(list, add({
    id: 'set_all', label: 'All three around a plaza', kit: INHOUSE, verdict: 'keep',
    why: 'The three sets facing a shared plaza, joined by the stone bridge span.',
    build: () => {
      const g = new THREE.Group();
      SETS.forEach((def, i) => {
        const s = buildSet(def, pieces);
        const a = (i - 1) * (Math.PI * 2 / 3);
        s.position.set(Math.sin(a) * -36, 0, Math.cos(a) * -36);
        s.rotation.y = a;
        g.add(s);
      });
      const span = pieces.get('shared_bridge_span')!;
      for (const x of [-8.1, 0, 8.1]) { const b = span.clone(); b.position.set(x, 1.63, 14); g.add(b); }
      for (const p of ['kab_pedestal', 'ved_pedestal', 'dao_pedestal']) {
        const i = ['kab_pedestal', 'ved_pedestal', 'dao_pedestal'].indexOf(p);
        const c = pieces.get(p)!.clone(); c.position.set((i - 1) * 5, 0, 0); g.add(c);
      }
      return g;
    },
  }));
  sets.forEach((s) => button(list, s));

  heading(list, 'In-house kit pieces');
  button(list, add({
    id: 'inhouse_sheet', label: 'Whole kit, laid out', kit: INHOUSE, verdict: 'keep', why: 'Every in-house piece on one sheet, grouped by tradition.',
    build: () => {
      const g = new THREE.Group();
      INHOUSE_GROUPS.forEach(([prefix], row) => {
        let x = 0;
        for (const [name, o] of pieces) {
          if (!name.startsWith(prefix + '_')) continue;
          const c = isolated(o);
          const w = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3()).x;
          c.position.set(x + w / 2, 0, row * 14);
          x += w + 1.5;
          g.add(c);
        }
      });
      return g;
    },
  }));
  for (const [prefix, label] of INHOUSE_GROUPS) {
    const d = fold(list, label, prefix !== 'shared');
    for (const [name, o] of pieces) {
      if (!name.startsWith(prefix + '_')) continue;
      const [verdict, why] = PIECE_NOTES[name] ?? ['maybe', ''];
      button(d, add({ id: name, label: name.slice(prefix.length + 1).replace(/_/g, ' '), kit: INHOUSE, verdict, why, build: () => isolated(o) }), true);
    }
  }

  heading(list, 'Sourced kits (comparison)');
  SOURCED.forEach((k, i) => {
    const root = prep(sourced[i].scene);
    const d = fold(list, k.label);
    button(d, add({ id: k.id, label: 'Contact sheet', kit: k, verdict: k.verdict, why: k.why, build: () => isolated(root) }), true);
    // Some sources (Poly Haven fort) nest all pieces under a single wrapper node.
    let nodes = root.children;
    while (nodes.length === 1 && nodes[0].children.length > 1) nodes = nodes[0].children;
    if (nodes.length > 1) for (const o of nodes) {
      const n = clean(o.name);
      button(d, add({ id: `${k.id}/${n}`, label: n, kit: k, verdict: k.verdict, why: k.why, build: () => isolated(o) }), true);
    }
  });

  $('loading').remove();
  select(decodeURIComponent(location.hash.slice(1)) || 'set_all', false);
}

$<HTMLInputElement>('t-bloom').onchange = (e) => { bloom.enabled = (e.target as HTMLInputElement).checked; };
$<HTMLInputElement>('t-human').onchange = (e) => { human.visible = (e.target as HTMLInputElement).checked; };
$<HTMLInputElement>('t-grid').onchange = (e) => { grid.visible = (e.target as HTMLInputElement).checked; };
const spin = $<HTMLInputElement>('t-spin');
addEventListener('hashchange', () => select(decodeURIComponent(location.hash.slice(1)), false));

const keys = new Set<string>();
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  keys.add(e.code);
  if (e.code === 'KeyF') frame();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  camera.getWorldDirection(fwd);
  right.crossVectors(fwd, camera.up).normalize();
  move.set(0, 0, 0);
  if (keys.has('KeyW')) move.add(fwd);
  if (keys.has('KeyS')) move.sub(fwd);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (keys.has('KeyE')) move.y += 1;
  if (keys.has('KeyQ')) move.y -= 1;
  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar(dt * Math.max(radius, 2) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.4 : 0.8));
    camera.position.add(move);
    controls.target.add(move);
  }
  controls.autoRotate = spin.checked;
  controls.update();
  composer.render();
});

main().catch((e) => { $('loading').textContent = 'Failed to load: ' + e; console.error(e); });
