/// <reference types="vite/client" />
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { Retargeter } from '../styles/retarget';
import { PostPipeline } from '../vfx/core/post';
import { Stage, type StageName } from '../vfx/core/stage';
import type { FxStyle } from '../vfx/core/types';
import { FxRunner, type FxHandle } from '../world/fx';
import {
  CAST_CLIPS, canUnlock, chargeFromHold, defaultCycles, hitDelay, HOLD_MS, isUnlocked, lockFrom, masteryMult, MAX_CYCLE, MAX_TIER, nextInCycle, nextTree,
  poolMax, poolRegen, pruneCycles, resolveCast, SPELL_BY_ID, SPELLS, START_PROGRESS, toggleInCycle, TRADITION_IDS, TRADITIONS, treeOf, unlock,
  UNLOCK_COST, type Cycles, type Progress, type SpellDef, type TraditionId,
} from './roster';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const query = new URLSearchParams(location.search);
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

// ───────────────────────── renderer / stage ─────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Number(query.get('px')) || Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('view').appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
const post = new PostPipeline(renderer, scene, camera);
const stage = new Stage(post);
scene.add(stage.group);

const CASTER = new THREE.Vector3(0, 0, -3);
const CAM_FREE = { pos: new THREE.Vector3(3.4, 3.6, -10.5), look: new THREE.Vector3(0, 1.6, 5), fov: 46 };
const CAM_AIM = { pos: new THREE.Vector3(1.1, 2.3, -6.2), look: new THREE.Vector3(0, 1.4, 6), fov: 38 };
const camLook = CAM_FREE.look.clone();
let aimK = 0;

function layout(): void {
  const w = window.innerWidth, h = window.innerHeight, clean = document.body.classList.contains('clean');
  renderer.setSize(w, h); post.setSize(w, h);
  camera.aspect = w / h;
  // keep the action centred in the gap between the two panels
  if (clean || w < 900) camera.clearViewOffset(); else camera.setViewOffset(w, h, -(416 - 320) / 2, 0, w, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', layout);

// ───────────────────────── state ─────────────────────────
const SAVE = 'de-magia.spells.v1';
interface Save { progress: Progress; cycles: Cycles; insight: number }
function load(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as Save | null;
    if (s && TRADITION_IDS.every((t) => typeof s.progress[t] === 'number' && Array.isArray(s.cycles[t]))) return { ...s, cycles: pruneCycles(s.cycles, s.progress) };
  } catch { /* fall through */ }
  return { progress: { ...START_PROGRESS }, cycles: defaultCycles(START_PROGRESS), insight: 6 };
}
const state = load();
const save = (): void => { try { localStorage.setItem(SAVE, JSON.stringify(state)); } catch { /* storage blocked: play without saving */ } };
let tree: TraditionId = 'kabbalah';
let selected: SpellDef = treeOf(tree)[0];
let pool = poolMax(state.progress);
let fxStyle: FxStyle = 'radiant';

// ───────────────────────── actors ─────────────────────────
let fx: FxRunner;
let retarget: Retargeter | null = null;
const casterRoot = new THREE.Group();
casterRoot.position.copy(CASTER);
scene.add(casterRoot);
const actions = new Map<string, THREE.AnimationAction>();
let baseAct: THREE.AnimationAction | null = null;
let oneShot: THREE.AnimationAction | null = null;
let yaw = 0, yawTo = 0;

function setBase(name: string, fade = 0.15): void {
  const a = actions.get(name) ?? actions.get('Idle_Loop');
  if (!a || a === baseAct) return;
  a.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(fade).play();
  baseAct?.fadeOut(fade);
  baseAct = a;
}
function playOnce(name: string, fade = 0.1): void {
  const a = actions.get(name);
  if (!a) return;
  oneShot?.fadeOut(fade);
  a.reset().setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
  a.fadeIn(fade).play();
  oneShot = a;
}

interface Dummy { root: THREE.Object3D; home: THREE.Vector3; mixer: THREE.AnimationMixer; clips: Map<string, THREE.AnimationAction>; hp: number; max: number; down: number; bar: HTMLElement; mats: THREE.MeshStandardMaterial[]; flash: number }
const dummies: Dummy[] = [];
const DUMMY_AT: [number, number][] = [[0, 3.5], [-2.6, 8.5], [2.8, 9.5]];

// ───────────────────────── timeline (sim-time, so captures can be stepped deterministically) ─────────────────────────
let now = 0;
const queue: { at: number; run: () => void }[] = [];
const after = (s: number, run: () => void): void => { queue.push({ at: now + s, run }); };

// ───────────────────────── casting ─────────────────────────
const aimPoint = new THREE.Vector3(DUMMY_AT[0][0], 0, DUMMY_AT[0][1]);
let aiming = false;
let lmbAt = -1;
let chargeFx: FxHandle | null = null;
let busyUntil = 0;
let dealt: { t: number; dmg: number }[] = [];

function say(html: string): void { $('log').innerHTML = html; }

function defaultTarget(): THREE.Vector3 {
  const live = dummies.filter((d) => d.down <= 0);
  return (live[0] ?? dummies[0])?.home ?? new THREE.Vector3(0, 0, 6);
}

/** Where a cast lands: the aim point clamped to the spell's range (self-centred spells land on the caster). */
function landing(s: SpellDef, range: number, to: THREE.Vector3): { point: THREE.Vector3; dist: number } {
  if (s.aim === 'self') return { point: CASTER.clone(), dist: 0 };
  const d = to.clone().sub(CASTER).setY(0);
  const len = Math.min(d.length(), range);
  d.setLength(Math.max(len, 1.5));
  return { point: CASTER.clone().add(d), dist: d.length() };
}

function damage(d: Dummy, amount: number, accent: string): void {
  if (d.down > 0) return;
  d.hp = Math.max(0, d.hp - amount);
  d.flash = 1;
  dealt.push({ t: now, dmg: amount });
  const el = document.createElement('div');
  el.className = 'floater'; el.textContent = String(Math.round(amount)); el.style.setProperty('--accent', accent);
  $('floaters').appendChild(el);
  floaters.push({ el, pos: d.home.clone().setY(2.1 + Math.random() * 0.4).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, 0)), age: 0 });
  if (d.hp <= 0) {
    d.down = 3;
    d.clips.get('Death01')?.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.1).play();
    state.insight += 1; save(); renderTrees();
  } else {
    d.clips.get('Hit_Chest')?.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.05).play();
  }
}
const floaters: { el: HTMLElement; pos: THREE.Vector3; age: number }[] = [];

