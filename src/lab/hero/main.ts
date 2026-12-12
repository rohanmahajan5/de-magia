/// <reference types="vite/client" />
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Retargeter } from '../styles/retarget';
import { HEROES, loadHero, type Hero } from './hero';
import './style.css';

const ANIMS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Sword_Idle', 'Sword_Attack', 'Spell_Simple_Idle_Loop',
  'Spell_Simple_Shoot', 'Punch_Jab', 'Roll', 'Jump_Loop', 'Dance_Loop', 'A_TPose'];

const params = new URLSearchParams(location.search);
if (params.has('shot')) document.body.classList.add('shot');

const stage = document.getElementById('stage')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbcd3ea);
scene.fog = new THREE.Fog(0xbcd3ea, 9, 22);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight(0xfff4e6, 0x9aa6c8, 0.95));
const sun = new THREE.DirectionalLight(0xfff1d8, 1.9);
sun.position.set(2.5, 5, 3.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -0.5, near: 0.5, far: 12 });
sun.shadow.bias = -0.0005;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0xcfdcc4, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 0.93, 64), new THREE.MeshBasicMaterial({ color: 0xd9a441 }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002;
scene.add(ring);

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const dist = Number(params.get('dist') ?? 4.6);
const yaw0 = Number(params.get('yaw') ?? 0.35);
const ty = Number(params.get('ty') ?? 0.9);
controls.target.set(0, ty, 0);
camera.position.set(Math.sin(yaw0) * dist, ty + 0.25, Math.cos(yaw0) * dist);
controls.minDistance = 0.8; controls.maxDistance = 9;

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const loader = new GLTFLoader();

async function main() {
  const [ual, staffGltf, ...heroes] = await Promise.all([
    loader.loadAsync('/models/AnimationLibrary_Godot_Standard.gltf'),
    loader.loadAsync('/inhouse/staff.glb'),
    ...HEROES.map((h) => loadHero(h, loader)),
  ]);
  const source = ual.scene;
  source.visible = false;
  scene.add(source);
  const clips = ual.animations;
  const ref = clips.find((c) => c.name === 'A_TPose')!;
  const pivot = new THREE.Group();
  scene.add(pivot);
  const rigs = heroes.map((hero) => {
    pivot.add(hero.root);
    const retarget = new Retargeter(source, hero.root, ref);
    const staff = staffGltf.scene.clone(true);
    staff.scale.setScalar(0.82); staff.rotation.set(Math.PI / 2, 0, 0); staff.position.set(0, 0.06, 0.03);
    staff.visible = false;
    hero.rightHand.add(staff);
    hero.root.visible = false;
    return { hero, retarget, staff };
  });
  const mixer = new THREE.AnimationMixer(source);
  let current = rigs[0];
  let action: THREE.AnimationAction | null = null;

  const heroNav = $('heroes'); const animNav = $('anims'); const info = $('info');
  function setHero(id: string) {
    current = rigs.find((r) => r.hero.def.id === id) ?? rigs[0];
    for (const r of rigs) r.hero.root.visible = r === current;
    current.retarget.apply();
    current.hero.resetSprings();
    heroNav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === current.hero.def.id));
    const d = current.hero.def;
    info.innerHTML = `<h3>Drawn against</h3><ul>${d.refs.map((r) => `<li>${r}</li>`).join('')}</ul>` +
      `<h3>Rig</h3>${current.hero.springJoints} spring joints · UAL retarget`;
  }
  function setAnim(name: string) {
    const clip = clips.find((c) => c.name === name) ?? clips.find((c) => c.name === 'Idle_Loop')!;
    const next = mixer.clipAction(clip);
    if (next === action) return;
    next.reset().fadeIn(0.2).play();
    action?.fadeOut(0.2);
    action = next;
    animNav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === clip.name));
  }
  for (const h of HEROES) {
    const b = document.createElement('button');
    b.dataset.id = h.id;
    b.innerHTML = `<b>${h.name}</b><span>${h.blurb}</span>`;
    b.onclick = () => setHero(h.id);
    heroNav.appendChild(b);
  }
  for (const a of ANIMS) {
    const b = document.createElement('button');
    b.dataset.id = a; b.textContent = a.replace(/_Loop|_/g, ' ').trim();
    b.onclick = () => setAnim(a);
    animNav.appendChild(b);
  }
  const spin = $<HTMLInputElement>('spin'); const windBox = $<HTMLInputElement>('wind');
  const outline = $<HTMLInputElement>('outline'); const weapon = $<HTMLInputElement>('weapon');
  outline.onchange = () => rigs.forEach((r) => r.hero.setOutline(outline.checked));
  weapon.onchange = () => rigs.forEach((r) => { r.staff.visible = weapon.checked; });
  if (params.has('staff')) { weapon.checked = true; weapon.onchange!(new Event('change')); }
  if (params.has('nowind')) windBox.checked = false;

  setAnim(params.get('anim') ?? 'Idle_Loop');
  setHero(params.get('hero') ?? HEROES[0].id);

  const wind = new THREE.Vector3();
  const clock = new THREE.Clock();
  let time = 0;
  const step = (dt: number) => {
    time += dt;
    if (spin.checked) pivot.rotation.y += dt * 0.5;
    mixer.update(dt);
    current.retarget.apply();
    if (windBox.checked) wind.set(0.05 + 0.05 * Math.sin(time * 0.7), 0, -0.04 + 0.04 * Math.sin(time * 1.3));
    else wind.set(0, 0, 0);
    current.hero.update(dt, wind);
  };
  // ?t=seconds: simulate ahead at a fixed step so screenshots do not depend on the frame rate
  const warm = Number(params.get('t') ?? 0);
  for (let i = 0; i < warm * 60; i++) step(1 / 60);
  const frozen = params.has('freeze');
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!frozen) step(dt);
    controls.update();
    renderer.render(scene, camera);
  });
  Object.assign(window, { __hero: { setHero, setAnim, rigs, ready: true } });
}
main();
