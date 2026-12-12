import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CATEGORIES, ENTRIES, SOURCES, bandaiUrl, type Entry, type SourceId, type Verdict } from './catalog';
import { BANDAI_MAP, CMU_MAP, KAYKIT_MAP, renameUal2Clip, retargetClip } from './retarget';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('view');
const status = $('status');

// ---------- scene: bright daylight, readable silhouette ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
camera.position.set(2.6, 1.7, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.52;

{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3f8fe8'); grad.addColorStop(0.55, '#9fd0ff'); grad.addColorStop(1, '#f3f6e6');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}
scene.fog = new THREE.Fog('#dcecf5', 30, 90);
scene.add(new THREE.HemisphereLight('#eaf4ff', '#a9c488', 1.1));
const sun = new THREE.DirectionalLight('#fff3d6', 2.0);
sun.position.set(4, 8, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
scene.add(sun, sun.target);

{
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8fc56a'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3; g.strokeRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.moveTo(0, i * 128); g.lineTo(512, i * 128); g.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(60, 60);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // forward arrow (+Z is the character's facing) so strafes/backsteps can be judged
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 3), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  arrow.rotation.x = Math.PI / 2; arrow.position.set(0, 0.02, 1.6); arrow.scale.y = 1; scene.add(arrow);
}

// ---------- character ----------
const gltfLoader = new GLTFLoader();
const bvhLoader = new BVHLoader();
const clipPool = new Map<string, THREE.AnimationClip>();
let hero!: THREE.Object3D;      // animated, visible
let heroRest!: THREE.Object3D;  // never animated, used as retarget reference
let mixer!: THREE.AnimationMixer;
let skelHelper!: THREE.SkeletonHelper;
const bone = (n: string) => hero.getObjectByName(n)!;

const FINGERS = ['thumb', 'f_index', 'f_middle', 'f_ring', 'f_pinky'];
// curl per finger [thumb, index, middle, ring, pinky], 0 = straight, 1 = closed
const MUDRAS: Record<string, number[]> = {
  open: [0, 0, 0, 0, 0],
  sword: [0.75, 0, 0, 1, 1],
  jnana: [0.55, 0.62, 0.05, 0.05, 0.05],
  fist: [0.7, 1, 1, 1, 1],
  karana: [0.8, 0, 1, 1, 0],
};
const curl = [0, 0, 0, 0, 0];
const qTmp = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
function applyMudra(name: string, t: number, dt: number) {
  let want = MUDRAS[name];
  if (name === 'cycle') want = MUDRAS[['sword', 'jnana', 'karana', 'fist'][Math.floor(t / 0.6) % 4]];
  const k = 1 - Math.exp(-dt * 18);
  for (let f = 0; f < 5; f++) {
    curl[f] += (want[f] - curl[f]) * k;
    for (const side of ['L', 'R']) for (let j = 1; j <= 3; j++) {
      const b = hero.getObjectByName(`DEF-${FINGERS[f]}0${j}${side}`);
      if (!b) continue;
      const amt = curl[f] * (f === 0 ? 0.6 : j === 1 ? 1.25 : 1.45);
      b.quaternion.copy(b.userData.restQ).multiply(qTmp.setFromAxisAngle(X, amt));
    }
  }
}

// sword prop + swing trail, hand glow
const sword = new THREE.Group();
const tipLocal = new THREE.Vector3(0, 0, 0), baseLocal = new THREE.Vector3();
{
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.9, 0.012), new THREE.MeshStandardMaterial({ color: '#eef4ff', metalness: 0.7, roughness: 0.25, emissive: '#7fb8ff', emissiveIntensity: 0.25 }));
  blade.position.y = 0.55;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.035), new THREE.MeshStandardMaterial({ color: '#e0b84a', metalness: 0.8, roughness: 0.3 }));
  guard.position.y = 0.1;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2), new THREE.MeshStandardMaterial({ color: '#5a3d2b' }));
  blade.castShadow = guard.castShadow = true;
  sword.add(blade, guard, grip);
  tipLocal.set(0, 1.0, 0); baseLocal.set(0, 0.15, 0);
}
const TRAIL = 22;
const trailGeo = new THREE.BufferGeometry();
const trailPos = new Float32Array(TRAIL * 2 * 3), trailA = new Float32Array(TRAIL * 2);
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
trailGeo.setAttribute('alpha', new THREE.BufferAttribute(trailA, 1));
{
  const idx: number[] = [];
  for (let i = 0; i < TRAIL - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  trailGeo.setIndex(idx);
}
const trail = new THREE.Mesh(trailGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { color: { value: new THREE.Color('#bfe6ff') } },
  vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 color; varying float vA; void main(){ gl_FragColor = vec4(color, vA * 0.45); }',
}));
trail.frustumCulled = false;
scene.add(trail);
const trailPts: { a: THREE.Vector3; b: THREE.Vector3; s: number }[] = [];