function victims(s: SpellDef, point: THREE.Vector3, radius: number, dist: number): Dummy[] {
  const dir = point.clone().sub(CASTER).setY(0).normalize();
  return dummies.filter((d) => {
    const rel = d.home.clone().sub(CASTER).setY(0);
    if (s.action === 'sweep') return rel.length() <= dist + 0.5 && rel.normalize().dot(dir) > Math.cos(1.2);
    if (d.home.distanceTo(point) <= Math.max(radius, 1.1)) return true;
    if (s.action === 'wave' || s.action === 'ray') { const along = rel.dot(dir); return along > 0 && along < dist && rel.clone().addScaledVector(dir, -along).length() < (s.action === 'wave' ? 1.8 : 0.8); }
    return false;
  });
}

function cast(s: SpellDef, charge: number, to: THREE.Vector3 = defaultTarget()): boolean {
  if (!fx || now < busyUntil) return false;
  if (!isUnlocked(state.progress, s)) { say(`${s.name} is locked. Unlock tier ${ROMAN[s.tier]} first.`); return false; }
  const r = resolveCast(s, charge, state.progress), tr = TRADITIONS[s.tradition];
  if (pool < r.cost) { say(`Not enough ${tr.resource}: ${s.name} needs ${r.cost}.`); return false; }
  pool -= r.cost;
  const { point, dist } = landing(s, r.range, to);
  const fxDist = s.aim === 'self' ? r.radius : dist;
  const flight = hitDelay(s, dist);
  if (s.aim !== 'self') yawTo = Math.atan2(point.x - CASTER.x, point.z - CASTER.z);
  const castYaw = s.aim === 'self' ? yaw : yawTo;
  const clips = CAST_CLIPS[s.anim.cast];
  const slow = flight >= 0.8;                       // slow builds: hold the pose, release on the hit
  if (slow) { setBase(clips.hold, 0.12); after(r.castTime + flight - 0.2, () => { playOnce(clips.release); setBase('Idle_Loop', 0.3); }); }
  else { playOnce(clips.release); setBase('Idle_Loop', 0.2); }
  busyUntil = now + r.castTime + Math.min(flight, 0.6) + 0.15;
  after(r.castTime, () => {
    fx.play(s.fx.id, {
      life: flight + s.fx.tail + 1.2 + r.power * 1.6, pool: 2,
      place: (h) => { h.position.copy(CASTER); h.rotation.y = castYaw; },
      params: { dist: fxDist, power: r.power, flight },
    });
  });
  const hits = s.action === 'ray' ? 4 + Math.round(8 * r.power) : s.action === 'thrown' ? 2 + Math.round(2 * r.power) : 1;
  const span = s.action === 'ray' ? 0.5 + 1.5 * r.power : s.action === 'thrown' ? 0.3 + 0.6 * r.power : 0;
  for (let i = 0; i < hits; i++) {
    after(r.castTime + flight + (hits > 1 ? (i / (hits - 1)) * span : 0), () => { for (const d of victims(s, point, r.radius, dist)) damage(d, r.damage / hits, tr.accent); });
  }
  say(`<span style="color:${tr.accent}">${s.name}</span> · ${charge < 0 ? 'quick' : `charged ${Math.round(charge * 100)}%`} · ${r.damage} dmg · ${r.cost} ${tr.resource} · ${dist.toFixed(0)} m${r.radius ? ` · ${r.radius.toFixed(1)} m radius` : ''}`);
  return true;
}

