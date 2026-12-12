/// <reference types="vite/client" />
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  INPUT_SLOT_ORDER,
  TRADITION_META,
  WEAPON_BLUEPRINTS,
  getBlueprint,
  getVariant,
  resolveVariantMoves,
  resolveVariantStats,
  type BaseStats,
  type WeaponBlueprint,
  type WeaponClassId,
  type WeaponVariant,
} from './blueprints';
import './style.css';

// ---------------------------------------------------------------------------
// Scene setup (daylight Genshin-key presentation stage matching /lab/inhouse/)
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
const stage = document.getElementById('stage')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Bright daylight sky gradient backdrop
{
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#7cb4e6');
  grad.addColorStop(0.55, '#cfe6f6');
  grad.addColorStop(1, '#f7efe1');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}

const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.35;
controls.maxDistance = 8.0;

const hemi = new THREE.HemisphereLight(0xeef6ff, 0xcab89c, 0.8);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.0);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.02;
scene.add(keyLight, keyLight.target);

const rimLight = new THREE.DirectionalLight(0x9bd7ff, 1.1);
scene.add(rimLight, rimLight.target);

const fillLight = new THREE.DirectionalLight(0xffe7f2, 0.55);
scene.add(fillLight, fillLight.target);

// Presentation floor disc + subtle pedestal ring
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(1, 96),
  new THREE.ShadowMaterial({ opacity: 0.25, color: 0x26395e }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const discTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  r.addColorStop(0, 'rgba(255,255,255,0.88)');
  r.addColorStop(0.58, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 512, 512);
  return new THREE.CanvasTexture(c);
})();
const disc = new THREE.Mesh(
  new THREE.CircleGeometry(1, 96),
  new THREE.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false }),
);
disc.rotation.x = -Math.PI / 2;
disc.position.y = -0.002;
scene.add(disc);

const ringGeo = new THREE.RingGeometry(0.96, 1.0, 64);
const ringMat = new THREE.MeshBasicMaterial({
  color: 0x3b6e8c,
  transparent: true,
  opacity: 0.22,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const pedestalRing = new THREE.Mesh(ringGeo, ringMat);
pedestalRing.rotation.x = -Math.PI / 2;
pedestalRing.position.y = 0.001;
scene.add(pedestalRing);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.45, 1.5);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---------------------------------------------------------------------------
// Asset loading & framing
// ---------------------------------------------------------------------------

interface LoadedAsset {
  root: THREE.Object3D;
  triangles: number;
  size: THREE.Vector3;
}

const loader = new GLTFLoader();
const baseUrl = import.meta.env.BASE_URL;
const turntable = new THREE.Group();
scene.add(turntable);

const modelCache = new Map<string, LoadedAsset>();
let activeBlueprint: WeaponBlueprint = WEAPON_BLUEPRINTS[0];
let activeVariant: WeaponVariant = activeBlueprint.variants[0];
let activeAsset: LoadedAsset | null = null;
let loadToken = 0;

const spinInput = document.getElementById('spin') as HTMLInputElement;
const bloomInput = document.getElementById('bloom') as HTMLInputElement;
const wireInput = document.getElementById('wireframe') as HTMLInputElement;
const resetCamBtn = document.getElementById('reset-cam') as HTMLButtonElement;

if (params.get('spin') === '0') {
  spinInput.checked = false;
}

function resolveModelUrl(modelPath: string): string {
  const clean = modelPath.replace(/^\//, '');
  return `${baseUrl}${clean}`;
}

function prepModel(root: THREE.Object3D): LoadedAsset {
  let triangles = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const geom = mesh.geometry;
    if (geom.index) triangles += geom.index.count / 3;
    else if (geom.attributes.position) triangles += geom.attributes.position.count / 3;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const raw of mats) {
      const mat = raw as THREE.MeshStandardMaterial;
      if (!mat || !mat.isMeshStandardMaterial) continue;
      if (mat.emissive && mat.emissive.getHex() !== 0) {
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 2.2);
        mat.toneMapped = false;
      }
    }
  });
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  return { root, triangles: Math.round(triangles), size };
}

