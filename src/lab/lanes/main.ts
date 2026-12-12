// Three-Lane Interactions Lab (/lab/lanes/):
// Transient three-lane combat (no standing guard) with data-driven interaction matrix,
// synchronized paired interaction sequences, playable 1v1 Duel mode, and Matrix Viewer mode.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { renameUal2Clip } from '../animsets/retarget';
import { ARENA_RADIUS, buildArena } from './arena';
import { AI_PRESETS, LaneAI } from './ai';
import { buildClipSet, LaneFighter, PairedSequenceDirector, type ActiveStrike } from './fighter';
import { BladeTrail, ImpactRings, Sfx, Sparks, SpatialLaneChannels, type LaneOccupancy } from './fx';
import {
  ATTACK_ROWS,
  DEFAULT_TIMING,
  INTERACTION_MATRIX,
  MATRIX_COLUMNS,
  otherLane,
  resolveLiveInteraction,
  resolveMatrixCell,
  type AttackKind,
  type InteractionResult,
  type Lane,
  type MatrixColumnId,
} from './matrix';
import { PAIRED_SEQUENCES } from './sequences';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const lite = params.has('lite');

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(lite ? Number(params.get('lite')) || 0.45 : Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !lite;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const bladeEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 6000);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const sfx = new Sfx();
const sparks = new Sparks();
const rings = new ImpactRings(12);
const channels = new SpatialLaneChannels();
scene.add(sparks.points, rings.group, channels.group);

type Mode = 'viewer' | 'duel';
let mode: Mode = params.get('mode') === 'duel' ? 'duel' : 'viewer';
let viewerLane: Lane = 'right';
let activeCell: { attack: AttackKind; column: MatrixColumnId } = { attack: 'heavy', column: 'parry_same' };
let slowMoScale = 1;
let autoCycle = false;
let cycleTimer = 0;

let calloutTimer = 0;
function showCallout(text: string, color: string): void {
  const el = $('callout');
  el.textContent = text;
  el.style.color = color;
  el.classList.add('show');
  calloutTimer = 1.15;
}

function updateReadout(res: InteractionResult): void {
  const spec = PAIRED_SEQUENCES[res.outcome];
  const adv = res.advantage === 'attacker' ? 'Atk +' : res.advantage === 'defender' ? 'Def +' : 'Even';
  $('chip-readout').innerHTML =
    `<span class="chip" style="color:${res.accent}"><strong>${res.label}</strong></span>` +
    `<span class="chip">DMG <strong>${res.attackerDamage} / ${res.defenderDamage}</strong></span>` +
    `<span class="chip">Stagger <strong>${res.attackerStaggerMs}/${res.defenderStaggerMs}ms</strong></span>` +
    `<span class="chip">Hitstop <strong>${spec.hitstopMs}ms</strong></span>` +
    `<span class="chip">Cam <strong>-${spec.camera.pushIn.toFixed(1)}m</strong></span>` +
    `<span class="chip"><strong>${adv}</strong></span>`;
}