function select(s: SpellDef, andCast = false): void {
  selected = s; tree = s.tradition;
  document.body.style.setProperty('--accent', TRADITIONS[tree].accent);
  renderTrees(); renderDetail();
  if (andCast) cast(s, -1);
}

// ───────────────────────── UI: trees ─────────────────────────
function renderTrees(): void {
  $('insight').textContent = `Insight ${state.insight}`;
  const cols = $('cols'); cols.innerHTML = '';
  for (const t of TRADITION_IDS) {
    const tr = TRADITIONS[t], col = document.createElement('div');
    col.className = 'col' + (t === tree ? ' current' : ''); col.style.setProperty('--accent', tr.accent);
    col.innerHTML = `<h2>${tr.name} <span class="native">${tr.native}</span></h2><div class="path" title="${tr.path}">${tr.resource} · mastery ×${masteryMult(state.progress, t).toFixed(2)}</div>`;
    const nodes = document.createElement('div'); nodes.className = 'nodes';
    for (const s of treeOf(t)) {
      const open = isUnlocked(state.progress, s), next = canUnlock(state.progress, t, s.tier, state.insight), inCycle = state.cycles[t].includes(s.id);
      const b = document.createElement('div');
      b.className = `node ${open ? 'open' : 'locked'}${s === selected ? ' sel' : ''}`; b.dataset.tier = String(s.tier); b.dataset.id = s.id;
      b.innerHTML = `<span class="tier">${ROMAN[s.tier]} · ${tr.ranks[s.tier - 1]}</span><span class="name">${s.name}</span><span class="act">${s.action} · ${s.quick.damage}–${s.charged.damage}</span>`;
      const ctl = document.createElement('span'); ctl.className = 'ctl';
      if (open) {
        const e = document.createElement('span'); e.textContent = 'E'; e.title = 'In this tree\'s E cycle'; if (inCycle) e.className = 'on';
        e.onclick = (ev) => { ev.stopPropagation(); state.cycles = toggleInCycle(state.cycles, s, state.progress); save(); renderTrees(); };
        const l = document.createElement('span'); l.textContent = 'lock'; l.title = 'Lock this tier and everything above it (refunds insight)';
        l.onclick = (ev) => {
          ev.stopPropagation();
          for (let k = s.tier; k <= state.progress[t]; k++) state.insight += UNLOCK_COST[k];
          state.progress = lockFrom(state.progress, t, s.tier); state.cycles = pruneCycles(state.cycles, state.progress);
          pool = Math.min(pool, poolMax(state.progress)); save(); renderTrees(); renderDetail();
        };
        ctl.append(e, l);
      } else if (s.tier === state.progress[t] + 1) {
        const u = document.createElement('span'); u.textContent = `unlock · ${UNLOCK_COST[s.tier]}`; if (next) u.className = 'on';
        u.title = next ? 'Spend insight to unlock' : 'Not enough insight: defeat targets to earn it';
        u.onclick = (ev) => {
          ev.stopPropagation();
          if (!canUnlock(state.progress, t, s.tier, state.insight)) { say(`Need ${UNLOCK_COST[s.tier]} insight to unlock ${s.name}.`); return; }
          state.insight -= UNLOCK_COST[s.tier]; state.progress = unlock(state.progress, t);
          if (state.cycles[t].length < MAX_CYCLE) state.cycles = toggleInCycle(state.cycles, s, state.progress);
          save(); select(s);
        };
        ctl.append(u);
      }
      b.appendChild(ctl);
      b.onclick = () => select(s, true);
      nodes.appendChild(b);
    }
    col.appendChild(nodes); cols.appendChild(col);
  }
}