function applyWireframe(enabled: boolean): void {
  turntable.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m && 'wireframe' in m) {
        (m as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    }
  });
}

function frameCurrent(): void {
  const box = new THREE.Box3().setFromObject(turntable);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.35);
  const f = activeVariant.viewerFrame;

  const targetY = box.min.y + size.y * f.target;
  const dist = maxDim * f.dist * 1.45;
  controls.target.set(center.x, targetY, center.z);
  camera.position.set(
    center.x + dist * 0.42,
    targetY + maxDim * f.elev * 1.6,
    center.z + dist * 0.92,
  );
  controls.update();

  // Scale floor & shadow frustum to match weapon size
  const floorR = Math.max(maxDim * 1.35, 0.65);
  floor.scale.setScalar(floorR);
  disc.scale.setScalar(floorR);
  pedestalRing.scale.setScalar(floorR * 0.56);

  const s = Math.max(maxDim * 1.4, 0.8);
  keyLight.position.set(s * 1.8, s * 2.4, s * 2.0);
  keyLight.target.position.set(0, targetY, 0);
  keyLight.shadow.camera.left = -s;
  keyLight.shadow.camera.right = s;
  keyLight.shadow.camera.top = s;
  keyLight.shadow.camera.bottom = -s;
  keyLight.shadow.camera.near = 0.05;
  keyLight.shadow.camera.far = s * 9;
  keyLight.shadow.camera.updateProjectionMatrix();

  rimLight.position.set(-s * 2.0, s * 1.6, -s * 1.8);
  rimLight.target.position.set(0, targetY, 0);
  fillLight.position.set(-s * 1.4, s * 0.8, s * 1.4);
  fillLight.target.position.set(0, targetY, 0);
}

async function loadVariantModel(variant: WeaponVariant): Promise<void> {
  const token = ++loadToken;
  let asset = modelCache.get(variant.id);
  if (!asset) {
    const gltf = await loader.loadAsync(resolveModelUrl(variant.modelPath));
    asset = prepModel(gltf.scene);
    modelCache.set(variant.id, asset);
  }
  if (token !== loadToken) return;

  turntable.clear();
  turntable.rotation.set(0, 0, 0);

  const holder = new THREE.Group();
  holder.add(asset.root);
  asset.root.position.set(0, 0, 0);
  asset.root.rotation.set(0, 0, 0);

  if (variant.viewerFrame.tilt) {
    holder.rotation.set(...variant.viewerFrame.tilt);
  }
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const center = box.getCenter(new THREE.Vector3());
  holder.position.set(-center.x, -box.min.y + (variant.viewerFrame.lift ?? 0.14), -center.z);

  turntable.add(holder);
  activeAsset = asset;
  applyWireframe(wireInput.checked);
  frameCurrent();
  renderInspector();
}

// ---------------------------------------------------------------------------
// UI rendering
// ---------------------------------------------------------------------------

const classTabsEl = document.getElementById('class-tabs')!;
const blueprintNoteEl = document.getElementById('blueprint-note')!;
const variantListEl = document.getElementById('variant-list')!;
const inspectorEl = document.getElementById('inspector')!;

