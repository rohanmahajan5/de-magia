// 3-Lane Duel Lab: transient left/top/right lanes in the space between fighters,
// flick-directed attacks & timed blocks/parries, same-lane clashes, feints, guard breaks, and tradition magic imbues.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { buildArena, ARENA_RADIUS } from './arena';
import { DuelAI } from './ai';
import { buildClipSet, DIRS, Fighter, mirror, type Dir, type DuelEvent } from './fighter';
import { BladeTrail, Sfx, Sparks } from './fx';
import { LaneVisualizer } from './lanes';
import { TRADITION_IDS, TRADITIONS, TraditionVfx, type TraditionId } from './traditions';
import { AI_LEVELS, TUNINGS, type Tuning } from './tuning';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const params = new URLSearchParams(location.search);
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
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

// ---------- state ----------
let tuning: Tuning = TUNINGS.find((t) => t.id === params.get('tuning')) ?? TUNINGS[0];
let levelIx = Math.max(0, AI_LEVELS.findIndex((l) => l.id === (params.get('ai') ?? 'duelist')));
let playerTrad: TraditionId = (TRADITION_IDS.find((id) => id === params.get('tradition')) ?? 'kabbalah');
const auto = params.has('auto');
const keys = new Set<string>();
const sfx = new Sfx();
const sparks = new Sparks();
const lanes = new LaneVisualizer();
const tradVfx = new TraditionVfx();
scene.add(sparks.points, lanes.group, tradVfx.group);

let hitstop = 0;
let shake = 0;
let hurt = 0;
let locked = false;
interface DragGesture {
  kind: 'attack' | 'block';
  x: number;
  y: number;
  lane: Dir | null;
  holdMs: number;
  fired: boolean;
}
const DRAG_DEADZONE = 14;
const DRAG_MAX_R = 40;
let gesture: DragGesture | null = null;
let camYawOffset = 0;

