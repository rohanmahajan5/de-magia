import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { CHARACTERS, WEAPONS, type CharDef, type WeaponDef } from './roster';
import { RIG_MAPS, UAL_MAP, RigPose, resolveBones, retarget, toTPose, CANON } from './retarget';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const TARGET_HEIGHT = 1.7;

// ---------- stage ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 200);
camera.position.set(1.6, 1.5, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.52;

// Daylight stage: clear blue-to-cream sky, warm key, cool fill (see NOTES.md for the reference images this follows).
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(90, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color('#4f9df0') }, mid: { value: new THREE.Color('#bfe3ff') }, low: { value: new THREE.Color('#fff3d6') } },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 p; uniform vec3 top, mid, low; void main(){ float h = p.y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.55)) : mix(mid, low, clamp(-h * 6.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }',
  }),
);
scene.add(sky);
scene.add(new THREE.HemisphereLight('#dff0ff', '#b9c79a', 1.5));
const sun = new THREE.DirectionalLight('#fff1d2', 2.6);
sun.position.set(3.5, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -4;
sun.shadow.camera.right = sun.shadow.camera.top = 4;
sun.shadow.bias = -0.0005;
scene.add(sun);
const rim = new THREE.DirectionalLight('#9fd0ff', 1.1);
rim.position.set(-4, 3, -4);
scene.add(rim);

function glyphTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9efe0';
  g.fillRect(0, 0, 1024, 1024);
  g.translate(512, 512);
  g.strokeStyle = 'rgba(214, 170, 70, 0.75)';
  for (const [r, w] of [[430, 6], [400, 2], [250, 3], [120, 2]] as const) { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
  g.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath(); g.moveTo(Math.cos(a) * 250, Math.sin(a) * 250); g.lineTo(Math.cos(a) * 400, Math.sin(a) * 400); g.stroke();
  }
  g.strokeStyle = 'rgba(90, 150, 230, 0.6)';
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + k * Math.PI; g.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); }
    g.closePath(); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const ground = new THREE.Mesh(new THREE.CircleGeometry(4.5, 96), new THREE.MeshStandardMaterial({ map: glyphTexture(), roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------- loading ----------
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

interface Loaded {
  def: CharDef;
  root: THREE.Group;
  vrm?: VRM;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  pose?: RigPose;
  matched: number;
  height: number;
  props: THREE.Object3D[];
  tris: number;
}

function skinnedBounds(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!(m as THREE.Mesh).isMesh || !m.visible) return;
    if (m.isSkinnedMesh) { m.computeBoundingBox(); tmp.copy(m.boundingBox!); }
    else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); tmp.copy(m.geometry.boundingBox!); }
    box.union(tmp.applyMatrix4(m.matrixWorld));
  });
  return box;
}

function prepMeshes(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(tris);
}

async function loadCharacter(def: CharDef): Promise<Loaded> {
  const gltf = await loader.loadAsync(def.url);
  const vrm = gltf.userData.vrm as VRM | undefined;
  const model = vrm ? vrm.scene : gltf.scene;
  if (vrm) {
    VRMUtils.rotateVRM0(vrm);
    vrm.humanoid.autoUpdateHumanBones = false; // we drive the raw bones directly
  }
  const root = new THREE.Group();
  root.add(model);
  if (def.yaw) model.rotation.y += def.yaw;
  const props: THREE.Object3D[] = [];
  if (def.hideUnder) {
    model.traverse((o) => { if (def.hideUnder!.test(o.name)) o.children.forEach((c) => props.push(c)); });
    props.forEach((p) => (p.visible = false));
  }
  const tris = prepMeshes(model);
  const box = skinnedBounds(root);
  const size = box.getSize(new THREE.Vector3());
  const humanoid = !!def.rig;
  const s = def.scale ?? (humanoid ? TARGET_HEIGHT / size.y : 2.2 / Math.max(size.x, size.y, size.z));
  model.scale.multiplyScalar(s);
  model.position.x -= ((box.min.x + box.max.x) / 2) * s;
  model.position.z -= ((box.min.z + box.max.z) / 2) * s;
  model.position.y -= box.min.y * s;

  let pose: RigPose | undefined;
  let matched = 0;
  if (def.rig) {
    let bones: Map<string, THREE.Object3D>;
    if (vrm) {
      bones = new Map();
      for (const c of CANON) { const b = vrm.humanoid.getRawBoneNode(c as never); if (b) bones.set(c, b); }
    } else {
      bones = resolveBones(model, def.rig === 'ual' ? UAL_MAP : RIG_MAPS[def.rig]);
    }
    matched = bones.size;
    if (bones.has('hips')) { toTPose(root, bones); pose = new RigPose(root, bones); }
  }
  return { def, root, vrm, mixer: new THREE.AnimationMixer(model), clips: gltf.animations, pose, matched, height: size.y * s, props, tris };
}