// Build the visual 2 x 10 icon matrix grid
const cellEls = new Map<string, HTMLButtonElement>();
function buildMatrixUI(onSelect: (attack: AttackKind, col: MatrixColumnId) => void): void {
  const grid = $('matrix-grid');
  grid.innerHTML = '';

  const corner = document.createElement('div');
  corner.className = 'm-head';
  corner.innerHTML = '<span class="ico">⚔</span><span>A \\ D</span>';
  grid.appendChild(corner);

  for (const col of MATRIX_COLUMNS) {
    const h = document.createElement('div');
    h.className = 'm-head';
    h.innerHTML = `<span class="ico">${col.icon}</span><span>${col.short}</span>`;
    grid.appendChild(h);
  }

  for (const row of ATTACK_ROWS) {
    const rh = document.createElement('div');
    rh.className = 'm-row-head';
    rh.innerHTML = `<span>${row.icon}</span><span>${row.label}</span>`;
    grid.appendChild(rh);

    for (const col of MATRIX_COLUMNS) {
      const res = resolveMatrixCell(row.id, col.id);
      const btn = document.createElement('button');
      btn.className = `m-cell cat-${res.category}`;
      btn.title = `${row.label} vs ${col.short} → ${res.label}`;
      const shortTag =
        res.outcome === 'parry_heavy'
          ? 'H.PARRY'
          : res.outcome === 'blade_clash'
            ? 'CLASH'
            : res.outcome === 'heavy_overpower'
              ? 'OVERPWR'
              : res.outcome === 'cross_trade'
                ? 'TRADE'
                : res.outcome === 'clean_hit_heavy'
                  ? 'H.HIT'
                  : res.label.split(' ')[0];
      btn.innerHTML = `<span class="c-ico">${res.icon}</span><span class="c-tag">${shortTag}</span>`;
      btn.onclick = () => onSelect(row.id, col.id);
      grid.appendChild(btn);
      cellEls.set(`${row.id}:${col.id}`, btn);
    }
  }
}

interface ViewerStaging {
  attack: AttackKind;
  column: MatrixColumnId;
  lane: Lane;
  elapsedMs: number;
  durationMs: number;
  defenderActionFired: boolean;
  attackerSwung: boolean;
  result: InteractionResult;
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
  const clipSet = buildClipSet(clips);

