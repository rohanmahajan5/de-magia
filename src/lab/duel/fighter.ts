import * as THREE from 'three';
import type { Tuning } from './tuning';
import { IMBUE_ARM_SEC, IMBUE_HOLD_MS, MANA_REGEN, TRADITIONS, type TraditionId } from './traditions';

export type Dir = 'left' | 'right' | 'top';
export const DIRS: Dir[] = ['left', 'top', 'right'];
/** An action from my left side occupies the same shared lane as the opponent's right side. */
export const mirror = (d: Dir): Dir => (d === 'left' ? 'right' : d === 'right' ? 'left' : 'top');

export type State = 'idle' | 'attack' | 'block' | 'hit' | 'bounce' | 'clash' | 'stagger' | 'gb' | 'dodge' | 'dead';
export type Phase = 'windup' | 'strike' | 'recover';
type MoveId = Dir;

/** A slice of a UAL sword clip: t0 = ready, tw = full wind-up, th = impact, te = end of follow-through (seconds). */
interface MoveSpec {
  clip: string;
  t0: number;
  tw: number;
  th: number;
  te: number;
}
export const MOVES: Record<MoveId, MoveSpec> = {
  right: { clip: 'Sword_Attack', t0: 0.2, tw: 0.34, th: 0.44, te: 0.62 },
  left: { clip: 'Sword_Dash', t0: 0.16, tw: 0.27, th: 0.34, te: 0.5 },
  top: { clip: 'Sword_Heavy_Combo', t0: 2.44, tw: 2.52, th: 2.66, te: 2.95 },
};
/** Frames the transient directional block poses are frozen from. */
const BLOCK_POSE: Record<Dir, [string, number]> = {
  right: ['Pistol_Reload', 1.4],
  left: ['Sword_Regular_B', 0.04],
  top: ['Sword_Regular_A_Rec', 0.08],
};
/** extra torso turn that pushes each transient block pose further to its lane */
const BLOCK_TWIST: Record<Dir, number> = { left: 0.44, top: 0, right: -0.34 };

export interface Attack {
  move: MoveId;
  dir: Dir;
  heavy: boolean;
  decided: boolean;
  held: boolean;
  /** ms since the button went down (sim time) */
  t: number;
  p: number;
  phase: Phase;
  phaseT: number;
  chargeT: number;
  parryRiposte: boolean;
  byAi: boolean;
  landed: boolean;
  chain: number;
  recover: number;
  imbued: TraditionId | null;
}

export interface TimedBlock {
  dir: Dir;
  phase: 'active' | 'recover';
  /** ms elapsed in current phase */
  t: number;
  /** total ms since block started */
  age: number;
  blocked: boolean;
}

export type DuelEvent =
  | { type: 'swing'; who: Fighter; heavy: boolean; dir: Dir; imbued: TraditionId | null }
  | { type: 'hit'; who: Fighter; target: Fighter; heavy: boolean; dir: Dir; damage: number; imbued: TraditionId | null; point: THREE.Vector3 }
  | { type: 'block'; who: Fighter; target: Fighter; heavy: boolean; dir: Dir; crushed: boolean; imbued: TraditionId | null; point: THREE.Vector3 }
  | { type: 'parry'; who: Fighter; target: Fighter; dir: Dir; counterImbue: boolean; point: THREE.Vector3 }
  | { type: 'clash'; who: Fighter; target: Fighter; dir: Dir; point: THREE.Vector3 }
  | { type: 'whiff'; who: Fighter }
  | { type: 'feint'; who: Fighter; dir: Dir }
  | { type: 'gb'; who: Fighter; target: Fighter; result: 'break' | 'tech' | 'fail' | 'miss' }
  | { type: 'dodge'; who: Fighter; jadeDash?: boolean }
  | { type: 'imbue'; who: Fighter; tradition: TraditionId }
  | { type: 'status'; who: Fighter; kind: 'root' | 'burn' | 'stagger' }
  | { type: 'death'; who: Fighter };

const UPPER = /spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb/;
const boneOf = (track: THREE.KeyframeTrack) => track.name.slice(0, track.name.lastIndexOf('.'));

export function filterClip(clip: THREE.AnimationClip, name: string, upper: boolean): THREE.AnimationClip {
  return new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => UPPER.test(boneOf(t)) === upper));
}

/** Freeze one frame of a clip into a static pose clip (upper body only). */
function poseClip(clip: THREE.AnimationClip, time: number, name: string): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const t of clip.tracks) {
    if (!UPPER.test(boneOf(t))) continue;
    const interp = t.createInterpolant();
    const v = Array.from(interp.evaluate(Math.min(time, t.times[t.times.length - 1])) as ArrayLike<number>);
    const Ctor = t.constructor as new (n: string, times: number[], values: number[]) => THREE.KeyframeTrack;
    tracks.push(new Ctor(t.name, [0, 1], [...v, ...v]));
  }
  return new THREE.AnimationClip(name, 1, tracks);
}

export interface ClipSet {
  full: Map<string, THREE.AnimationClip>;
  lowerIdle: THREE.AnimationClip;
  lowerWalk: THREE.AnimationClip;
  blockPose: Record<Dir, THREE.AnimationClip>;
}

export function buildClipSet(clips: THREE.AnimationClip[]): ClipSet {
  const full = new Map(clips.map((c) => [c.name, c]));
  const get = (n: string) => {
    const c = full.get(n);
    if (!c) throw new Error(`missing clip ${n}`);
    return c;
  };
  return {
    full,
    lowerIdle: filterClip(get('Sword_Idle'), 'lower_idle', false),
    lowerWalk: filterClip(get('Walk_Loop'), 'lower_walk', false),
    blockPose: {
      left: poseClip(get(BLOCK_POSE.left[0]), BLOCK_POSE.left[1], 'block_left'),
      right: poseClip(get(BLOCK_POSE.right[0]), BLOCK_POSE.right[1], 'block_right'),
      top: poseClip(get(BLOCK_POSE.top[0]), BLOCK_POSE.top[1], 'block_top'),
    },
  };
}

