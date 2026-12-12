import * as THREE from 'three';
import {
  DEFAULT_TIMING,
  mirrorLane,
  type AttackKind,
  type InteractionResult,
  type Lane,
  type TimingConfig,
} from './matrix';
import { PAIRED_SEQUENCES, type PairedSequenceSpec, type PoseSample } from './sequences';
import type { ImpactRings, Sfx, Sparks } from './fx';

export type FighterState = 'idle' | 'charge' | 'strike' | 'recover' | 'block' | 'paired' | 'stagger' | 'dodge' | 'dead';

interface MoveSlice {
  clip: string;
  t0: number;
  tw: number;
  th: number;
  te: number;
}

const LANE_MOVES: Record<Lane, MoveSlice> = {
  right: { clip: 'Sword_Attack', t0: 0.2, tw: 0.34, th: 0.44, te: 0.64 },
  left: { clip: 'Sword_Dash', t0: 0.16, tw: 0.27, th: 0.34, te: 0.52 },
  top: { clip: 'Sword_Heavy_Combo', t0: 2.44, tw: 2.52, th: 2.66, te: 2.95 },
};

const ONE_SHOT_CLIPS = [
  'Sword_Attack',
  'Sword_Dash',
  'Sword_Heavy_Combo',
  'Sword_Block',
  'Sword_Regular_A_Rec',
  'Sword_Regular_B_Rec',
  'Hit_Chest',
  'Hit_Head',
  'Hit_Knockback',
  'Idle_Shield_Break',
  'Death01',
];

const UPPER = /spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb/;
const boneOf = (track: THREE.KeyframeTrack) => track.name.slice(0, track.name.lastIndexOf('.'));

function filterClip(clip: THREE.AnimationClip, name: string, upper: boolean): THREE.AnimationClip {
  return new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => UPPER.test(boneOf(t)) === upper));
}

export interface ClipSet {
  full: Map<string, THREE.AnimationClip>;
  lowerIdle: THREE.AnimationClip;
  lowerWalk: THREE.AnimationClip;
  upperIdle: THREE.AnimationClip;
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
    upperIdle: filterClip(get('Sword_Idle'), 'upper_idle', true),
  };
}

interface Layer {
  action: THREE.AnimationAction;
  w: number;
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = THREE.MathUtils.lerp;

function rotateBoneWorldAxis(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  if (!bone.parent || Math.abs(angle) < 1e-4) return;
  bone.parent.getWorldQuaternion(_q);
  _q2.setFromAxisAngle(axis, angle);
  bone.quaternion.premultiply(_q).premultiply(_q2).premultiply(_q.invert());
}

export interface ActiveCharge {
  /** Shared-space lane once dragged; null while still charging at center. */
  lane: Lane | null;
  /** Elapsed hold time in ms (keeps accumulating before and after dragging). */
  chargeMs: number;
}

export interface ActiveStrike {
  /** Shared-space lane occupied by this swing. */
  lane: Lane;
  /** Fighter-local animation lane (left/right mirrored for foe). */
  localLane: Lane;
  kind: AttackKind;
  chargeRatio: number;
  phaseT: number;
  durationMs: number;
  resolved: boolean;
}

export interface ActiveBlock {
  /** Shared-space lane occupied by this discrete timed block. */
  lane: Lane;
  /** Fighter-local lane for animation twist. */
  localLane: Lane;
  ageMs: number;
  totalMs: number;
}

export class LaneFighter {
  readonly group = new THREE.Group();
  readonly tip = new THREE.Object3D();
  readonly base = new THREE.Object3D();
  readonly isPlayer: boolean;
  foe!: LaneFighter;
  cfg: TimingConfig = DEFAULT_TIMING;

  hp = 100;
  stamina = 100;
  yaw = 0;
  state: FighterState = 'idle';
  stateT = 0;
  stateDur = 0;

  move = new THREE.Vector3();
  vel = new THREE.Vector3();
  dodgeDir = new THREE.Vector3();

  charge: ActiveCharge | null = null;
  strike: ActiveStrike | null = null;
  block: ActiveBlock | null = null;
  pairedPose: PoseSample | null = null;
  flash = 0;