  swordGltf.scene.traverse((n) => {
    const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.isMeshStandardMaterial) {
      m.envMap = bladeEnv;
      m.envMapIntensity = 0.9;
    }
  });

  const player = new LaneFighter(SkeletonUtils.clone(g1.scene), swordGltf.scene.clone(true), clipSet, 0xe9eef5, true);
  const foe = new LaneFighter(SkeletonUtils.clone(g1.scene), swordGltf.scene.clone(true), clipSet, 0xc8463c, false);
  player.foe = foe;
  foe.foe = player;
  scene.add(player.group, foe.group);

  const trailMe = new BladeTrail(0x9fe0ff);
  const trailFoe = new BladeTrail(0xff6a4a);
  scene.add(trailMe.mesh, trailFoe.mesh);

  const director = new PairedSequenceDirector();
  const ai = new LaneAI(foe, AI_PRESETS[1]);
  const score = { me: 0, foe: 0 };
  let roundOverTimer = 0;
  let staging: ViewerStaging | null = null;
  let shake = 0;

  function resetPositions(): void {
    director.cancel();
    staging = null;
    player.reset(0, -1.05, 0);
    foe.reset(0, 1.05, Math.PI);
    trailMe.clear();
    trailFoe.clear();
    ai.reset();
    roundOverTimer = 0;
  }

  // Real-time impact resolver in Duel mode
  const handleLiveImpact = (attacker: LaneFighter, strike: ActiveStrike): void => {
    if (mode !== 'duel' || director.active) return;
    const defender = attacker.foe;
    if (defender.dead) return;
    const dist = attacker.pos.distanceTo(defender.pos);
    if (dist > 2.55 || defender.state === 'dodge') return;

    const defenderBlock =
      defender.state === 'block' && defender.block
        ? { lane: defender.block.lane, ageMs: defender.block.ageMs }
        : null;
    const defenderAttack =
      defender.state === 'strike' && defender.strike && !defender.strike.resolved
        ? { kind: defender.strike.kind, lane: defender.strike.lane, impactInMs: defender.impactInMs() }
        : null;

    const res = resolveLiveInteraction(
      {
        attack: strike.kind,
        attackLane: strike.lane,
        defenderBlock,
        defenderAttack,
      },
      DEFAULT_TIMING,
    );
    director.start(attacker, defender, res, strike.lane, true);
    shake = Math.max(shake, director.shakeOut);
    showCallout(res.label, res.accent);
    updateReadout(res);
  };

  player.onImpact = handleLiveImpact;
  foe.onImpact = handleLiveImpact;
  player.onSwing = () => sfx.play('whoosh');
  foe.onSwing = () => sfx.play('whoosh');

  // Trigger a specific matrix cell in Viewer mode with a brief visual approach telegraph
  function triggerCell(attack: AttackKind, column: MatrixColumnId): void {
    activeCell = { attack, column };
    for (const [k, el] of cellEls) {
      el.classList.toggle('active', k === `${attack}:${column}`);
    }
    const res = resolveMatrixCell(attack, column);
    updateReadout(res);
    resetPositions();
    player.pos.set(0, 0, -0.95);
    foe.pos.set(0, 0, 0.95);
    player.startCharge();
    player.setChargeLane(viewerLane);
    if (attack === 'heavy' && player.charge) player.charge.chargeMs = DEFAULT_TIMING.holdMs + 140;

    staging = {
      attack,
      column,
      lane: viewerLane,
      elapsedMs: 0,
      durationMs: 360,
      defenderActionFired: false,
      attackerSwung: false,
      result: res,
    };
  }

  buildMatrixUI((attack, col) => {
    sfx.unlock();
    autoCycle = false;
    $('btn-cycle').classList.remove('active');
    triggerCell(attack, col);
  });

  function setMode(next: Mode): void {
    mode = next;
    document.body.classList.toggle('mode-viewer', mode === 'viewer');
    document.body.classList.toggle('mode-duel', mode === 'duel');
    $('btn-mode-viewer').classList.toggle('active', mode === 'viewer');
    $('btn-mode-duel').classList.toggle('active', mode === 'duel');
    $('ai-group').style.display = mode === 'duel' ? 'inline-flex' : 'none';
    if (mode === 'viewer') {
      document.exitPointerLock?.();
      triggerCell(activeCell.attack, activeCell.column);
    } else {
      autoCycle = false;
      $('btn-cycle').classList.remove('active');
      resetPositions();
      player.pos.set(0, 0, -1.75);
      foe.pos.set(0, 0, 1.75);
    }
  }

  $('btn-mode-viewer').onclick = () => setMode('viewer');
  $('btn-mode-duel').onclick = () => setMode('duel');
  $('btn-replay').onclick = () => {
    sfx.unlock();
    triggerCell(activeCell.attack, activeCell.column);
  };
  $('btn-slow').onclick = () => {
    slowMoScale = slowMoScale < 1 ? 1 : 0.5;
    $('btn-slow').classList.toggle('active', slowMoScale < 1);
  };
  $('btn-cycle').onclick = () => {
    autoCycle = !autoCycle;
    cycleTimer = 0.6;
    $('btn-cycle').classList.toggle('active', autoCycle);
  };

  document.querySelectorAll<HTMLButtonElement>('#matrix-dock [data-lane]').forEach((b) => {
    b.onclick = () => {
      viewerLane = b.dataset.lane as Lane;
      document.querySelectorAll<HTMLButtonElement>('#matrix-dock [data-lane]').forEach((x) =>
        x.classList.toggle('active', x.dataset.lane === viewerLane),
      );
      if (mode === 'viewer') triggerCell(activeCell.attack, activeCell.column);
    };
  });

  document.querySelectorAll<HTMLButtonElement>('#ai-group [data-ai]').forEach((b) => {
    b.onclick = () => {
      const preset = AI_PRESETS.find((p) => p.id === b.dataset.ai) ?? AI_PRESETS[1];
      ai.cfg = preset;
      $('foe-label').textContent = preset.label;
      document.querySelectorAll<HTMLButtonElement>('#ai-group [data-ai]').forEach((x) =>
        x.classList.toggle('active', x.dataset.ai === preset.id),
      );
    };
  });

  // ---------- Duel Input: Hold LMB + Drag-to-Lane (center release cancels), Hold RMB + Drag-to-Lane block ----------
  const canvas = renderer.domElement;
  const keys = new Set<string>();
  let locked = false;
  let lmbHeld = false;
  let rmbHeld = false;
  let rmbCommitted = false;
  const dragVec = new THREE.Vector2();
  const DRAG_PICK_PX = 18;
  const DRAG_CANCEL_PX = 10;

  const reticle = $('drag-reticle');
  const dragDot = $('drag-dot');
  const chargeRing = $('charge-ring');
  const dragHint = $('drag-hint');
  const reticleArcs = new Map<Lane, SVGPathElement>();
  reticle.querySelectorAll<SVGPathElement>('.arc').forEach((p) => reticleArcs.set(p.dataset.lane as Lane, p));

  function dragToLane(v: THREE.Vector2): Lane | null {
    const len = v.length();
    if (len < DRAG_PICK_PX) return null;
    if (-v.y > Math.abs(v.x) * 0.85) return 'top';
    return v.x < 0 ? 'left' : 'right';
  }

  function updateReticleUI(): void {
    const show = mode === 'duel' && (lmbHeld || (rmbHeld && !rmbCommitted));
    reticle.classList.toggle('on', show);
    if (!show) return;
    const isAtk = lmbHeld;
    const heavy = isAtk && Boolean(player.charge && player.charge.chargeMs >= DEFAULT_TIMING.holdMs);
    reticle.classList.toggle('atk', isAtk);
    reticle.classList.toggle('blk', !isAtk);
    reticle.classList.toggle('heavy', heavy);

    const clamped = dragVec.clone().clampLength(0, 44);
    dragDot.setAttribute('cx', (78 + clamped.x).toFixed(1));
    dragDot.setAttribute('cy', (78 + clamped.y).toFixed(1));

    const picked = isAtk ? player.charge?.lane ?? null : dragToLane(dragVec);
    for (const [l, el] of reticleArcs) el.classList.toggle('sel', picked === l);

    const prog = isAtk ? player.chargeProgress() : 0;
    chargeRing.setAttribute('stroke-dashoffset', (175.9 * (1 - prog)).toFixed(1));
    dragHint.textContent = isAtk ? (picked ? (heavy ? 'HEAVY' : 'LIGHT') : 'CANCEL') : 'BLOCK';
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sfx.unlock();
    if (mode !== 'duel') return;
    if (!locked) canvas.requestPointerLock?.();
    if (e.button === 0) {
      lmbHeld = true;
      dragVec.set(0, 0);
      player.startCharge();
      updateReticleUI();
    } else if (e.button === 2) {
      rmbHeld = true;
      rmbCommitted = false;
      dragVec.set(0, 0);
      updateReticleUI();
    }
  });

  addEventListener('mousemove', (e) => {
    if (mode !== 'duel') return;
    if (lmbHeld) {
      // Camera NEVER turns while left click is held; drag picks/updates lane while charging continues
      dragVec.x += e.movementX;
      dragVec.y += e.movementY;
      dragVec.clampLength(0, 62);
      const len = dragVec.length();
      if (len >= DRAG_PICK_PX) {
        player.setChargeLane(dragToLane(dragVec));
      } else if (len < DRAG_CANCEL_PX) {
        player.setChargeLane(null);
      }
      updateReticleUI();
      return;
    }
    if (rmbHeld && !rmbCommitted) {
      // Camera does not turn while right click is held; slight drag immediately commits discrete timed block
      dragVec.x += e.movementX;
      dragVec.y += e.movementY;
      dragVec.clampLength(0, 62);
      const lane = dragToLane(dragVec);
      if (lane) {
        rmbCommitted = true;
        player.startBlock(lane);
      }
      updateReticleUI();
      return;
    }
    // Camera stays focused on the duel axis; mouse drag while holding LMB/RMB picks the lane.
  });

  addEventListener('mouseup', (e) => {
    if (mode !== 'duel') return;
    if (e.button === 0 && lmbHeld) {
      lmbHeld = false;
      const outcome = player.releaseCharge();
      if (outcome === 'canceled') showCallout('CANCELED', '#9eb0c7');
      dragVec.set(0, 0);
      updateReticleUI();
    } else if (e.button === 2 && rmbHeld) {
      rmbHeld = false;
      rmbCommitted = false;
      dragVec.set(0, 0);
      updateReticleUI();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      if (lmbHeld) {
        lmbHeld = false;
        player.releaseCharge();
      }
      rmbHeld = false;
      rmbCommitted = false;
      updateReticleUI();
    }
  });

  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Tab') {
      e.preventDefault();
      setMode(mode === 'viewer' ? 'duel' : 'viewer');
    } else if (e.code === 'KeyR' && mode === 'viewer') {
      triggerCell(activeCell.attack, activeCell.column);
    } else if (e.code === 'Space' && mode === 'duel') {
      e.preventDefault();
      player.dodge(player.move);
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // Dismiss start overlay immediately once loaded
  const overlay = $('start-overlay');
  overlay.classList.add('hidden');
  setMode(mode);

  // Compute live 3D spatial lane occupancy between player & foe (nothing lights up at rest!)
  function computeLaneOccupancy(): Record<Lane, LaneOccupancy> {
    const occ: Record<Lane, LaneOccupancy> = {
      left: { kind: 'idle', intensity: 0 },
      top: { kind: 'idle', intensity: 0 },
      right: { kind: 'idle', intensity: 0 },
    };

    const setOcc = (lane: Lane, kind: LaneOccupancy['kind'], intensity: number) => {
      if (occ[lane].intensity > 0.1 && occ[lane].kind !== kind) {
        occ[lane] = { kind: 'clash', intensity: Math.max(occ[lane].intensity, intensity) };
      } else if (intensity > occ[lane].intensity) {
        occ[lane] = { kind, intensity };
      }
    };

    for (const f of [player, foe]) {
      if (f.state === 'charge' && f.charge?.lane) {
        const heavy = f.charge.chargeMs >= DEFAULT_TIMING.holdMs;
        setOcc(f.charge.lane, heavy ? 'attack_heavy' : 'attack_light', 0.45 + 0.35 * f.chargeProgress());
      } else if (f.state === 'strike' && f.strike) {
        setOcc(f.strike.lane, f.strike.kind === 'heavy' ? 'attack_heavy' : 'attack_light', 1.0);
      } else if (f.state === 'block' && f.block) {
        const inParry =
          f.block.ageMs >= DEFAULT_TIMING.blockStartupMs &&
          f.block.ageMs < DEFAULT_TIMING.blockStartupMs + DEFAULT_TIMING.parryWindowMs;
        const fade = 1 - f.block.ageMs / Math.max(1, f.block.totalMs);
        setOcc(f.block.lane, inParry ? 'block_parry' : 'block_active', Math.max(0.25, fade));
      }
    }

    if (director.active && director.result) {
      const cat = director.result.category;
      const l = staging?.lane ?? viewerLane;
      if (cat === 'parry') setOcc(l, 'block_parry', 0.85);
      else if (cat === 'clash') setOcc(l, 'clash', 0.9);
      else if (cat === 'trade') {
        setOcc(l, 'attack_light', 0.75);
        setOcc(otherLane(l), 'attack_heavy', 0.75);
      }
    }

    return occ;
  }

  // Expose hooks for automated verification & external adoption
  (window as unknown as Record<string, unknown>).__lanes = {
    get mode() {
      return mode;
    },
    setMode,
    triggerCell,
    replay: () => triggerCell(activeCell.attack, activeCell.column),
    setLane: (l: Lane) => {
      viewerLane = l;
      if (mode === 'viewer') triggerCell(activeCell.attack, activeCell.column);
    },
    setSlowMo: (s: number) => {
      slowMoScale = s;
    },
    player,
    foe,
    director,
    resolveMatrixCell,
    resolveLiveInteraction,
    INTERACTION_MATRIX,
    PAIRED_SEQUENCES,
  };

  // ---------- Main Frame Loop ----------
  const camPos = new THREE.Vector3(2.4, 2.0, -3.4);
  const camLook = new THREE.Vector3(0, 1.25, 0);
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  let elapsed = 0;
  let last = performance.now();

  function stepSim(dt: number): void {
    // Viewer mode staging telegraph -> paired sequence launch
    if (mode === 'viewer' && staging) {
      staging.elapsedMs += dt * 1000;
      const st = staging;
      if (!st.defenderActionFired && st.elapsedMs >= 90) {
        st.defenderActionFired = true;
        if (st.column === 'parry_same' || st.column === 'block_same' || st.column === 'early_same') {
          foe.startBlock(st.lane);
          if (st.column === 'early_same' && foe.block) foe.block.ageMs = 360;
        } else if (st.column === 'block_wrong') {
          foe.startBlock(otherLane(st.lane));
        } else if (st.column === 'light_same' || st.column === 'heavy_same') {
          foe.startCharge();
          foe.setChargeLane(st.lane);
        } else if (st.column === 'light_diff' || st.column === 'heavy_diff') {
          foe.startCharge();
          foe.setChargeLane(otherLane(st.lane));
        }
      }
      if (!st.attackerSwung && st.elapsedMs >= 210) {
        st.attackerSwung = true;
        player.releaseCharge();
        if (st.column === 'late_same') foe.startBlock(st.lane);
        if (st.column === 'light_same' || st.column === 'heavy_same' || st.column === 'light_diff' || st.column === 'heavy_diff') {
          foe.releaseCharge();
        }
      }
      if (st.elapsedMs >= st.durationMs) {
        const res = st.result;
        const lane = st.lane;
        staging = null;
        director.start(player, foe, res, lane, false);
        shake = Math.max(shake, director.shakeOut);
        showCallout(res.label, res.accent);
      }
    }

    // Duel mode movement & AI
    if (mode === 'duel') {
      camera.getWorldDirection(fwd).setY(0).normalize();
      right.set(-fwd.z, 0, fwd.x);
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      player.move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, r);
      ai.update(dt);
    }

    player.update(dt);
    foe.update(dt);

    // Keep fighters from overlapping & inside arena
    if (!director.active) {
      tmp.subVectors(foe.pos, player.pos).setY(0);
      const d = tmp.length();
      if (d < 1.1 && d > 1e-4 && !player.dead && !foe.dead) {
        tmp.multiplyScalar((1.1 - d) / d / 2);
        foe.pos.add(tmp);
        player.pos.sub(tmp);
      }
    }
    for (const f of [player, foe]) {
      const r = Math.hypot(f.pos.x, f.pos.z);
      if (r > ARENA_RADIUS) f.pos.multiplyScalar(ARENA_RADIUS / r);
      f.pos.y = 0;
    }

    // Check duel round over
    if (mode === 'duel' && roundOverTimer <= 0 && (player.dead || foe.dead)) {
      if (player.dead) score.foe++;
      else score.me++;
      $('score-me').textContent = String(score.me);
      $('score-foe').textContent = String(score.foe);
      showCallout(player.dead ? 'DEFEAT' : 'VICTORY', player.dead ? '#ff7a6b' : '#ffe9a0');
      roundOverTimer = 2.4;
    }

    sparks.update(dt);
    rings.update(dt, camera.position);
    const sw = (f: LaneFighter) => f.state === 'strike' || f.state === 'paired';
    trailMe.update(dt, player.base, player.tip, sw(player), 0.78);
    trailFoe.update(dt, foe.base, foe.tip, sw(foe), 0.78);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const rawDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    elapsed += rawDt;

    const scaledDt = rawDt * (mode === 'viewer' ? slowMoScale : 1);
    const simDt = director.update(scaledDt, sparks, rings, sfx, camera.position);

    let left = simDt;
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 50);
      stepSim(h);
      left -= h;
    }

    if (roundOverTimer > 0) {
      roundOverTimer -= rawDt;
      if (roundOverTimer <= 0) {
        resetPositions();
        player.pos.set(0, 0, -1.75);
        foe.pos.set(0, 0, 1.75);
      }
    }

    // Viewer auto-cycle through all 20 cells
    if (mode === 'viewer' && autoCycle && !director.active && !staging) {
      cycleTimer -= rawDt;
      if (cycleTimer <= 0) {
        const all: { a: AttackKind; c: MatrixColumnId }[] = [];
        for (const r of ATTACK_ROWS) for (const col of MATRIX_COLUMNS) all.push({ a: r.id, c: col.id });
        const idx = all.findIndex((x) => x.a === activeCell.attack && x.c === activeCell.column);
        const next = all[(idx + 1) % all.length];
        triggerCell(next.a, next.c);
        cycleTimer = 0.75;
      }
    }

    // Camera framing + paired sequence push-in / FOV / Dutch roll
    const mid = new THREE.Vector3().addVectors(player.pos, foe.pos).multiplyScalar(0.5);
    const toFoe = new THREE.Vector3().subVectors(foe.pos, player.pos).setY(0);
    if (toFoe.lengthSq() < 1e-4) toFoe.set(0, 0, 1);
    else toFoe.normalize();
    const perp = new THREE.Vector3(-toFoe.z, 0, toFoe.x);

    const cue = director.camCue;
    const cw = cue.weight;
    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;
    let baseFov: number;

    if (mode === 'viewer') {
      // Clean 3/4 side-angle staging camera keeping both fighters full-body in frame even on push-in
      const dist = 3.9 - cue.pushIn * 0.55 * cw;
      const side = 2.45 + cue.sideShift * 0.5 * cw;
      const h = 1.95 + cue.heightDelta * cw;
      wantPos = new THREE.Vector3().copy(mid).addScaledVector(toFoe, -dist * 0.62).addScaledVector(perp, side).setY(h);
      wantLook = new THREE.Vector3().copy(mid).setY(1.12);
      baseFov = 46;
    } else {
      // Over-the-right-shoulder 1v1 duel camera
      const dist = 2.85 - cue.pushIn * cw;
      const side = 0.95 + cue.sideShift * cw;
      const h = 1.72 + cue.heightDelta * cw;
      wantPos = new THREE.Vector3().copy(player.pos).addScaledVector(toFoe, -dist).addScaledVector(perp, side).setY(h);
      wantLook = new THREE.Vector3().copy(mid).setY(1.25);
      baseFov = 47;
    }

    const ck = 1 - Math.exp(-10 * rawDt);
    camPos.lerp(wantPos, ck);
    camLook.lerp(wantLook, ck);
    camera.fov += (baseFov + cue.fovDelta * cw - camera.fov) * ck;
    camera.updateProjectionMatrix();

    shake = Math.max(0, shake - rawDt * 0.7);
    camera.position.copy(camPos);
    if (shake > 0) {
      camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
    }
    camera.lookAt(camLook);
    if (Math.abs(cue.rollDeg * cw) > 0.05) {
      camera.rotateZ(THREE.MathUtils.degToRad(cue.rollDeg * cw));
    }

    // Update 3D spatial lane channels between fighters
    channels.update(player.pos, foe.pos, computeLaneOccupancy());

    // HUD updates
    $('hp-me').style.width = `${player.hp}%`;
    $('hp-foe').style.width = `${foe.hp}%`;
    $('st-me').style.width = `${player.stamina}%`;
    $('st-foe').style.width = `${foe.stamina}%`;
    if (lmbHeld) updateReticleUI();

    if (calloutTimer > 0) {
      calloutTimer -= rawDt;
      if (calloutTimer <= 0) $('callout').classList.remove('show');
    }

    arena.update(elapsed, mid, camera);
    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);
}

init().catch((err) => {
  console.error(err);
  $('start-overlay').classList.remove('hidden');
  $('start-status').textContent = `Failed to load: ${err}`;
});