/** Minimal dummy ClipSet for headless Node unit tests without loading GLTFs. */
export function buildDummyClipSet(): ClipSet {
  const empty = (n: string) => new THREE.AnimationClip(n, 1, []);
  const full = new Map<string, THREE.AnimationClip>();
  for (const n of [
    'Sword_Idle', 'Walk_Loop', 'Idle_Loop', 'Jog_Fwd_Loop',
    'Sword_Attack', 'Sword_Dash', 'Sword_Heavy_Combo',
    'Hit_Chest', 'Hit_Head', 'Idle_Shield_Break', 'Shield_Dash', 'Death01', 'Sword_Block',
  ]) {
    full.set(n, empty(n));
  }
  return {
    full,
    lowerIdle: empty('lower_idle'),
    lowerWalk: empty('lower_walk'),
    blockPose: { left: empty('block_left'), right: empty('block_right'), top: empty('block_top') },
  };
}

interface Layer {
  action: THREE.AnimationAction;
  w: number;
  target: number;
}

const ONE_SHOTS = [
  'Sword_Attack', 'Sword_Dash', 'Sword_Heavy_Combo',
  'Hit_Chest', 'Hit_Head', 'Idle_Shield_Break', 'Shield_Dash', 'Death01', 'Sword_Block',
];

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const lerp = THREE.MathUtils.lerp;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

function rotateWorldY(bone: THREE.Object3D, angle: number): void {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_q);
  _q2.setFromAxisAngle(UP, angle);
  bone.quaternion.premultiply(_q).premultiply(_q2).premultiply(_q.invert());
}

export class Fighter {
  readonly group = new THREE.Group();
  readonly tip = new THREE.Object3D();
  readonly base = new THREE.Object3D();
  foe!: Fighter;
  T: Tuning;
  emit: (e: DuelEvent) => void = () => {};

  hp = 100;
  stamina = 100;
  mana = 100;
  exhausted = false;
  yaw = 0;

  tradition: TraditionId = 'kabbalah';
  imbueHeld = false;
  imbueHoldMs = 0;
  imbueArmedT = 0;

  // status effects (seconds)
  rootT = 0;
  slowT = 0;
  burnT = 0;
  staminaSealT = 0;
  /** remaining ms window where a guard-broken fighter can still counter-shove (tech) */
  gbVulnerableT = 0;

  state: State = 'idle';
  stateT = 0;
  stateDur = 0;
  attack: Attack | null = null;
  block: TimedBlock | null = null;

  /** multiplies this fighter's wind-up times */
  telegraph = 1;
  move = new THREE.Vector3();
  vel = new THREE.Vector3();

  private bufferedDir: Dir | null = null;
  private bufferedHeld = false;
  private bufferedHoldMs: number | null = null;
  private pressWallMs: number | null = null;
  private chainCount = 0;
  private lastAttackEnd = -10;
  private clock = 0;
  private staminaDelay = 0;
  private gbDone = false;
  private dodgeDir = new THREE.Vector3();
  private jadeDash = false;
  blocksInRow = 0;
  flash = 0;

  /** ms after press at which an AI-held heavy is released */
  aiRelease = Infinity;

  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, Layer>();
  private oneShot: string | null = null;
  private hips?: THREE.Object3D;
  private spine?: THREE.Object3D;
  private walkPhaseSign = 1;
  private moveBlend = 0;
  private warp = 0;
  private twist = 0;
  private tints: THREE.MeshStandardMaterial[] = [];
  private bladeAura: THREE.Mesh | null = null;
  private bladeAuraMat: THREE.MeshBasicMaterial | null = null;