function renderDetail(): void {
  const s = selected, tr = TRADITIONS[s.tradition], q = resolveCast(s, -1, state.progress), c = resolveCast(s, 1, state.progress);
  const f = (a: number, b: number, d = 0, u = '') => `<td>${a.toFixed(d)}${u}</td><td>${b.toFixed(d)}${u}</td>`;
  $('detail').style.setProperty('--accent', tr.accent);
  $('detail').innerHTML = `
    <h2>${s.name}</h2><div class="native">${s.native} · tier ${ROMAN[s.tier]} ${tr.ranks[s.tier - 1]} · ${s.action}</div>
    <p>${s.summary}</p>
    <p><b>Tap:</b> ${s.quickNote}<br><b>Hold:</b> ${s.chargedNote}</p>
    <table><thead><tr><th></th><th>Tap</th><th>Full charge (${s.chargeTime.toFixed(1)} s)</th></tr></thead><tbody>
      <tr><td>Damage</td>${f(q.damage, c.damage)}</tr>
      <tr><td>${tr.resource} cost</td>${f(q.cost, c.cost)}</tr>
      <tr><td>Cast time</td>${f(q.castTime, c.castTime, 2, ' s')}</tr>
      <tr><td>Range</td>${f(q.range, c.range, 0, ' m')}</tr>
      <tr><td>Radius</td>${f(q.radius, c.radius, 1, ' m')}</tr>
      <tr><td>Damage / s</td>${f(q.dps, c.dps)}</tr>
    </tbody></table>
    <div class="cite">Numbers include this tree's mastery ×${masteryMult(state.progress, s.tradition).toFixed(2)} (+8% per tier unlocked). Aim: ${s.aim}. Gesture: ${CAST_CLIPS[s.anim.cast].hold} → ${CAST_CLIPS[s.anim.cast].release}.</div>
    <div class="row"><button id="d-quick">Cast quick</button><button id="d-half">Half charge</button><button id="d-full">Full charge</button></div>
    <h3>Source idea</h3><p>${s.source.idea}</p><div class="cite"><a href="${s.source.url}" target="_blank" rel="noopener">${s.source.cite}</a></div>
    <h3>Checked against</h3><p><b>Genshin:</b> ${s.compare.genshin}<br><b>Elden Ring:</b> ${s.compare.elden}</p>
    <h3>${tr.name} path</h3><p>${tr.pathSource.idea}</p><div class="cite"><a href="${tr.pathSource.url}" target="_blank" rel="noopener">${tr.pathSource.cite}</a></div>`;
  $('d-quick').onclick = () => cast(s, -1);
  $('d-half').onclick = () => cast(s, 0.5);
  $('d-full').onclick = () => cast(s, 1);
}