function renderClassTabs(): void {
  classTabsEl.innerHTML = '';
  WEAPON_BLUEPRINTS.forEach((bp, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `class-tab${bp.id === activeBlueprint.id ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(bp.id === activeBlueprint.id));
    btn.innerHTML = `<kbd>${idx + 1}</kbd>${bp.name}`;
    btn.addEventListener('click', () => selectBlueprint(bp.id));
    classTabsEl.appendChild(btn);
  });

  blueprintNoteEl.innerHTML = `<strong>${activeBlueprint.name} · ${activeBlueprint.role}</strong>${activeBlueprint.summary}`;
}

function renderVariantList(): void {
  variantListEl.innerHTML = '';
  for (const v of activeBlueprint.variants) {
    const trad = TRADITION_META[v.traditionAffinity];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `variant-btn${v.id === activeVariant.id ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(v.id === activeVariant.id));
    btn.dataset.variantId = v.id;
    btn.innerHTML = `
      <div class="v-top">
        <span class="v-name">${v.name}</span>
        <span class="v-dot" style="background:${trad.color};color:${trad.color}" title="${trad.label}"></span>
      </div>
      <span class="v-sub">${v.rarity} · ${v.subtitle}</span>
      <span class="v-beh">${v.behavior.title}</span>
    `;
    btn.addEventListener('click', () => selectVariant(v.id));
    variantListEl.appendChild(btn);
  }
}

interface StatRowSpec {
  label: string;
  key: keyof BaseStats;
  max: number;
  fmt: (v: number) => string;
  /** True when higher values are generally beneficial (e.g. damage), false when lower is better (stamina cost). */
  higherIsGood: boolean;
  deltaFmt: (cur: number, base: number) => { text: string; cls: '' | 'up' | 'down' };
}

function pctDelta(cur: number, base: number, higherIsGood: boolean) {
  const pct = Math.round(((cur - base) / base) * 100);
  if (pct === 0) return { text: 'base', cls: '' as const };
  const isGood = higherIsGood ? pct > 0 : pct < 0;
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, cls: isGood ? ('up' as const) : ('down' as const) };
}

function absDelta(cur: number, base: number, unit: string, higherIsGood: boolean) {
  const d = Math.round((cur - base) * 100) / 100;
  if (d === 0) return { text: 'base', cls: '' as const };
  const isGood = higherIsGood ? d > 0 : d < 0;
  return { text: `${d > 0 ? '+' : ''}${d}${unit}`, cls: isGood ? ('up' as const) : ('down' as const) };
}

function getStatSpecs(bp: WeaponBlueprint): StatRowSpec[] {
  const maxRange = bp.id === 'sword' ? 3.0 : 40.0;
  return [
    {
      label: 'Damage',
      key: 'damage',
      max: 35,
      fmt: (v) => `${v}`,
      higherIsGood: true,
      deltaFmt: (c, b) => pctDelta(c, b, true),
    },
    {
      label: 'Speed',
      key: 'speed',
      max: 1.5,
      fmt: (v) => `${v.toFixed(2)}x`,
      higherIsGood: true,
      deltaFmt: (c, b) => pctDelta(c, b, true),
    },
    {
      label: 'Range',
      key: 'range',
      max: maxRange,
      fmt: (v) => `${v} m`,
      higherIsGood: true,
      deltaFmt: (c, b) => absDelta(c, b, 'm', true),
    },
    {
      label: 'Weight',
      key: 'weight',
      max: 3.6,
      fmt: (v) => `${v.toFixed(1)} kg`,
      higherIsGood: false,
      deltaFmt: (c, b) => absDelta(c, b, 'kg', false),
    },
    {
      label: 'Posture',
      key: 'postureBreak',
      max: 32,
      fmt: (v) => `${v}`,
      higherIsGood: true,
      deltaFmt: (c, b) => pctDelta(c, b, true),
    },
    {
      label: 'Crit',
      key: 'critChance',
      max: 35,
      fmt: (v) => `${v}%`,
      higherIsGood: true,
      deltaFmt: (c, b) => absDelta(c, b, '%', true),
    },
    {
      label: 'Focus Power',
      key: 'focusPower',
      max: 2.0,
      fmt: (v) => `${Math.round(v * 100)}%`,
      higherIsGood: true,
      deltaFmt: (c, b) => pctDelta(c, b, true),
    },
    {
      label: 'Stamina Cost',
      key: 'staminaCostMult',
      max: 1.5,
      fmt: (v) => `${Math.round(v * 100)}%`,
      higherIsGood: false,
      deltaFmt: (c, b) => pctDelta(c, b, false),
    },
  ];
}