// Normalise any weapon file: longest axis becomes +Y, grip point at the origin, scaled to a fixed length.
async function loadWeapon(def: WeaponDef): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(def.url);
  const inner = gltf.scene;
  prepMeshes(inner);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
  const align = new THREE.Group();
  inner.position.sub(centre);
  align.add(inner);
  if (axis === 'x') align.rotation.z = Math.PI / 2;
  if (axis === 'z') align.rotation.x = -Math.PI / 2;
  const flip = new THREE.Group();
  flip.add(align);
  if (def.flip) flip.rotation.x = Math.PI;
  flip.rotation.y = def.roll ?? 0;
  const len = size[axis];
  const holder = new THREE.Group();
  flip.scale.setScalar(def.length / len);
  flip.position.y = def.length * (0.5 - def.grip);
  holder.add(flip);
  return holder;
}

// ---------- state ----------
let current: Loaded | undefined;
let weapon: THREE.Group | undefined;
let weaponDef: WeaponDef | undefined;
let action: THREE.AnimationAction | undefined;
let srcAction: THREE.AnimationAction | undefined;
let token = 0;

const UAL_DEF = CHARACTERS.find((c) => c.id === 'ual')!;
const source = await loadCharacter(UAL_DEF);
source.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = new THREE.MeshStandardMaterial({ color: '#7fb6ff', transparent: true, opacity: 0.35 }); m.castShadow = false; } });
source.root.position.x = 1.4;
source.root.visible = false;
scene.add(source.root);
const srcPose = source.pose!;
const UAL_CLIPS = source.clips.map((c) => c.name).sort();

const charSel = $<HTMLSelectElement>('char');
const weaponSel = $<HTMLSelectElement>('weapon');
const modeSel = $<HTMLSelectElement>('mode');
const clipSel = $<HTMLSelectElement>('clip');
const status = $('status');

for (const group of [...new Set(CHARACTERS.map((c) => c.group))]) {
  const og = document.createElement('optgroup');
  og.label = group;
  for (const c of CHARACTERS.filter((x) => x.group === group)) og.appendChild(new Option(c.name + (c.committed ? '' : '  (remote)'), c.id));
  charSel.appendChild(og);
}
weaponSel.appendChild(new Option('(empty hand)', ''));
for (const w of WEAPONS) weaponSel.appendChild(new Option(w.name, w.id));

let urlClip = params.get('a');
function fillClips(): void {
  if (!current) return;
  const names = modeSel.value === 'ual' ? UAL_CLIPS : modeSel.value === 'own' ? current.clips.map((c) => c.name) : [];
  const keep = clipSel.value;
  clipSel.replaceChildren(...names.map((n) => new Option(n, n)));
  const want = urlClip ?? keep;
  urlClip = null;
  const def = modeSel.value === 'ual' ? (weaponDef ? 'Sword_Idle' : 'Spell_Simple_Idle_Loop') : names.find((n) => n === current!.def.defaultOwnClip || n.endsWith('|' + current!.def.defaultOwnClip)) ?? names.find((n) => /idle/i.test(n)) ?? names[0];
  clipSel.value = names.includes(want) ? want : names.includes(def ?? '') ? def! : names[0] ?? '';
  clipSel.disabled = names.length === 0;
}