// ───────────────────────── input ─────────────────────────
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), mouse = new THREE.Vector2();
const rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }));
const spot = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
for (const m of [rangeRing, spot]) { m.rotation.x = -Math.PI / 2; m.position.y = 0.04; m.visible = false; scene.add(m); }

function pointerMove(e: MouseEvent): void {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  $('dot').style.left = $('charge').style.left = `${e.clientX}px`; $('dot').style.top = $('charge').style.top = `${e.clientY}px`;
}
function updateAim(): void {
  if (!aiming) return;
  ray.setFromCamera(mouse, camera);
  const hit = ray.ray.intersectPlane(ground, new THREE.Vector3());
  if (!hit) return;
  // snap to a target when the reticle is close to one
  const near = dummies.filter((d) => d.down <= 0).sort((a, b) => a.home.distanceTo(hit) - b.home.distanceTo(hit))[0];
  aimPoint.copy(near && near.home.distanceTo(hit) < 1.4 ? near.home : hit);
}
canvas.addEventListener('mousemove', pointerMove);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  pointerMove(e);
  if (e.button === 2) aiming = true;
  if (e.button === 0) lmbAt = performance.now();
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2) aiming = false;
  if (e.button === 0 && lmbAt >= 0) {
    const held = performance.now() - lmbAt; lmbAt = -1;
    cast(selected, chargeFromHold(selected, held), aiming ? aimPoint : defaultTarget());
  }
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab') { e.preventDefault(); const t = nextTree(state.cycles, tree); const id = state.cycles[t][0]; if (id) select(SPELL_BY_ID[id]); }
  else if (e.code === 'KeyE') { const id = nextInCycle(state.cycles, tree, selected.id); if (id) select(SPELL_BY_ID[id]); }
  else if (e.code === 'KeyH') { document.body.classList.toggle('clean'); layout(); }
  else if (e.code === 'KeyI') { document.body.classList.toggle('no-inv'); layout(); }
  else if (/^Digit[1-5]$/.test(e.code)) select(treeOf(tree)[Number(e.code.slice(5)) - 1]);
});

// ───────────────────────── frame ─────────────────────────
const tmp = new THREE.Vector3();
function toScreen(p: THREE.Vector3, el: HTMLElement): void {
  tmp.copy(p).project(camera);
  el.style.left = `${(tmp.x * 0.5 + 0.5) * window.innerWidth}px`; el.style.top = `${(-tmp.y * 0.5 + 0.5) * window.innerHeight}px`;
  el.style.display = tmp.z < 1 ? 'block' : 'none';
}