function renderInspector(): void {
  const bp = activeBlueprint;
  const v = activeVariant;
  const trad = TRADITION_META[v.traditionAffinity];
  const stats = resolveVariantStats(bp, v);
  const moves = resolveVariantMoves(bp, v);

  const affectedSlotLabel =
    v.behavior.affects === 'passive' ? 'Passive' : bp.moves[v.behavior.affects].inputLabel;

  const statRowsHtml = getStatSpecs(bp)
    .map((s) => {
      const cur = stats[s.key];
      const base = bp.baseStats[s.key];
      const pct = Math.min(100, Math.max(4, (cur / s.max) * 100));
      const basePct = Math.min(98, Math.max(2, (base / s.max) * 100));
      const d = s.deltaFmt(cur, base);
      return `
        <div class="stat-row">
          <span class="stat-name">${s.label}</span>
          <div class="stat-bar-bg">
            <div class="stat-bar-fill" style="width:${pct.toFixed(1)}%"></div>
            <div class="stat-bar-base" style="left:${basePct.toFixed(1)}%" title="Blueprint base: ${s.fmt(base)}"></div>
          </div>
          <span class="stat-val">${s.fmt(cur)}</span>
          <span class="stat-delta ${d.cls}">${d.text}</span>
        </div>
      `;
    })
    .join('');

  const movesHtml = INPUT_SLOT_ORDER.map((slot) => {
    const m = moves[slot];
    const dmgText = m.resolvedDamage > 0 ? `<span><b>${m.resolvedDamage}</b> dmg</span>` : `<span><b>Utility</b></span>`;
    const postText = m.resolvedPosture > 0 ? `<span><b>${m.resolvedPosture}</b> posture</span>` : '';
    const tags = m.properties.map((p) => `<span class="move-tag">${p}</span>`).join('');
    return `
      <div class="move-card${m.modifiedByVariant ? ' modified' : ''}">
        <div class="move-head">
          <span class="move-name">${m.name}</span>
          <span class="move-input">${m.inputLabel}</span>
        </div>
        <p class="move-summary">${m.summary}</p>
        <div class="move-nums">
          ${dmgText}
          ${postText}
          <span><b>${m.startupMs}</b> ms start</span>
          <span><b>${m.recoveryMs}</b> ms rec</span>
          <span><b>${m.staminaCost}</b> prana</span>
          <span><b>${m.rangeM}</b> m</span>
        </div>
        <div class="move-tags">${tags}</div>
      </div>
    `;
  }).join('');

  const meshMetaHtml = activeAsset
    ? `<span>${activeAsset.triangles.toLocaleString()} tris · ${activeAsset.size.x.toFixed(2)}×${activeAsset.size.y.toFixed(2)}×${activeAsset.size.z.toFixed(2)} m</span><span>${v.modelPath}</span>`
    : `<span>Loading GLB…</span><span>${v.modelPath}</span>`;

  inspectorEl.innerHTML = `
    <div class="ins-head">
      <h2>${v.name}</h2>
      <div class="ins-sub">${bp.name} Blueprint · ${v.subtitle}</div>
      <div class="pill-row">
        <span class="pill">${v.rarity}</span>
        <span class="pill" style="border-color:${trad.color};color:${trad.color}">${trad.label}</span>
      </div>
      <p class="lore">${v.lore}</p>
    </div>

    <div class="behavior-box">
      <div class="b-head">
        <span class="b-title">Variant Behavior · ${v.behavior.title}</span>
        <span class="b-slot">${affectedSlotLabel}</span>
      </div>
      <p>${v.behavior.description}</p>
    </div>

    <div>
      <div class="section-label">Stats vs. ${bp.name} Base</div>
      <div class="stat-grid">${statRowsHtml}</div>
    </div>

    <div>
      <div class="section-label">Moves (4 Inputs)</div>
      <div class="move-list">${movesHtml}</div>
    </div>

    <div class="mesh-meta">${meshMetaHtml}</div>
  `;
}