function glowSprite(color: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, '#ffffff'); r.addColorStop(0.25, color); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.setScalar(0.34);
  return s;
}
const glowR = glowSprite('#6fb6ff'), glowL = glowSprite('#ffd36f');

// ---------- source loading ----------
interface Src { root: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; ref?: THREE.AnimationClip }
const srcCache = new Map<string, Promise<Src>>();

function stashRest(root: THREE.Object3D) {
  root.traverse((o) => { o.userData.restQ = o.quaternion.clone(); o.userData.restP = o.position.clone(); });
}
function loadKaykit(pack: string): Promise<Src> {
  return gltfLoader.loadAsync(`/animsets/kaykit/Rig_Medium_${pack}.glb`).then((g) => {
    stashRest(g.scene);
    const clips = new Map(g.animations.map((c) => [c.name, c]));
    return { root: g.scene, clips, ref: clips.get('T-Pose') };
  });
}
function loadBvh(url: string, name: string): Promise<Src> {
  return bvhLoader.loadAsync(url).then((r) => {
    const root = new THREE.Group();
    root.add(r.skeleton.bones[0]);
    stashRest(root);
    // BVH rest pose = all rotations identity; build an explicit reference clip is unnecessary
    r.skeleton.bones.forEach((b) => b.userData.restQ.identity());
    return { root, clips: new Map([[name, r.clip]]) };
  });
}
function source(e: Entry): Promise<Src> {
  const key = `${e.src}:${e.file}`;
  if (!srcCache.has(key)) {
    srcCache.set(key, e.src === 'kaykit' ? loadKaykit(e.file!) : e.src === 'cmu' ? loadBvh(`/animsets/cmu/${e.file}.bvh`, e.file!) : loadBvh(bandaiUrl(e.file!), e.file!));
  }
  return srcCache.get(key)!;
}
async function resolveClips(e: Entry): Promise<THREE.AnimationClip[]> {
  const out: THREE.AnimationClip[] = [];
  for (const name of e.clips) {
    const key = e.src === 'kaykit' || e.src === 'cmu' || e.src === 'bandai' ? `${e.src}:${name}:${e.range ?? ''}` : name;
    if (!clipPool.has(key)) {
      const s = await source(e);
      const map = e.src === 'kaykit' ? KAYKIT_MAP : e.src === 'cmu' ? CMU_MAP : BANDAI_MAP;
      clipPool.set(key, retargetClip(heroRest, s.root, s.clips.get(name)!, map, key, { refClip: s.ref, start: e.range?.[0], end: e.range?.[1], refTime: e.src === 'bandai' ? 0 : undefined, armAdduct: e.src === 'kaykit' ? 40 : 0 }));
    }
    out.push(clipPool.get(key)!);
  }
  return out;
}