  onImpact: (attacker: LaneFighter, strike: ActiveStrike) => void = () => {};
  onSwing: (attacker: LaneFighter, heavy: boolean) => void = () => {};

  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, Layer>();
  private oneShot: string | null = null;
  private hips?: THREE.Object3D;
  private spine?: THREE.Object3D;
  private tints: THREE.MeshStandardMaterial[] = [];
  private moveBlend = 0;
  private warp = 0;
  private walkSign = 1;
  private spineYaw = 0;
  private spinePitch = 0;
  private staminaDelay = 0;
  private clock = 0;

  constructor(
    model: THREE.Object3D,
    sword: THREE.Object3D,
    clips: ClipSet,
    tint: THREE.ColorRepresentation,
    isPlayer: boolean,
  ) {
    this.isPlayer = isPlayer;
    this.group.add(model);
    let hand: THREE.Object3D | undefined;
    model.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        const src = m.material as THREE.MeshStandardMaterial;
        const mat = new THREE.MeshStandardMaterial({
          color: tint,
          roughness: 0.6,
          metalness: 0.06,
          map: src.map ?? null,
        });
        m.material = mat;
        this.tints.push(mat);
      }
      if (n.name === 'DEF-hips') this.hips = n;
      if (n.name === 'DEF-spine001') this.spine = n;
      if (n.name === 'DEF-handR' || n.name === 'DEF-hand.R') hand = n;
    });

    sword.scale.setScalar(0.92);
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

    this.mixer = new THREE.AnimationMixer(model);
    const add = (key: string, clip: THREE.AnimationClip, timeScale: number) => {
      const action = this.mixer.clipAction(clip);
      action.timeScale = timeScale;
      action.setEffectiveWeight(0);
      action.play();
      this.layers.set(key, { action, w: 0 });
    };
    add('lowerIdle', clips.lowerIdle, 1);
    add('lowerWalk', clips.lowerWalk, 1);
    add('upperIdle', clips.upperIdle, 1);
    for (const n of ONE_SHOT_CLIPS) {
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

  /** Map a shared-space lane (from player's viewpoint) to this fighter's local animation side. */
  toLocalLane(sharedLane: Lane): Lane {
    return this.isPlayer ? sharedLane : mirrorLane(sharedLane);
  }

  reset(x: number, z: number, yaw: number): void {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.move.set(0, 0, 0);
    this.yaw = yaw;
    this.group.rotation.set(0, yaw, 0);
    this.hp = 100;
    this.stamina = 100;
    this.state = 'idle';
    this.stateT = 0;
    this.stateDur = 0;
    this.charge = null;
    this.strike = null;
    this.block = null;
    this.pairedPose = null;
    this.oneShot = null;
    this.flash = 0;
  }

  /** Begin an attack charge at the center (lane = null until dragged). */
  startCharge(): boolean {
    if (this.state !== 'idle' || this.dead) return false;
    this.state = 'charge';
    this.stateT = 0;
    this.charge = { lane: null, chargeMs: 0 };
    return true;
  }

  /** Pick or update the lane while holding left click; charging continues uninterrupted. */
  setChargeLane(sharedLane: Lane | null): void {
    if (this.state !== 'charge' || !this.charge) return;
    this.charge.lane = sharedLane;
  }

  /** Release left click: throws into chosen lane, or cancels cleanly if still at center. */
  releaseCharge(): 'thrown' | 'canceled' | 'ignored' {
    if (this.state !== 'charge' || !this.charge) return 'ignored';
    const c = this.charge;
    this.charge = null;
    if (!c.lane) {
      this.state = 'idle';
      this.stateT = 0;
      this.oneShot = null;
      return 'canceled';
    }
    const heavy = c.chargeMs >= this.cfg.holdMs;
    const chargeRatio = clamp01((c.chargeMs - this.cfg.holdMs) / 550);
    const localLane = this.toLocalLane(c.lane);
    const dur = this.cfg.strikeMs + (heavy ? 55 : 0);
    this.strike = {
      lane: c.lane,
      localLane,
      kind: heavy ? 'heavy' : 'light',
      chargeRatio,
      phaseT: 0,
      durationMs: dur,
      resolved: false,
    };
    this.state = 'strike';
    this.stateT = 0;
    this.stateDur = dur;
    this.spendStamina(heavy ? 15 : 8);
    this.onSwing(this, heavy);
    return 'thrown';
  }

  /** Commit a discrete timed block into a shared-space lane. Expires automatically. */
  startBlock(sharedLane: Lane): boolean {
    if (this.dead) return false;
    if (this.state !== 'idle' && this.state !== 'charge') return false;
    this.charge = null;
    const totalMs =
      this.cfg.blockStartupMs + this.cfg.parryWindowMs + this.cfg.blockActiveMs + this.cfg.blockFadeMs;
    this.block = {
      lane: sharedLane,
      localLane: this.toLocalLane(sharedLane),
      ageMs: 0,
      totalMs,
    };
    this.state = 'block';
    this.stateT = 0;
    this.stateDur = totalMs;
    this.spendStamina(6);
    return true;
  }

  dodge(dir: THREE.Vector3): boolean {
    if (this.state !== 'idle' && this.state !== 'charge') return false;
    this.charge = null;
    this.state = 'dodge';
    this.stateT = 0;
    this.stateDur = 320;
    if (dir.lengthSq() > 0.01) this.dodgeDir.copy(dir).setY(0).normalize();
    else this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.spendStamina(12);
    return true;
  }

  enterPaired(pose: PoseSample): void {
    this.charge = null;
    this.strike = null;
    this.block = null;
    this.state = 'paired';
    this.stateT = 0;
    this.pairedPose = pose;
  }

  exitPaired(staggerMs: number): void {
    this.pairedPose = null;
    if (this.hp <= 0) {
      this.state = 'dead';
      this.stateT = 0;
      this.oneShot = 'Death01';
      return;
    }
    if (staggerMs > 0) {
      this.state = 'stagger';
      this.stateT = 0;
      this.stateDur = staggerMs;
      this.oneShot = 'Idle_Shield_Break';
    } else {
      this.state = 'idle';
      this.stateT = 0;
      this.oneShot = null;
    }
  }

  spendStamina(amount: number): void {
    this.stamina = Math.max(0, Math.min(100, this.stamina - amount));
    if (amount > 0) this.staminaDelay = 550;
  }

  /** Time remaining (ms) until this fighter's active strike impacts, or Infinity. */
  impactInMs(): number {
    if (this.state === 'strike' && this.strike && !this.strike.resolved) {
      return Math.max(0, this.strike.durationMs - this.strike.phaseT);
    }
    return Infinity;
  }

  /** Current charge progress 0..1 for HUD ring. */
  chargeProgress(): number {
    if (this.state !== 'charge' || !this.charge) return 0;
    return clamp01(this.charge.chargeMs / (this.cfg.holdMs + 420));
  }

  update(dt: number): void {
    const ms = dt * 1000;
    this.clock += dt;
    this.stateT += ms;
    this.flash = Math.max(0, this.flash - dt * 5);

    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && !this.dead && this.state !== 'paired') {
      this.stamina = Math.min(100, this.stamina + 24 * dt);
    }

    const toFoe = _v.subVectors(this.foe.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = dist > 1e-4 ? Math.atan2(toFoe.x, toFoe.z) : this.yaw;

    let wantYaw = foeYaw;
    let turn = 11;
    let targetSpineYaw = 0;
    let targetSpinePitch = 0;

    switch (this.state) {
      case 'idle': {
        this.oneShot = null;
        const len = Math.min(1, this.move.length());
        const speed = 2.6 * len;
        if (len > 0.01) {
          this.vel.lerp(_v.copy(this.move).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
        } else {
          this.vel.multiplyScalar(Math.exp(-12 * dt));
        }
        break;
      }

      case 'charge': {
        const c = this.charge!;
        c.chargeMs += ms;
        // Slow footwork while charging
        const len = Math.min(1, this.move.length());
        if (len > 0.01) {
          this.vel.lerp(_v.copy(this.move).setY(0).normalize().multiplyScalar(1.2 * len), 1 - Math.exp(-12 * dt));
        } else {
          this.vel.multiplyScalar(Math.exp(-12 * dt));
        }
        const heavy = c.chargeMs >= this.cfg.holdMs;
        const shake = heavy ? Math.sin(this.clock * 55) * 0.008 : 0;
        if (c.lane) {
          const local = this.toLocalLane(c.lane);
          const sl = LANE_MOVES[local];
          this.oneShot = sl.clip;
          const p = clamp01(c.chargeMs / Math.max(120, this.cfg.lightStartupMs * 0.65));
          this.layers.get(sl.clip)!.action.time = lerp(sl.t0, sl.tw, p) + shake;
          targetSpineYaw = local === 'left' ? 0.34 : local === 'right' ? -0.34 : 0;
          targetSpinePitch = heavy ? 0.14 : 0.06;
        } else {
          // Center charge: neutral coiled stance before dragging to a lane
          this.oneShot = null;
          targetSpinePitch = heavy ? 0.18 : 0.08;
        }
        break;
      }

      case 'strike': {
        const s = this.strike!;
        const sl = LANE_MOVES[s.localLane];
        this.oneShot = sl.clip;
        s.phaseT += ms;
        const k = clamp01(s.phaseT / s.durationMs);
        this.layers.get(sl.clip)!.action.time = lerp(sl.tw, sl.th, k);
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (dist > 1.55) {
          this.vel.addScaledVector(toFoe.normalize(), (s.kind === 'heavy' ? 24 : 18) * dt);
        }
        targetSpineYaw = s.localLane === 'left' ? lerp(0.3, -0.2, k) : s.localLane === 'right' ? lerp(-0.3, 0.2, k) : 0;
        targetSpinePitch = lerp(0.08, 0.18, k);
        if (k >= 1 && !s.resolved) {
          s.resolved = true;
          this.onImpact(this, s);
          // If impact did not transition us into a paired sequence (e.g. whiff out of range), recover
          if (this.state === 'strike') {
            this.state = 'recover';
            this.stateT = 0;
            this.stateDur = s.kind === 'heavy' ? this.cfg.heavyRecoverMs : this.cfg.lightRecoverMs;
          }
        }
        break;
      }

      case 'recover': {
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (this.strike) {
          const sl = LANE_MOVES[this.strike.localLane];
          this.oneShot = sl.clip;
          const k = clamp01(this.stateT / Math.max(1, this.stateDur));
          this.layers.get(sl.clip)!.action.time = lerp(sl.th, sl.te, 1 - (1 - k) * (1 - k));
        }
        if (this.stateT >= this.stateDur) {
          this.strike = null;
          this.state = 'idle';
          this.stateT = 0;
          this.oneShot = null;
        }
        break;
      }

      case 'block': {
        const b = this.block!;
        b.ageMs += ms;
        this.vel.multiplyScalar(Math.exp(-12 * dt));
        this.oneShot = 'Sword_Block';
        const layer = this.layers.get('Sword_Block')!;
        const startupEnd = this.cfg.blockStartupMs;
        const parryEnd = startupEnd + this.cfg.parryWindowMs;
        const activeEnd = parryEnd + this.cfg.blockActiveMs;
        if (b.ageMs < startupEnd) {
          layer.action.time = lerp(0.02, 0.18, b.ageMs / startupEnd);
        } else if (b.ageMs < activeEnd) {
          layer.action.time = lerp(0.18, 0.30, (b.ageMs - startupEnd) / (activeEnd - startupEnd));
        } else {
          const fk = clamp01((b.ageMs - activeEnd) / Math.max(1, this.cfg.blockFadeMs));
          layer.action.time = lerp(0.30, 0.54, fk);
        }
        targetSpineYaw = b.localLane === 'left' ? 0.42 : b.localLane === 'right' ? -0.42 : 0;
        targetSpinePitch = b.localLane === 'top' ? -0.1 : 0.04;
        if (b.ageMs >= b.totalMs) {
          this.block = null;
          this.state = 'idle';
          this.stateT = 0;
          this.oneShot = null;
        }
        break;
      }

      case 'paired': {
        // Driven directly by PairedSequenceDirector!
        this.vel.set(0, 0, 0);
        const p = this.pairedPose;
        if (p) {
          this.oneShot = p.clip;
          const l = this.layers.get(p.clip);
          if (l) l.action.time = Math.min(l.action.getClip().duration - 0.01, Math.max(0, p.clipTime));
          targetSpineYaw = p.spineYaw;
          targetSpinePitch = p.spinePitch;
          this.flash = Math.max(this.flash, p.flash);
        }
        turn = 20;
        break;
      }

      case 'stagger': {
        this.vel.multiplyScalar(Math.exp(-8 * dt));
        if (this.oneShot) {
          const l = this.layers.get(this.oneShot);
          if (l) {
            const d = l.action.getClip().duration;
            l.action.time = Math.min(d - 0.02, 0.35 + (this.stateT / Math.max(1, this.stateDur)) * d * 0.45);
          }
        }
        if (this.stateT >= this.stateDur) {
          this.state = 'idle';
          this.stateT = 0;
          this.oneShot = null;
        }
        break;
      }

      case 'dodge': {
        const k = clamp01(this.stateT / Math.max(1, this.stateDur));
        this.vel.copy(this.dodgeDir).multiplyScalar(6.5 * (1 - k * k));
        if (k >= 1) {
          this.state = 'idle';
          this.stateT = 0;
        }
        break;
      }

      case 'dead': {
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        const l = this.layers.get('Death01');
        if (l) l.action.time = Math.min(l.action.getClip().duration - 0.02, this.stateT / 1000);
        break;
      }
    }

    if (this.state !== 'paired') {
      this.pos.addScaledVector(this.vel, dt);
    }
    this.yaw += angleDelta(this.yaw, wantYaw) * (1 - Math.exp(-turn * dt));
    this.group.rotation.y = this.yaw;

    this.animate(dt, targetSpineYaw, targetSpinePitch);
  }

  private animate(dt: number, targetSpineYaw: number, targetSpinePitch: number): void {
    const planar = Math.hypot(this.vel.x, this.vel.z);
    const os = this.oneShot && this.state !== 'idle' && this.state !== 'dodge' ? this.oneShot : null;
    const baseW = os ? 0 : 1;
    const moving = this.state === 'idle' || this.state === 'dodge' || this.state === 'charge' ? clamp01(planar / 1.1) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    let warp = 0;
    let sign = 1;
    if (planar > 0.2 && !os) {
      const ang = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else warp = ang;
      warp = THREE.MathUtils.clamp(warp, -1.2, 1.2);
    }
    this.warp += (warp - this.warp) * (1 - Math.exp(-9 * dt));
    this.walkSign = sign;

    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (key === 'lowerIdle') target = baseW * (1 - this.moveBlend);
      else if (key === 'lowerWalk') target = baseW * this.moveBlend;
      else if (key === 'upperIdle') target = baseW;
      const rate = this.state === 'paired' ? 42 : key === os || os ? 28 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }

    const walk = this.layers.get('lowerWalk')!.action;
    walk.timeScale = this.walkSign * Math.max(0.5, planar / 1.4);
    this.mixer.update(dt);

    const sRate = this.state === 'paired' ? 35 : 16;
    this.spineYaw += (targetSpineYaw - this.spineYaw) * (1 - Math.exp(-sRate * dt));
    this.spinePitch += (targetSpinePitch - this.spinePitch) * (1 - Math.exp(-sRate * dt));
    if (this.hips && this.spine) {
      if (Math.abs(this.warp) > 0.01 && !os) rotateBoneWorldAxis(this.hips, UP, this.warp);
      if (Math.abs(this.spineYaw - this.warp) > 0.005) rotateBoneWorldAxis(this.spine, UP, this.spineYaw - (os ? 0 : this.warp));
      if (Math.abs(this.spinePitch) > 0.005) {
        const localRight = RIGHT.clone().applyAxisAngle(UP, this.yaw);
        rotateBoneWorldAxis(this.spine, localRight, this.spinePitch);
      }
    }

    for (const m of this.tints) m.emissive.setScalar(this.flash * 0.65);
  }
}

