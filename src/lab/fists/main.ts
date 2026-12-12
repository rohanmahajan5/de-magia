// Fist Lab: a 1v1 unarmed duel on three transient lanes between the fighters, with a tradition art.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { buildArena, ARENA_RADIUS } from './arena';
import { FistAI } from './ai';
import { Arts } from './arts';
import { buildClipSet, DIRS, Fighter, KICK_NAME, PUNCH, TRADITION_COLOR, type Dir, type FistEvent, type Tradition } from './fighter';
import { Sfx, Shock, Sparks } from './fx';
import { Lanes } from './lanes';
import { AI_LEVELS, TUNINGS, type Tuning } from './tuning';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const params = new URLSearchParams(location.search);
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
// ?lite renders at a fraction of the resolution without shadows, for machines with no GPU
const lite = params.has('lite');
renderer.setPixelRatio(lite ? Number(params.get('lite')) || 0.4 : Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !lite;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 6000);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const TRAD_LABEL: Record<Tradition, string> = { kabbalah: 'Kabbalah', vedic: 'Vedic', daoist: 'Daoist' };
const ART_NAME: Record<Tradition, string> = { kabbalah: 'Binding of Letters', vedic: 'Agni Bolt', daoist: 'Talisman Palms' };
const ART_HELP: Record<Tradition, string> = {
  kabbalah: 'binds the opponent: slower wind-ups and footwork for 4.5 s',
  vedic: 'a fire bolt down the lane you last picked; it can be blocked or parried in that lane like a strike',
  daoist: 'three talismans: each landed hit drains 20 stamina and heals you 4',
};
const TRADS: Tradition[] = ['kabbalah', 'vedic', 'daoist'];

let tuning: Tuning = TUNINGS.find((t) => t.id === params.get('tuning')) ?? TUNINGS[0];
let levelIx = Math.max(0, AI_LEVELS.findIndex((l) => l.id === (params.get('ai') ?? 'fighter')));
const auto = params.has('auto');
const keys = new Set<string>();
const sfx = new Sfx();
const sparks = new Sparks();
const shock = new Shock();
scene.add(sparks.points, shock.group);

let hitstop = 0;
let shake = 0;
let hurt = 0;
let locked = false;
let started = auto;
const score = { me: 0, foe: 0 };
let roundOver = 0;

// ---------- flick: the lane of a press is the direction the mouse was moving as you clicked ----------
const FLICK_MS = 140;
const FLICK_PX = 14;
const flicks: { t: number; x: number; y: number }[] = [];
let lastFlick: Dir = 'top';
function flickAt(at: number): Dir | null {
  let x = 0;
  let y = 0;
  for (const s of flicks) if (s.t > at - FLICK_MS && s.t <= at + 1) (x += s.x), (y += s.y);
  if (Math.hypot(x, y) < FLICK_PX) return null;
  if (-y > Math.abs(x) * 0.7) return 'top';
  if (Math.abs(x) > Math.abs(y) * 0.6) return x < 0 ? 'left' : 'right';
  return null; // a downward flick names no lane
}
function laneFor(at: number): Dir {
  const d = flickAt(at);
  if (d) lastFlick = d;
  return lastFlick;
}

// ---------- drag: hold a button and drag slightly left / up / right to pick a lane ----------
const DRAG_PX = 16;
const DRAG_MAX = 44;
let drag: { button: number; x: number; y: number; lane: Dir | null } | null = null;
function dragLane(x: number, y: number): Dir | null {
  if (Math.hypot(x, y) < DRAG_PX) return null;
  if (-y > Math.abs(x) * 0.7) return 'top';
  if (Math.abs(x) > Math.abs(y) * 0.6) return x < 0 ? 'left' : 'right';
  return null; // dragging down names no lane
}

function callout(text: string, color: string): void {
  const el = $('callout');
  el.textContent = text;
  el.style.color = color;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}
const logLines: string[] = [];
function log(html: string): void {
  logLines.unshift(html);
  logLines.length = Math.min(logLines.length, 6);
  $('log').innerHTML = logLines.map((l, i) => `<div style="opacity:${1 - i * 0.14}">${l}</div>`).join('');
}