// ---------- source rig shown beside the hero ----------
const ghost = new THREE.Group();
ghost.position.set(-1.5, 0, 0);
scene.add(ghost);
let ghostMixer: THREE.AnimationMixer | null = null;
let ghostHelper: THREE.SkeletonHelper | null = null;
let ghostActions: THREE.AnimationAction[] = [];
async function setupGhost(e: Entry, my: number) {
  ghost.clear(); ghostMixer = null; ghostActions = [];
  if (ghostHelper) { scene.remove(ghostHelper); ghostHelper.dispose(); ghostHelper = null; }
  if (e.src !== 'kaykit' && e.src !== 'cmu' && e.src !== 'bandai') return;
  const s = await source(e);
  if (my !== token) return;
  s.root.removeFromParent();
  const box = new THREE.Box3();
  const pm = new THREE.AnimationMixer(s.root);
  pm.clipAction(s.clips.get(e.clips[0])!).play(); pm.setTime(e.range?.[0] ?? 0);
  s.root.updateMatrixWorld(true);
  s.root.traverse((o) => { if ((o as THREE.Bone).isBone) box.expandByPoint(o.getWorldPosition(new THREE.Vector3())); });
  const hip0 = s.root.getObjectByName(e.src === 'kaykit' ? 'hips' : 'Hips')!.getWorldPosition(new THREE.Vector3());
  pm.stopAllAction(); pm.uncacheRoot(s.root);
  const holder = new THREE.Group();
  if (e.src === 'kaykit') holder.scale.setScalar(0.7);
  else {
    const k = 1.6 / Math.max(box.max.y - box.min.y, 1e-3);
    holder.scale.setScalar(k);
    holder.position.set(-hip0.x * k, -box.min.y * k, -hip0.z * k);
    const h = new THREE.SkeletonHelper(s.root);
    ghostHelper = h; scene.add(h);
  }
  s.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  holder.add(s.root); ghost.add(holder);
  ghostMixer = new THREE.AnimationMixer(s.root);
  ghostActions = e.clips.map((n) => ghostMixer!.clipAction(s.clips.get(n)!));
}
function syncGhost() {
  if (!ghostMixer || !ghostActions.length) return;
  ghost.visible = $<HTMLInputElement>('ghost').checked;
  if (ghostHelper) ghostHelper.visible = ghost.visible;
  const a = ghostActions[Math.min(seqIdx, ghostActions.length - 1)];
  for (const g of ghostActions) if (g !== a) g.stop();
  a.play();
  a.time = Math.min((current?.range?.[0] ?? 0) + seq[seqIdx].time, a.getClip().duration - 1e-3);
  ghostMixer.update(0);
}

// ---------- playback ----------
let current: Entry | null = null;
let seq: THREE.AnimationAction[] = [];
let seqIdx = 0;
let playing = true;
let token = 0;
let localT = 0;
const total = () => seq.reduce((a, s) => a + s.getClip().duration, 0);