export interface CameraCueState {
  active: boolean;
  weight: number;
  midpoint: THREE.Vector3;
  pushIn: number;
  sideShift: number;
  heightDelta: number;
  fovDelta: number;
  rollDeg: number;
}

/**
 * Coordinates a synchronized paired interaction between two LaneFighters.
 * Locks both fighters into exact contact spacing, drives both pose tracks from sequences.ts,
 * fires beat-synced VFX/SFX, and outputs camera drama offsets & slow-motion scale.
 */
export class PairedSequenceDirector {
  active = false;
  result: InteractionResult | null = null;
  spec: PairedSequenceSpec | null = null;
  private attacker!: LaneFighter;
  private defender!: LaneFighter;
  private sharedLane: Lane = 'right';
  private elapsedMs = 0;
  private hitstopMs = 0;
  private midpoint = new THREE.Vector3();
  private axis = new THREE.Vector3(0, 0, 1);
  private perp = new THREE.Vector3(1, 0, 0);
  private vfxFired = new Set<number>();
  private sfxFired = new Set<number>();

  readonly camCue: CameraCueState = {
    active: false,
    weight: 0,
    midpoint: new THREE.Vector3(),
    pushIn: 0,
    sideShift: 0,
    heightDelta: 0,
    fovDelta: 0,
    rollDeg: 0,
  };

