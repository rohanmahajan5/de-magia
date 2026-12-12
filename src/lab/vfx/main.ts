/// <reference types="vite/client" />
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadAssets } from './core/assets';
import { G } from './core/glsl';
import { PostPipeline } from './core/post';
import { Stage, type StageName } from './core/stage';
import { COMMON_PARAMS, type Effect, type EffectDef, type FxContext, type FxParams, type FxStyle, type ParamDef } from './core/types';
import { EFFECTS } from './effects';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Number(new URLSearchParams(location.search).get('px')) || Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 500);
camera.layers.enable(0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 2; controls.maxDistance = 40;

const post = new PostPipeline(renderer, scene, camera);
const stage = new Stage(post);
scene.add(stage.group);

const query = new URLSearchParams(location.search);
let ctx: FxContext;
let def: EffectDef = EFFECTS[0];
let fx: Effect | null = null;
let params: FxParams = { ...def.defaults };
let loop = true;
let since = 0;
let speed = 1;
const saved = new Map<string, FxParams>();

function select(id: string, overrides: Partial<FxParams> = {}): void {
  const d = EFFECTS.find((e) => e.id === id) ?? EFFECTS[0];
  fx?.dispose();
  def = d;
  params = { ...d.defaults, ...(saved.get(d.id) ?? {}), ...overrides } as FxParams;
  saved.set(d.id, params);
  if (stage.dummy) stage.dummy.visible = !!d.dummy;
  post.setRays(0); post.distortion = 1; stage.sunDisc.visible = false;
  fx = d.create(ctx);
  scene.add(fx.object);
  fx.set(params);
  fx.trigger();
  since = 0;
  const c = d.camera ?? { pos: [5, 3.2, 8], target: [0, 1.2, 0] };
  camera.position.set(...c.pos); controls.target.set(...c.target); controls.update();
  $('title').textContent = d.name; $('blurb').textContent = d.blurb; $('ref').textContent = 'Reference: ' + d.ref;
  document.querySelectorAll('#items button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === d.id));
  buildParams();
  query.set('fx', d.id); query.set('stage', stage.current); history.replaceState(null, '', '?' + query.toString());
}

function setParam(key: string, value: string | number | boolean): void {
  params[key] = value;
  if (key === 'style' && def.palettes?.[value as FxStyle]) {
    [params.color, params.color2] = def.palettes[value as FxStyle]!;
    buildParams();
  }
  fx?.set(params);
}

function row(d: ParamDef, value: string | number | boolean, on: (v: string | number | boolean) => void): HTMLElement {
  const r = document.createElement('label'); r.className = 'row';
  const name = document.createElement('span'); name.textContent = d.label; r.appendChild(name);
  if (d.type === 'range') {
    const i = document.createElement('input'); i.type = 'range'; i.min = String(d.min); i.max = String(d.max); i.step = String(d.step); i.value = String(value);
    const o = document.createElement('output'); o.textContent = Number(value).toFixed(2);
    i.oninput = () => { o.textContent = Number(i.value).toFixed(2); on(Number(i.value)); };
    r.append(i, o);
  } else if (d.type === 'color') {
    const i = document.createElement('input'); i.type = 'color'; i.value = String(value); i.oninput = () => on(i.value); r.appendChild(i);
  } else if (d.type === 'select') {
    const s = document.createElement('select');
    d.options.forEach((o) => { const e = document.createElement('option'); e.value = e.textContent = o; s.appendChild(e); });
    s.value = String(value); s.onchange = () => on(s.value); r.appendChild(s);
  } else {
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!value; i.onchange = () => on(i.checked); r.appendChild(i);
  }
  return r;
}

function buildParams(): void {
  const box = $('params'); box.innerHTML = '';
  for (const d of [...COMMON_PARAMS, ...(def.extra ?? [])]) box.appendChild(row(d, params[d.key], (v) => setParam(d.key, v)));
}

function buildChrome(): void {
  const items = $('items');
  const cats = [...new Set(EFFECTS.map((e) => e.category))];
  for (const c of cats) {
    const h = document.createElement('h2'); h.textContent = c; items.appendChild(h);
    for (const e of EFFECTS.filter((x) => x.category === c)) {
      const b = document.createElement('button'); b.textContent = e.name; b.dataset.id = e.id; b.onclick = () => select(e.id); items.appendChild(b);
    }
  }
  const st = $('stage');
  st.appendChild(row({ key: 'stage', label: 'Backdrop', type: 'select', options: ['day', 'dusk', 'moonlit', 'studio'] }, stage.current, (v) => {
    stage.set(v as StageName); query.set('stage', String(v)); history.replaceState(null, '', '?' + query.toString());
  }));
  st.appendChild(row({ key: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 2, step: 0.05 }, post.bloom.strength, (v) => { post.bloomStrength = Number(v); }));
  st.appendChild(row({ key: 'speed', label: 'Time scale', type: 'range', min: 0, max: 2, step: 0.05 }, 1, (v) => { speed = Number(v); }));
  $('trigger').onclick = () => { fx?.trigger(); since = 0; };
  $('loop').onclick = () => { loop = !loop; $('loop').classList.toggle('on', loop); };
}

const clock = new THREE.Clock();
let frames = 0, acc = 0;
function step(dtRaw: number, draw = true): void {
  const dt = Math.min(dtRaw, 0.05) * speed;
  G.uTime.value += dt;
  stage.update(dt);
  if (fx) {
    since += dt;
    const period = def.period / (typeof params.speed === 'number' ? params.speed : 1);
    if (loop && def.period > 0 && since > period) { fx.trigger(); since = 0; }
    if (dt > 0) fx.update(dt, G.uTime.value);
  }
  if (!draw) return;
  controls.update();
  post.render();
}
function frame(): void {
  const dt = clock.getDelta();
  step(dt);
  acc += dt; frames++;
  if (acc > 0.5) { $('status').textContent = `${def.name} · ${Math.round(frames / acc)} fps`; acc = 0; frames = 0; }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight); post.setSize(window.innerWidth, window.innerHeight);
});

async function boot(): Promise<void> {
  const base = import.meta.env.BASE_URL;
  const assets = await loadAssets(base + 'vfx/');
  G.uNoise.value = assets.noise;
  ctx = { scene, camera, assets, post, light: stage.fxLight, dummy: null };
  if (query.get('stage')) stage.set(query.get('stage') as StageName);
  if (query.has('clean')) document.body.classList.add('clean');
  buildChrome();
  select(query.get('fx') ?? EFFECTS[0].id, query.get('style') ? { style: query.get('style') as FxStyle } : {});
  if (query.get('style')) setParam('style', query.get('style')!);
  stage.loadDummy(base + 'models/AnimationLibrary_Godot_Standard.gltf').then((d) => {
    ctx.dummy = d;
    if (d) { d.visible = !!def.dummy; select(def.id); (window as unknown as { labReady: boolean }).labReady = true; }
  });
  // hooks for scripted capture: window.lab.select('beam', {style:'radiant'}), window.lab.seek(0.8)
  (window as unknown as { lab: unknown }).lab = {
    ids: EFFECTS.map((e) => e.id),
    select, setParam,
    stage: (s: StageName) => stage.set(s),
    /** restart the effect and advance `seconds` in fixed steps, for deterministic screenshots */
    seek(seconds: number) { const sp = speed; speed = 1; fx?.trigger(); since = 0; for (let t = 0; t < seconds; t += 1 / 60) step(1 / 60, false); speed = sp; step(0); },
    pause(v: boolean) { speed = v ? 0 : 1; },
  };
  frame();
}
boot();