function startSeq(i: number, fade = 0.12) {
  const prev = seq[seqIdx];
  seqIdx = i;
  const a = seq[i];
  a.reset(); a.enabled = true; a.setEffectiveWeight(1);
  const single = seq.length === 1;
  a.setLoop(single && current!.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  a.clampWhenFinished = true;
  a.play();
  if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
}

async function select(e: Entry) {
  const my = ++token;
  current = e;
  location.hash = e.id;
  document.querySelectorAll('.item').forEach((n) => n.classList.toggle('on', (n as HTMLElement).dataset.id === e.id));
  renderInfo(e);
  status.textContent = 'loading / retargeting…';
  let clips: THREE.AnimationClip[];
  try { clips = await resolveClips(e); } catch (err) { status.textContent = `failed: ${(err as Error).message}`; return; }
  if (my !== token) return;
  await setupGhost(e, my);
  if (my !== token) return;
  mixer.stopAllAction();
  hero.position.set(0, 0, 0);
  seq = clips.map((c) => mixer.clipAction(c));
  seqIdx = 0; localT = 0; holdT = 0;
  trailPts.length = 0;
  sword.visible = !!e.sword;
  startSeq(0, 0);
  status.textContent = `${clips.length > 1 ? clips.length + ' clips, ' : ''}${total().toFixed(2)} s`;
  $<HTMLInputElement>('scrub').value = '0';
}

let holdT = 0;
function advance(dt: number) {
  if (!seq.length) return;
  mixer.update(dt);
  localT += dt;
  const a = seq[seqIdx];
  const d = a.getClip().duration;
  const isLast = seqIdx === seq.length - 1;
  const cut = seq.length > 1 && !isLast ? d - 0.1 : d; // chains cancel slightly early, like an input buffer
  if (seq.length === 1 && current!.loop) return;
  if (a.time >= cut - 1e-3) {
    if (!isLast) startSeq(seqIdx + 1);
    else { holdT += dt; if (holdT > 0.5) { holdT = 0; localT = 0; mixer.stopAllAction(); startSeq(0, 0); } }
  }
}

// ---------- UI ----------
const shown: Record<Verdict, boolean> = { keep: true, maybe: true, drop: true };
function buildList() {
  const f = $('filters');
  (['keep', 'maybe', 'drop'] as Verdict[]).forEach((v) => {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" checked> <span class="tag ${v}">${v}</span> ${ENTRIES.filter((e) => e.verdict === v).length}`;
    l.querySelector('input')!.onchange = (ev) => { shown[v] = (ev.target as HTMLInputElement).checked; applyFilter(); };
    f.appendChild(l);
  });
  const groups = $('groups');
  for (const cat of CATEGORIES) {
    const items = ENTRIES.filter((e) => e.cat === cat);
    const d = document.createElement('details'); d.open = true;
    d.innerHTML = `<summary>${cat} <span>(${items.length})</span></summary>`;
    for (const e of items) {
      const b = document.createElement('button');
      b.className = 'item'; b.dataset.id = e.id; b.dataset.v = e.verdict;
      b.innerHTML = `<span class="tag ${e.verdict}">${e.verdict}</span><span class="src">${e.src.toUpperCase()}</span><span>${e.label}</span>`;
      b.onclick = () => select(e);
      d.appendChild(b);
    }
    groups.appendChild(d);
  }
}
function applyFilter() {
  document.querySelectorAll<HTMLElement>('.item').forEach((n) => { n.style.display = shown[n.dataset.v as Verdict] ? '' : 'none'; });
}
function renderInfo(e: Entry) {
  const s = SOURCES[e.src as SourceId];
  $('info').innerHTML = `<h2>${e.label}</h2>
    <p><span class="tag ${e.verdict}">${e.verdict}</span> ${e.why}</p>
    <p><b>Source:</b> <a href="${s.url}" target="_blank" rel="noopener">${s.label}</a><br><b>Licence:</b> ${s.licence}<br><b>On this character:</b> ${s.how}</p>
    <p><b>Clips:</b> ${e.clips.join(' → ')}</p>`;
}
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; };
$<HTMLInputElement>('speed').oninput = (ev) => { $('speedv').textContent = Number((ev.target as HTMLInputElement).value).toFixed(2); };
$<HTMLInputElement>('skel').onchange = (ev) => { skelHelper.visible = (ev.target as HTMLInputElement).checked; };
$<HTMLInputElement>('scrub').oninput = (ev) => {
  playing = false; $('play').textContent = 'Play';
  seek(Number((ev.target as HTMLInputElement).value) * total());
};
function seek(t: number) {
  if (!seq.length) return;
  mixer.stopAllAction();
  let i = 0, acc = 0;
  while (i < seq.length - 1 && t > acc + seq[i].getClip().duration) { acc += seq[i].getClip().duration; i++; }
  seqIdx = i; startSeq(i, 0); trailPts.length = 0;
  $('time').textContent = t.toFixed(2);
  seq[i].time = Math.min(t - acc, seq[i].getClip().duration - 1e-3);
  mixer.update(0);
  localT = t;
}
addEventListener('keydown', (ev) => {
  if (ev.key === ' ') { $('play').click(); ev.preventDefault(); }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    const vis = ENTRIES.filter((e) => (document.querySelector(`.item[data-id="${e.id}"]`) as HTMLElement | null)?.offsetParent);
    if (!vis.length) return;
    const i = current ? vis.indexOf(current) : -1;
    const d = ev.key === 'ArrowDown' ? 1 : -1;
    const n = vis[i < 0 ? (d > 0 ? 0 : vis.length - 1) : (i + d + vis.length) % vis.length];
    select(n); document.querySelector(`.item[data-id="${n.id}"]`)?.scrollIntoView({ block: 'nearest' });
    ev.preventDefault();
  }
});

