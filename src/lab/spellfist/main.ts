// Spellfist Lab: 1v1 transient three-lane hand-to-hand duel interleaved with slow-mo glyph-traced incantations.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { buildArena, ARENA_RADIUS } from '../duel/arena';
import { SpellfistAI } from './ai';
import {
  buildClipSet,
  Fighter,
  type SpellfistEvent,
  type WeaponMode,
} from './fighter';
import {
  ChakramProjectile,
  FighterMagicVisuals,
  LaneField,
  LANES,
  Sfx,
  Sparks,
  StrikeTrail,
  type Lane,
  type LaneOccupancy,
} from './fx';
import {
  createTraceState,
  INCANTATIONS,
  scoreTrace,
  stepTrace,
  TRADITION_IDS,
  TRADITIONS,
  type IncantSlot,
  type TraceState,
  type TraditionId,
} from './incantations';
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
let playerTradition: TraditionId =
  (TRADITION_IDS.includes(params.get('tradition') as TraditionId) ? (params.get('tradition') as TraditionId) : null) ??
  'kabbalah';
let foeTradition: TraditionId =
  (TRADITION_IDS.includes(params.get('foe') as TraditionId) ? (params.get('foe') as TraditionId) : null) ??
  (playerTradition === 'vedic' ? 'daoist' : 'vedic');
let weaponMode: WeaponMode = params.get('weapon') === 'blade' ? 'blade' : 'fists';
let tuning: Tuning = TUNINGS.find((t) => t.id === params.get('tuning')) ?? TUNINGS[0];
let levelIx = Math.max(0, AI_LEVELS.findIndex((l) => l.id === (params.get('ai') ?? 'duelist')));
const auto = params.has('auto');

const keys = new Set<string>();
const sfx = new Sfx();
const sparks = new Sparks();
const laneField = new LaneField();
scene.add(sparks.points, laneField.group);

let hitstop = 0;
let shake = 0;
let hurt = 0;
let locked = false;
let started = auto;
interface DragGesture {
  kind: 'attack' | 'block';
  dx: number;
  dy: number;
  lane: Lane | null;
  holdMs: number;
}
const DRAG_ENTER_PX = 22;
const DRAG_EXIT_PX = 16;
const DRAG_MAX_PX = 66;
let drag: DragGesture | null = null;
let trace: TraceState | null = null;

function classifyDragLane(dx: number, dy: number, prev: Lane | null): Lane | null {
  const r = Math.hypot(dx, dy);
  const deadzone = prev === null ? DRAG_ENTER_PX : DRAG_EXIT_PX;
  if (r < deadzone) return null;
  const ax = Math.abs(dx);
  if (-dy > ax * 0.78) return 'top';
  if (ax >= deadzone * 0.5 && dy < ax * 1.1) return dx < 0 ? 'left' : 'right';
  return null;
}

function drawDragReticle(g: DragGesture, T: Tuning, trad: TraditionId): void {
  const canvas = $('drag-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const cx = W / 2;
  const cy = H / 2;
  ctx.clearRect(0, 0, W, H);

  const isAtk = g.kind === 'attack';
  const spec = TRADITIONS[trad];
  const baseColor = isAtk ? spec.primary : '#8ae4ff';
  const totalMax = T.holdMs + T.maxChargeMs;
  const chargeFrac = isAtk ? Math.min(1, g.holdMs / totalMax) : 0;
  const isHeavy = isAtk && g.holdMs >= T.holdMs;

  // Outer guide ring
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 72, 0, Math.PI * 2);
  ctx.stroke();

  // Charge progress arc (for attack, fills continuously both in centre and after drag!)
  if (isAtk && chargeFrac > 0.01) {
    ctx.strokeStyle = isHeavy ? '#ffd35a' : spec.accent;
    ctx.lineWidth = isHeavy ? 5 : 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 72, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeFrac);
    ctx.stroke();
  }

  // Centre dead-zone ring (release here = cancel)
  ctx.fillStyle = g.lane === null ? 'rgba(20, 26, 38, 0.72)' : 'rgba(20, 26, 38, 0.36)';
  ctx.strokeStyle = g.lane === null ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, DRAG_ENTER_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // 3 directional lane badges (Left / Top / Right)
  const badges: Array<{ lane: Lane; label: string; x: number; y: number }> = [
    { lane: 'left', label: '← L', x: cx - 54, y: cy + 4 },
    { lane: 'top', label: '↑ TOP', x: cx, y: cy - 52 },
    { lane: 'right', label: 'R →', x: cx + 54, y: cy + 4 },
  ];
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const b of badges) {
    const active = g.lane === b.lane;
    ctx.fillStyle = active ? (isHeavy ? '#ffd35a' : baseColor) : 'rgba(255,255,255,0.45)';
    ctx.fillText(b.label, b.x, b.y);
  }

  // Drag vector + live marker dot
  const mx = cx + g.dx;
  const my = cy + g.dy;
  if (Math.hypot(g.dx, g.dy) > 3) {
    ctx.strokeStyle = g.lane ? (isHeavy ? '#ffd35a' : baseColor) : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(mx, my);
    ctx.stroke();
  }
  ctx.fillStyle = g.lane ? (isHeavy ? '#ffd35a' : baseColor) : '#ffffff';
  ctx.shadowColor = g.lane ? baseColor : 'transparent';
  ctx.shadowBlur = g.lane ? 12 : 0;
  ctx.beginPath();
  ctx.arc(mx, my, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Status caption below centre
  ctx.font = 'bold 10px system-ui, sans-serif';
  if (g.lane === null) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const label = isAtk
      ? isHeavy
        ? `CHARGED ${Math.round(chargeFrac * 100)}% · DRAG OR CANCEL`
        : 'DRAG LANE · RELEASE TO CANCEL'
      : 'DRAG LANE TO BLOCK · CANCEL';
    ctx.fillText(label, cx, cy + 44);
  } else {
    ctx.fillStyle = isHeavy ? '#ffd35a' : baseColor;
    const label = isAtk
      ? isHeavy
        ? `HEAVY ${g.lane.toUpperCase()} (${Math.round(chargeFrac * 100)}%)`
        : `LIGHT ${g.lane.toUpperCase()}`
      : `BLOCK ${g.lane.toUpperCase()}`;
    ctx.fillText(label, cx, cy + 44);
  }
  ctx.restore();
}
const score = { me: 0, foe: 0 };
let roundOver = 0;
const recentEvents: Array<{ t: number; type: string; detail?: string }> = [];