function laneFromDrag(x: number, y: number): Dir | null {
  const r = Math.hypot(x, y);
  if (r < DRAG_DEADZONE) return null;
  if (-y > Math.abs(x) * 0.8) return 'top';
  return x < 0 ? 'left' : 'right';
}
const score = { me: 0, foe: 0 };
let roundOver = 0;
let lastParryWarn: unknown = null;
const eventLog: { type: string; who: string; detail?: string }[] = [];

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

  function pickFoeTradition(mine: TraditionId): TraditionId {
    const idx = (TRADITION_IDS.indexOf(mine) + 1) % TRADITION_IDS.length;
    return TRADITION_IDS[idx];
  }

  function setTradition(id: TraditionId): void {
    playerTrad = id;
    player.tradition = id;
    foe.tradition = pickFoeTradition(id);
    const sp = TRADITIONS[id];
    const fsp = TRADITIONS[foe.tradition];
    $('trad-me').innerHTML = `${sp.iconSvg} ${sp.name}`;
    $('trad-me').style.color = sp.color;
    $('mp-me').style.background = sp.color;
    $('trad-foe').innerHTML = `${fsp.iconSvg} ${fsp.name}`;
    $('trad-foe').style.color = fsp.color;
    $('mp-foe').style.background = fsp.color;
    $('trad-note').textContent = `${sp.imbueName}: ${sp.summary}`;
    document.querySelectorAll<HTMLButtonElement>('#traditions button').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
    document.querySelectorAll<HTMLButtonElement>('#start-trads button').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
  }

  function resetRound(): void {
    player.reset(0, -2.2, 0);
    foe.reset(0, 2.2, Math.PI);
    ai.reset();
    gesture = null;
    roundOver = 0;
    $('banner').classList.remove('show');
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

  // Build tradition buttons (panel + start screen)
  for (const id of TRADITION_IDS) {
    const sp = TRADITIONS[id];
    const pb = document.createElement('button');
    pb.innerHTML = `${sp.iconSvg} ${sp.name}`;
    pb.dataset.id = id;
    pb.onclick = () => setTradition(id);
    $('traditions').appendChild(pb);

    const card = document.createElement('button');
    card.className = 'trad-card';
    card.dataset.id = id;
    card.style.setProperty('--tc', sp.color);
    card.innerHTML = `<div class="tc-top"><span class="tc-glyph">${sp.iconSvg}</span><div><div class="tc-name">${sp.name}</div><div class="tc-role">${sp.role}</div></div></div><div class="tc-desc"><b>${sp.imbueName}</b> — ${sp.summary}</div>`;
    card.onclick = () => setTradition(id);
    $('start-trads').appendChild(card);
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

  setTradition(playerTrad);
  setTuning(tuning);
  setLevel(levelIx);
  setPassive(params.has('passive'));
  resetRound();

  // ---------- combat events -> feedback ----------
  const onEvent = (e: DuelEvent): void => {
    const mine = e.who === player;
    const T = tuning;
    eventLog.push({ type: e.type, who: mine ? 'player' : 'foe' });
    if (eventLog.length > 40) eventLog.shift();

    switch (e.type) {
      case 'swing':
        sfx.whoosh(e.heavy);
        break;
      case 'hit':
        hitstop = e.heavy ? T.hitstopHeavy : T.hitstopLight;
        shake = Math.max(shake, (e.heavy ? 0.16 : 0.07) * T.shake);
        sfx.hit(e.heavy);
        if (e.imbued) {
          const sp = TRADITIONS[e.imbued];
          sparks.burst(e.point, sp.hex, 38, 5.2);
          tradVfx.spawnImpact(e.imbued, e.point, e.target.pos);
          callout(mine ? `${sp.imbueName}! ${e.damage}` : sp.imbueName, sp.color);
        } else {
          sparks.burst(e.point, mine ? 0xfff0c0 : 0xff5a3c, e.heavy ? 34 : 16, e.heavy ? 4.5 : 3);
          if (e.heavy) callout(mine ? `Heavy ${e.damage}` : 'Hit', mine ? '#ffd35a' : '#ff6a5a');
        }
        if (!mine) hurt = 0.35;
        break;
      case 'block':
        hitstop = T.hitstopLight * 0.7;
        shake = Math.max(shake, 0.05 * T.shake);
        sfx.clang(e.heavy);
        sparks.burst(e.point, e.imbued ? TRADITIONS[e.imbued].hex : 0x66e8ff, e.heavy ? 28 : 16, 4.2);
        if (e.imbued) tradVfx.spawnImpact(e.imbued, e.point, e.target.pos);
        callout(e.crushed ? 'Guard crushed' : 'Blocked', mine ? '#cfd6e0' : '#66e8ff');
        break;
      case 'parry':
        hitstop = T.hitstopParry;
        shake = Math.max(shake, 0.12 * T.shake);
        sfx.parry();
        sparks.burst(e.point, 0xa8f0ff, 64, 6.8);
        callout(mine ? (e.counterImbue ? 'Arcane Parry!' : 'Parry!') : 'Parried', mine ? '#9fe8ff' : '#ff6a5a');
        break;
      case 'clash':
        hitstop = T.hitstopHeavy * 0.9;
        shake = Math.max(shake, 0.12 * T.shake);
        sfx.clash();
        sparks.burst(e.point, 0xfff2a8, 52, 6.2);
        tradVfx.spawnClash(e.point);
        callout('Clash!', '#fff0a0');
        break;
      case 'feint':
        if (mine) callout('Feint', '#d8c8ff');
        break;
      case 'imbue':
        sfx.imbue();
        sparks.burst(e.who.tip.getWorldPosition(new THREE.Vector3()), TRADITIONS[e.tradition].hex, 18, 2.4);
        if (mine) callout(TRADITIONS[e.tradition].imbueName, TRADITIONS[e.tradition].color);
        break;
      case 'gb':
        sfx.shove();
        if (e.result === 'break') {
          hitstop = 70;
          shake = Math.max(shake, 0.09 * T.shake);
          callout(mine ? 'Guard break' : 'Guard broken', mine ? '#ffb35a' : '#ff6a5a');
        } else if (e.result === 'tech') {
          callout('Shove countered', '#ffffff');
        }
        break;
      case 'dodge':
        if (e.jadeDash) {
          sparks.burst(e.who.pos.clone().setY(1.1), TRADITIONS.daoist.hex, 24, 3.6);
        }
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

  // ---------- input: press-hold-drag-to-lane controls ----------
  const canvas = renderer.domElement;
  const start = $('start');
  $('start-text').textContent = auto ? 'Auto-play demo' : 'Ready — click Enter Duel to begin';
  if (auto || params.has('nostart')) start.classList.add('hidden');

  $('start-btn').addEventListener('click', () => {
    start.classList.add('hidden');
    sfx.unlock();
    canvas.requestPointerLock?.();
  });

  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      gesture = null;
      player.releaseAttack();
      player.setImbueHold(false);
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sfx.unlock();
    if (!locked && start.classList.contains('hidden')) canvas.requestPointerLock?.();
    if (auto || roundOver > 0 || !start.classList.contains('hidden')) return;
    if (e.button === 0) {
      // Press & hold LMB: begin charging at the center (camera locked while held)
      gesture = { kind: 'attack', x: 0, y: 0, lane: null, holdMs: 0, fired: false };
    } else if (e.button === 2) {
      // During heavy wind-up -> Feint; otherwise -> hold & slight drag for discrete timed Block
      if (!player.feint()) {
        gesture = { kind: 'block', x: 0, y: 0, lane: null, holdMs: 0, fired: false };
      }
    } else if (e.button === 1) {
      e.preventDefault();
      gesture = null;
      player.guardBreak();
    }
  });
  addEventListener('mouseup', (e) => {
    if (auto) return;
    if (e.button === 0 && gesture?.kind === 'attack') {
      const g = gesture;
      gesture = null;
      if (g.lane !== null) {
        player.throwChargedAttack(g.lane, g.holdMs);
      } else if (g.holdMs >= 160) {
        callout('Cancelled', '#9fb0c8');
      }
    } else if (e.button === 2 && gesture?.kind === 'block') {
      gesture = null;
    }
  });
  addEventListener('mousemove', (e) => {
    if (auto || (!locked && !start.classList.contains('hidden'))) return;
    if (gesture) {
      // Camera NEVER turns while LMB or RMB is held; mouse movement drives the center drag marker
      gesture.x += e.movementX;
      gesture.y += e.movementY;
      const r = Math.hypot(gesture.x, gesture.y);
      if (r > DRAG_MAX_R) {
        gesture.x = (gesture.x / r) * DRAG_MAX_R;
        gesture.y = (gesture.y / r) * DRAG_MAX_R;
      }
      gesture.lane = laneFromDrag(gesture.x, gesture.y);
      if (gesture.kind === 'block' && !gesture.fired && gesture.lane !== null) {
        player.throwBlock(gesture.lane);
        gesture.fired = true;
      }
    } else if (locked) {
      // Subtle free shoulder look only when neither LMB nor RMB is held
      camYawOffset = Math.max(-0.32, Math.min(0.32, camYawOffset - e.movementX * 0.0014));
    }
  });
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Digit1') setTradition('kabbalah');
    if (e.code === 'Digit2') setTradition('vedic');
    if (e.code === 'Digit3') setTradition('daoist');
    if (e.code === 'KeyT') setTuning(TUNINGS[(TUNINGS.indexOf(tuning) + 1) % TUNINGS.length]);
    if (e.code === 'KeyY') setLevel((levelIx + 1) % AI_LEVELS.length);
    if (e.code === 'KeyP') setPassive(!ai.passive);
    if (auto || roundOver > 0) return;
    if (e.code === 'KeyQ' && !e.repeat) player.setImbueHold(true);
    if (e.code === 'KeyE' && !e.repeat) player.guardBreak();
    if (e.code === 'KeyF' && !e.repeat) player.feint();
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      player.dodge(player.move.lengthSq() > 0.01 ? player.move : new THREE.Vector3());
    }
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyQ') player.setImbueHold(false);
  });
  addEventListener('blur', () => {
    keys.clear();
    gesture = null;
    player.setImbueHold(false);
  });

  // ---------- frame & sim ----------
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

  function step(dt: number): void {
    if (gesture && gesture.kind === 'attack') {
      if (player.dead || player.state === 'hit' || player.state === 'stagger' || player.state === 'clash' || player.state === 'bounce') {
        gesture = null;
      } else {
        gesture.holdMs += dt * 1000;
      }
    }
    if (!gesture) camYawOffset *= Math.exp(-3.5 * dt);
    camera.getWorldDirection(fwd).setY(0).normalize();
    right.set(-fwd.z, 0, fwd.x);
    if (autoAi) autoAi.update(dt);
    else {
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      player.move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, r);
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
    tradVfx.update(dt);

    const sw = (f: Fighter) => f.state === 'attack' && !!f.attack && (f.attack.phase === 'strike' || (f.attack.phase === 'recover' && f.attack.phaseT < 90));
    trailMe.setColor(player.attack?.imbued ? TRADITIONS[player.attack.imbued].hex : 0x9fe0ff);
    trailFoe.setColor(foe.attack?.imbued ? TRADITIONS[foe.attack.imbued].hex : 0xff6a4a);
    trailMe.update(dt, player.base, player.tip, sw(player), player.attack?.heavy || player.attack?.imbued ? 1 : 0.6);
    trailFoe.update(dt, foe.base, foe.tip, sw(foe), foe.attack?.heavy || foe.attack?.imbued ? 1 : 0.6);
  }

  const laneNodes: Record<Dir, HTMLElement> = {
    left: $('ln-left'),
    top: $('ln-top'),
    right: $('ln-right'),
  };
  const gbEl = $('ln-gb');

  function updateLaneHud(): void {
    const show = !player.dead && !foe.dead && roundOver <= 0;
    $('lane-hud').style.display = show ? 'block' : 'none';
    if (!show) return;

    const meAtk = player.activeAttackLane();
    const foeAtkLocal = foe.activeAttackLane();
    const foeAtk = foeAtkLocal ? mirror(foeAtkLocal) : null;
    const meBlk = player.activeBlockLane();
    const foeBlkLocal = foe.activeBlockLane();
    const foeBlk = foeBlkLocal ? mirror(foeBlkLocal) : null;
    const foeInParry = foeAtk !== null && foe.impactIn() <= tuning.parryWindow;

    for (const d of DIRS) {
      const node = laneNodes[d];
      const tag = node.querySelector('.tag') as HTMLElement;
      lanes.getLanePoint(d, 0.5, player, foe, tmp);
      tmp.project(camera);
      if (tmp.z >= 1) {
        node.style.opacity = '0';
        continue;
      }
      const x = (tmp.x * 0.5 + 0.5) * innerWidth;
      const y = (-tmp.y * 0.5 + 0.5) * innerHeight;
      node.style.opacity = '1';
      node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;

      const hasFoeAtk = foeAtk === d;
      const hasMeAtk = meAtk === d;
      const hasMeBlk = meBlk === d;
      const hasFoeBlk = foeBlk === d;
      const isClash = hasFoeAtk && hasMeAtk;

      node.className = 'lane-node';
      if (isClash) {
        node.classList.add('clash-lane');
        tag.textContent = 'CLASH';
      } else if (hasFoeAtk) {
        node.classList.add('foe-atk');
        if (foeInParry) {
          node.classList.add('parry-now');
          tag.textContent = 'PARRY!';
        } else {
          tag.textContent = foe.attack?.heavy ? 'HEAVY' : 'ATTACK';
        }
      } else if (hasMeBlk) {
        node.classList.add('me-blk');
        tag.textContent = 'BLOCK';
      } else if (hasMeAtk) {
        node.classList.add('me-atk');
        tag.textContent = player.attack?.imbued ? TRADITIONS[player.attack.imbued].name.toUpperCase() : player.attack?.heavy ? 'HEAVY' : 'STRIKE';
      } else if (hasFoeBlk) {
        node.classList.add('foe-blk');
        tag.textContent = 'BLOCK';
      } else if (gesture && gesture.lane === d) {
        node.classList.add('aim');
        tag.textContent = '';
      }
    }

    // Center drag-charge reticle
    const pad = $('drag-pad');
    const padOn = gesture !== null && !(gesture.kind === 'block' && gesture.fired);
    pad.classList.toggle('on', padOn);
    if (padOn && gesture) {
      const isBlk = gesture.kind === 'block';
      const totalMax = tuning.holdMs + tuning.maxChargeMs;
      const frac = isBlk ? 1 : Math.min(1, gesture.holdMs / totalMax);
      const isHeavy = !isBlk && gesture.holdMs >= tuning.holdMs;
      pad.classList.toggle('block-mode', isBlk);
      pad.classList.toggle('heavy-ready', isHeavy);
      const ring = $('drag-ring');
      ring.setAttribute('stroke-dashoffset', String((289 * (1 - frac)).toFixed(1)));
      const dot = $('drag-dot');
      dot.style.left = `${(55 + gesture.x * 0.85).toFixed(1)}px`;
      dot.style.top = `${(55 + gesture.y * 0.85).toFixed(1)}px`;
      pad.querySelectorAll<HTMLElement>('.dp-dir').forEach((el) => {
        el.classList.toggle('sel', el.dataset.d === gesture!.lane);
      });
      const lbl = $('drag-label');
      if (isBlk) {
        lbl.textContent = 'DRAG LANE TO BLOCK · CENTER CANCELS';
      } else if (gesture.lane === null) {
        lbl.textContent = isHeavy ? 'HEAVY CHARGED · DRAG LANE (RELEASE CANCELS)' : 'CHARGING · DRAG LANE (RELEASE CANCELS)';
      } else {
        const tier = gesture.holdMs >= totalMax ? 'MAX HEAVY' : isHeavy ? 'HEAVY' : 'LIGHT';
        lbl.textContent = `RELEASE: ${tier} ${gesture.lane.toUpperCase()}`;
      }
    }

    // Center Guard Break badge
    const gbActive =
      (foe.state === 'gb' && foe.stateT < foe.T.gbStartup) ||
      (player.state === 'gb' && player.stateT < player.T.gbStartup);
    gbEl.classList.toggle('on', gbActive);
    if (gbActive) {
      tmp.lerpVectors(player.pos, foe.pos, 0.5).setY(1.25).project(camera);
      const x = (tmp.x * 0.5 + 0.5) * innerWidth;
      const y = (-tmp.y * 0.5 + 0.5) * innerHeight;
      gbEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  function renderStatuses(el: HTMLElement, f: Fighter): void {
    const pills: string[] = [];
    if (f.isImbued) pills.push(`<span class="pill" style="color:${TRADITIONS[f.tradition].color}">IMBUED · ${TRADITIONS[f.tradition].name}</span>`);
    if (f.rootT > 0) pills.push(`<span class="pill" style="color:#9fd0ff">ROOTED</span>`);
    else if (f.slowT > 0) pills.push(`<span class="pill" style="color:#b8d8ff">SLOWED</span>`);
    if (f.burnT > 0) pills.push(`<span class="pill" style="color:#ffae45">BURNING</span>`);
    if (f.state === 'stagger') pills.push(`<span class="pill" style="color:#74e3b2">STAGGERED</span>`);
    if (f.staminaSealT > 0) pills.push(`<span class="pill" style="color:#74e3b2">SEALED</span>`);
    const html = pills.join('');
    if (el.dataset.prev !== html) {
      el.innerHTML = html;
      el.dataset.prev = html;
    }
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
    if (start.classList.contains('hidden')) {
      let left = dt;
      while (left > 1e-5) {
        const h = Math.min(left, 1 / 45);
        step(h);
        left -= h;
      }
    }
    perf.sim += performance.now() - tSim;

    // parry audio cue
    const fa = foe.state === 'attack' ? foe.attack : null;
    if (fa && fa !== lastParryWarn && foe.impactIn() < tuning.parryWindow) {
      lastParryWarn = fa;
      sfx.warn();
    }

    // ---------- camera (always frames both fighters + the 3 lanes between them) ----------
    const rdt = Math.min(0.1, (now - (frame as unknown as { t?: number }).t! || 16) / 1000);
    (frame as unknown as { t?: number }).t = now;
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const dist = tmp.length();
    if (dist > 1e-4) tmp.divideScalar(dist);
    else tmp.set(0, 0, 1);

    const T = tuning;
    // Apply subtle free-look shoulder yaw only when not holding LMB/RMB
    const cosY = Math.cos(camYawOffset);
    const sinY = Math.sin(camYawOffset);
    const rx = tmp.x * cosY - tmp.z * sinY;
    const rz = tmp.x * sinY + tmp.z * cosY;
    const camDir = tmp.set(rx, 0, rz);
    tmp2.set(-camDir.z, 0, camDir.x);
    const duelPos = new THREE.Vector3().copy(player.pos).addScaledVector(camDir, -T.camDist).addScaledVector(tmp2, T.camSide).setY(T.camHeight);
    const duelLook = new THREE.Vector3().copy(player.pos).addScaledVector(tmp.subVectors(foe.pos, player.pos).setY(0).normalize(), Math.min(dist, 3.6) * 0.58).setY(1.32);
    const k = 1 - Math.exp(-9 * rdt);
    camPos.lerp(duelPos, k);
    camLook.lerp(duelLook, k);
    camera.fov += (T.camFov - camera.fov) * k;
    camera.updateProjectionMatrix();
    shake = Math.max(0, shake - rdt * 0.6);
    camera.position.copy(camPos);
    if (shake > 0) camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
    if (camera.position.y < 0.3) camera.position.y = 0.3;
    camera.lookAt(camLook);

    // ---------- 3D lanes & HUD ----------
    lanes.update(player, foe, gesture?.lane ?? null, camera, elapsed, gesture?.kind ?? null);
    updateLaneHud();

    hurt = Math.max(0, hurt - rdt);
    document.body.classList.toggle('hurt', hurt > 0);
    document.body.classList.toggle('imbued', player.isImbued);

    $('hp-me').style.width = `${player.hp}%`;
    $('hp-foe').style.width = `${foe.hp}%`;
    if (lag.me !== player.hp) $('hp-me-lag').style.width = `${(lag.me = player.hp)}%`;
    if (lag.foe !== foe.hp) $('hp-foe-lag').style.width = `${(lag.foe = foe.hp)}%`;
    $('st-me').style.width = `${player.stamina}%`;
    $('st-foe').style.width = `${foe.stamina}%`;
    $('st-me').parentElement!.classList.toggle('out', player.exhausted);
    $('st-foe').parentElement!.classList.toggle('out', foe.exhausted);
    $('mp-me').style.width = `${player.mana}%`;
    $('mp-foe').style.width = `${foe.mana}%`;
    $('mp-me').parentElement!.classList.toggle('armed', player.isImbued);
    $('mp-foe').parentElement!.classList.toggle('armed', foe.isImbued);
    renderStatuses($('status-me'), player);
    renderStatuses($('status-foe'), foe);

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

  // hooks for automated play-testing and screenshot capture
  (window as unknown as Record<string, unknown>).__duel = {
    player, foe, ai, lanes, tradVfx, step,
    setTradition, setTuning, setLevel, setPassive, resetRound,
    setGesture: (g: DragGesture | null) => { gesture = g; },
    getGesture: () => gesture,
    hideStart: () => start.classList.add('hidden'),
    renderNow: () => {
      lanes.update(player, foe, gesture?.lane ?? null, camera, elapsed, gesture?.kind ?? null);
      updateLaneHud();
      renderStatuses($('status-me'), player);
      renderStatuses($('status-foe'), foe);
      renderer.render(scene, camera);
    },
    TUNINGS, TRADITIONS, score, eventLog, perf,
  };

  requestAnimationFrame(frame);
}

init().catch((err) => {
  console.error(err);
  $('start-text').textContent = `Failed to load: ${err}`;
});