async function init(): Promise<void> {
  const loader = new GLTFLoader();
  const [arena, g1, g2] = await Promise.all([
    buildArena(scene, loader),
    loader.loadAsync('/models/AnimationLibrary_Godot_Standard.gltf'),
    loader.loadAsync('/animsets/ual2/UAL2_Standard.glb'),
  ]);
  const clips: THREE.AnimationClip[] = [...g1.animations];
  const names = new Set(clips.map((c) => c.name));
  for (const c of g2.animations) if (!names.has(c.name)) clips.push(renameUal2Clip(c));
  const set = buildClipSet(clips);

  const player = new Fighter(SkeletonUtils.clone(g1.scene), set, tuning, 0xe9eef5);
  const foe = new Fighter(SkeletonUtils.clone(g1.scene), set, tuning, 0xc8463c);
  player.foe = foe;
  foe.foe = player;
  scene.add(player.group, foe.group);
  const lanes = new Lanes();
  scene.add(lanes.group);
  const arts = new Arts([player, foe]);
  scene.add(arts.group);

  const ai = new FistAI(foe, AI_LEVELS[levelIx]);
  const autoAi = auto ? new FistAI(player, AI_LEVELS[1]) : null;

  function setTradition(t: Tradition): void {
    player.setTradition(t);
    const others = TRADS.filter((x) => x !== t);
    foe.setTradition(others[Math.floor(Math.random() * others.length)]);
    $('trad-me').textContent = TRAD_LABEL[t];
    $('trad-me').style.color = `#${TRADITION_COLOR[t].toString(16).padStart(6, '0')}`;
    $('trad-foe').textContent = TRAD_LABEL[foe.tradition];
    $('trad-foe').style.color = `#${TRADITION_COLOR[foe.tradition].toString(16).padStart(6, '0')}`;
    $('art-help').innerHTML = `<b>Q</b> ${ART_NAME[t]}: ${ART_HELP[t]}`;
    document.documentElement.style.setProperty('--trad', `#${TRADITION_COLOR[t].toString(16).padStart(6, '0')}`);
  }

  function resetRound(): void {
    player.reset(0, -1.9, 0);
    foe.reset(0, 1.9, Math.PI);
    ai.reset();
    autoAi?.reset();
    roundOver = 0;
    $('banner').classList.remove('show');
  }
  function setTuning(t: Tuning): void {
    tuning = t;
    player.T = foe.T = t;
    document.querySelectorAll<HTMLButtonElement>('#tunings button').forEach((b) => b.classList.toggle('active', b.dataset.id === t.id));
    $('tuning-note').textContent = t.note;
  }
  function setLevel(i: number): void {
    levelIx = i;
    ai.level = AI_LEVELS[i];
    $('foe-name').textContent = AI_LEVELS[i].label;
    document.querySelectorAll<HTMLButtonElement>('#levels button').forEach((b) => b.classList.toggle('active', b.dataset.id === AI_LEVELS[i].id));
  }
  function setPassive(on: boolean): void {
    ai.passive = on;
    $('passive').classList.toggle('active', on);
  }
  for (const t of TUNINGS) {
    const b = document.createElement('button');
    b.textContent = t.label;
    b.dataset.id = t.id;
    b.onclick = () => setTuning(t);
    $('tunings').appendChild(b);
  }
  AI_LEVELS.forEach((l, i) => {
    const b = document.createElement('button');
    b.textContent = l.label;
    b.dataset.id = l.id;
    b.onclick = () => setLevel(i);
    $('levels').appendChild(b);
  });
  $('passive').onclick = () => setPassive(!ai.passive);
  setTuning(tuning);
  setLevel(levelIx);
  setPassive(params.has('passive'));
  setTradition((TRADS.find((t) => t === params.get('trad')) as Tradition) ?? 'daoist');
  resetRound();

  // ---------- combat events -> feedback ----------
  const who = (f: Fighter) => (f === player ? '<b class="me">You</b>' : '<b class="foe">Foe</b>');
  const laneName = (f: Fighter, d: Dir) => `${Lanes.physical(f, player, d)} lane`;
  const onEvent = (e: FistEvent): void => {
    const mine = e.who === player;
    const T = tuning;
    switch (e.type) {
      case 'swing':
        sfx.swing(e.heavy);
        break;
      case 'hit': {
        hitstop = e.heavy ? T.hitstopHeavy : T.hitstopLight;
        shake = Math.max(shake, (e.heavy ? 0.14 : 0.06) * T.shake);
        sfx.hit(e.heavy);
        const col = mine ? 0x9fe4ff : 0xff6a4a;
        sparks.burst(e.point, e.talisman ? 0x3fd99a : col, e.heavy ? 30 : 14, e.heavy ? 4 : 2.6);
        lanes.flash(Lanes.physical(e.who, player, e.lane), col, 1);
        if (!mine) hurt = 0.35;
        if (e.counter) callout(`Counter ${e.damage}`, '#ffd35a');
        else if (e.heavy) callout(mine ? `${e.move} ${e.damage}` : e.move, mine ? '#ffd35a' : '#ff6a5a');
        log(`${who(e.who)} ${e.move} lands, ${laneName(e.who, e.lane)} (${e.damage})${e.talisman ? ' + talisman' : ''}`);
        break;
      }
      case 'block':
        hitstop = T.hitstopLight * 0.7;
        shake = Math.max(shake, 0.04 * T.shake);
        sfx.block(e.heavy);
        sparks.burst(e.point, 0xffffff, e.heavy ? 18 : 9, 2.4);
        shock.spawn(e.point, new THREE.Vector3().subVectors(e.target.pos, e.who.pos).setY(0).normalize(), 0xffffff, 0.45);
        lanes.flash(Lanes.physical(e.who, player, e.lane), 0xffffff, 1);
        callout('Blocked', mine ? '#cfd6e0' : '#ffffff');
        log(`${who(e.target)} block meets ${e.heavy ? 'kick' : 'punch'} in the ${laneName(e.who, e.lane)}`);
        break;
      case 'parry':
        hitstop = T.hitstopParry;
        shake = Math.max(shake, 0.1 * T.shake);
        sfx.parry();
        sparks.burst(e.point, 0xffe08a, 44, 5);
        shock.spawn(e.point, new THREE.Vector3().subVectors(e.target.pos, e.who.pos).setY(0).normalize(), 0xffd35a, 0.8, 0.45);
        lanes.flash(Lanes.physical(e.who, player, e.lane), 0xffd35a, 1.4);
        callout(mine ? 'Parry' : 'Parried', mine ? '#ffd35a' : '#ff6a5a');
        log(`${who(e.who)} <b class="gold">parry</b> in the ${laneName(e.who, e.lane)}`);
        break;
      case 'clash':
        hitstop = T.hitstopHeavy;
        shake = Math.max(shake, 0.1 * T.shake);
        sfx.clash();
        sparks.burst(e.point, 0xfff2c8, 36, 4.5);
        shock.spawn(e.point, new THREE.Vector3().subVectors(e.target.pos, e.who.pos).setY(0).normalize(), 0xfff2c8, 0.7);
        lanes.flash(Lanes.physical(e.who, player, e.lane), 0xfff2c8, 1.5);
        callout('Clash', '#fff2c8');
        log(`Strikes <b>clash</b> in the ${laneName(e.who, e.lane)}`);
        break;
      case 'whiff':
        if (mine) log(`${who(e.who)} whiff`);
        break;
      case 'blockWhiff':
        break;
      case 'slip':
        callout(e.who === player ? 'Slipped: counter!' : 'Slipped', e.who === player ? '#9fe4ff' : '#ff6a5a');
        log(`${who(e.who)} slips it: counter window`);
        break;
      case 'feint':
        if (mine) callout('Feint', '#d8c8ff');
        log(`${who(e.who)} feints the kick`);
        break;
      case 'grab':
        sfx.grab();
        if (e.result === 'hold') {
          callout(mine ? 'Grabbed: LMB knee or wait to throw' : 'Grabbed: E to break', mine ? '#ffb35a' : '#ff6a5a');
          log(`${who(e.who)} grabs`);
        } else if (e.result === 'broken') {
          callout('Grab broken', '#ffffff');
          log(`${who(e.who)} breaks the grab`);
        } else if (e.result === 'tech') callout('Grabs collide', '#ffffff');
        else if (e.result === 'fail') log(`${who(e.who)} grab beaten by a strike`);
        else log(`${who(e.who)} grab misses`);
        break;
      case 'knee':
        hitstop = T.hitstopHeavy;
        shake = Math.max(shake, 0.12 * T.shake);
        sfx.hit(true);
        sparks.burst(e.point, mine ? 0x9fe4ff : 0xff6a4a, 26, 3.5);
        log(`${who(e.who)} knee (${e.damage})`);
        break;
      case 'throw':
        hitstop = 90;
        shake = Math.max(shake, 0.16 * T.shake);
        setTimeout(() => sfx.slam(), 380);
        callout(mine ? 'Throw' : 'Thrown', mine ? '#ffb35a' : '#ff6a5a');
        log(`${who(e.who)} throws (${e.damage})`);
        break;
      case 'dodge':
        sfx.swing(false);
        break;
      case 'art':
        sfx.art(e.tradition);
        arts.cast(e.who, e.tradition);
        callout(ART_NAME[e.tradition], `#${TRADITION_COLOR[e.tradition].toString(16).padStart(6, '0')}`);
        log(`${who(e.who)} ${ART_NAME[e.tradition]}`);
        break;
      case 'bolt': {
        const col = e.result === 'parry' ? 0xffd35a : e.result === 'block' ? 0xffffff : 0xffa726;
        sparks.burst(e.point, col, 30, 3.5);
        if (e.result === 'hit') {
          sfx.hit(true);
          hitstop = T.hitstopHeavy;
          if (!mine) hurt = 0.35;
        } else if (e.result !== 'miss') sfx.block(true);
        log(`${who(e.who)} Agni Bolt ${e.result === 'hit' ? `burns (${e.damage})` : e.result === 'miss' ? 'misses' : `is ${e.result === 'parry' ? 'parried' : 'blocked'}`}`);
        break;
      }
      case 'death':
        hitstop = 260;
        if (mine) score.foe++;
        else score.me++;
        roundOver = 3.2;
        $('banner').textContent = mine ? 'DEFEAT' : 'VICTORY';
        $('banner').style.color = mine ? '#ff8a7a' : '#ffe9a0';
        $('banner').classList.add('show');
        break;
    }
  };
  player.emit = foe.emit = onEvent;

  // ---------- input ----------
  const canvas = renderer.domElement;
  const start = $('start');
  $('start-text').textContent = auto ? 'Auto-play demo' : 'Pick a tradition to begin';
  if (auto) start.classList.add('hidden');
  document.querySelectorAll<HTMLButtonElement>('#trad-pick button').forEach((b) => {
    b.onclick = () => {
      setTradition(b.dataset.t as Tradition);
      start.classList.add('hidden');
      started = true;
      sfx.unlock();
      canvas.requestPointerLock?.();
    };
  });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      drag = null;
      player.aimAttack(null);
      player.releaseAttack();
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sfx.unlock();
    if (!locked && started) canvas.requestPointerLock?.();
    if (auto || roundOver > 0 || !started) return;
    if (e.button === 0) {
      if (player.state === 'grab' && player.grabPhase === 'hold') {
        player.pressAttack(e.timeStamp);
        return;
      }
      drag = { button: 0, x: 0, y: 0, lane: null };
      player.aimAttack(null);
      player.pressAttack(e.timeStamp);
    }
    if (e.button === 2) {
      // right click while charging drops the strike and arms a block instead
      if (drag?.button === 0) {
        player.aimAttack(null);
        player.releaseAttack(e.timeStamp);
      }
      drag = { button: 2, x: 0, y: 0, lane: null };
    }
  });
  addEventListener('mouseup', (e) => {
    if (auto) return;
    if (e.button === 0) {
      if (drag?.button === 0) {
        player.aimAttack(drag.lane);
        drag = null;
      }
      player.releaseAttack(e.timeStamp);
    }
    if (e.button === 2 && drag?.button === 2) drag = null; // released without a drag: no block
  });
  addEventListener('mousemove', (e) => {
    if (auto || !started) return;
    flicks.push({ t: e.timeStamp, x: e.movementX, y: e.movementY });
    while (flicks.length && flicks[0].t < e.timeStamp - 400) flicks.shift();
    if (!drag) return;
    drag.x += e.movementX;
    drag.y += e.movementY;
    const len = Math.hypot(drag.x, drag.y);
    if (len > DRAG_MAX) (drag.x *= DRAG_MAX / len), (drag.y *= DRAG_MAX / len);
    drag.lane = dragLane(drag.x, drag.y);
    if (drag.lane) lastFlick = drag.lane;
    if (drag.button === 0) player.aimAttack(drag.lane);
    else if (drag.lane) {
      // a block is timing-critical, so it goes out the moment the drag picks its lane
      player.pressBlock(drag.lane);
      drag = null;
    }
  });
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyT') setTuning(TUNINGS[(TUNINGS.indexOf(tuning) + 1) % TUNINGS.length]);
    if (e.code === 'KeyY') setLevel((levelIx + 1) % AI_LEVELS.length);
    if (e.code === 'KeyP') setPassive(!ai.passive);
    if (e.code === 'KeyH') document.body.classList.toggle('help-open');
    if (auto || !started || roundOver > 0) return;
    if (e.code === 'Space') {
      e.preventDefault();
      readMove();
      player.dodge(player.move.lengthSq() > 0.01 ? player.move : new THREE.Vector3());
    }
    if (e.code === 'KeyE') player.pressGrab();
    if (e.code === 'KeyQ') player.castArt(laneFor(e.timeStamp));
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---------- frame ----------
  const camPos = new THREE.Vector3(0, 2, -6);
  const camLook = new THREE.Vector3(0, 1.3, 0);
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const lag = { me: 100, foe: 100 };
  let elapsed = 0;
  let last = performance.now();
  const perf = { frames: 0, sim: 0, render: 0 };
  let paused = false;
  (window as unknown as Record<string, unknown>).__fists = {
    player, foe, ai, lanes, setTuning, setLevel, setPassive, setTradition, resetRound, TUNINGS, score, perf, camera,
    pause: (on: boolean) => (paused = on),
    step: (ms: number) => {
      for (let t = 0; t < ms; t += 1000 / 60) step(1 / 60);
    },
    render: () => {
      updateCamera(1);
      updateHud();
      lanes.update(0.016, player, foe, camera, true);
      arts.update(0.001, [player, foe], camera);
      renderer.render(scene, camera);
    },
  };

  function readMove(): void {
    fwd.subVectors(foe.pos, player.pos).setY(0).normalize();
    right.set(-fwd.z, 0, fwd.x);
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    player.move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, r);
  }

  function step(dt: number): void {
    tmp.subVectors(foe.pos, player.pos).setY(0).normalize();
    fwd.copy(tmp);
    right.set(-fwd.z, 0, fwd.x);
    if (autoAi) autoAi.update(dt);
    else readMove();
    if (started) ai.update(dt);
    if (player.state === 'grab' && player.grabPhase === 'hold' && !auto) player.throwLane = flickAt(performance.now()) ?? lastFlick;
    player.update(dt);
    foe.update(dt);

    // keep apart and inside the court
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const d = tmp.length();
    const pinned = player.state === 'held' || foe.state === 'held';
    if (!pinned && d < 1.1 && d > 1e-4 && !player.dead && !foe.dead) {
      tmp.multiplyScalar((1.1 - d) / d / 2);
      foe.pos.add(tmp);
      player.pos.sub(tmp);
    }
    for (const f of [player, foe]) {
      const r = Math.hypot(f.pos.x, f.pos.z);
      if (r > ARENA_RADIUS) f.pos.multiplyScalar(ARENA_RADIUS / r);
      f.pos.y = 0;
    }
    sparks.update(dt);
    shock.update(dt);
  }

  function updateCamera(k: number): void {
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const dist = tmp.length();
    tmp.normalize();
    const T = tuning;
    // low, behind the right shoulder, both fighters and the lanes between them in frame
    tmp2.set(-tmp.z, 0, tmp.x);
    const back = T.camDist + Math.max(0, dist - 2) * 0.45;
    const wantPos = new THREE.Vector3().copy(player.pos).addScaledVector(tmp, -back).addScaledVector(tmp2, T.camSide).setY(T.camHeight);
    const wantLook = new THREE.Vector3().copy(player.pos).addScaledVector(tmp, Math.min(dist, 3.2) * 0.6).setY(1.35);
    camPos.lerp(wantPos, k);
    camLook.lerp(wantLook, k);
    camera.fov += (T.camFov - camera.fov) * k;
    camera.updateProjectionMatrix();
    camera.position.copy(camPos);
    if (shake > 0) camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
    if (camera.position.y < 0.3) camera.position.y = 0.3;
    camera.lookAt(camLook);
  }

  function updateHud(): void {
    $('hp-me').style.width = `${player.hp}%`;
    $('hp-foe').style.width = `${foe.hp}%`;
    if (lag.me !== player.hp) $('hp-me-lag').style.width = `${(lag.me = player.hp)}%`;
    if (lag.foe !== foe.hp) $('hp-foe-lag').style.width = `${(lag.foe = foe.hp)}%`;
    $('st-me').style.width = `${player.stamina}%`;
    $('st-foe').style.width = `${foe.stamina}%`;
    $('fo-me').style.width = `${player.focus}%`;
    $('fo-foe').style.width = `${foe.focus}%`;
    $('fo-me').parentElement!.classList.toggle('ready', player.focusReady);
    $('fo-foe').parentElement!.classList.toggle('ready', foe.focusReady);
    $('st-me').parentElement!.classList.toggle('out', player.exhausted);
    $('st-foe').parentElement!.classList.toggle('out', foe.exhausted);
    const pips = (n: number) => Array.from({ length: Math.max(3, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    if ($('score-me').dataset.n !== String(score.me)) ($('score-me').innerHTML = pips(score.me)), ($('score-me').dataset.n = String(score.me));
    if ($('score-foe').dataset.n !== String(score.foe)) ($('score-foe').innerHTML = pips(score.foe)), ($('score-foe').dataset.n = String(score.foe));
    // what the next press will be
    const a = player.attack;
    const next = player.state === 'grab' && player.grabPhase === 'hold'
      ? `Holding: <b>LMB</b> knee · throw ${player.throwLane}`
      : player.counterReady
        ? '<b class="gold">Counter ready</b>: strike now'
        : player.state === 'attack' && a
          ? `${a.decided ? (a.heavy ? KICK_NAME[a.lane] : PUNCH[a.lane].name) : 'winding up…'} · ${a.lane} lane`
          : player.state === 'block' && player.blk
            ? `Block · ${player.blk.lane} lane${player.blk.result !== 'none' ? ` · ${player.blk.result}` : ''}`
            : player.state === 'charge'
              ? `${player.chargeT >= tuning.holdMs ? '<b class="gold">Kick</b>' : 'Punch'} charging · ${player.chargeLane ? `<b>${player.chargeLane}</b> lane · release to throw` : 'drag to pick a lane · release here cancels'}`
              : drag?.button === 2
                ? 'Block armed · drag to a lane'
                : 'Hold <b>LMB</b> + drag: strike · <b>RMB</b> + drag: block';
    $('next').innerHTML = next;
    hurt = Math.max(0, hurt - 0.016);
    document.body.classList.toggle('hurt', hurt > 0);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    perf.frames++;
    let dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (paused) return;
    const rdt = Math.min(0.1, dt);
    elapsed += dt;
    if (hitstop > 0) {
      hitstop -= dt * 1000;
      dt *= 0.05;
    }
    if (roundOver > 0) {
      roundOver -= dt;
      dt *= 0.45;
      if (roundOver <= 0) resetRound();
    }
    const tSim = performance.now();
    let left = dt;
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 60);
      step(h);
      left -= h;
    }
    perf.sim += performance.now() - tSim;

    const fresh = flickAt(now);
    if (fresh) lastFlick = fresh;
    lanes.preview = drag?.lane ?? null;
    const charging = player.state === 'charge';
    lanes.marker = drag
      ? {
          x: Math.max(-1, Math.min(1, drag.x / DRAG_MAX)),
          y: Math.max(0, Math.min(1, -drag.y / DRAG_MAX)),
          block: drag.button === 2,
          charge: charging ? Math.min(1, player.chargeT / tuning.chargeFull) : 0,
          heavy: charging && player.chargeT >= tuning.holdMs,
        }
      : null;
    shake = Math.max(0, shake - rdt * 0.6);
    updateCamera(1 - Math.exp(-10 * rdt));
    lanes.update(rdt, player, foe, camera, !player.dead && !foe.dead);
    arts.update(rdt, [player, foe], camera);
    updateHud();
    arena.update(elapsed, player.pos, camera);
    const tR = performance.now();
    renderer.render(scene, camera);
    perf.render += performance.now() - tR;
  }
  requestAnimationFrame(frame);
}

init().catch((err) => {
  console.error(err);
  $('start-text').textContent = `Failed to load: ${err}`;
});
void DIRS;