function step(dt: number, draw = true): void {
  now += dt;
  queue.sort((a, b) => a.at - b.at);
  while (queue.length && queue[0].at <= now) queue.shift()!.run();

  // charge hold
  const held = lmbAt >= 0 ? performance.now() - lmbAt : 0;
  const charging = held >= HOLD_MS && isUnlocked(state.progress, selected) && now >= busyUntil;
  if (charging && !chargeFx) {
    chargeFx = fx.play('charge', { life: 6, follow: true, params: { scale: 0.7 }, place: (h) => { h.position.copy(CASTER); h.rotation.y = yaw; } });
    setBase(CAST_CLIPS[selected.anim.cast].hold);
  } else if (!charging && chargeFx) { chargeFx.stop(); chargeFx = null; if (now >= busyUntil) setBase('Idle_Loop'); }
  const k = charging ? Math.max(0, chargeFromHold(selected, held)) : 0;
  $('charge').style.display = charging ? 'block' : 'none'; $('charge-fill').style.width = `${k * 100}%`;

  // aim
  updateAim();
  aimK += ((aiming ? 1 : 0) - aimK) * Math.min(1, dt * 8);
  $('dot').style.display = aiming ? 'block' : 'none'; canvas.style.cursor = aiming ? 'none' : 'default';
  const live = resolveCast(selected, charging ? k : -1, state.progress);
  rangeRing.visible = spot.visible = aiming && selected.aim !== 'self';
  if (aiming) {
    rangeRing.position.set(CASTER.x, 0.04, CASTER.z); rangeRing.scale.setScalar(live.range);
    const land = landing(selected, live.range, aimPoint);
    spot.position.set(land.point.x, 0.05, land.point.z); spot.scale.setScalar(Math.max(live.radius, 0.6));
    if (selected.aim !== 'self') yawTo = Math.atan2(land.point.x - CASTER.x, land.point.z - CASTER.z);
  }
  let dy = yawTo - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * Math.min(1, dt * 14);
  casterRoot.rotation.y = yaw;
  camera.position.lerpVectors(CAM_FREE.pos, CAM_AIM.pos, aimK);
  camLook.lerpVectors(CAM_FREE.look, CAM_AIM.look, aimK);
  if (aimK > 0.01) camLook.lerp(aimPoint.clone().setY(1.2), 0.35 * aimK);
  camera.lookAt(camLook);
  const fov = THREE.MathUtils.lerp(CAM_FREE.fov, CAM_AIM.fov, aimK);
  if (Math.abs(fov - camera.fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // resource
  const max = poolMax(state.progress);
  pool = Math.min(max, pool + poolRegen(state.progress) * dt);
  $('pool-fill').style.width = `${(pool / max) * 100}%`;
  dealt = dealt.filter((d) => now - d.t < 5);
  $('pool-text').textContent = `${TRADITIONS[tree].resource} ${Math.floor(pool)} / ${max} · ${Math.round(dealt.reduce((a, d) => a + d.dmg, 0) / 5)} dmg/s (5 s)`;

  // actors
  retarget?.update(dt);
  for (const d of dummies) {
    d.mixer.update(dt);
    d.flash = Math.max(0, d.flash - dt * 5);
    for (const m of d.mats) m.emissive.setScalar(d.flash * 0.6);
    if (d.down > 0) { d.down -= dt; if (d.down <= 0) { d.hp = d.max; d.clips.get('Death01')?.stop(); } }
    (d.bar.firstElementChild as HTMLElement).style.width = `${(d.hp / d.max) * 100}%`;
    toScreen(tmp.copy(d.home).setY(2.05), d.bar);
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i]; f.age += dt; f.pos.y += dt * 0.9;
    toScreen(f.pos, f.el); f.el.style.opacity = String(Math.max(0, 1 - f.age / 0.9));
    if (f.age > 0.9) { f.el.remove(); floaters.splice(i, 1); }
  }
  stage.update(dt);
  fx.update(dt);
  if (draw) post.render();
}

const clock = new THREE.Clock();
let frames = 0, acc = 0;
function frame(): void {
  const dt = Math.min(clock.getDelta(), 0.05);
  step(dt);
  acc += dt; frames++;
  if (acc > 0.5) { $('status').textContent = `${Math.round(frames / acc)} fps`; acc = 0; frames = 0; }
  requestAnimationFrame(frame);
}

// ───────────────────────── boot ─────────────────────────
async function boot(): Promise<void> {
  const base = import.meta.env.BASE_URL, loader = new GLTFLoader();
  const [g1, g2, vitaGltf, runner] = await Promise.all([
    loader.loadAsync(base + 'models/AnimationLibrary_Godot_Standard.gltf'),
    loader.loadAsync(base + 'animsets/ual2/UAL2_Standard.glb'),
    loader.loadAsync(base + 'styles/character/vita.glb'),
    FxRunner.create(scene, camera),
  ]);
  fx = runner;
  const clips = [...g1.animations];
  for (const c of g2.animations) if (!clips.some((x) => x.name === c.name)) clips.push(renameUal2Clip(c));

  // targets: clones of the CC0 mannequin
  DUMMY_AT.forEach(([x, z], i) => {
    const root = cloneSkinned(g1.scene);
    const mats: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; const mat = new THREE.MeshStandardMaterial({ color: i === 0 ? '#e9e4da' : '#cfd6dc', roughness: 0.7 }); m.material = mat; mats.push(mat); }
    });
    const home = new THREE.Vector3(x, 0, z);
    root.position.copy(home); root.rotation.y = Math.atan2(CASTER.x - x, CASTER.z - z);
    scene.add(root);
    const mixer = new THREE.AnimationMixer(root), map = new Map<string, THREE.AnimationAction>();
    for (const n of ['Idle_Loop', 'Hit_Chest', 'Death01']) { const c = clips.find((x) => x.name === n); if (c) map.set(n, mixer.clipAction(c)); }
    map.get('Idle_Loop')?.play(); mixer.update(i * 0.7);
    const d = map.get('Death01'); if (d) d.clampWhenFinished = true;
    const bar = document.createElement('div'); bar.className = 'hp'; bar.innerHTML = '<i></i>'; $('floaters').appendChild(bar);
    dummies.push({ root, home, mixer, clips: map, hp: 400, max: 400, down: 0, bar, mats, flash: 0 });
  });

  // caster: the hidden mannequin skeleton drives Vita through the retargeter, as in the world scene
  const body = g1.scene;
  body.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false; });
  casterRoot.add(body);
  const vita = vitaGltf.scene;
  vita.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
  vita.rotation.y = Math.PI;
  const holder = new THREE.Group(); holder.add(vita); casterRoot.add(holder);
  retarget = new Retargeter(body, holder, clips.find((c) => c.name === 'A_TPose') ?? clips[0]);
  for (const c of clips) actions.set(c.name, retarget.mixer.clipAction(c));
  retarget.mixer.addEventListener('finished', (e) => { if (e.action === oneShot) { oneShot.fadeOut(0.2); oneShot = null; } });
  setBase('Idle_Loop', 0);

  ($('style') as HTMLSelectElement).onchange = (e) => { fxStyle = (e.target as HTMLSelectElement).value as FxStyle; fx.style = fxStyle; };
  ($('stage') as HTMLSelectElement).onchange = (e) => stage.set((e.target as HTMLSelectElement).value as StageName);
  $('unlock-all').onclick = () => {
    const before = state.progress;
    state.progress = { kabbalah: MAX_TIER, vedic: MAX_TIER, daoist: MAX_TIER };
    // Same as unlocking one tier at a time: newly opened spells join the cycle while there is room.
    for (const sp of SPELLS) if (!isUnlocked(before, sp) && state.cycles[sp.tradition].length < MAX_CYCLE) state.cycles = toggleInCycle(state.cycles, sp, state.progress);
    save(); renderTrees(); renderDetail(); };
  $('reset').onclick = () => { state.progress = { ...START_PROGRESS }; state.cycles = defaultCycles(state.progress); state.insight = 6; pool = poolMax(state.progress); save(); select(treeOf(tree)[0]); };

  if (query.has('clean')) document.body.classList.add('clean');
  if (query.get('style')) { fxStyle = query.get('style') as FxStyle; fx.style = fxStyle; ($('style') as HTMLSelectElement).value = fxStyle; }
  if (query.get('stage')) { stage.set(query.get('stage') as StageName); ($('stage') as HTMLSelectElement).value = query.get('stage')!; }
  if (query.has('all')) state.progress = { kabbalah: MAX_TIER, vedic: MAX_TIER, daoist: MAX_TIER };
  layout();
  select(SPELL_BY_ID[query.get('spell') ?? ''] ?? selected);
  $('status').textContent = '';

  // hooks for scripted capture: spellsLab.cast('agneya', 1); spellsLab.seek(0.8)
  (window as unknown as { spellsLab: unknown }).spellsLab = {
    ids: SPELLS.map((s) => s.id),
    cast: (id: string, charge = -1) => { busyUntil = 0; pool = poolMax(state.progress); select(SPELL_BY_ID[id]); return cast(SPELL_BY_ID[id], charge); },
    /** advance `seconds` of simulation in fixed steps, then draw one frame */
    seek(seconds: number) { for (let t = 0; t < seconds; t += 1 / 60) step(1 / 60, false); step(0); },
    style: (s: FxStyle) => { fxStyle = s; fx.style = s; },
    stage: (s: StageName) => stage.set(s),
    aim: (on: boolean, x = 0, z = 6) => { aiming = on; aimPoint.set(x, 0, z); },
    ready: true,
  };
  if (!query.has('paused')) frame();
}
boot().catch((e) => { $('status').textContent = String(e); console.error(e); });