  constructor(model: THREE.Object3D, sword: THREE.Object3D, clips: ClipSet, tuning: Tuning, tint: THREE.ColorRepresentation) {
    this.T = tuning;
    this.group.add(model);
    let hand: THREE.Object3D | undefined;
    model.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        const src = m.material as THREE.MeshStandardMaterial;
        const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.62, metalness: 0.05, map: src?.map ?? null });
        m.material = mat;
        this.tints.push(mat);
      }
      if (n.name === 'DEF-hips') this.hips = n;
      if (n.name === 'DEF-spine001') this.spine = n;
      if (n.name === 'DEF-handR' || n.name === 'DEF-hand.R') hand = n;
    });
    sword.scale.setScalar(0.9);
    sword.rotation.set(Math.PI / 2, 0, 0);
    sword.position.set(0, 0.08, 0.03);
    hand?.add(sword);
    sword.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    this.tip.position.set(0, 1.0, 0);
    this.base.position.set(0, 0.16, 0);
    sword.add(this.tip, this.base);

    // Translucent 3D blade aura sheath that glows when imbued
    this.bladeAuraMat = new THREE.MeshBasicMaterial({
      color: TRADITIONS.kabbalah.hex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bladeAura = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.92, 8, 1, true), this.bladeAuraMat);
    this.bladeAura.position.set(0, 0.58, 0);
    sword.add(this.bladeAura);

    this.mixer = new THREE.AnimationMixer(model);
    const add = (key: string, clip: THREE.AnimationClip, timeScale: number) => {
      const action = this.mixer.clipAction(clip);
      action.timeScale = timeScale;
      action.setEffectiveWeight(0);
      action.play();
      this.layers.set(key, { action, w: 0, target: 0 });
    };
    add('lowerIdle', clips.lowerIdle, 1);
    add('lowerWalk', clips.lowerWalk, 1);
    add('upperReady', clips.full.get('Sword_Idle')!, 1);
    add('block_left', clips.blockPose.left, 0);
    add('block_right', clips.blockPose.right, 0);
    add('block_top', clips.blockPose.top, 0);
    for (const n of ONE_SHOTS) {
      const c = clips.full.get(n);
      if (c) add(n, c, 0);
    }
  }

  get pos(): THREE.Vector3 {
    return this.group.position;
  }
  get dead(): boolean {
    return this.state === 'dead';
  }
  get invuln(): boolean {
    return this.state === 'dodge' && this.stateT > 35 && this.stateT < (this.jadeDash ? 210 : 260);
  }
  get busy(): boolean {
    return this.state !== 'idle';
  }
  get isImbued(): boolean {
    return this.imbueArmedT > 0;
  }
  get imbueProgress(): number {
    return this.imbueArmedT > 0 ? 1 : clamp01(this.imbueHoldMs / IMBUE_HOLD_MS);
  }
  /** 0..1 heavy charge, for HUD / lane visuals */
  get charge(): number {
    const a = this.attack;
    return a && a.heavy ? clamp01(a.chargeT / this.T.maxChargeMs) : 0;
  }

  /** Local lane currently occupied by an in-flight attack, or null when empty. */
  activeAttackLane(): Dir | null {
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'recover') return this.attack.dir;
    return null;
  }
  /** Local lane currently occupied by a discrete active block, or null when empty. */
  activeBlockLane(): Dir | null {
    if (this.state === 'block' && this.block && this.block.phase === 'active') return this.block.dir;
    return null;
  }

  /** ms until this fighter's attack lands, or Infinity */
  impactIn(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return Infinity;
    if (a.phase === 'strike') return Math.max(0, this.T.strikeMs - a.phaseT);
    const ss = this.strikeStart(a);
    let remWindup = Math.max(0, ss - a.t);
    if (a.heavy && a.held) {
      const remCharge = Math.max(0, this.T.maxChargeMs - a.chargeT);
      if (a.byAi && this.aiRelease < Infinity) {
        remWindup = Math.min(remWindup + remCharge, Math.max(remWindup, this.aiRelease - a.t));
      } else {
        remWindup += remCharge;
      }
    }
    return remWindup + this.T.strikeMs;
  }

  /** fraction of wind-up + strike elapsed (0..1) */
  windupProgress(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return 0;
    const total = this.strikeStart(a) + this.T.strikeMs;
    return clamp01((a.phase === 'strike' ? total - (this.T.strikeMs - a.phaseT) : a.t) / total);
  }

  reset(x: number, z: number, yaw: number): void {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.hp = 100;
    this.stamina = 100;
    this.mana = 100;
    this.exhausted = false;
    this.state = 'idle';
    this.attack = null;
    this.block = null;
    this.oneShot = null;
    this.vel.set(0, 0, 0);
    this.bufferedDir = null;
    this.bufferedHeld = false;
    this.bufferedHoldMs = null;
    this.blocksInRow = 0;
    this.imbueHeld = false;
    this.imbueHoldMs = 0;
    this.imbueArmedT = 0;
    this.rootT = 0;
    this.slowT = 0;
    this.burnT = 0;
    this.staminaSealT = 0;
    this.gbVulnerableT = 0;
    this.aiRelease = Infinity;
    this.chainCount = 0;
    this.lastAttackEnd = -10;
  }

  // ---- inputs (identical for player and AI) ----

  /** Hold/release magic imbue key (e.g. Q). Holding >= IMBUE_HOLD_MS arms next attack. */
  setImbueHold(on: boolean): void {
    if (this.dead) return;
    this.imbueHeld = on;
    if (!on) this.imbueHoldMs = 0;
  }

  /** Directly arm imbue (used by AI or scripted tests when mana is sufficient). */
  armImbue(): boolean {
    if (this.dead || this.mana < TRADITIONS[this.tradition].manaCost) return false;
    this.imbueArmedT = IMBUE_ARM_SEC;
    this.emit({ type: 'imbue', who: this, tradition: this.tradition });
    return true;
  }

  /**
   * Throw an attack into lane `dir` with power determined by `holdMs` (used by hold-drag-release input).
   * - `holdMs < T.holdMs` -> Light attack
   * - `holdMs >= T.holdMs` -> Heavy attack with `chargeT` scaled from `(holdMs - T.holdMs)` up to `T.maxChargeMs`
   */
  throwChargedAttack(dir: Dir, holdMs: number): boolean {
    if (this.dead) return false;
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'windup') {
      this.bufferedDir = dir;
      this.bufferedHeld = false;
      this.bufferedHoldMs = holdMs;
      return true;
    }
    if (this.state !== 'idle') return false;
    const heavy = holdMs >= this.T.holdMs && !this.exhausted;
    const chargeT = heavy ? Math.min(this.T.maxChargeMs, Math.max(0, holdMs - this.T.holdMs)) : 0;
    this.beginAttack(dir, false);
    const a = this.attack!;
    a.decided = true;
    a.heavy = heavy;
    a.held = false;
    a.chargeT = chargeT;
    this.spend(heavy ? 16 : 8);
    return true;
  }

  /** Commit an attack into a single lane `dir`. Optional `atWallMs` is DOM e.timeStamp for slow-frame tap protection. */
  pressAttack(dir: Dir, atWallMs?: number): void {
    if (this.dead) return;
    this.pressWallMs = atWallMs ?? null;
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'windup') {
      this.bufferedDir = dir;
      this.bufferedHeld = true;
      this.bufferedHoldMs = null;
      return;
    }
    if (this.state !== 'idle') return;
    this.beginAttack(dir, true);
  }

  releaseAttack(atWallMs?: number): void {
    this.bufferedHeld = false;
    const quickWall = atWallMs !== undefined && this.pressWallMs !== null && atWallMs - this.pressWallMs < this.T.holdMs;
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.held) return;
    a.held = false;
    if (!a.decided) {
      a.decided = true;
      a.heavy = false;
      this.spend(8);
      return;
    }
    if (a.heavy && quickWall && a.phase === 'windup' && !a.byAi) {
      // slow frame caused a quick tap to cross holdMs in sim time
      a.heavy = false;
      this.stamina = Math.min(100, this.stamina + 8);
    }
  }

  /**
   * Throw a discrete timed block into lane `dir`.
   * - Stops an incoming attack in the same shared lane while active.
   * - If thrown within `T.parryWindow` before impact on the matching lane, immediately PARRIES.
   * - Wrong lane or wrong moment -> expires into brief recovery and the hit goes through.
   */
  throwBlock(dir: Dir, allowParry = true): 'parry' | 'block' | 'none' {
    if (this.dead) return 'none';
    if (this.state !== 'idle') return 'none';

    const f = this.foe;
    const fa = f.attack;
    const dist = this.pos.distanceTo(f.pos);
    const maxReach = 2.75 + (fa?.imbued ? TRADITIONS[fa.imbued].extraReach : 0) + 0.65;

    // Check immediate timed parry on matching lane within parryWindow
    if (
      allowParry &&
      fa &&
      f.state === 'attack' &&
      fa.phase !== 'recover' &&
      !fa.parryRiposte &&
      mirror(fa.dir) === dir &&
      f.impactIn() <= this.T.parryWindow &&
      dist <= maxReach
    ) {
      this.executeParry(dir, fa.imbued !== null);
      return 'parry';
    }

    // Otherwise throw a discrete timed block into `dir`
    this.block = { dir, phase: 'active', t: 0, age: 0, blocked: false };
    this.setState('block', this.T.blockActiveMs + this.T.blockRecoverMs);
    return 'block';
  }

  /** Cancel a heavy wind-up (emptying the lane immediately) to bait a block/parry. */
  feint(): boolean {
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.heavy || a.phase !== 'windup') return false;
    const dir = a.dir;
    if (a.imbued) {
      // refund half mana on feint
      this.mana = Math.min(100, this.mana + Math.floor(TRADITIONS[a.imbued].manaCost * 0.5));
    }
    this.spend(6);
    this.attack = null;
    this.setState('idle', 0);
    this.lastAttackEnd = this.clock;
    this.emit({ type: 'feint', who: this, dir });
    return true;
  }

  /** Shove / Guard Break: beats active blocks, block recovery, idle, and dodges; beaten by attacks; techable by GB. */
  guardBreak(): boolean {
    if (this.dead) return false;
    // Counter-guard-break (tech) if just broken within cgbWindowMs
    if (this.state === 'stagger' && this.gbVulnerableT > 0) {
      const f = this.foe;
      this.gbVulnerableT = 0;
      const push = _v.subVectors(this.pos, f.pos).setY(0);
      if (push.lengthSq() < 1e-4) push.set(0, 0, 1);
      push.normalize();
      this.vel.addScaledVector(push, 3.2);
      f.vel.addScaledVector(push, -3.2);
      this.setState('bounce', 340);
      if (f.state === 'gb' || f.state === 'idle') f.setState('bounce', 340);
      this.emit({ type: 'gb', who: this, target: f, result: 'tech' });
      return true;
    }
    if (this.state !== 'idle' || this.exhausted) return false;
    this.spend(12);
    this.gbDone = false;
    this.setState('gb', this.T.gbStartup + 240, 'Shield_Dash');
    return true;
  }

  dodge(dir: THREE.Vector3, isJadeDash = false): boolean {
    if (this.dead) return false;
    if (!isJadeDash && (this.state !== 'idle' || this.exhausted || this.rootT > 0)) return false;
    if (!isJadeDash) this.spend(12);
    this.jadeDash = isJadeDash;
    this.dodgeDir.copy(dir).setY(0);
    if (this.dodgeDir.lengthSq() < 0.01) this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.dodgeDir.normalize();
    this.setState('dodge', isJadeDash ? 240 : 310);
    this.emit({ type: 'dodge', who: this, jadeDash: isJadeDash });
    return true;
  }

  /** AI helper: start an attack in `dir` whose light/heavy decision is already resolved. */
  startAttack(dir: Dir, heavy: boolean, holdExtraMs = 0): void {
    if (this.state !== 'idle') return;
    this.beginAttack(dir, heavy);
    const a = this.attack!;
    a.byAi = true;
    if (heavy) {
      a.decided = true;
      a.heavy = true;
      a.held = true;
      this.spend(16);
      this.aiRelease = this.T.heavyStartup * this.speedMul() - this.T.strikeMs + holdExtraMs;
    } else {
      a.decided = true;
      a.heavy = false;
      this.spend(8);
    }
  }

  // ---- internals ----

  private executeParry(dir: Dir, counterImbue: boolean): void {
    const f = this.foe;
    const point = this.pos.clone().lerp(f.pos, 0.5).setY(dir === 'top' ? 1.65 : 1.32);
    f.getParried();
    this.stamina = Math.min(100, this.stamina + 16);
    this.mana = Math.min(100, this.mana + (counterImbue ? 30 : 25));
    this.blocksInRow = 0;
    this.emit({ type: 'parry', who: this, target: f, dir, counterImbue, point });

    if (this.T.counterDamage > 0 && !f.dead) {
      // Automatic riposte strike in Counter tuning
      this.attack = {
        move: dir, dir, heavy: true, decided: true, held: false,
        t: 0, p: 1, phase: 'strike', phaseT: this.T.strikeMs * 0.35, chargeT: 0,
        parryRiposte: true, byAi: false, landed: false, chain: 0, recover: this.T.lightRecover * 0.7, imbued: null,
      };
      this.setState('attack', 0, MOVES[dir].clip);
    } else {
      // Brief victorious guard flash then immediately idle to punish
      this.block = null;
      this.setState('idle', 0);
    }
  }

  getParried(): void {
    this.attack = null;
    this.block = null;
    this.bufferedDir = null;
    this.bufferedHoldMs = null;
    this.spend(30);
    this.setState('stagger', this.T.parryStagger, 'Idle_Shield_Break');
  }

  private spend(n: number): void {
    this.stamina = Math.max(0, this.stamina - n);
    this.staminaDelay = 850;
    if (this.stamina <= 0) this.exhausted = true;
  }

  private setState(s: State, dur: number, clip?: string): void {
    this.state = s;
    this.stateT = 0;
    this.stateDur = dur;
    if (s !== 'block') this.block = null;
    this.oneShot = clip && this.layers.has(clip) ? clip : null;
    if (this.oneShot) this.layers.get(this.oneShot)!.action.time = 0;
  }

  private beginAttack(dir: Dir, held: boolean): void {
    const chained = this.clock - this.lastAttackEnd < 0.28;
    this.chainCount = chained ? this.chainCount + 1 : 0;

    // Check if imbued (either armed OR imbue key currently held with enough mana)
    let imbued: TraditionId | null = null;
    const spec = TRADITIONS[this.tradition];
    if ((this.imbueArmedT > 0 || this.imbueHeld) && this.mana >= spec.manaCost) {
      imbued = this.tradition;
      this.mana = Math.max(0, this.mana - spec.manaCost);
      this.imbueArmedT = 0;
      this.imbueHoldMs = 0;
    }

    this.attack = {
      move: dir,
      dir,
      heavy: false,
      decided: !held,
      held,
      t: 0,
      p: 0,
      phase: 'windup',
      phaseT: 0,
      chargeT: 0,
      parryRiposte: false,
      byAi: false,
      landed: false,
      chain: this.chainCount,
      recover: this.T.lightRecover,
      imbued,
    };
    this.setState('attack', 0, MOVES[dir].clip);
  }

  private speedMul(): number {
    return this.telegraph * (this.exhausted ? 1.35 : 1) * (this.slowT > 0 ? 1.25 : 1);
  }

  private strikeStart(a: Attack): number {
    const startup = a.decided && !a.heavy ? this.T.lightStartup : this.T.heavyStartup;
    const chainMul = !a.heavy && a.chain > 0 ? 0.9 : 1;
    return Math.max(60, startup * this.speedMul() * chainMul - this.T.strikeMs);
  }

  /** Check if two in-flight attacks in the same shared lane collide -> CLASH! */
  private checkClash(a: Attack): boolean {
    const f = this.foe;
    const fa = f.attack;
    if (!fa || f.state !== 'attack' || fa.phase === 'recover' || a.parryRiposte || fa.parryRiposte) return false;
    if (mirror(a.dir) !== fa.dir) return false;
    const dist = this.pos.distanceTo(f.pos);
    if (dist > 3.3) return false;
    // Both attacks are active in the same lane at overlapping times
    if (fa.phase === 'strike' || f.windupProgress() >= 0.35) {
      const point = this.pos.clone().lerp(f.pos, 0.5).setY(a.dir === 'top' ? 1.65 : 1.3);
      const push = _v.subVectors(f.pos, this.pos).setY(0);
      if (push.lengthSq() < 1e-4) push.set(0, 0, 1);
      push.normalize();
      f.vel.addScaledVector(push, 2.8);
      this.vel.addScaledVector(push, -2.8);
      this.attack = null;
      f.attack = null;
      this.bufferedDir = null;
      this.bufferedHoldMs = null;
      f.bufferedDir = null;
      f.bufferedHoldMs = null;
      this.mana = Math.min(100, this.mana + 12);
      f.mana = Math.min(100, f.mana + 12);
      this.setState('clash', this.T.clashRecoverMs);
      f.setState('clash', f.T.clashRecoverMs);
      this.emit({ type: 'clash', who: this, target: f, dir: a.dir, point });
      return true;
    }
    return false;
  }

  private impact(a: Attack): void {
    const f = this.foe;
    const dist = this.pos.distanceTo(f.pos);
    const point = f.pos.clone().lerp(this.pos, 0.28).setY(a.dir === 'top' ? 1.62 : 1.28);

    if (a.parryRiposte) {
      if (this.T.counterDamage > 0 && !f.dead && dist < 3.4) {
        a.landed = true;
        f.takeHit(this.T.counterDamage, true, a.dir, this, null);
        this.emit({ type: 'hit', who: this, target: f, heavy: true, dir: a.dir, damage: this.T.counterDamage, imbued: null, point });
      }
      return;
    }

    const extraReach = a.imbued ? TRADITIONS[a.imbued].extraReach : 0;
    const maxReach = 2.75 + extraReach;
    if (f.dead || dist > maxReach || f.invuln) {
      this.emit({ type: 'whiff', who: this });
      return;
    }

    const charge = clamp01(a.chargeT / this.T.maxChargeMs);

    // Check discrete timed block in the same shared lane
    const blocks =
      f.state === 'block' &&
      f.block !== null &&
      f.block.phase === 'active' &&
      f.block.dir === mirror(a.dir);

    if (blocks && f.block) {
      const crushed = a.heavy && charge > 0.95;
      f.block.blocked = true;
      f.blocksInRow++;
      f.flash = 1;
      const push = _v.subVectors(f.pos, this.pos).setY(0).normalize();
      f.vel.addScaledVector(push, a.heavy ? 3.2 : 1.6);

      // Imbue on-block chip/pressure effects
      if (a.imbued === 'kabbalah') {
        f.slowT = Math.max(f.slowT, 1.2);
        f.spend(10);
      } else if (a.imbued === 'vedic') {
        f.hp = Math.max(1, f.hp - 6);
        f.burnT = Math.max(f.burnT, 1.5);
      } else if (a.imbued === 'daoist') {
        f.vel.addScaledVector(push, 2.2);
        f.staminaSealT = Math.max(f.staminaSealT, 1.5);
      }

      if (a.heavy) {
        f.hp = Math.max(1, f.hp - this.T.heavyChip);
        f.spend(8);
        if (crushed) f.setState('stagger', 400, 'Idle_Shield_Break');
        else f.setState('idle', 0); // crisp recovery after successful block
      } else {
        a.recover = this.T.blockedRecover;
        this.state = 'bounce';
        f.setState('idle', 0);
      }
      this.emit({ type: 'block', who: this, target: f, heavy: a.heavy, dir: a.dir, crushed, imbued: a.imbued, point });
      return;
    }

    // Direct hit!
    const baseDmg = a.heavy ? this.T.heavyDamage * (1 + charge * this.T.chargeBonus) : this.T.lightDamage;
    const mul = a.imbued ? TRADITIONS[a.imbued].damageMul : 1;
    const damage = Math.round(baseDmg * mul);
    a.landed = true;
    this.mana = Math.min(100, this.mana + 10);
    f.takeHit(damage, a.heavy, a.dir, this, a.imbued);
    this.emit({ type: 'hit', who: this, target: f, heavy: a.heavy, dir: a.dir, damage, imbued: a.imbued, point });

    // Apply tradition imbue on-hit effects
    if (a.imbued === 'kabbalah' && !f.dead) {
      f.rootT = Math.max(f.rootT, 0.9);
      f.slowT = Math.max(f.slowT, 2.5);
      this.emit({ type: 'status', who: f, kind: 'root' });
    } else if (a.imbued === 'vedic' && !f.dead) {
      f.burnT = Math.max(f.burnT, 3.5);
      this.emit({ type: 'status', who: f, kind: 'burn' });
    } else if (a.imbued === 'daoist' && !f.dead) {
      f.setState('stagger', 620, 'Idle_Shield_Break');
      this.emit({ type: 'status', who: f, kind: 'stagger' });
      // Swift jade follow-up dash closing/flanking the staggered foe
      const to = _v.subVectors(f.pos, this.pos).setY(0).normalize();
      const flank = new THREE.Vector3(-to.z, 0, to.x).multiplyScalar(a.dir === 'left' ? -0.45 : 0.45);
      const dashVec = to.clone().multiplyScalar(0.9).add(flank).normalize();
      this.attack = null;
      this.bufferedDir = null;
      this.bufferedHoldMs = null;
      this.dodge(dashVec, true);
    }
  }

  takeHit(damage: number, heavy: boolean, dir: Dir, from: Fighter, _imbued: TraditionId | null): void {
    this.hp = Math.max(0, this.hp - damage);
    this.attack = null;
    this.block = null;
    this.bufferedDir = null;
    this.bufferedHoldMs = null;
    this.blocksInRow = 0;
    this.flash = 1;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), heavy ? 4.2 : 2.1);
    if (this.hp <= 0) {
      this.setState('dead', 1e9, 'Death01');
      this.emit({ type: 'death', who: this });
      return;
    }
    this.setState('hit', heavy ? this.T.heavyHitstun : this.T.lightHitstun, dir === 'top' ? 'Hit_Head' : 'Hit_Chest');
  }

  private resolveGuardBreak(): void {
    const f = this.foe;
    const dist = this.pos.distanceTo(f.pos);
    let result: 'break' | 'tech' | 'fail' | 'miss';
    if (f.dead || dist > 2.35) result = 'miss';
    else if (f.state === 'gb') {
      result = 'tech';
      const push = _v.subVectors(f.pos, this.pos).setY(0).normalize();
      f.vel.addScaledVector(push, 3.0);
      this.vel.addScaledVector(push, -3.0);
      f.setState('bounce', 380);
      this.setState('bounce', 380);
    } else if (f.state === 'attack' && f.attack && f.attack.phase !== 'recover') {
      result = 'fail';
    } else if (f.state === 'stagger') {
      result = 'miss';
    } else {
      // Breaks active block, block recovery, idle, dodge, or clash!
      result = 'break';
      f.attack = null;
      f.block = null;
      f.blocksInRow = 0;
      f.flash = 1;
      f.gbVulnerableT = this.T.cgbWindowMs;
      f.setState('stagger', this.T.gbStagger, 'Idle_Shield_Break');
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), 2.2);
    }
    this.emit({ type: 'gb', who: this, target: f, result });
  }

  update(dt: number): void {
    const ms = dt * 1000;
    this.clock += dt;
    this.stateT += ms;
    this.flash = Math.max(0, this.flash - dt * 5);
    const T = this.T;
    const f = this.foe;

    // status timers
    if (this.rootT > 0) this.rootT = Math.max(0, this.rootT - dt);
    if (this.slowT > 0) this.slowT = Math.max(0, this.slowT - dt);
    if (this.staminaSealT > 0) this.staminaSealT = Math.max(0, this.staminaSealT - dt);
    if (this.gbVulnerableT > 0) this.gbVulnerableT = Math.max(0, this.gbVulnerableT - ms);
    if (this.burnT > 0 && !this.dead && !f.dead) {
      this.burnT = Math.max(0, this.burnT - dt);
      this.hp = Math.max(0, this.hp - 4 * dt);
      if (this.hp <= 0) {
        this.setState('dead', 1e9, 'Death01');
        this.emit({ type: 'death', who: this });
      }
    }

    // mana & imbue channeling
    if (!this.dead) {
      this.mana = Math.min(100, this.mana + MANA_REGEN * dt);
      if (this.imbueArmedT > 0) this.imbueArmedT = Math.max(0, this.imbueArmedT - dt);
      if (this.imbueHeld && this.imbueArmedT <= 0 && this.mana >= TRADITIONS[this.tradition].manaCost) {
        this.imbueHoldMs += ms;
        if (this.imbueHoldMs >= IMBUE_HOLD_MS) {
          this.imbueArmedT = IMBUE_ARM_SEC;
          this.emit({ type: 'imbue', who: this, tradition: this.tradition });
        }
      }
    }

    // stamina
    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && this.staminaSealT <= 0 && !this.dead) {
      this.stamina = Math.min(100, this.stamina + T.staminaRegen * dt);
    }
    if (this.exhausted && this.stamina >= 45) this.exhausted = false;

    const toFoe = _v.subVectors(f.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = Math.atan2(toFoe.x, toFoe.z);
    let speed = 0;
    let wantYaw = foeYaw;
    let turn = 10;

    switch (this.state) {
      case 'idle': {
        const mv = this.move;
        const len = this.rootT > 0 ? 0 : Math.min(1, mv.length());
        const slowMul = this.slowT > 0 ? 0.55 : 1;
        speed = T.walkSpeed * len * (this.exhausted ? 0.7 : 1) * slowMul;
        if (len > 0.01) this.vel.lerp(_v.copy(mv).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
        else this.vel.multiplyScalar(Math.exp(-12 * dt));
        if (this.bufferedDir) {
          const d = this.bufferedDir;
          const h = this.bufferedHeld;
          const holdMs = this.bufferedHoldMs;
          this.bufferedDir = null;
          this.bufferedHoldMs = null;
          if (holdMs !== null) this.throwChargedAttack(d, holdMs);
          else this.beginAttack(d, h);
        }
        break;
      }
      case 'block': {
        const b = this.block;
        this.vel.multiplyScalar(Math.exp(-12 * dt));
        if (!b) {
          this.setState('idle', 0);
          break;
        }
        b.t += ms;
        b.age += ms;
        if (b.phase === 'active' && b.t >= T.blockActiveMs) {
          b.phase = 'recover';
          b.t = 0;
        } else if (b.phase === 'recover' && b.t >= T.blockRecoverMs) {
          this.setState('idle', 0);
        }
        break;
      }
      case 'attack': {
        const a = this.attack!;
        const spec = MOVES[a.move];
        const layer = this.layers.get(spec.clip)!;
        this.oneShot = spec.clip;
        turn = a.phase === 'windup' ? 9 : 3;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        a.t += ms;
        if (a.phase === 'windup') {
          const wallOk = this.pressWallMs === null || performance.now() - this.pressWallMs >= T.holdMs;
          if (!a.decided && a.t >= T.holdMs && wallOk) {
            a.decided = true;
            a.heavy = !this.exhausted;
            this.spend(a.heavy ? 16 : 8);
          }
          if (a.heavy && a.held && a.t >= this.aiRelease) {
            a.held = false;
          }
        }
        if (a.phase === 'windup') {
          const remaining = this.strikeStart(a) - a.t;
          if (remaining > 0) {
            a.p += (1 - a.p) * Math.min(1, ms / remaining);
          } else {
            a.p = 1;
            if (a.heavy && a.held && a.chargeT < T.maxChargeMs) a.chargeT += ms;
            else {
              a.phase = 'strike';
              a.phaseT = 0;
              if (!a.decided) {
                a.decided = true;
                a.heavy = false;
              }
              this.emit({ type: 'swing', who: this, heavy: a.heavy, dir: a.dir, imbued: a.imbued });
              if (this.checkClash(a)) break;
            }
          }
          const shake = a.chargeT > 0 ? Math.sin(this.clock * 55) * 0.006 * clamp01(a.chargeT / T.maxChargeMs) : 0;
          layer.action.time = lerp(spec.t0, spec.tw, smooth(a.p)) + shake;
        } else if (a.phase === 'strike') {
          if (this.checkClash(a)) break;
          a.phaseT += ms;
          const k = clamp01(a.phaseT / T.strikeMs);
          layer.action.time = lerp(spec.tw, spec.th, k);
          if (dist > 1.7 && this.rootT <= 0) this.vel.addScaledVector(toFoe.normalize(), (a.heavy ? 26 : 18) * dt);
          if (k >= 1) {
            a.phase = 'recover';
            a.phaseT = 0;
            a.recover = a.heavy ? T.heavyRecover : T.lightRecover;
            this.impact(a);
          }
        }
        if (this.attack === a && a.phase === 'recover') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          const bounce = (this.state as State) === 'bounce';
          layer.action.time = bounce
            ? lerp(spec.th, spec.tw, Math.sin(k * Math.PI) * 0.55)
            : lerp(spec.th, spec.te, 1 - (1 - k) * (1 - k));
          if (k >= 1) this.endAttack(a);
        }
        break;
      }
      case 'bounce': {
        const a = this.attack;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (a) {
          const spec = MOVES[a.move];
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          this.layers.get(spec.clip)!.action.time = lerp(spec.th, spec.tw, Math.sin(k * Math.PI) * 0.6);
          if (k >= 1) this.endAttack(a);
        } else if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'clash': {
        this.vel.multiplyScalar(Math.exp(-9 * dt));
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'hit':
      case 'stagger': {
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        turn = 4;
        if (this.oneShot) {
          const l = this.layers.get(this.oneShot)!;
          const d = l.action.getClip().duration;
          l.action.time = Math.min(Math.max(0, d - 0.01), (this.stateT / Math.max(this.stateDur, 1)) * d * (this.state === 'stagger' ? 0.8 : 1));
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'gb': {
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) l.action.time = Math.min(Math.max(0, l.action.getClip().duration - 0.01), (this.stateT / this.stateDur) * 0.95);
        if (!this.gbDone) {
          if (dist > 1.25 && this.rootT <= 0) this.vel.lerp(toFoe.normalize().multiplyScalar(6.0), 1 - Math.exp(-20 * dt));
          else this.vel.multiplyScalar(Math.exp(-20 * dt));
          if (this.stateT >= T.gbStartup) {
            this.gbDone = true;
            this.resolveGuardBreak();
          }
        } else this.vel.multiplyScalar(Math.exp(-12 * dt));
        if (this.state === 'gb' && this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dodge': {
        const k = this.stateT / this.stateDur;
        const spd = this.jadeDash ? T.dodgeSpeed * 1.25 : T.dodgeSpeed;
        this.vel.copy(this.dodgeDir).multiplyScalar(spd * (1 - k * k));
        if (this.stateT >= this.stateDur) {
          this.jadeDash = false;
          this.setState('idle', 0);
        }
        break;
      }
      case 'dead': {
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) l.action.time = Math.min(Math.max(0, l.action.getClip().duration - 0.02), this.stateT / 1000);
        break;
      }
    }

    if (this.rootT > 0 && this.state !== 'hit' && this.state !== 'stagger') {
      this.vel.multiplyScalar(Math.exp(-24 * dt));
    }

    // integrate
    this.pos.addScaledVector(this.vel, dt);
    this.yaw += angleDelta(this.yaw, wantYaw) * (1 - Math.exp(-turn * dt));
    this.group.rotation.y = this.yaw;

    this.animate(dt);
  }

  private endAttack(a: Attack): void {
    this.lastAttackEnd = this.clock;
    this.attack = null;
    this.aiRelease = Infinity;
    const canChain = this.bufferedDir !== null && a.chain + 1 < this.T.chainMax && !a.heavy;
    if (!canChain) {
      this.bufferedDir = null;
      this.bufferedHoldMs = null;
    }
    this.setState('idle', 0);
  }

  private animate(dt: number): void {
    const planar = Math.hypot(this.vel.x, this.vel.z);
    const os = this.oneShot && this.state !== 'idle' && this.state !== 'dodge' && this.state !== 'block' ? this.oneShot : null;
    const baseW = os ? 0 : 1;
    const moving = this.state === 'idle' || this.state === 'dodge' ? clamp01(planar / 1.2) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    let warp = 0;
    let sign = 1;
    if (planar > 0.2) {
      const ang = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else warp = ang;
      warp = THREE.MathUtils.clamp(warp, -1.25, 1.25);
    }
    this.warp += (warp * (os ? 0 : 1) - this.warp) * (1 - Math.exp(-9 * dt));
    this.walkPhaseSign = sign;

    const blkDir = this.state === 'block' && this.block ? this.block.dir : null;

    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (key === 'lowerIdle') target = baseW * (1 - this.moveBlend);
      else if (key === 'lowerWalk') target = baseW * this.moveBlend;
      else if (blkDir && key === `block_${blkDir}`) target = baseW;
      else if (!blkDir && key === 'upperReady') target = baseW;
      l.target = target;
      const rate = key === os || os || blkDir ? 26 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }
    const walk = this.layers.get('lowerWalk')!.action;
    walk.timeScale = this.walkPhaseSign * Math.max(0.5, planar / 1.5);
    this.mixer.update(dt);

    const twistTarget = blkDir ? BLOCK_TWIST[blkDir] : 0;
    this.twist += (twistTarget - this.twist) * (1 - Math.exp(-16 * dt));
    if (this.hips && this.spine) {
      if (Math.abs(this.warp) > 0.01) rotateWorldY(this.hips, this.warp);
      if (Math.abs(this.twist - this.warp) > 0.005) rotateWorldY(this.spine, this.twist - this.warp);
    }
    this.group.rotation.z = 0;

    // Visual emissive flash + status tint on fighter body
    for (const m of this.tints) {
      if (this.flash > 0.01) {
        m.emissive.setRGB(this.flash * 0.65, this.flash * 0.65, this.flash * 0.65);
      } else if (this.burnT > 0) {
        const pulse = 0.28 + 0.14 * Math.sin(this.clock * 14);
        m.emissive.setRGB(pulse, pulse * 0.42, 0.04);
      } else if (this.rootT > 0) {
        m.emissive.setRGB(0.14, 0.28, 0.45);
      } else {
        m.emissive.setRGB(0, 0, 0);
      }
    }

    // 3D blade aura when imbued or swinging an imbued attack
    if (this.bladeAuraMat && this.bladeAura) {
      const activeTrad = this.attack?.imbued ?? (this.isImbued || this.imbueHeld ? this.tradition : null);
      if (activeTrad) {
        this.bladeAuraMat.color.setHex(TRADITIONS[activeTrad].hex);
        const pulse = 0.5 + 0.25 * Math.sin(this.clock * 16);
        const strength = this.attack?.imbued ? 0.85 : this.isImbued ? pulse : this.imbueProgress * 0.45;
        this.bladeAuraMat.opacity = strength;
        this.bladeAura.scale.set(1 + strength * 0.3, 1, 1 + strength * 0.3);
      } else {
        this.bladeAuraMat.opacity = 0;
      }
    }
  }
}