// ---------- loop ----------
const clock = new THREE.Clock();
const hipsW = new THREE.Vector3(), follow = new THREE.Vector3(0, 1, 0), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function frame() {
  requestAnimationFrame(frame);
  const raw = Math.min(clock.getDelta(), 0.05);
  const dt = playing ? raw * Number($<HTMLInputElement>('speed').value) : 0;
  if (hero) {
    advance(dt);
    if (current?.mudra) applyMudra(current.mudra, localT, Math.max(dt, playing ? 0 : 1));
    syncGhost();
    hero.updateMatrixWorld(true);
    bone('DEF-hips').getWorldPosition(hipsW);
    if ($<HTMLInputElement>('follow').checked) {
      v1.set(hipsW.x, 1, hipsW.z).sub(follow).multiplyScalar(1 - Math.exp(-raw * 6));
      follow.add(v1); camera.position.add(v1); controls.target.copy(follow);
    }
    sun.target.position.set(hipsW.x, 0, hipsW.z); sun.position.set(hipsW.x + 4, 8, hipsW.z + 5);
    const fx = $<HTMLInputElement>('fx').checked;
    // sword trail
    trail.visible = fx && sword.visible;
    if (sword.visible && dt > 0) {
      const a = sword.localToWorld(v1.copy(baseLocal)).clone(), b = sword.localToWorld(v2.copy(tipLocal)).clone();
      const last = trailPts[0];
      const speed = last ? b.distanceTo(last.b) / Math.max(dt, 1e-3) : 0;
      if (speed > 60) trailPts.length = 0;
      trailPts.unshift({ a, b, s: THREE.MathUtils.smoothstep(speed, 3, 9) });
      if (trailPts.length > TRAIL) trailPts.pop();
    }
    for (let i = 0; i < TRAIL; i++) {
      const p = trailPts[Math.min(i, trailPts.length - 1)];
      if (!p) { trailA[i * 2 + 1] = 0; continue; }
      p.a.toArray(trailPos, i * 6); p.b.toArray(trailPos, i * 6 + 3);
      const fade = (1 - i / (TRAIL - 1)) * p.s;
      trailA[i * 2] = 0; trailA[i * 2 + 1] = fade;
    }
    trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.alpha.needsUpdate = true;
    const casting = fx && !!current && (current.cat === 'Spell casting' || current.cat === 'Hand seals (mudra layer)');
    glowR.visible = casting; glowL.visible = casting;
    const pulse = 0.3 + 0.06 * Math.sin(performance.now() * 0.008);
    glowR.scale.setScalar(pulse); glowL.scale.setScalar(pulse);
    if (playing && seq.length) {
      const before = seq.slice(0, seqIdx).reduce((a, s) => a + s.getClip().duration, 0);
      const t = before + seq[seqIdx].time;
      $<HTMLInputElement>('scrub').value = String(t / Math.max(total(), 1e-3));
      $('time').textContent = t.toFixed(2);
    }
  }
  controls.update();
  renderer.render(scene, camera);
}

async function init() {
  buildList();
  resize();
  frame();
  status.textContent = 'loading mannequin…';
  const [g1, g2] = await Promise.all([
    gltfLoader.loadAsync('/models/AnimationLibrary_Godot_Standard.gltf'),
    gltfLoader.loadAsync('/animsets/ual2/UAL2_Standard.glb'),
  ]);
  hero = g1.scene;
  const toon = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
  toon.needsUpdate = true;
  hero.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      m.castShadow = true; m.frustumCulled = false;
      const old = m.material as THREE.MeshStandardMaterial;
      m.material = new THREE.MeshToonMaterial({ color: '#f4dcc0', map: old.map ?? null, gradientMap: toon });
    }
  });
  stashRest(hero);
  heroRest = SkeletonUtils.clone(hero);
  stashRest(heroRest);
  scene.add(hero);
  mixer = new THREE.AnimationMixer(hero);
  skelHelper = new THREE.SkeletonHelper(hero); skelHelper.visible = false; scene.add(skelHelper);
  for (const c of g1.animations) clipPool.set(c.name, c);
  for (const c of g2.animations) if (!clipPool.has(c.name)) clipPool.set(c.name, renameUal2Clip(c));

  // sword in right hand: UAL hand bone +Y runs along the fingers; the grip crosses the palm
  const hand = bone('DEF-handR');
  sword.rotation.set(Math.PI / 2, 0, 0);
  sword.position.set(0, 0.09, 0.03);
  hand.add(sword); sword.visible = false;
  bone('DEF-handR').add(glowR); glowR.position.set(0, 0.12, 0);
  bone('DEF-handL').add(glowL); glowL.position.set(0, 0.12, 0);
  glowR.visible = glowL.visible = false;

  const first = ENTRIES.find((e) => e.id === location.hash.slice(1)) ?? ENTRIES.find((e) => e.id === 'ual2-sword-chain')!;
  await select(first);
  Object.assign(window, { __lab: { select: (id: string) => select(ENTRIES.find((e) => e.id === id)!), seek, pause: () => { playing = false; }, play: () => { playing = true; }, camera, controls, ENTRIES, hero } });
}
init();
