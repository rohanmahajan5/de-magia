import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './moves.css';

const GROUPS: [string, string[]][] = [
  ['Attack', ['Punch_Jab', 'Punch_Cross', 'Punch_Enter', 'Sword_Attack', 'Sword_Idle']],
  ['Spell', ['Spell_Simple_Enter', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot', 'Spell_Simple_Exit']],
  ['Dodge and jump', ['Roll', 'Jump_Start', 'Jump_Loop', 'Jump_Land']],
  ['Getting hit', ['Hit_Chest', 'Hit_Head', 'Death01']],
  ['Movement', ['Idle_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop']],
];
const SKIP = new Set(['A_TPose', 'Roll_RM', 'Sword_Attack_RM']);
const label = (n: string) => n.replace(/_Loop$/, '').replace(/01$/, '').replace(/_/g, ' ');

const view = document.getElementById('view')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161b);
scene.fog = new THREE.Fog(0x14161b, 8, 22);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
camera.position.set(2.6, 1.6, 3.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.02;

scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x2a2420, 0.9));
const key = new THREE.DirectionalLight(0xfff0d6, 2.4);
key.position.set(3, 5, 2.5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = key.shadow.camera.bottom = -3;
key.shadow.camera.right = key.shadow.camera.top = 3;
scene.add(key);
const rim = new THREE.DirectionalLight(0x7fa8ff, 1.4);
rim.position.set(-3, 2.5, -3);
scene.add(rim);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(12, 64),
  new THREE.MeshStandardMaterial({ color: 0x22262f, roughness: 0.95 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(24, 24, 0x3a4050, 0x2a2f3a);
grid.position.y = 0.001;
scene.add(grid);

const now = document.getElementById('now')!;
const list = document.getElementById('list')!;
const speed = document.getElementById('speed') as HTMLInputElement;
const speedv = document.getElementById('speedv')!;
const loop = document.getElementById('loop') as HTMLInputElement;
const skel = document.getElementById('skel') as HTMLInputElement;

let mixer: THREE.AnimationMixer | undefined;
let current: THREE.AnimationAction | undefined;
let currentName = '';
const actions = new Map<string, THREE.AnimationAction>();
const buttons = new Map<string, HTMLButtonElement>();

function play(name: string, restart = true): void {
  const next = actions.get(name);
  if (!next) return;
  next.enabled = true;
  next.setLoop(loop.checked ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  next.clampWhenFinished = true;
  if (restart) next.reset();
  next.play();
  if (current && current !== next) current.crossFadeTo(next, 0.15, false);
  current = next;
  currentName = name;
  buttons.forEach((b, n) => b.classList.toggle('on', n === name));
  now.textContent = `${label(name)} · ${next.getClip().duration.toFixed(2)}s`;
}

new GLTFLoader().load(
  '/models/AnimationLibrary_Godot_Standard.gltf',
  (gltf) => {
    const model = gltf.scene;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
      }
    });
    scene.add(model);
    const helper = new THREE.SkeletonHelper(model);
    helper.visible = false;
    scene.add(helper);
    skel.onchange = () => (helper.visible = skel.checked);

    mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip));

    const grouped = new Set(GROUPS.flatMap(([, n]) => n));
    const other = [...actions.keys()].filter((n) => !grouped.has(n) && !SKIP.has(n));
    for (const [title, names] of [...GROUPS, ['Other', other] as [string, string[]]]) {
      const h = document.createElement('h2');
      h.textContent = title;
      list.appendChild(h);
      for (const n of names) {
        if (!actions.has(n)) continue;
        const b = document.createElement('button');
        b.textContent = label(n);
        b.onclick = () => play(n);
        list.appendChild(b);
        buttons.set(n, b);
      }
    }
    play('Idle_Loop');
  },
  undefined,
  (e) => (now.textContent = `Failed to load model: ${String(e)}`)
);

speed.oninput = () => {
  speedv.textContent = `${Number(speed.value).toFixed(1)}×`;
};
loop.onchange = () => play(currentName);
document.getElementById('replay')!.onclick = () => play(currentName);

function resize(): void {
  const w = view.clientWidth;
  const h = view.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  mixer?.update(clock.getDelta() * Number(speed.value));
  controls.update();
  renderer.render(scene, camera);
});
