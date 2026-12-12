// Duel Lab: For Honor-style 1v1 with three guard sides, driven by the game's four mouse inputs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { buildArena, ARENA_RADIUS } from './arena';
import { DuelAI } from './ai';
import { buildClipSet, DIRS, Fighter, mirror, type Dir, type DuelEvent } from './fighter';
import { BladeTrail, Sfx, Sparks } from './fx';
import { AI_LEVELS, TUNINGS, type Tuning } from './tuning';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const params = new URLSearchParams(location.search);
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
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
const pmrem = new THREE.PMREMGenerator(renderer);
const bladeEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 6000);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- guard widgets (three segments: left / top / right, as in For Honor) ----------
const SEG_ANGLES: Record<Dir, [number, number]> = { top: [-38, 38], right: [52, 128], left: [-128, -52] };
function arcPath(a0: number, a1: number, r0: number, r1: number): string {
  const pt = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(66 + Math.sin(a) * r).toFixed(1)} ${(66 - Math.cos(a) * r).toFixed(1)}`;
  };
  return `M${pt(a0, r1)} A${r1} ${r1} 0 0 1 ${pt(a1, r1)} L${pt(a1, r0)} A${r0} ${r0} 0 0 0 ${pt(a0, r0)} Z`;
}
interface Widget {
  el: HTMLElement;
  segs: Record<Dir, SVGPathElement>;
  ring: SVGCircleElement;
  charge: SVGCircleElement;
}
function makeWidget(id: string): Widget {
  const el = $(id);
  el.innerHTML =
    `<svg viewBox="0 0 132 132">` +
    DIRS.map((d) => `<path class="seg" data-dir="${d}" d="${arcPath(SEG_ANGLES[d][0], SEG_ANGLES[d][1], 38, 56)}"/>`).join('') +
    `<circle class="ring" cx="66" cy="66" r="0"/><circle class="charge" cx="66" cy="66" r="30" stroke-dasharray="188.5" stroke-dashoffset="188.5"/>` +
    `<path class="gb" d="M66 44 L84 54 L80 78 L66 90 L52 78 L48 54 Z M58 60 L74 76 M74 60 L58 76"/></svg>`;
  const segs = {} as Record<Dir, SVGPathElement>;
  el.querySelectorAll<SVGPathElement>('.seg').forEach((s) => (segs[s.dataset.dir as Dir] = s));
  return { el, segs, ring: el.querySelector('.ring')!, charge: el.querySelector('.charge')! };
}
const wFoe = makeWidget('gw-foe');
const wMe = makeWidget('gw-me');

// ---------- state ----------
let tuning: Tuning = TUNINGS.find((t) => t.id === params.get('tuning')) ?? TUNINGS[0];
let levelIx = Math.max(0, AI_LEVELS.findIndex((l) => l.id === (params.get('ai') ?? 'duelist')));
const auto = params.has('auto');
const keys = new Set<string>();
const sfx = new Sfx();
const sparks = new Sparks();
scene.add(sparks.points);

let hitstop = 0;
let shake = 0;
let hurt = 0;
let camYaw = Math.PI;
let camPitch = 0.22;
let stanceBlend = 0;
const guardAcc = new THREE.Vector2();
let rmbDownAt = -1;
let locked = false;
const score = { me: 0, foe: 0 };
let roundOver = 0;
let lastParryWarn: unknown = null;

function callout(text: string, color: string): void {
  const el = $('callout');
  el.textContent = text;
  el.style.color = color;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

async function init(): Promise<void> {
  const loader = new GLTFLoader();
  const [arena, g1, g2, swordGltf] = await Promise.all([
    buildArena(scene, loader),
    loader.loadAsync('/models/AnimationLibrary_Godot_Standard.gltf'),
    loader.loadAsync('/animsets/ual2/UAL2_Standard.glb'),
    loader.loadAsync('/inhouse/sword.glb'),
  ]);
  const clips: THREE.AnimationClip[] = [...g1.animations];
  const names = new Set(clips.map((c) => c.name));
  for (const c of g2.animations) if (!names.has(c.name)) clips.push(renameUal2Clip(c));
  const set = buildClipSet(clips);

  swordGltf.scene.traverse((n) => {
    const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.isMeshStandardMaterial) {
      m.envMap = bladeEnv;
      m.envMapIntensity = 0.9;
    }
  });
  const player = new Fighter(SkeletonUtils.clone(g1.scene), swordGltf.scene.clone(true), set, tuning, 0xe9eef5);
  const foe = new Fighter(SkeletonUtils.clone(g1.scene), swordGltf.scene.clone(true), set, tuning, 0xc8463c);
  player.foe = foe;
  foe.foe = player;
  scene.add(player.group, foe.group);
  const trailMe = new BladeTrail(0x9fe0ff);
  const trailFoe = new BladeTrail(0xff6a4a);
  scene.add(trailMe.mesh, trailFoe.mesh);

  const ai = new DuelAI(foe, AI_LEVELS[levelIx]);
  const autoAi = auto ? new DuelAI(player, AI_LEVELS[1]) : null;

  // lock-on ring under the opponent
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.7, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false }),
  );
  ring.renderOrder = 2;
  scene.add(ring);

  function resetRound(): void {
    player.reset(0, -2.3, 0);
    foe.reset(0, 2.3, Math.PI);
    ai.reset();
    roundOver = 0;
    $('banner').classList.remove('show');
    camYaw = Math.PI;
  }

  function setTuning(t: Tuning): void {
    tuning = t;
    player.T = foe.T = t;
    player.telegraph = 1;
    foe.telegraph = t.aiTelegraph;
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
  resetRound();

  // ---------- combat events -> feedback ----------
  const onEvent = (e: DuelEvent): void => {
    const mine = e.who === player;
    const T = tuning;
    switch (e.type) {
      case 'swing':
        sfx.whoosh(e.heavy);
        break;
      case 'hit':
        hitstop = e.heavy ? T.hitstopHeavy : T.hitstopLight;
        shake = Math.max(shake, (e.heavy ? 0.16 : 0.07) * T.shake);
        sfx.hit(e.heavy);
        sparks.burst(e.point, mine ? 0xfff0c0 : 0xff5a3c, e.heavy ? 34 : 16, e.heavy ? 4.5 : 3);
        if (!mine) hurt = 0.35;
        if (e.heavy) callout(mine ? `Heavy  ${e.damage}` : 'Hit', mine ? '#ffd35a' : '#ff6a5a');
        break;
      case 'block':
        hitstop = T.hitstopLight * 0.7;
        shake = Math.max(shake, 0.05 * T.shake);
        sfx.clang(e.heavy);
        sparks.burst(e.point, 0xffe9a8, e.heavy ? 26 : 14, 4);
        callout(e.crushed ? 'Guard crushed' : 'Blocked', mine ? '#cfd6e0' : '#ffffff');
        break;
      case 'parry':
        hitstop = T.hitstopParry;
        shake = Math.max(shake, 0.12 * T.shake);
        sfx.parry();
        sparks.burst(e.point, 0xa8e4ff, 60, 6.5);
        callout(mine ? 'Parry' : 'Parried', mine ? '#9fe0ff' : '#ff6a5a');
        break;
      case 'feint':
        if (mine) callout('Feint', '#d8c8ff');
        break;
      case 'gb':
        sfx.shove();
        if (e.result === 'break') {
          hitstop = 70;
          shake = Math.max(shake, 0.09 * T.shake);
          callout(mine ? 'Guard break' : 'Guard broken', mine ? '#ffb35a' : '#ff6a5a');
        } else if (e.result === 'tech') callout('Shove countered', '#ffffff');
        break;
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

  // ---------- input: the four mouse inputs ----------
  const canvas = renderer.domElement;
  const start = $('start');
  $('start-text').innerHTML = auto ? 'Auto-play demo' : 'Click to lock the mouse and begin';
  if (auto) start.classList.add('hidden');
  start.addEventListener('click', () => {
    start.classList.add('hidden');
    sfx.unlock();
    canvas.requestPointerLock?.();
  });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      player.releaseAttack();
      player.setStance(false);
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sfx.unlock();
    if (!locked) canvas.requestPointerLock?.();
    if (auto || roundOver > 0) return;
    if (e.button === 0) player.pressAttack(e.timeStamp);
    if (e.button === 2) {
      rmbDownAt = e.timeStamp;
      player.setStance(true);
      guardAcc.set(0, 0);
    }
  });
  addEventListener('mouseup', (e) => {
    if (auto) return;
    if (e.button === 0) player.releaseAttack(e.timeStamp);
    if (e.button === 2) {
      // a short right click is the guard break; letting go during a heavy wind-up is the feint
      const tap = rmbDownAt > 0 && e.timeStamp - rmbDownAt < 200;
      rmbDownAt = -1;
      player.setStance(false);
      if (tap) player.guardBreak();
    }
  });
  addEventListener('mousemove', (e) => {
    if (auto) return;
    if (player.stance) {
      guardAcc.x += e.movementX;
      guardAcc.y += e.movementY;
      if (guardAcc.length() > 26) {
        const ax = Math.abs(guardAcc.x);
        if (-guardAcc.y > ax * 0.9) player.setGuard('top');
        else if (ax > 12) player.setGuard(guardAcc.x < 0 ? 'left' : 'right');
        guardAcc.set(0, 0);
      }
    } else if (locked) {
      camYaw -= e.movementX * 0.0026;
      camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.002, -0.2, 0.9);
    }
  });
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'KeyT') setTuning(TUNINGS[(TUNINGS.indexOf(tuning) + 1) % TUNINGS.length]);
    if (e.code === 'KeyY') setLevel((levelIx + 1) % AI_LEVELS.length);
    if (e.code === 'KeyP') setPassive(!ai.passive);
    if (e.code === 'Space' && !auto) {
      e.preventDefault();
      player.dodge(player.move.lengthSq() > 0.01 ? player.move : new THREE.Vector3());
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // hooks for automated play-testing
  (window as unknown as Record<string, unknown>).__duel = { player, foe, ai, setTuning, setLevel, setPassive, resetRound, TUNINGS, score };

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
  const perf = { frames: 0, sim: 0, render: 0, calls: 0, tris: 0 };
  (window as unknown as { __duel: Record<string, unknown> }).__duel.perf = perf;

  function step(dt: number): void {
    // movement relative to the camera
    camera.getWorldDirection(fwd).setY(0).normalize();
    right.set(-fwd.z, 0, fwd.x);
    if (autoAi) autoAi.update(dt);
    else {
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      player.move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, r);
      player.sprint = keys.has('ShiftLeft');
    }
    ai.update(dt);
    player.update(dt);
    foe.update(dt);

    // keep apart and inside the court
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const d = tmp.length();
    if (d < 1.15 && d > 1e-4 && !player.dead && !foe.dead) {
      tmp.multiplyScalar((1.15 - d) / d / 2);
      foe.pos.add(tmp);
      player.pos.sub(tmp);
    }
    for (const f of [player, foe]) {
      const r = Math.hypot(f.pos.x, f.pos.z);
      if (r > ARENA_RADIUS) f.pos.multiplyScalar(ARENA_RADIUS / r);
      f.pos.y = 0;
    }
    sparks.update(dt);
    const sw = (f: Fighter) => f.state === 'attack' && !!f.attack && (f.attack.phase === 'strike' || (f.attack.phase === 'recover' && f.attack.phaseT < 90));
    trailMe.update(dt, player.base, player.tip, sw(player), player.attack?.heavy ? 1 : 0.6);
    trailFoe.update(dt, foe.base, foe.tip, sw(foe), foe.attack?.heavy ? 1 : 0.6);
  }

  function updateWidget(w: Widget, f: Fighter, onScreenMirror: boolean, show: boolean, scale: number): void {
    tmp.copy(f.pos).setY(1.32).project(camera);
    const vis = show && tmp.z < 1 && !f.dead;
    w.el.classList.toggle('on', vis);
    if (!vis) return;
    const x = (tmp.x * 0.5 + 0.5) * innerWidth;
    const y = (-tmp.y * 0.5 + 0.5) * innerHeight;
    w.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale})`;
    const a = f.state === 'attack' && f.attack && f.attack.phase !== 'recover' ? f.attack : null;
    const shown = (d: Dir) => (onScreenMirror ? mirror(d) : d);
    const impact = f.impactIn();
    for (const d of DIRS) {
      const s = w.segs[shown(d)];
      const atk = !!a && (a.free || a.dir === d);
      s.classList.toggle('sel', !a && f.stance && f.guard === d);
      s.classList.toggle('atk', atk);
      s.classList.toggle('heavy', atk && !!a && a.heavy);
      s.classList.toggle('now', atk && impact < f.foe.T.parryWindow);
    }
    // closing ring: reaches the segments at the moment of impact
    w.ring.setAttribute('r', a && onScreenMirror ? (40 + 46 * (1 - f.windupProgress())).toFixed(1) : '0');
    w.charge.setAttribute('stroke-dashoffset', (188.5 * (1 - (onScreenMirror ? 0 : f.charge))).toFixed(1));
    w.el.classList.toggle('gbwarn', f.state === 'gb' && f.stateT < f.T.gbStartup);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    perf.frames++;
    let dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    elapsed += dt;

    if (hitstop > 0) {
      hitstop -= dt * 1000;
      dt *= 0.04;
    }
    if (roundOver > 0) {
      roundOver -= dt;
      dt *= 0.45;
      if (roundOver <= 0) resetRound();
    }
    const tSim = performance.now();
    let left = dt;
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 45);
      step(h);
      left -= h;
    }

    perf.sim += performance.now() - tSim;

    // parry cue
    const fa = foe.state === 'attack' ? foe.attack : null;
    if (fa && fa !== lastParryWarn && foe.impactIn() < tuning.parryWindow) {
      lastParryWarn = fa;
      sfx.warn();
    }

    // ---------- camera ----------
    const rdt = Math.min(0.1, (now - (frame as unknown as { t?: number }).t! || 16) / 1000);
    (frame as unknown as { t?: number }).t = now;
    const wantStance = (player.stance || player.state === 'attack' || player.state === 'gb' || auto) && !foe.dead && !player.dead;
    stanceBlend += ((wantStance ? 1 : 0) - stanceBlend) * (1 - Math.exp(-7 * rdt));
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const dist = tmp.length();
    tmp.normalize();
    if (stanceBlend > 0.5) camYaw = Math.atan2(-tmp.x, -tmp.z);
    // duel camera: low, close, over the right shoulder, both fighters in frame
    const T = tuning;
    tmp2.set(-tmp.z, 0, tmp.x);
    const duelPos = new THREE.Vector3().copy(player.pos).addScaledVector(tmp, -T.camDist).addScaledVector(tmp2, T.camSide).setY(T.camHeight);
    const duelLook = new THREE.Vector3().copy(player.pos).addScaledVector(tmp, Math.min(dist, 3) * 0.8).setY(1.25);
    const cd = 4.6;
    const freePos = new THREE.Vector3(
      player.pos.x + Math.sin(camYaw) * Math.cos(camPitch) * cd,
      1.5 + Math.sin(camPitch) * cd,
      player.pos.z + Math.cos(camYaw) * Math.cos(camPitch) * cd,
    );
    const freeLook = new THREE.Vector3().copy(player.pos).setY(1.35);
    const k = 1 - Math.exp(-(wantStance ? 9 : 14) * rdt);
    camPos.lerp(duelPos.lerp(freePos, 1 - stanceBlend), k);
    camLook.lerp(duelLook.lerp(freeLook, 1 - stanceBlend), k);
    camera.fov += (THREE.MathUtils.lerp(55, T.camFov, stanceBlend) - camera.fov) * k;
    camera.updateProjectionMatrix();
    shake = Math.max(0, shake - rdt * 0.6);
    camera.position.copy(camPos);
    if (shake > 0) camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
    if (camera.position.y < 0.3) camera.position.y = 0.3;
    camera.lookAt(camLook);

    // ---------- hud ----------
    document.body.classList.toggle('stance', stanceBlend > 0.5);
    hurt = Math.max(0, hurt - rdt);
    document.body.classList.toggle('hurt', hurt > 0);
    const showW = stanceBlend > 0.4 && roundOver <= 0;
    updateWidget(wFoe, foe, true, showW, THREE.MathUtils.clamp(3.2 / camera.position.distanceTo(foe.pos), 0.95, 1.5));
    updateWidget(wMe, player, false, showW, 0.8);
    ring.position.copy(foe.pos).setY(0.04);
    (ring.material as THREE.MeshBasicMaterial).opacity = stanceBlend * 0.85;
    ring.rotation.y = elapsed * 0.6;
    $('hp-me').style.width = `${player.hp}%`;
    $('hp-foe').style.width = `${foe.hp}%`;
    if (lag.me !== player.hp) $('hp-me-lag').style.width = `${(lag.me = player.hp)}%`;
    if (lag.foe !== foe.hp) $('hp-foe-lag').style.width = `${(lag.foe = foe.hp)}%`;
    $('st-me').style.width = `${player.stamina}%`;
    $('st-foe').style.width = `${foe.stamina}%`;
    $('st-me').parentElement!.classList.toggle('out', player.exhausted);
    $('st-foe').parentElement!.classList.toggle('out', foe.exhausted);
    const pips = (n: number) => Array.from({ length: Math.max(3, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    if ($('score-me').dataset.n !== String(score.me)) ($('score-me').innerHTML = pips(score.me)), ($('score-me').dataset.n = String(score.me));
    if ($('score-foe').dataset.n !== String(score.foe)) ($('score-foe').innerHTML = pips(score.foe)), ($('score-foe').dataset.n = String(score.foe));

    arena.update(elapsed, player.pos, camera);
    const tR = performance.now();
    renderer.render(scene, camera);
    perf.render += performance.now() - tR;
    perf.calls = renderer.info.render.calls;
    perf.tris = renderer.info.render.triangles;
  }
  requestAnimationFrame(frame);
}

init().catch((err) => {
  console.error(err);
  $('start-text').textContent = `Failed to load: ${err}`;
});