  shakeOut = 0;

  start(
    rawAttacker: LaneFighter,
    rawDefender: LaneFighter,
    result: InteractionResult,
    sharedLane: Lane,
    applyDamage: boolean,
  ): void {
    const spec = PAIRED_SEQUENCES[result.outcome];
    const swap = Boolean(result.swapRolesForSequence);
    this.attacker = swap ? rawDefender : rawAttacker;
    this.defender = swap ? rawAttacker : rawDefender;
    this.result = result;
    this.spec = spec;
    this.sharedLane = sharedLane;
    this.elapsedMs = 0;
    this.hitstopMs = spec.hitstopMs;
    this.vfxFired.clear();
    this.sfxFired.clear();
    this.active = true;
    this.shakeOut = spec.camera.shake;

    this.midpoint.addVectors(this.attacker.pos, this.defender.pos).multiplyScalar(0.5);
    this.midpoint.y = 0;
    this.axis.subVectors(this.defender.pos, this.attacker.pos).setY(0);
    if (this.axis.lengthSq() < 1e-4) this.axis.set(0, 0, 1);
    else this.axis.normalize();
    this.perp.set(-this.axis.z, 0, this.axis.x);

    if (applyDamage) {
      rawAttacker.hp = Math.max(0, rawAttacker.hp - result.attackerDamage);
      rawDefender.hp = Math.max(0, rawDefender.hp - result.defenderDamage);
      rawAttacker.spendStamina(-result.attackerStaminaDelta);
      rawDefender.spendStamina(-result.defenderStaminaDelta);
    }

    const aLocal = this.attacker.toLocalLane(sharedLane);
    const aPose = spec.sampleAttacker(0, aLocal, result.attack === 'heavy');
    const dPose = spec.sampleDefender(0, aLocal, result.attack === 'heavy');
    this.attacker.enterPaired(aPose);
    this.defender.enterPaired(dPose);
  }