function logEvent(type: string, detail?: string): void {
  recentEvents.push({ t: performance.now(), type, detail });
  if (recentEvents.length > 80) recentEvents.shift();
}

function callout(text: string, color: string): void {
  const el = $('callout');
  el.textContent = text;
  el.style.color = color;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

// ---------- 2D Sigil Trace Canvas Renderer ----------
const sigilCanvas = $<HTMLCanvasElement>('sigil-canvas');
const sigilCtx = sigilCanvas.getContext('2d')!;

function drawSigilCanvas(tr: TraceState, elapsedSec: number): void {
  const ctx = sigilCtx;
  const W = sigilCanvas.width;
  const H = sigilCanvas.height;
  const cx = W / 2;
  const cy = H / 2;
  const R = W * 0.42;
  const spec = TRADITIONS[tr.def.tradition];

  ctx.clearRect(0, 0, W, H);

  // Outer timer ring
  const rem = Math.max(0, 1 - tr.elapsedMs / tr.maxMs);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 12, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = rem < 0.25 ? '#ff5c4a' : spec.primary;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rem);
  ctx.stroke();

  // Tradition backdrop geometry
  ctx.strokeStyle = spec.primary;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = spec.style === 'brush' ? 3 : 1.5;
  if (spec.style === 'straight') {
    // Kabbalah: hexagram / straight Sephirot lines
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(a) * R;
      const y = cy + Math.sin(a) * R;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (spec.style === 'mandala') {
    // Vedic: concentric spinning mandala circles
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = elapsedSec * 0.4 + (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 0.62, cy + Math.sin(a) * R * 0.62);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }
  } else {
    // Daoist: talisman frame & octagonal brush ring
    ctx.strokeRect(cx - R * 0.78, cy - R * 0.92, R * 1.56, R * 1.84);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = cx + Math.cos(a) * R * 0.88;
      const y = cy + Math.sin(a) * R * 0.88;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const toPx = (nx: number, ny: number): [number, number] => [cx + nx * R, cy + ny * R];

  // Guide segments connecting nodes 0 -> 1 -> 2
  for (let i = 0; i < 2; i++) {
    const [x0, y0] = toPx(tr.def.nodes[i].x, tr.def.nodes[i].y);
    const [x1, y1] = toPx(tr.def.nodes[i + 1].x, tr.def.nodes[i + 1].y);
    const done = tr.nextNode > i + 1;
    const active = tr.nextNode === i + 1;
    ctx.save();
    ctx.strokeStyle = done ? '#ffe078' : active ? spec.primary : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = done ? 4 : active ? 3 : 2;
    if (!done) ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  // Player's live ink/energy stroke trail
  if (tr.trail.length > 1) {
    ctx.save();
    ctx.strokeStyle = spec.accent;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = spec.primary;
    ctx.shadowBlur = 12;
    ctx.lineWidth = spec.style === 'brush' ? 6 : 4;
    ctx.beginPath();
    const [sx, sy] = toPx(tr.trail[0].x, tr.trail[0].y);
    ctx.moveTo(sx, sy);
    for (let i = 1; i < tr.trail.length; i++) {
      const [px, py] = toPx(tr.trail[i].x, tr.trail[i].y);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 3 Glyph Nodes
  for (let i = 0; i < 3; i++) {
    const n = tr.def.nodes[i];
    const [nx, ny] = toPx(n.x, n.y);
    const done = i < tr.nextNode;
    const isNext = i === tr.nextNode;
    const rad = isNext ? 24 + Math.sin(elapsedSec * 14) * 3 : 21;

    ctx.save();
    ctx.fillStyle = done
      ? 'rgba(255, 224, 120, 0.28)'
      : isNext
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(12, 18, 28, 0.72)';
    ctx.strokeStyle = done ? '#ffe078' : isNext ? '#ffffff' : spec.primary;
    ctx.lineWidth = isNext ? 3 : 2;
    ctx.beginPath();
    ctx.arc(nx, ny, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Order number badge
    ctx.fillStyle = done ? '#ffe078' : '#ffffff';
    ctx.font = 'bold 22px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(n.glyph, nx, ny + 1);

    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = done ? '#ffe078' : spec.accent;
    ctx.fillText(String(i + 1), nx + 22, ny - 18);
    ctx.restore();
  }

  // Live cursor orb
  const [mx, my] = toPx(tr.cx, tr.cy);
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = spec.primary;
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(mx, my, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

// ---------- Init & Main Loop ----------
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

  const player = new Fighter(
    SkeletonUtils.clone(g1.scene),
    swordGltf.scene.clone(true),
    set,
    tuning,
    0xe9eef5,
    playerTradition,
    true,
  );
  const foe = new Fighter(
    SkeletonUtils.clone(g1.scene),
    swordGltf.scene.clone(true),
    set,
    tuning,
    0xc8463c,
    foeTradition,
    false,
  );
  player.foe = foe;
  foe.foe = player;
  player.setWeaponMode(weaponMode);
  foe.setWeaponMode(weaponMode);
  scene.add(player.group, foe.group);

  const playerMagic = new FighterMagicVisuals(playerTradition);
  const foeMagic = new FighterMagicVisuals(foeTradition);
  scene.add(playerMagic.root, foeMagic.root);

  const trailMeL = new StrikeTrail(TRADITIONS[playerTradition].primaryHex);
  const trailMeR = new StrikeTrail(TRADITIONS[playerTradition].primaryHex);
  const trailFoeL = new StrikeTrail(0xff6a4a);
  const trailFoeR = new StrikeTrail(0xff6a4a);
  scene.add(trailMeL.mesh, trailMeR.mesh, trailFoeL.mesh, trailFoeR.mesh);

  const playerChakram = new ChakramProjectile();
  const foeChakram = new ChakramProjectile();
  scene.add(playerChakram.mesh, foeChakram.mesh);

  const ai = new SpellfistAI(foe, AI_LEVELS[levelIx]);
  const autoAi = auto ? new SpellfistAI(player, AI_LEVELS[1]) : null;

  // ---------- UI Builders ----------
  function rebuildIncantBar(): void {
    const bar = $('incant-bar');
    bar.innerHTML = '';
    for (const def of INCANTATIONS[playerTradition]) {
      const slot = document.createElement('div');
      slot.className = 'inc-slot ready';
      slot.dataset.slot = String(def.slot);
      slot.innerHTML =
        `<div class="inc-top"><span class="inc-key">${def.keyLabel}</span><span class="inc-native">${def.native}</span></div>` +
        `<div class="inc-name">${def.name}</div>` +
        `<div class="inc-tag">${def.shortTag}</div>` +
        `<div class="inc-cd-mask"></div>`;
      bar.appendChild(slot);
    }
  }

  function setTradition(t: TraditionId): void {
    playerTradition = t;
    player.tradition = t;
    playerMagic.setTradition(t);
    document.body.dataset.tradition = t;
    $('me-tradition').textContent = `${TRADITIONS[t].name} (${TRADITIONS[t].native})`;
    trailMeL.setColor(TRADITIONS[t].primaryHex);
    trailMeR.setColor(TRADITIONS[t].primaryHex);
    if (trace) {
      trace = null;
      player.cancelIncant(false);
    }
    rebuildIncantBar();
    document.querySelectorAll<HTMLButtonElement>('#traditions button').forEach((b) => b.classList.toggle('active', b.dataset.id === t));
    document.querySelectorAll<HTMLElement>('.trad-card').forEach((c) => {
      const sel = c.dataset.id === t;
      c.classList.toggle('selected', sel);
      c.style.borderColor = sel ? TRADITIONS[t].primary : 'rgba(255,255,255,0.16)';
    });
  }

  function setFoeTradition(t: TraditionId): void {
    foeTradition = t;
    foe.tradition = t;
    foeMagic.setTradition(t);
    $('foe-tradition').textContent = `${TRADITIONS[t].name}`;
    document.querySelectorAll<HTMLButtonElement>('#foe-traditions button').forEach((b) => b.classList.toggle('active', b.dataset.id === t));
  }

  function setWeaponMode(m: WeaponMode): void {
    weaponMode = m;
    player.setWeaponMode(m);
    foe.setWeaponMode(m);
    document.querySelectorAll<HTMLButtonElement>('#weapons button').forEach((b) => b.classList.toggle('active', b.dataset.id === m));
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

  function resetRound(): void {
    player.reset(0, -2.35, 0);
    foe.reset(0, 2.35, Math.PI);
    playerChakram.kill();
    foeChakram.kill();
    trace = null;
    drag = null;
    ai.reset();
    autoAi?.reset();
    roundOver = 0;
    $('banner').classList.remove('show');
  }

  // Build start-screen tradition cards
  const picker = $('tradition-picker');
  for (const tid of TRADITION_IDS) {
    const spec = TRADITIONS[tid];
    const spells = INCANTATIONS[tid];
    const card = document.createElement('div');
    card.className = 'trad-card';
    card.dataset.id = tid;
    card.innerHTML =
      `<div class="trad-head"><span class="trad-name" style="color:${spec.primary}">${spec.name}</span><span class="trad-native" style="color:${spec.accent}">${spec.native}</span></div>` +
      `<div class="trad-role">${spec.role}</div>` +
      `<div class="trad-spells">` +
      spells.map((s) => `<div><b style="color:${spec.primary}">${s.keyLabel}</b> ${s.name} — ${s.shortTag}</div>`).join('') +
      `</div>`;
    card.onclick = () => {
      setTradition(tid);
      if (foeTradition === tid) setFoeTradition(tid === 'vedic' ? 'daoist' : 'vedic');
    };
    picker.appendChild(card);
  }

  // Build panel controls
  for (const tid of TRADITION_IDS) {
    const b = document.createElement('button');
    b.textContent = TRADITIONS[tid].name;
    b.dataset.id = tid;
    b.onclick = () => setTradition(tid);
    $('traditions').appendChild(b);

    const fb = document.createElement('button');
    fb.textContent = TRADITIONS[tid].name;
    fb.dataset.id = tid;
    fb.onclick = () => setFoeTradition(tid);
    $('foe-traditions').appendChild(fb);
  }
  for (const m of ['fists', 'blade'] as WeaponMode[]) {
    const b = document.createElement('button');
    b.textContent = m === 'fists' ? 'Fists' : 'Blade';
    b.dataset.id = m;
    b.onclick = () => setWeaponMode(m);
    $('weapons').appendChild(b);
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

  setTradition(playerTradition);
  setFoeTradition(foeTradition);
  setWeaponMode(weaponMode);
  setTuning(tuning);
  setLevel(levelIx);
  setPassive(params.has('passive'));
  resetRound();

  const startOverlay = $('start');
  const startBtn = $<HTMLButtonElement>('start-btn');
  startBtn.disabled = false;
  startBtn.textContent = 'Enter the Courtyard';
  if (auto) startOverlay.classList.add('hidden');
  startBtn.addEventListener('click', () => {
    started = true;
    startOverlay.classList.add('hidden');
    sfx.unlock();
    renderer.domElement.requestPointerLock?.();
  });

  // ---------- Combat & Incantation Events ----------
  const onEvent = (e: SpellfistEvent): void => {
    const T = tuning;
    switch (e.type) {
      case 'swing':
        sfx.whoosh(e.heavy);
        logEvent('swing', `${e.who.isPlayer ? 'player' : 'foe'}:${e.lane}:${e.heavy ? 'H' : 'L'}`);
        break;
      case 'block_throw':
        sfx.blockThrow();
        logEvent('block_throw', `${e.who.isPlayer ? 'player' : 'foe'}:${e.lane}`);
        break;
      case 'clash':
        hitstop = T.hitstopClash;
        shake = Math.max(shake, 0.12 * T.shake);
        sfx.clash();
        laneField.triggerClash(e.lane);
        sparks.burst(e.point, 0xfff0a8, 48, 5.5);
        callout('CLASH!', '#ffe98a');
        logEvent('clash', e.lane);
        break;
      case 'hit': {
        const mine = e.who === player;
        hitstop = e.heavy || e.empowered ? T.hitstopHeavy : T.hitstopLight;
        shake = Math.max(shake, (e.heavy || e.empowered ? 0.16 : 0.07) * T.shake);
        sfx.hit(e.heavy || e.empowered);
        const col = e.flame ? 0xff8e26 : e.empowered ? 0x78c6ff : mine ? 0xfff0c0 : 0xff5a3c;
        sparks.burst(e.point, col, e.heavy || e.empowered ? 36 : 16, e.heavy ? 4.6 : 3);
        if (!mine) hurt = 0.32;
        if (e.unblockable) callout(`SEAL BREAKER · ${e.damage}`, '#78c6ff');
        else if (e.heavy) callout(mine ? `HEAVY · ${e.damage}` : 'HIT', mine ? '#ffd35a' : '#ff6a5a');
        logEvent('hit', `${mine ? 'player' : 'foe'}:${e.lane}:${e.damage}`);
        break;
      }
      case 'block': {
        const mine = e.who === player;
        hitstop = T.hitstopLight * 0.7;
        shake = Math.max(shake, 0.05 * T.shake);
        sfx.clang(e.heavy);
        sparks.burst(e.point, 0x9fe0ff, e.heavy ? 26 : 14, 4);
        callout('BLOCKED', mine ? '#cfd6e0' : '#9fe0ff');
        logEvent('block', `${mine ? 'player_blocked' : 'foe_blocked'}:${e.lane}`);
        break;
      }
      case 'parry': {
        const mine = e.who === player;
        hitstop = T.hitstopParry;
        shake = Math.max(shake, 0.13 * T.shake);
        sfx.parry();
        const col = e.viaWard ? TRADITIONS[e.who.tradition].primaryHex : 0xa8e4ff;
        sparks.burst(e.point, col, 64, 6.5);
        callout(
          e.viaWard ? (mine ? 'WARD PARRY!' : 'FOE WARD PARRY') : mine ? 'PARRY!' : 'PARRIED',
          mine ? '#9fe0ff' : '#ff6a5a',
        );
        logEvent('parry', `${mine ? 'player' : 'foe'}:${e.viaWard ? 'ward' : 'timed'}`);
        break;
      }
      case 'incant_start':
        sfx.chantStart(e.who.tradition);
        logEvent('incant_start', `${e.who.isPlayer ? 'player' : 'foe'}:${e.def.id}`);
        break;
      case 'incant_complete': {
        const mine = e.who === player;
        const spec = TRADITIONS[e.who.tradition];
        sfx.sealComplete(e.tier);
        sparks.burst(e.who.pos.clone().setY(1.3), spec.primaryHex, e.tier === 'perfect' ? 54 : 30, 5.2);
        if (mine) {
          const label = e.tier === 'perfect' ? `PERFECT · ${e.def.name}` : e.tier === 'clean' ? e.def.name : `WEAK · ${e.def.name}`;
          callout(label, e.tier === 'perfect' ? '#ffe078' : spec.primary);
        } else {
          callout(`FOE: ${e.def.name}`, '#ff8a6a');
        }
        logEvent('incant_complete', `${mine ? 'player' : 'foe'}:${e.def.id}:${e.tier}`);
        break;
      }
      case 'incant_interrupt': {
        const playerInterruptedFoe = e.by === player;
        if (e.who === player) trace = null;
        hitstop = 140;
        shake = Math.max(shake, 0.15 * T.shake);
        sfx.sealInterrupt();
        sparks.burst(e.point, 0xff5a3c, 58, 6.2);
        callout(playerInterruptedFoe ? 'INTERRUPTED!' : 'CHANT SHATTERED!', playerInterruptedFoe ? '#ffe078' : '#ff4d4d');
        logEvent('incant_interrupt', `${e.who.isPlayer ? 'player' : 'foe'}:${e.def.id}`);
        break;
      }
      case 'incant_fizzle':
        if (e.who === player) callout('SEAL FIZZLED', '#aab4c4');
        logEvent('incant_fizzle', e.def.id);
        break;
      case 'spawn_chakram':
        sfx.chakramThrow();
        if (e.who === player) playerChakram.fire(player.pos, foe.pos, 'player', e.damage);
        else foeChakram.fire(foe.pos, player.pos, 'foe', e.damage);
        logEvent('spawn_chakram', `${e.who.isPlayer ? 'player' : 'foe'}:${e.damage}`);
        break;
      case 'talisman_detonate':
        hitstop = 110;
        shake = Math.max(shake, 0.14 * T.shake);
        sfx.talismanBoom();
        sparks.burst(e.point, 0x36dca0, 52, 5.8);
        callout(`TALISMAN BLAST · ${e.damage}`, '#36dca0');
        logEvent('talisman_detonate', `${e.target.isPlayer ? 'player' : 'foe'}:${e.damage}`);
        break;
      case 'burn_tick':
        sparks.burst(e.target.pos.clone().setY(1.2), 0xff8e26, 8, 2.2);
        break;
      case 'death': {
        if (roundOver > 0) break;
        const mine = e.who === player;
        trace = null;
        drag = null;
        player.stickyTalisman = null;
        foe.stickyTalisman = null;
        player.burn = null;
        foe.burn = null;
        playerChakram.kill();
        foeChakram.kill();
        hitstop = 260;
        if (mine) score.foe++;
        else score.me++;
        roundOver = 3.2;
        $('banner').textContent = mine ? 'DEFEAT' : 'VICTORY';
        $('banner').style.color = mine ? '#ff8a7a' : '#ffe9a0';
        $('banner').classList.add('show');
        logEvent('death', mine ? 'player' : 'foe');
        break;
      }
    }
  };
  player.emit = foe.emit = onEvent;

  // ---------- Incantation Start Helper ----------
  function startPlayerIncant(slot: IncantSlot): boolean {
    if (!started || auto || roundOver > 0) return false;
    if (trace) return false;
    drag = null;
    const def = player.startIncant(slot, false);
    if (!def) return false;
    trace = createTraceState(def);
    $('sigil-native').textContent = def.native;
    $('sigil-name').textContent = def.name;
    return true;
  }

  function stepPlayerTrace(dxNorm: number, dyNorm: number): 'node' | 'complete' | null {
    if (!trace) return null;
    const hit = stepTrace(trace, dxNorm, dyNorm);
    if (hit === 'node') {
      sfx.nodeChime(trace.lastHitNode, player.tradition);
      sparks.burst(player.handRightWorld, TRADITIONS[player.tradition].primaryHex, 14, 2.5);
    } else if (hit === 'complete') {
      const res = scoreTrace(trace);
      trace = null;
      player.completeIncant(res.tier, res.mult);
    }
    return hit;
  }

  // ---------- Input: Hold-Drag-Release Three-Lane Mouse + Keyboard ----------
  function beginDrag(kind: 'attack' | 'block'): boolean {
    if (!started || auto || roundOver > 0 || player.dead) return false;
    if (kind === 'attack' && trace) return false; // left click doesn't interrupt your own active trace
    drag = { kind, dx: 0, dy: 0, lane: null, holdMs: 0 };
    return true;
  }

  function moveDrag(mdx: number, mdy: number): void {
    if (!drag) return;
    drag.dx += mdx;
    drag.dy += mdy;
    const len = Math.hypot(drag.dx, drag.dy);
    if (len > DRAG_MAX_PX) {
      drag.dx = (drag.dx / len) * DRAG_MAX_PX;
      drag.dy = (drag.dy / len) * DRAG_MAX_PX;
    }
    drag.lane = classifyDragLane(drag.dx, drag.dy, drag.lane);
    // Block uses the same press + slight drag gesture, firing immediately when the drag crosses into a lane
    // so reactive parries have zero release latency (releasing in the centre without dragging cancels cleanly).
    if (drag.kind === 'block' && drag.lane !== null) {
      const lane = drag.lane;
      drag = null;
      player.throwBlock(lane);
      if (player.state !== 'incant') trace = null;
    }
  }

  function releaseDrag(kind: 'attack' | 'block'): boolean {
    if (!drag || drag.kind !== kind) return false;
    const g = drag;
    drag = null;
    if (g.kind === 'attack' && g.lane !== null) {
      return player.throwChargedAttack(g.lane, g.holdMs);
    }
    // Releasing in centre (g.lane === null) cancels cleanly with zero stamina spent
    return false;
  }

  const canvas = renderer.domElement;
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) drag = null;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (!started) return;
    sfx.unlock();
    if (!locked) canvas.requestPointerLock?.();
    if (auto || roundOver > 0) return;
    if (e.button === 0) beginDrag('attack');
    if (e.button === 2) beginDrag('block');
  });
  addEventListener('mouseup', (e) => {
    if (auto) return;
    if (e.button === 0) releaseDrag('attack');
    if (e.button === 2) releaseDrag('block');
  });
  addEventListener('mousemove', (e) => {
    if (!started || auto) return;
    if (trace && player.state === 'incant') {
      stepPlayerTrace(e.movementX / 115, e.movementY / 115);
      return;
    }
    // While LMB or RMB is held, mouse movement exclusively drives the drag marker (never turns the camera)
    if (drag) {
      moveDrag(e.movementX, e.movementY);
    }
  });
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'KeyT') setTuning(TUNINGS[(TUNINGS.indexOf(tuning) + 1) % TUNINGS.length]);
    if (e.code === 'KeyY') setLevel((levelIx + 1) % AI_LEVELS.length);
    if (e.code === 'KeyP') setPassive(!ai.passive);
    if (e.code === 'Escape' && trace) {
      trace = null;
      player.cancelIncant(false);
    }
    if (!started || auto || roundOver > 0) return;
    if (e.code === 'KeyQ' || e.code === 'Digit1') startPlayerIncant(0);
    if (e.code === 'KeyE' || e.code === 'Digit2') startPlayerIncant(1);
    if (e.code === 'KeyR' || e.code === 'Digit3') startPlayerIncant(2);
    if (e.code === 'Space') {
      e.preventDefault();
      player.dodge(player.move.lengthSq() > 0.01 ? player.move : new THREE.Vector3());
      if (player.state !== 'incant') trace = null;
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => {
    keys.clear();
    drag = null;
  });

  // ---------- Frame & Simulation ----------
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

  function updateChakram(ch: ChakramProjectile, dt: number, owner: Fighter, target: Fighter): void {
    if (!ch.alive) return;
    if (roundOver > 0) {
      ch.kill();
      return;
    }
    ch.update(dt);
    if (!ch.alive || target.dead) return;
    const d = Math.hypot(ch.pos.x - target.pos.x, ch.pos.z - target.pos.z);
    if (d > 0.72) return;
    if (target.invuln) return; // dodged cleanly!
    ch.kill();
    const pt = ch.pos.clone();
    if (target.ward && target.state !== 'stagger' && target.state !== 'hit') {
      target.triggerWard(owner);
      sparks.burst(pt, TRADITIONS[target.tradition].primaryHex, 44, 5.5);
      sfx.parry();
      callout('CHAKRAM WARDED!', '#9fe0ff');
      return;
    }
    if (target.state === 'block' && target.block?.phase === 'active') {
      sparks.burst(pt, 0xffe9a8, 28, 4.2);
      sfx.clang(true);
      callout('CHAKRAM BLOCKED', '#cfd6e0');
      return;
    }
    target.takeHit(ch.damage, true, 'top', owner, 3.0);
    sparks.burst(pt, 0xff8e26, 40, 5.2);
    sfx.hit(true);
  }

  function step(dt: number): void {
    camera.getWorldDirection(fwd).setY(0).normalize();
    right.set(-fwd.z, 0, fwd.x);
    if (autoAi) {
      autoAi.update(dt);
    } else if (started) {
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      player.move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, r);
    }
    if (started) {
      ai.update(dt);
      player.update(dt);
      foe.update(dt);
      updateChakram(playerChakram, dt, player, foe);
      updateChakram(foeChakram, dt, foe, player);
    }

    // Keep apart & inside courtyard
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const d = tmp.length();
    if (d < 1.18 && d > 1e-4 && !player.dead && !foe.dead) {
      tmp.multiplyScalar((1.18 - d) / d / 2);
      foe.pos.add(tmp);
      player.pos.sub(tmp);
    }
    for (const f of [player, foe]) {
      const r = Math.hypot(f.pos.x, f.pos.z);
      if (r > ARENA_RADIUS) f.pos.multiplyScalar(ARENA_RADIUS / r);
      f.pos.y = 0;
    }

    sparks.update(dt);
    const sw = (f: Fighter) =>
      f.state === 'attack' && !!f.attack && (f.attack.phase === 'strike' || (f.attack.phase === 'recover' && f.attack.phaseT < 80));
    const pActive = sw(player);
    const fActive = sw(foe);
    trailMeL.update(dt, player.leftHandBase, player.leftHandTip, pActive, player.attack?.heavy ? 1 : 0.7);
    trailMeR.update(dt, player.rightHandBase, player.rightHandTip, pActive, player.attack?.heavy ? 1 : 0.7);
    trailFoeL.update(dt, foe.leftHandBase, foe.leftHandTip, fActive, foe.attack?.heavy ? 1 : 0.7);
    trailFoeR.update(dt, foe.rightHandBase, foe.rightHandTip, fActive, foe.attack?.heavy ? 1 : 0.7);
  }

  function renderBuffPills(el: HTMLElement, f: Fighter): void {
    const pills: string[] = [];
    if (f.empowerCharges > 0) pills.push(`<span class="pill kab">Unblockable ×${f.empowerCharges}</span>`);
    if (f.flameCharges > 0) pills.push(`<span class="pill ved">Agni Flame ×${f.flameCharges}</span>`);
    if (f.talismanCharge) pills.push(`<span class="pill dao">Palm Talisman</span>`);
    if (f.ward) {
      const cls = f.ward.tradition === 'kabbalah' ? 'kab' : f.ward.tradition === 'vedic' ? 'ved' : 'dao';
      pills.push(`<span class="pill ${cls}">Ward ${f.ward.remaining.toFixed(1)}s</span>`);
    }
    if (f.hasteTimer > 0) pills.push(`<span class="pill dao">Haste ${f.hasteTimer.toFixed(1)}s</span>`);
    if (f.rootTimer > 0) pills.push(`<span class="pill debuff">Rooted ${f.rootTimer.toFixed(1)}s</span>`);
    if (f.slowTimer > 0) pills.push(`<span class="pill debuff">Slowed ${f.slowTimer.toFixed(1)}s</span>`);
    if (f.burn) pills.push(`<span class="pill debuff">Burning ${f.burn.remaining.toFixed(1)}s</span>`);
    if (f.stickyTalisman) pills.push(`<span class="pill debuff">Talisman ${f.stickyTalisman.remaining.toFixed(1)}s</span>`);
    const html = pills.join('');
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
  }

  // Expose automation/verification hooks
  (window as unknown as Record<string, unknown>).__spellfist = {
    player,
    foe,
    ai,
    setTradition,
    setFoeTradition,
    setWeaponMode,
    setTuning,
    setLevel,
    setPassive,
    resetRound,
    startGame: () => {
      started = true;
      startOverlay.classList.add('hidden');
    },
    startPlayerIncant,
    stepPlayerTrace,
    getTrace: () => trace,
    beginDrag,
    moveDrag,
    releaseDrag,
    getDrag: () => drag,
    stepSim: (dt: number) => {
      if (drag && drag.kind === 'attack') drag.holdMs += dt * 1000;
      step(dt);
    },
    score,
    events: recentEvents,
    perf,
    TUNINGS,
    TRADITION_IDS,
  };

  function frame(now: number): void {
    requestAnimationFrame(frame);
    perf.frames++;
    const rawDt = Math.min(0.25, (now - last) / 1000);
    last = now;
    elapsed += rawDt;

    // Accumulate attack charge continuously while LMB is held (both in centre and after dragging to a lane)
    if (drag) {
      if (player.dead || roundOver > 0) {
        drag = null;
      } else if (drag.kind === 'attack') {
        drag.holdMs += rawDt * 1000;
      }
    }

    // Real-time trace timeout while player is incanting
    if (trace) {
      if (player.state !== 'incant') {
        trace = null;
      } else {
        trace.elapsedMs += rawDt * 1000;
        if (trace.elapsedMs >= trace.maxMs) {
          trace = null;
          player.cancelIncant(true);
        }
      }
    }

    let simDt = rawDt;
    if (hitstop > 0) {
      hitstop -= rawDt * 1000;
      simDt *= 0.04;
    } else if (trace) {
      simDt *= tuning.incantSlowMo;
    }
    if (roundOver > 0) {
      roundOver -= rawDt;
      simDt *= 0.45;
      if (roundOver <= 0) resetRound();
    }

    const tSim = performance.now();
    let left = simDt;
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 45);
      step(h);
      left -= h;
    }
    perf.sim += performance.now() - tSim;

    // ---------- 3D Shared Lanes Between Fighters ----------
    const pLane = player.activeAttackLane();
    const fLane = foe.activeAttackLane();
    const pBlk = player.activeBlockLane();
    const fBlk = foe.activeBlockLane();
    const laneState = {} as Record<Lane, LaneOccupancy>;
    for (const l of LANES) {
      laneState[l] = {
        playerAtk:
          pLane === l && player.attack
            ? {
                progress: player.attackProgress(),
                heavy: player.attack.heavy,
                empowered: player.attack.empoweredMult > 0,
                unblockable: player.attack.unblockable,
                color: TRADITIONS[playerTradition].primaryHex,
              }
            : null,
        foeAtk:
          fLane === l && foe.attack
            ? {
                progress: foe.attackProgress(),
                heavy: foe.attack.heavy,
                inParryWindow: foe.impactIn() <= tuning.parryWindow,
                unblockable: foe.attack.unblockable,
              }
            : null,
        playerBlock:
          pBlk === l && player.block
            ? {
                remain: Math.max(0, 1 - player.block.t / player.block.dur),
                inParry: player.block.t <= tuning.parryWindow,
              }
            : null,
        foeBlock:
          fBlk === l && foe.block
            ? {
                remain: Math.max(0, 1 - foe.block.t / foe.block.dur),
                inParry: foe.block.t <= tuning.parryWindow,
              }
            : null,
        aimed: started && !trace && drag?.lane === l,
      };
    }
    laneField.update(rawDt, player.pos, foe.pos, laneState, !player.dead && !foe.dead);

    // ---------- 3D Magic Visuals ----------
    playerMagic.update(elapsed, player.pos, player.handLeftWorld, player.handRightWorld, {
      incanting: player.state === 'incant',
      incantProgress: trace ? trace.nextNode / 3 : 0,
      wardActive: !!player.ward,
      rooted: player.rootTimer > 0,
      stickyTalisman: player.stickyTalisman?.remaining ?? 0,
      handBuffColor: player.handBuffColor(),
    });
    foeMagic.update(elapsed, foe.pos, foe.handLeftWorld, foe.handRightWorld, {
      incanting: foe.state === 'incant',
      incantProgress: foe.incant ? Math.min(1, foe.incant.t / Math.max(1, foe.incant.dur)) : 0,
      wardActive: !!foe.ward,
      rooted: foe.rootTimer > 0,
      stickyTalisman: foe.stickyTalisman?.remaining ?? 0,
      handBuffColor: foe.handBuffColor(),
    });

    // ---------- Camera (automatic duel framing — no held stance needed!) ----------
    tmp.subVectors(foe.pos, player.pos).setY(0);
    const dist = tmp.length();
    if (dist > 1e-4) tmp.divideScalar(dist);
    tmp2.set(-tmp.z, 0, tmp.x);
    const T = tuning;
    const duelPos = new THREE.Vector3()
      .copy(player.pos)
      .addScaledVector(tmp, -T.camDist)
      .addScaledVector(tmp2, T.camSide)
      .setY(T.camHeight);
    const duelLook = new THREE.Vector3().copy(player.pos).addScaledVector(tmp, Math.min(dist, 3.2) * 0.72).setY(1.28);
    const k = 1 - Math.exp(-9 * rawDt);
    camPos.lerp(duelPos, k);
    camLook.lerp(duelLook, k);
    camera.fov += ((trace ? T.camFov - 4 : T.camFov) - camera.fov) * k;
    camera.updateProjectionMatrix();
    shake = Math.max(0, shake - rawDt * 0.65);
    camera.position.copy(camPos);
    if (shake > 0) {
      camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
    }
    if (camera.position.y < 0.35) camera.position.y = 0.35;
    camera.lookAt(camLook);

    // ---------- HUD ----------
    document.body.classList.toggle('incanting', !!trace);
    hurt = Math.max(0, hurt - rawDt);
    document.body.classList.toggle('hurt', hurt > 0);

    // Sigil trace overlay
    const sigEl = $('sigil-overlay');
    sigEl.classList.toggle('on', !!trace);
    if (trace) drawSigilCanvas(trace, elapsed);

    // AI incantation interrupt tell
    const tellEl = $('ai-incant-tell');
    const foeInc = foe.state === 'incant' ? foe.incant : null;
    tellEl.classList.toggle('on', !!foeInc);
    if (foeInc) {
      $('tell-spell').textContent = `${foeInc.def.name} (${foeInc.def.native})`;
      const pct = Math.min(100, (foeInc.t / Math.max(1, foeInc.dur)) * 100);
      $('tell-fill').style.width = `${pct.toFixed(1)}%`;
    }

    // Centre hold-drag-release reticle
    const dragEl = $('drag-reticle');
    const showDrag = !!drag && !trace;
    dragEl.classList.toggle('on', showDrag);
    if (showDrag && drag) drawDragReticle(drag, T, playerTradition);

    // Lane aim indicator (active only while dragging into a lane)
    document.querySelectorAll<HTMLElement>('#lane-aim span').forEach((s) => {
      s.classList.toggle('on', !!drag && s.dataset.lane === drag.lane);
    });

    // Incantation hotbar cooldowns
    document.querySelectorAll<HTMLElement>('#incant-bar .inc-slot').forEach((slotEl) => {
      const idx = Number(slotEl.dataset.slot) as IncantSlot;
      const cd = player.cooldowns[idx];
      const isActive = !!trace && trace.def.slot === idx;
      slotEl.classList.toggle('active', isActive);
      slotEl.classList.toggle('cd', cd > 0);
      slotEl.classList.toggle('ready', cd <= 0 && !isActive);
      const mask = slotEl.querySelector('.inc-cd-mask') as HTMLElement;
      mask.textContent = cd > 0 ? `${cd.toFixed(1)}s` : '';
    });

    $('hp-me').style.width = `${player.hp}%`;
    $('hp-foe').style.width = `${foe.hp}%`;
    if (lag.me !== player.hp) $('hp-me-lag').style.width = `${(lag.me = player.hp)}%`;
    if (lag.foe !== foe.hp) $('hp-foe-lag').style.width = `${(lag.foe = foe.hp)}%`;
    $('st-me').style.width = `${player.stamina}%`;
    $('st-foe').style.width = `${foe.stamina}%`;
    $('st-me').parentElement!.classList.toggle('out', player.exhausted);
    $('st-foe').parentElement!.classList.toggle('out', foe.exhausted);
    renderBuffPills($('buffs-me'), player);
    renderBuffPills($('buffs-foe'), foe);

    const pips = (n: number) => Array.from({ length: Math.max(3, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    if ($('score-me').dataset.n !== String(score.me)) {
      $('score-me').innerHTML = pips(score.me);
      $('score-me').dataset.n = String(score.me);
    }
    if ($('score-foe').dataset.n !== String(score.foe)) {
      $('score-foe').innerHTML = pips(score.foe);
      $('score-foe').dataset.n = String(score.foe);
    }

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
  $('start-btn').textContent = `Failed to load: ${err}`;
});