function getKeyboardFocusZone(): 'tab' | 'variant' | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.matches(':focus-visible')) return null;
  if (classTabsEl.contains(active)) return 'tab';
  if (variantListEl.contains(active)) return 'variant';
  return null;
}

function restoreFocus(zone: 'tab' | 'variant' | null): void {
  if (zone === 'tab') {
    classTabsEl.querySelector<HTMLButtonElement>('.class-tab.active')?.focus();
  } else if (zone === 'variant') {
    variantListEl.querySelector<HTMLButtonElement>('.variant-btn.active')?.focus();
  }
}

function selectBlueprint(id: WeaponClassId): void {
  const focusZone = getKeyboardFocusZone();
  activeBlueprint = getBlueprint(id);
  activeVariant = activeBlueprint.variants[0];
  renderClassTabs();
  renderVariantList();
  renderInspector();
  restoreFocus(focusZone);
  void loadVariantModel(activeVariant);
}

function selectVariant(id: string): void {
  const focusZone = getKeyboardFocusZone();
  const found = getVariant(id);
  activeBlueprint = found.blueprint;
  activeVariant = found.variant;
  renderClassTabs();
  renderVariantList();
  renderInspector();
  restoreFocus(focusZone);
  void loadVariantModel(activeVariant);
}

function cycleVariant(delta: number): void {
  const list = activeBlueprint.variants;
  const idx = list.findIndex((v) => v.id === activeVariant.id);
  const next = list[(idx + delta + list.length) % list.length];
  selectVariant(next.id);
}

// ---------------------------------------------------------------------------
// Controls & resize
// ---------------------------------------------------------------------------

wireInput.addEventListener('change', () => applyWireframe(wireInput.checked));
resetCamBtn.addEventListener('click', () => {
  turntable.rotation.y = 0;
  frameCurrent();
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.code === 'Digit1') selectBlueprint('sword');
  else if (e.code === 'Digit2') selectBlueprint('bow');
  else if (e.code === 'Digit3') selectBlueprint('grimoire');
  else if (e.code === 'KeyQ' || e.code === 'ArrowLeft') cycleVariant(-1);
  else if (e.code === 'KeyE' || e.code === 'ArrowRight') cycleVariant(1);
  else if (e.code === 'Space') {
    if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) return;
    e.preventDefault();
    spinInput.checked = !spinInput.checked;
  } else if (e.code === 'KeyR') {
    turntable.rotation.y = 0;
    frameCurrent();
  }
});

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

// Expose deterministic inspection API for scripted verification
declare global {
  interface Window {
    __armory?: {
      selectBlueprint: (id: WeaponClassId) => void;
      selectVariant: (id: string) => Promise<void>;
      setSpin: (on: boolean) => void;
      setAngle: (rad: number) => void;
      getState: () => {
        blueprintId: WeaponClassId;
        variantId: string;
        triangles: number;
        cachedCount: number;
      };
    };
  }
}

window.__armory = {
  selectBlueprint,
  selectVariant: async (id: string) => {
    const found = getVariant(id);
    activeBlueprint = found.blueprint;
    activeVariant = found.variant;
    renderClassTabs();
    renderVariantList();
    renderInspector();
    await loadVariantModel(activeVariant);
  },
  setSpin: (on: boolean) => {
    spinInput.checked = on;
  },
  setAngle: (rad: number) => {
    turntable.rotation.y = rad;
  },
  getState: () => ({
    blueprintId: activeBlueprint.id,
    variantId: activeVariant.id,
    triangles: activeAsset?.triangles ?? 0,
    cachedCount: modelCache.size,
  }),
};

// Initial load
const initialVariant = params.get('variant');
if (initialVariant) {
  try {
    selectVariant(initialVariant);
  } catch {
    selectBlueprint('sword');
  }
} else {
  selectBlueprint('sword');
}

const clock = new THREE.Clock();
function tick(): void {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (spinInput.checked) {
    turntable.rotation.y += dt * 0.45;
  }
  controls.update();
  bloomPass.enabled = bloomInput.checked;
  composer.render();
}
tick();