  cancel(): void {
    if (!this.active) return;
    this.active = false;
    this.camCue.active = false;
    this.camCue.weight = 0;
    this.attacker.exitPaired(0);
    this.defender.exitPaired(0);
  }

  /** Step the paired sequence. Returns the effective sim dt (incorporating hitstop & slow-mo). */
  update(rawDt: number, sparks: Sparks, rings: ImpactRings, sfx: Sfx, cameraPos: THREE.Vector3): number {
    if (!this.active || !this.spec || !this.result) {
      this.camCue.active = false;
      this.camCue.weight = Math.max(0, this.camCue.weight - rawDt * 4);
      return rawDt;
    }

    const spec = this.spec;
    let simDt = rawDt;

    // 1. Hitstop freeze at exact impact frame
    if (this.hitstopMs > 0) {
      this.hitstopMs -= rawDt * 1000;
      simDt = rawDt * 0.04;
    } else if (spec.slowMo) {
      const tNow = clamp01(this.elapsedMs / spec.durationMs);
      if (tNow >= spec.slowMo.startT && tNow <= spec.slowMo.endT) {
        simDt = rawDt * spec.slowMo.scale;
      }
    }

    this.elapsedMs += simDt * 1000;
    const t = clamp01(this.elapsedMs / spec.durationMs);

    // 2. Sample synchronized poses & exact spacing
    const aLocal = this.attacker.toLocalLane(this.sharedLane);
    const heavy = this.result.attack === 'heavy';
    const aPose = spec.sampleAttacker(t, aLocal, heavy);
    const dPose = spec.sampleDefender(t, aLocal, heavy);
    this.attacker.pairedPose = aPose;
    this.defender.pairedPose = dPose;

    const halfDist = lerp(spec.contactDist, spec.endDist, 1 - (1 - t) * (1 - t)) * 0.5;
    this.attacker.pos
      .copy(this.midpoint)
      .addScaledVector(this.axis, -halfDist + aPose.rootShift)
      .addScaledVector(this.perp, aPose.rootSide);
    this.defender.pos
      .copy(this.midpoint)
      .addScaledVector(this.axis, halfDist - dPose.rootShift)
      .addScaledVector(this.perp, dPose.rootSide);

    // 3. Fire beat-synced VFX & SFX
    const contactPt = new THREE.Vector3()
      .copy(this.midpoint)
      .addScaledVector(this.perp, (this.sharedLane === 'left' ? -0.26 : this.sharedLane === 'right' ? 0.26 : 0))
      .setY(this.sharedLane === 'top' ? 1.58 : 1.24);

    spec.vfx.forEach((v, idx) => {
      if (!this.vfxFired.has(idx) && t >= v.atT) {
        this.vfxFired.add(idx);
        const pt =
          v.at === 'contact'
            ? contactPt
            : v.at === 'attacker'
              ? this.attacker.pos.clone().setY(1.26)
              : this.defender.pos.clone().setY(1.26);
        if (v.kind === 'sparks') sparks.burst(pt, v.color, v.count, v.speed);
        else rings.spawn(pt, v.color, v.speed, cameraPos);
      }
    });

    spec.sfx.forEach((s, idx) => {
      if (!this.sfxFired.has(idx) && t >= s.atT) {
        this.sfxFired.add(idx);
        sfx.play(s.kind);
      }
    });

    // 4. Camera drama envelope (smooth bell peaking at spec.camera.peakT)
    const pk = spec.camera.peakT;
    const env = t < pk ? Math.sin((t / Math.max(0.01, pk)) * (Math.PI / 2)) : Math.cos(((t - pk) / Math.max(0.01, 1 - pk)) * (Math.PI / 2));
    this.camCue.active = true;
    this.camCue.weight = clamp01(env);
    this.camCue.midpoint.copy(this.midpoint);
    this.camCue.pushIn = spec.camera.pushIn;
    this.camCue.sideShift = spec.camera.sideShift;
    this.camCue.heightDelta = spec.camera.heightDelta;
    this.camCue.fovDelta = spec.camera.fovDelta;
    this.camCue.rollDeg = spec.camera.rollDeg;

    // 5. Finish sequence -> hand fighters back to post-exchange stagger / neutral
    if (t >= 1) {
      const res = this.result;
      const swap = Boolean(res.swapRolesForSequence);
      const aStag = swap ? res.defenderStaggerMs : res.attackerStaggerMs;
      const dStag = swap ? res.attackerStaggerMs : res.defenderStaggerMs;
      this.active = false;
      this.camCue.active = false;
      this.attacker.exitPaired(aStag);
      this.defender.exitPaired(dStag);
    }

    return simDt;
  }
}