function playClip(): void {
  if (!current) return;
  action?.stop(); srcAction?.stop();
  action = srcAction = undefined;
  current.mixer.stopAllAction();
  current.pose?.resetToRest();
  srcPose.resetToRest();
  if (modeSel.value === 'ual') {
    const clip = source.clips.find((c) => c.name === clipSel.value);
    if (clip) srcAction = source.mixer.clipAction(clip).reset().play();
  } else if (modeSel.value === 'own') {
    const clip = current.clips.find((c) => c.name === clipSel.value);
    if (clip) action = current.mixer.clipAction(clip).reset().play();
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
function attachWeapon(): void {
  weapon?.removeFromParent();
  if (!weapon || !current?.pose) return;
  const hand = current.pose.bones.get('rightHand');
  const fore = current.pose.bones.get('rightLowerArm');
  if (!hand || !fore) return;
  // Place it in the rest pose (arms out, palms down): grip just past the wrist, blade pointing forward.
  current.mixer.stopAllAction();
  current.pose.resetToRest();
  current.root.updateWorldMatrix(true, true);
  hand.getWorldPosition(_a);
  fore.getWorldPosition(_b);
  const dir = _a.clone().sub(_b).normalize();
  const k = current.height / TARGET_HEIGHT;
  weapon.position.copy(_a).addScaledVector(dir, 0.085 * k).add(new THREE.Vector3(0, -0.02 * k, 0));
  weapon.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
  weapon.scale.setScalar(k);
  scene.add(weapon);
  hand.attach(weapon);
}

async function selectWeapon(id: string): Promise<void> {
  weaponDef = WEAPONS.find((w) => w.id === id);
  if (weapon) { weapon.removeFromParent(); VRMUtils.deepDispose(weapon); }
  weapon = undefined;
  if (weaponDef) {
    try { weapon = await loadWeapon(weaponDef); } catch (e) { status.textContent = `weapon failed: ${(e as Error).message}`; }
  }
  attachWeapon();
  fillClips();
  playClip();
  showInfo();
}

async function selectCharacter(id: string): Promise<void> {
  const def = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
  const my = ++token;
  status.textContent = `loading ${def.name}`;
  let next: Loaded;
  try { next = await loadCharacter(def); } catch (e) {
    if (my === token) status.textContent = `FAILED to load ${def.name}: ${(e as Error).message}`;
    console.error('load failed', def.id, e);
    return;
  }
  if (my !== token) return;
  if (current) {
    weapon?.removeFromParent();
    scene.remove(current.root);
    current.mixer.stopAllAction();
    VRMUtils.deepDispose(current.root);
  }
  current = next;
  scene.add(next.root);
  ($('props') as HTMLInputElement).checked = false;
  const canRetarget = !!next.pose && def.id !== 'ual';
  (modeSel.options[0] as HTMLOptionElement).disabled = !canRetarget;
  (modeSel.options[1] as HTMLOptionElement).disabled = next.clips.length === 0;
  const wantMode = params.get('m');
  modeSel.value = wantMode && !(modeSel.querySelector(`option[value=${wantMode}]`) as HTMLOptionElement)?.disabled ? wantMode : canRetarget ? 'ual' : next.clips.length ? 'own' : 'rest';
  attachWeapon();
  fillClips();
  playClip();
  showInfo();
  frame();
  status.textContent = `${def.name} ready`;
  document.title = `ready:${def.id}`;
}

function showInfo(): void {
  if (!current) return;
  const d = current.def;
  const v = (x: string) => `<span class="tag ${x === '?' ? 'q' : x}">${x}</span>`;
  const w = weaponDef;
  $('info').innerHTML = `<h1>${d.name} ${v(d.verdict)}</h1>
    <dl>
      <dt>Source</dt><dd><a href="${d.sourceUrl}" target="_blank" rel="noreferrer">${d.source}</a></dd>
      <dt>Licence</dt><dd>${d.licence}${d.committed ? '' : ' — not committed, loaded from upstream'}</dd>
      <dt>Rig</dt><dd>${d.rig ?? 'not humanoid / no map'}${d.rig ? `, ${current.matched}/${CANON.length} bones mapped` : ''}</dd>
      <dt>Mesh</dt><dd>${current.tris.toLocaleString()} triangles, ${current.clips.length} own clips</dd>
      <dt>Notes</dt><dd>${d.notes}</dd>
    </dl>${w ? `<h1 style="margin-top:10px">${w.name} ${v(w.verdict)}</h1>
    <dl><dt>Source</dt><dd><a href="${w.sourceUrl}" target="_blank" rel="noreferrer">${w.source}</a></dd><dt>Licence</dt><dd>${w.licence}</dd><dt>Notes</dt><dd>${w.notes}</dd></dl>` : ''}`;
}

function frame(): void {
  if (!current) return;
  const box = skinnedBounds(current.root);
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.8);
  const dist = (r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 0.95;
  const az = THREE.MathUtils.degToRad(Number(params.get('az') ?? 24));
  controls.target.copy(c);
  camera.position.set(c.x + Math.sin(az) * dist, c.y + dist * 0.12, c.z + Math.cos(az) * dist);
}

// ---------- UI ----------
charSel.onchange = () => selectCharacter(charSel.value);
weaponSel.onchange = () => selectWeapon(weaponSel.value);
modeSel.onchange = () => { fillClips(); playClip(); };
clipSel.onchange = () => playClip();
$('frame').onclick = frame;
($('props') as HTMLInputElement).onchange = (e) => current?.props.forEach((p) => (p.visible = (e.target as HTMLInputElement).checked));
($('ghost') as HTMLInputElement).onchange = (e) => (source.root.visible = (e.target as HTMLInputElement).checked);
const step = (sel: HTMLSelectElement, d: number) => { sel.selectedIndex = (sel.selectedIndex + d + sel.options.length) % sel.options.length; sel.onchange!(new Event('change')); };
addEventListener('keydown', (e) => {
  if (e.key === ']') step(charSel, 1);
  if (e.key === '[') step(charSel, -1);
  if (e.key === '.') step(weaponSel, 1);
  if (e.key === ',') step(weaponSel, -1);
});
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
if (params.has('ui') && params.get('ui') === '0') for (const id of ['controls', 'status', 'info']) $(id).style.display = 'none';

charSel.value = params.get('c') ?? 'vroid-vivi';
weaponSel.value = params.get('w') ?? 'ph-katana';
weaponDef = WEAPONS.find((w) => w.id === weaponSel.value);
if (weaponDef) weapon = await loadWeapon(weaponDef).catch(() => undefined);
await selectCharacter(charSel.value);

const clock = new THREE.Clock();
const freeze = params.get('t');
renderer.setAnimationLoop(() => {
  let dt = Math.min(clock.getDelta(), 0.05) * Number(($('speed') as HTMLInputElement).value);
  if (freeze !== null) { dt = 0; if (srcAction) srcAction.time = Number(freeze); if (action) action.time = Number(freeze); }
  source.mixer.update(dt);
  if (current) {
    current.mixer.update(dt);
    if (srcAction && current.pose) retarget(srcPose, current.pose);
    current.vrm?.update(dt);
  }
  controls.autoRotate = ($('spin') as HTMLInputElement).checked;
  controls.update();
  renderer.render(scene, camera);
});
