// 1:1 Duel Engagement Mode for /lab/world/: transient three-lane combat in the space between fighters.
// Reuses clip slicing, move definitions, tuning baselines, sparks and SFX from src/lab/duel/.
import * as THREE from 'three';
import { buildClipSet, DIRS, mirror, MOVES, type ClipSet, type Dir } from '../duel/fighter';
import { Sfx, Sparks } from '../duel/fx';
import { TUNINGS, type Tuning } from '../duel/tuning';
import './duelMode.css';

export type Lane = Dir;
export type LaneState = 'idle' | 'attack' | 'block' | 'clash' | 'hit' | 'stagger' | 'dodge' | 'dead';
export type AttackPhase = 'windup' | 'strike' | 'recover';

export interface LaneAttack {
  lane: Lane;
  heavy: boolean;
  decided: boolean;
  held: boolean;
  t: number;
  p: number;
  phase: AttackPhase;
  phaseT: number;
  chargeT: number;
  recover: number;
  byAi: boolean;
  landed: boolean;
  chain: number;
}

export interface LaneBlock {
  lane: Lane;
  t: number;
  activeDur: number;
  parryDur: number;
  recoverDur: number;
  triggered: boolean;
}

export type LaneEvent =
  | { type: 'swing'; who: LaneFighter; lane: Lane; heavy: boolean }
  | { type: 'hit'; who: LaneFighter; target: LaneFighter; lane: Lane; heavy: boolean; damage: number }
  | { type: 'block'; who: LaneFighter; target: LaneFighter; lane: Lane; heavy: boolean }
  | { type: 'parry'; who: LaneFighter; target: LaneFighter; lane: Lane }
  | { type: 'clash'; a: LaneFighter; b: LaneFighter; lane: Lane }
  | { type: 'whiff'; who: LaneFighter; lane: Lane }
  | { type: 'dodge'; who: LaneFighter }
  | { type: 'death'; who: LaneFighter };

// Transient block/clash timing constants (ms)
export const BLOCK_ACTIVE_MS = 340;
export const BLOCK_PARRY_MS = 165;
export const BLOCK_RECOVER_MS = 220;
export const CLASH_WINDOW_MS = 260;
export const CLASH_RECOIL_MS = 340;
export const ENGAGE_RANGE = 8.5;
export const AUTO_ENGAGE_RANGE = 6.5;
export const DISENGAGE_RANGE = 11.5;

export const DRAG_THRESHOLD = 18;
export const DRAG_CANCEL_RADIUS = 12;
export const DRAG_MAX_RADIUS = 34;
export const BLOCK_DRAG_THRESHOLD = 16;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = THREE.MathUtils.lerp;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

function rotateWorldY(bone: THREE.Object3D, angle: number): void {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_q);
  _q2.setFromAxisAngle(UP, angle);
  bone.quaternion.premultiply(_q).premultiply(_q2).premultiply(_q.invert());
}

/**
 * Fighter with NO persistent guard stance.
 * Every attack and every block is a discrete, timed action thrown into one of the three lanes
 * (left / top / right) in the space between the two fighters. Once the action finishes, the lane is empty.
 */
export class LaneFighter {
  readonly isEnemy: boolean;
  foe!: LaneFighter;
  T: Tuning;
  emit: (e: LaneEvent) => void = () => {};

  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly move = new THREE.Vector3();
  yaw = 0;

  hp = 100;
  maxHp = 100;
  stamina = 100;
  exhausted = false;
  telegraph = 1;

  state: LaneState = 'idle';
  stateT = 0;
  stateDur = 0;
  attack: LaneAttack | null = null;
  block: LaneBlock | null = null;
  oneShot: string | null = null;
  aiRelease = Infinity;
  flash = 0;

  private pressAt = 0;
  private chainCount = 0;
  private lastAttackEnd = -10;
  private clock = 0;
  private staminaDelay = 0;
  private dodgeDir = new THREE.Vector3();

  constructor(tuning: Tuning, isEnemy: boolean, maxHp = 100) {
    this.T = tuning;
    this.isEnemy = isEnemy;
    this.maxHp = maxHp;
    this.hp = maxHp;
  }

  get dead(): boolean {
    return this.state === 'dead';
  }

  get invuln(): boolean {
    return this.state === 'dodge' && this.stateT > 40 && this.stateT < 250;
  }

  get charge(): number {
    const a = this.attack;
    return a && a.heavy ? clamp01(a.chargeT / this.T.maxChargeMs) : 0;
  }

  /** Lane currently occupied by an active (in-flight) attack, or null when empty. */
  activeAttackLane(): Lane | null {
    return this.state === 'attack' && this.attack && this.attack.phase !== 'recover' ? this.attack.lane : null;
  }

  /** Lane currently occupied by an active (blocking/parrying) block, or null when empty. */
  activeBlockLane(): Lane | null {
    return this.state === 'block' && this.block && this.block.t <= this.block.activeDur && !this.block.triggered
      ? this.block.lane
      : null;
  }

  /** True if this fighter's block is in its early parry window. */
  inParryWindow(): boolean {
    return this.state === 'block' && !!this.block && !this.block.triggered && this.block.t <= this.block.parryDur;
  }

  /** ms until this fighter's active attack impacts, or Infinity. */
  impactIn(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return Infinity;
    if (a.phase === 'strike') return Math.max(0, this.T.strikeMs - a.phaseT);
    if (a.heavy && a.held) {
      if (!a.byAi) return Infinity;
      const releaseAt = Math.max(this.strikeStart(a), this.aiRelease);
      return Math.max(0, releaseAt - a.t) + this.T.strikeMs;
    }
    return Math.max(0, this.strikeStart(a) - a.t) + this.T.strikeMs;
  }

  /** 0..1 progress from windup start to impact. */
  windupProgress(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return 0;
    const total = this.strikeStart(a) + this.T.strikeMs;
    const elapsed = a.phase === 'strike' ? total - Math.max(0, this.T.strikeMs - a.phaseT) : a.t;
    return clamp01(elapsed / Math.max(1, total));
  }

  reset(x: number, y: number, z: number, yaw: number, hp?: number): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.move.set(0, 0, 0);
    this.yaw = yaw;
    this.hp = hp ?? this.maxHp;
    this.stamina = 100;
    this.exhausted = false;
    this.state = 'idle';
    this.stateT = 0;
    this.stateDur = 0;
    this.attack = null;
    this.block = null;
    this.oneShot = null;
    this.aiRelease = Infinity;
    this.chainCount = 0;
    this.flash = 0;
  }

  /** Discrete attack thrown into a chosen lane after drag-to-lane + hold charge. */
  throwAttack(lane: Lane, holdMs: number): boolean {
    if (this.dead || this.state !== 'idle') return false;
    const heavy = holdMs >= this.T.holdMs;
    this.beginAttack(lane, heavy, false);
    const a = this.attack!;
    a.decided = true;
    a.heavy = heavy;
    a.held = false;
    a.chargeT = heavy ? Math.min(this.T.maxChargeMs, Math.max(0, holdMs - this.T.holdMs)) : 0;
    this.spend(heavy ? 16 : 8);
    return true;
  }

  /** Discrete attack pressed in one lane (tap = light, hold = heavy). */
  pressAttack(lane: Lane, at = performance.now()): boolean {
    if (this.dead || this.state !== 'idle') return false;
    this.pressAt = at;
    this.beginAttack(lane, true, false);
    return true;
  }

  releaseAttack(at = performance.now()): void {
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.held) return;
    a.held = false;
    const quick = at - this.pressAt < this.T.holdMs;
    if (!a.decided) {
      a.decided = true;
      a.heavy = false;
      this.spend(8);
    } else if (a.heavy && quick && a.phase === 'windup' && !a.byAi) {
      a.heavy = false;
      this.stamina = Math.min(100, this.stamina + 8);
    }
  }

  /** AI / test helper: start a resolved light or heavy attack in a lane. */
  startAttack(lane: Lane, heavy: boolean, holdExtraMs = 0): boolean {
    if (this.dead || this.state !== 'idle') return false;
    this.beginAttack(lane, heavy, true);
    const a = this.attack!;
    if (heavy) {
      a.decided = true;
      a.heavy = true;
      a.held = true;
      this.spend(16);
      this.aiRelease = this.strikeStart(a) + holdExtraMs;
    } else {
      a.decided = true;
      a.heavy = false;
      a.held = false;
      this.spend(8);
      this.aiRelease = Infinity;
    }
    return true;
  }

  /** Discrete timed block thrown into one lane. */
  startBlock(lane: Lane): boolean {
    if (this.dead || this.state !== 'idle' || this.exhausted) return false;
    this.spend(6);
    this.attack = null;
    this.block = {
      lane,
      t: 0,
      activeDur: BLOCK_ACTIVE_MS,
      parryDur: BLOCK_PARRY_MS,
      recoverDur: BLOCK_RECOVER_MS,
      triggered: false,
    };
    this.setState('block', BLOCK_ACTIVE_MS + BLOCK_RECOVER_MS, 'Sword_Block');
    return true;
  }

  dodge(dir: THREE.Vector3): boolean {
    if (this.dead || this.state !== 'idle' || this.exhausted) return false;
    this.spend(12);
    this.dodgeDir.copy(dir).setY(0);
    if (this.dodgeDir.lengthSq() < 0.01) this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.dodgeDir.normalize();
    this.setState('dodge', 300);
    this.emit({ type: 'dodge', who: this });
    return true;
  }

  private spend(n: number): void {
    this.stamina = Math.max(0, this.stamina - n);
    this.staminaDelay = 850;
    if (this.stamina <= 0) this.exhausted = true;
  }

  private setState(s: LaneState, dur: number, clip?: string): void {
    this.state = s;
    this.stateT = 0;
    this.stateDur = dur;
    this.oneShot = clip ?? null;
  }

  private beginAttack(lane: Lane, held: boolean, byAi: boolean): void {
    const chained = this.clock - this.lastAttackEnd < 0.28;
    this.chainCount = chained ? this.chainCount + 1 : 0;
    const animDir = this.isEnemy ? mirror(lane) : lane;
    this.block = null;
    this.attack = {
      lane,
      heavy: false,
      decided: !held,
      held,
      t: 0,
      p: 0,
      phase: 'windup',
      phaseT: 0,
      chargeT: 0,
      recover: this.T.lightRecover,
      byAi,
      landed: false,
      chain: this.chainCount,
    };
    this.setState('attack', 0, MOVES[animDir].clip);
  }

  private speedMul(): number {
    return this.telegraph * (this.exhausted ? 1.3 : 1);
  }

  strikeStart(a: LaneAttack): number {
    const startup = a.decided && !a.heavy ? this.T.lightStartup : this.T.heavyStartup;
    const chainMul = !a.heavy && a.chain > 0 ? 0.9 : 1;
    return Math.max(60, startup * this.speedMul() * chainMul - this.T.strikeMs);
  }

  private checkClash(a: LaneAttack): boolean {
    const f = this.foe;
    const fa = f.attack;
    if (f.state !== 'attack' || !fa || fa.phase === 'recover') return false;
    if (fa.lane !== a.lane) return false;
    if (this.pos.distanceTo(f.pos) > 3.1) return false;
    // Overlapping time window in the same lane: both are striking or about to strike.
    if (fa.phase !== 'strike' && f.impactIn() > CLASH_WINDOW_MS) return false;
    this.enterClash(f);
    f.enterClash(this);
    this.emit({ type: 'clash', a: this, b: f, lane: a.lane });
    return true;
  }

  enterClash(from: LaneFighter): void {
    this.attack = null;
    this.block = null;
    this.flash = 0.8;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), 2.6);
    this.setState('clash', CLASH_RECOIL_MS, 'Sword_Block');
  }

  getParried(from: LaneFighter): void {
    this.attack = null;
    this.block = null;
    this.spend(26);
    this.flash = 1;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), 2.4);
    this.setState('stagger', this.T.parryStagger, 'Idle_Shield_Break');
  }

  private impact(a: LaneAttack): void {
    const f = this.foe;
    const dist = Math.hypot(f.pos.x - this.pos.x, f.pos.z - this.pos.z);
    if (f.dead || dist > 2.85 || f.invuln) {
      this.emit({ type: 'whiff', who: this, lane: a.lane });
      return;
    }

    // Check simultaneous same-lane attack clash first.
    if (this.checkClash(a)) return;

    // Check defender's discrete timed block in the exact same lane.
    const fb = f.state === 'block' ? f.block : null;
    if (fb && !fb.triggered && fb.lane === a.lane && fb.t <= fb.activeDur) {
      fb.triggered = true;
      if (fb.t <= fb.parryDur) {
        // Very well-timed block -> PARRY!
        f.stamina = Math.min(100, f.stamina + 18);
        f.flash = 0.7;
        f.stateDur = Math.min(f.stateDur, fb.t + 140);
        this.getParried(f);
        this.emit({ type: 'parry', who: f, target: this, lane: a.lane });
        return;
      }
      // Standard timed block -> stops the attack in this lane.
      f.flash = 0.8;
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), a.heavy ? 2.6 : 1.2);
      if (a.heavy) {
        f.hp = Math.max(1, f.hp - this.T.heavyChip);
        f.spend(6);
      } else {
        a.recover = this.T.blockedRecover;
      }
      f.stateDur = Math.min(f.stateDur, fb.t + 160);
      this.emit({ type: 'block', who: this, target: f, lane: a.lane, heavy: a.heavy });
      return;
    }

    // Wrong lane, wrong moment, or unblocked -> hit goes through!
    const charge = clamp01(a.chargeT / this.T.maxChargeMs);
    const damage = Math.round(a.heavy ? this.T.heavyDamage * (1 + charge * this.T.chargeBonus) : this.T.lightDamage);
    a.landed = true;
    f.takeHit(damage, a.heavy, a.lane, this);
    this.emit({ type: 'hit', who: this, target: f, lane: a.lane, heavy: a.heavy, damage });
  }

  takeHit(damage: number, heavy: boolean, lane: Lane, from: LaneFighter): void {
    this.hp = Math.max(0, this.hp - damage);
    this.attack = null;
    this.block = null;
    this.flash = 1;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), heavy ? 4.0 : 1.9);
    if (this.hp <= 0) {
      this.setState('dead', 1e9, 'Death01');
      this.emit({ type: 'death', who: this });
      return;
    }
    this.setState('hit', heavy ? this.T.heavyHitstun : this.T.lightHitstun, lane === 'top' ? 'Hit_Head' : 'Hit_Chest');
  }

  update(dt: number): void {
    const ms = dt * 1000;
    this.clock += dt;
    this.stateT += ms;
    this.flash = Math.max(0, this.flash - dt * 5);
    const T = this.T;
    const f = this.foe;

    // Stamina regen
    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && !this.dead) {
      this.stamina = Math.min(100, this.stamina + T.staminaRegen * dt);
    }
    if (this.exhausted && this.stamina >= 40) this.exhausted = false;

    const toFoe = _v.subVectors(f.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = dist > 1e-4 ? Math.atan2(toFoe.x, toFoe.z) : this.yaw;
    let wantYaw = foeYaw;
    let turn = 11;

    switch (this.state) {
      case 'idle': {
        const len = Math.min(1, this.move.length());
        const speed = T.walkSpeed * 1.15 * len * (this.exhausted ? 0.72 : 1);
        if (len > 0.01) {
          this.vel.lerp(_v.copy(this.move).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
        } else {
          this.vel.multiplyScalar(Math.exp(-12 * dt));
        }
        break;
      }
      case 'attack': {
        const a = this.attack!;
        turn = a.phase === 'windup' ? 9 : 3;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        a.t += ms;
        if (a.phase === 'windup') {
          if (!a.decided && a.t >= T.holdMs && performance.now() - this.pressAt >= T.holdMs) {
            a.decided = true;
            a.heavy = !this.exhausted;
            this.spend(a.heavy ? 16 : 8);
          }
          if (a.heavy && a.held && a.t >= this.aiRelease) {
            a.held = false;
          }
          const remaining = this.strikeStart(a) - a.t;
          if (remaining > 0) {
            a.p += (1 - a.p) * Math.min(1, ms / remaining);
          } else {
            a.p = 1;
            if (a.heavy && a.held && a.chargeT < T.maxChargeMs) {
              a.chargeT += ms;
            } else {
              a.phase = 'strike';
              a.phaseT = 0;
              if (!a.decided) {
                a.decided = true;
                a.heavy = false;
              }
              this.emit({ type: 'swing', who: this, lane: a.lane, heavy: a.heavy });
              // Check clash on strike entry too so overlapping swings meet cleanly mid-air.
              if (this.checkClash(a)) break;
            }
          }
        } else if (a.phase === 'strike') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / T.strikeMs);
          if (dist > 1.75) {
            this.vel.addScaledVector(toFoe.normalize(), (a.heavy ? 22 : 15) * dt);
          }
          if (k >= 1) {
            a.phase = 'recover';
            a.phaseT = 0;
            a.recover = a.heavy ? T.heavyRecover : T.lightRecover;
            this.impact(a);
          }
        }
        if (this.state === 'attack' && this.attack === a && a.phase === 'recover') {
          a.phaseT += ms;
          if (a.phaseT >= a.recover) {
            this.lastAttackEnd = this.clock;
            this.attack = null;
            this.aiRelease = Infinity;
            this.setState('idle', 0);
          }
        }
        break;
      }
      case 'block': {
        const b = this.block!;
        b.t += ms;
        this.vel.multiplyScalar(Math.exp(-12 * dt));
        if (this.stateT >= this.stateDur) {
          this.block = null;
          this.setState('idle', 0);
        }
        break;
      }
      case 'clash':
      case 'hit':
      case 'stagger': {
        turn = 4;
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        if (this.stateT >= this.stateDur) {
          this.setState('idle', 0);
        }
        break;
      }
      case 'dodge': {
        const k = clamp01(this.stateT / Math.max(1, this.stateDur));
        this.vel.copy(this.dodgeDir).multiplyScalar(T.dodgeSpeed * (1 - k * k));
        if (this.stateT >= this.stateDur) {
          this.setState('idle', 0);
        }
        break;
      }
      case 'dead': {
        turn = 0;
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        break;
      }
    }

    this.pos.addScaledVector(this.vel, dt);
    if (turn > 0) {
      this.yaw += angleDelta(this.yaw, wantYaw) * (1 - Math.exp(-turn * dt));
    }
  }
}

/**
 * AI that obeys the exact same transient three-lane rules:
 * no standing guard; throws discrete timed blocks, parries, clashes, and lane attacks.
 */
export class LaneDuelAI {
  private me: LaneFighter;
  private attackIn = 1.4;
  private strafe = 1;
  private strafeIn = 1.2;
  private lastLane: Lane = 'top';
  private seenAttack: LaneAttack | null = null;
  private reactAt = Infinity;
  private plan: 'block' | 'parry' | 'clash' | 'wrong' | 'none' = 'none';
  private wrongLane: Lane = 'top';
  private clock = 0;
  passive = false;

  constructor(me: LaneFighter) {
    this.me = me;
  }

  reset(): void {
    this.attackIn = rnd(1.0, 1.8);
    this.seenAttack = null;
    this.reactAt = Infinity;
    this.plan = 'none';
  }

  update(dt: number): void {
    const me = this.me;
    const foe = me.foe;
    this.clock += dt * 1000;
    me.move.set(0, 0, 0);
    if (me.dead || foe.dead) return;

    const to = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = to.length();
    if (dist > 1e-4) to.divideScalar(dist);
    const side = new THREE.Vector3(to.z, 0, -to.x);

    // Duel stepping footwork: hold ~2.1m and circle
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafeIn = rnd(1.0, 2.4);
      this.strafe = pick([-1, 0, 1]);
    }
    if (dist > 8.0) me.move.set(0, 0, 0);
    else if (dist > 2.5) me.move.copy(to).multiplyScalar(0.72);
    else if (dist < 1.55) me.move.copy(to).multiplyScalar(-1);
    else me.move.copy(side).multiplyScalar(this.strafe * 0.72);

    // ---- Defence: react to an incoming attack occupying a lane ----
    const fa = foe.state === 'attack' ? foe.attack : null;
    const threat = fa && fa.phase !== 'recover' && dist < 3.4 ? fa : null;
    if (threat) {
      if (this.seenAttack !== threat) {
        this.seenAttack = threat;
        this.reactAt = this.clock + rnd(200, 310);
        const r = Math.random();
        if (r < 0.14) this.plan = 'parry';
        else if (r < 0.56) this.plan = 'block';
        else if (r < 0.70) this.plan = 'clash';
        else if (r < 0.84) {
          this.plan = 'wrong';
          this.wrongLane = pick(DIRS.filter((d) => d !== threat.lane));
        } else {
          this.plan = 'none';
        }
      }
      if (this.clock >= this.reactAt && me.state === 'idle' && !this.passive) {
        const imp = foe.impactIn();
        if (this.plan === 'parry' && imp <= BLOCK_PARRY_MS - 15) {
          me.startBlock(threat.lane);
          this.plan = 'none';
        } else if (this.plan === 'block' && imp <= BLOCK_ACTIVE_MS - 50) {
          me.startBlock(threat.lane);
          this.plan = 'none';
        } else if (this.plan === 'clash' && imp <= this.me.T.lightStartup + 60) {
          me.startAttack(threat.lane, false);
          this.plan = 'none';
        } else if (this.plan === 'wrong' && imp <= BLOCK_ACTIVE_MS - 60) {
          me.startBlock(this.wrongLane);
          this.plan = 'none';
        }
      }
      return;
    }
    this.seenAttack = null;

    if (me.state !== 'idle' || this.passive) return;

    // ---- Offence: commit discrete attacks into one of the three lanes ----
    this.attackIn -= dt;
    const whiffedBlock = foe.state === 'block' && foe.block && foe.block.t > foe.block.activeDur;
    const punish = foe.state === 'stagger' || whiffedBlock;
    if (punish && dist < 2.8 && this.attackIn > 0.18) this.attackIn = 0.08;
    if (this.attackIn > 0 || dist > 2.75 || me.exhausted) return;

    const others = DIRS.filter((d) => d !== this.lastLane);
    const lane = Math.random() < 0.75 ? pick(others) : pick(DIRS);
    this.lastLane = lane;
    const heavy = foe.state === 'stagger' || Math.random() < 0.34;
    me.startAttack(lane, heavy, heavy ? rnd(0, me.T.maxChargeMs * 0.45) : 0);
    this.attackIn = !heavy && Math.random() < 0.35 ? 0.12 : rnd(1.0, 2.0);
  }
}

/**
 * Draws the three combat lanes (left / top / right) in the 3D space BETWEEN the two fighters.
 * Empty lanes sit as quiet translucent hairlines; an attack visibly fills its lane toward the defender,
 * and a block flashes a barrier right across that lane to meet it.
 */
class LaneSpaceVisual {
  readonly group = new THREE.Group();
  private slots: Record<
    Lane,
    {
      holder: THREE.Group;
      frameMat: THREE.MeshBasicMaterial;
      atkBar: THREE.Mesh;
      atkMat: THREE.MeshBasicMaterial;
      blkBar: THREE.Mesh;
      blkMat: THREE.MeshBasicMaterial;
      flashRing: THREE.Mesh;
      flashMat: THREE.MeshBasicMaterial;
      flashT: number;
      worldPos: THREE.Vector3;
    }
  >;

  constructor() {
    this.group.visible = false;
    this.slots = {} as LaneSpaceVisual['slots'];

    const layout: Record<Lane, { x: number; y: number; rz: number }> = {
      left: { x: -0.58, y: 1.18, rz: 0.22 },
      top: { x: 0, y: 1.72, rz: 0 },
      right: { x: 0.58, y: 1.18, rz: -0.22 },
    };

    for (const lane of DIRS) {
      const cfg = layout[lane];
      const holder = new THREE.Group();
      holder.position.set(cfg.x, cfg.y, 0);
      holder.rotation.z = cfg.rz;

      // Subtle translucent corridor frame (horizontal along X for top, vertical-ish along Y for left/right)
      const isTop = lane === 'top';
      const w = isTop ? 0.68 : 0.14;
      const h = isTop ? 0.12 : 0.64;

      const frameGeo = new THREE.PlaneGeometry(w, h);
      const frameMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.renderOrder = 6;
      holder.add(frame);

      // Attack energy bar moving along Z (from attacker toward defender through the lane)
      const atkGeo = new THREE.BoxGeometry(isTop ? 0.62 : 0.1, isTop ? 0.08 : 0.54, 0.68);
      const atkMat = new THREE.MeshBasicMaterial({
        color: 0xff2b20,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const atkBar = new THREE.Mesh(atkGeo, atkMat);
      atkBar.renderOrder = 7;
      holder.add(atkBar);

      // Block barrier plane meeting the attack inside the lane
      const blkGeo = new THREE.PlaneGeometry(w * 1.15, h * 1.08);
      const blkMat = new THREE.MeshBasicMaterial({
        color: 0x38c8ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const blkBar = new THREE.Mesh(blkGeo, blkMat);
      blkBar.renderOrder = 8;
      holder.add(blkBar);

      // Impact / parry / clash flash ring
      const flashGeo = new THREE.RingGeometry(0.12, 0.34, 24);
      const flashMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const flashRing = new THREE.Mesh(flashGeo, flashMat);
      flashRing.renderOrder = 9;
      holder.add(flashRing);

      this.group.add(holder);
      this.slots[lane] = {
        holder,
        frameMat,
        atkBar,
        atkMat,
        blkBar,
        blkMat,
        flashRing,
        flashMat,
        flashT: 0,
        worldPos: new THREE.Vector3(),
      };
    }
  }

  flash(lane: Lane, color: number): void {
    const s = this.slots[lane];
    s.flashMat.color.setHex(color);
    s.flashT = 1;
  }

  worldPosition(lane: Lane): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.slots[lane].holder.getWorldPosition(this.slots[lane].worldPos);
  }

  update(dt: number, player: LaneFighter, foe: LaneFighter, flickHint: Lane | null, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;

    // Position right in the space between the two fighters, facing from player -> foe (+Z in local space).
    const mx = (player.pos.x + foe.pos.x) * 0.5;
    const my = (player.pos.y + foe.pos.y) * 0.5;
    const mz = (player.pos.z + foe.pos.z) * 0.5;
    this.group.position.set(mx, my, mz);
    const dx = foe.pos.x - player.pos.x;
    const dz = foe.pos.z - player.pos.z;
    // Local +Z points from player toward enemy, so local -X is player's LEFT and +X is player's RIGHT!
    // Wait: in Three.js, if forward is +Z (rotation.y = atan2(dx, dz)), then local +X is cross(Y, Z) = (cos, 0, -sin) which is LEFT of +Z!
    // So to make local +X = player's RIGHT and local -X = player's LEFT, rotate +PI around Y (local -Z points to enemy, +Z to player).
    this.group.rotation.y = Math.atan2(-dx, -dz);

    const pAtk = player.activeAttackLane();
    const eAtk = foe.activeAttackLane();
    const pBlk = player.activeBlockLane();
    const eBlk = foe.activeBlockLane();

    for (const lane of DIRS) {
      const s = this.slots[lane];

      // Subtle frame: slightly brighter if mouse just flicked this lane, otherwise quiet hairline.
      const hinted = flickHint === lane && !pAtk && !eAtk && !pBlk && !eBlk;
      s.frameMat.color.setHex(hinted ? 0xffe9a8 : 0xffffff);
      s.frameMat.opacity = hinted ? 0.32 : 0.12;

      // Attack occupation (enemy attack moves from -Z toward +Z [player]; player attack from +Z toward -Z [enemy])
      if (eAtk === lane && foe.attack) {
        const prog = foe.windupProgress();
        const parryNow = foe.impactIn() <= BLOCK_PARRY_MS + 35;
        s.atkMat.color.setHex(parryNow ? 0xfff0b0 : foe.attack.heavy ? 0xff7020 : 0xff3326);
        s.atkMat.opacity = 0.35 + prog * 0.6;
        s.atkBar.scale.set(foe.attack.heavy ? 1.35 : 1, foe.attack.heavy ? 1.2 : 1, 0.25 + prog * 0.95);
        s.atkBar.position.z = lerp(-0.48, 0.24, prog);
      } else if (pAtk === lane && player.attack) {
        const prog = player.windupProgress();
        s.atkMat.color.setHex(player.attack.heavy ? 0xffd35a : 0x7ad7ff);
        s.atkMat.opacity = 0.32 + prog * 0.55;
        s.atkBar.scale.set(player.attack.heavy ? 1.3 : 1, player.attack.heavy ? 1.15 : 1, 0.25 + prog * 0.95);
        s.atkBar.position.z = lerp(0.48, -0.24, prog);
      } else {
        s.atkMat.opacity = 0;
      }

      // Block occupation (meets incoming attack right at the defender's face of the lane)
      if (pBlk === lane && player.block) {
        const parry = player.inParryWindow();
        s.blkMat.color.setHex(parry ? 0x2cc4ff : 0x62a8e8);
        s.blkMat.opacity = parry ? 0.78 : 0.48;
        s.blkBar.position.z = 0.24;
        s.blkBar.scale.setScalar(parry ? 1.12 : 1.0);
      } else if (eBlk === lane && foe.block) {
        const parry = foe.inParryWindow();
        s.blkMat.color.setHex(parry ? 0xffb838 : 0xe87b5a);
        s.blkMat.opacity = parry ? 0.76 : 0.45;
        s.blkBar.position.z = -0.24;
        s.blkBar.scale.setScalar(parry ? 1.1 : 1.0);
      } else {
        s.blkMat.opacity = 0;
      }

      // Flash ring decay
      if (s.flashT > 0) {
        s.flashT = Math.max(0, s.flashT - dt * 3.6);
        s.flashMat.opacity = s.flashT * 0.9;
        s.flashRing.scale.setScalar(1 + (1 - s.flashT) * 1.4);
      } else {
        s.flashMat.opacity = 0;
      }
    }
  }
}

const ONE_SHOTS = [
  'Sword_Attack', 'Sword_Dash', 'Sword_Heavy_Combo',
  'Hit_Chest', 'Hit_Head', 'Idle_Shield_Break', 'Death01', 'Sword_Block',
];
const BLOCK_TWIST: Record<Dir, number> = { left: 0.42, top: 0, right: -0.32 };

/** Drives an existing world skeleton (player mannequin or enemy fighter) from a LaneFighter's state. */
class DuelRigDriver {
  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, { action: THREE.AnimationAction; w: number }>();
  private hips?: THREE.Object3D;
  private spine?: THREE.Object3D;
  private moveBlend = 0;
  private warp = 0;
  private twist = 0;
  private active = false;

  constructor(root: THREE.Object3D, clips: ClipSet) {
    this.mixer = new THREE.AnimationMixer(root);
    root.traverse((n) => {
      if (n.name === 'DEF-hips') this.hips = n;
      if (n.name === 'DEF-spine001' || n.name === 'DEF-spine.001') this.spine = n;
    });
    const add = (key: string, clip: THREE.AnimationClip, timeScale: number) => {
      const action = this.mixer.clipAction(clip);
      action.timeScale = timeScale;
      action.setEffectiveWeight(0);
      this.layers.set(key, { action, w: 0 });
    };
    add('idle', clips.full.get('Sword_Idle')!, 1);
    add('lowerIdle', clips.lowerIdle, 1);
    add('lowerWalk', clips.lowerWalk, 1);
    add('guard_left', clips.guard.left, 0);
    add('guard_right', clips.guard.right, 0);
    add('guard_top', clips.guard.top, 0);
    for (const n of ONE_SHOTS) {
      const c = clips.full.get(n);
      if (c) add(n, c, 0);
    }
  }

  activate(): void {
    if (this.active) return;
    this.active = true;
    for (const l of this.layers.values()) {
      l.w = 0;
      l.action.reset().setEffectiveWeight(0).play();
    }
  }

  deactivate(): void {
    if (!this.active) return;
    this.active = false;
    this.mixer.stopAllAction();
    for (const l of this.layers.values()) l.w = 0;
    this.warp = 0;
    this.twist = 0;
  }

  update(dt: number, f: LaneFighter): void {
    if (!this.active) return;
    const planar = Math.hypot(f.vel.x, f.vel.z);
    const moving = f.state === 'idle' || f.state === 'dodge' ? clamp01(planar / 1.2) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    // Scrub attack / block / hit / stagger / dead clip times directly from LaneFighter state
    let os: string | null = null;
    let blockPose: Dir | null = null;
    if (f.state === 'attack' && f.attack) {
      const a = f.attack;
      const animDir = f.isEnemy ? mirror(a.lane) : a.lane;
      const spec = MOVES[animDir];
      const layer = this.layers.get(spec.clip);
      if (layer) {
        os = spec.clip;
        if (a.phase === 'windup') {
          layer.action.time = lerp(spec.t0, spec.tw, smooth(a.p));
        } else if (a.phase === 'strike') {
          layer.action.time = lerp(spec.tw, spec.th, clamp01(a.phaseT / f.T.strikeMs));
        } else {
          const k = clamp01(a.phaseT / Math.max(1, a.recover));
          layer.action.time = lerp(spec.th, spec.te, 1 - (1 - k) * (1 - k));
        }
      }
    } else if (f.state === 'block' && f.block) {
      blockPose = f.isEnemy ? mirror(f.block.lane) : f.block.lane;
    } else if (f.oneShot && this.layers.has(f.oneShot) && f.state !== 'idle' && f.state !== 'dodge') {
      os = f.oneShot;
      const l = this.layers.get(os)!;
      const dur = l.action.getClip().duration;
      if (f.state === 'dead') {
        l.action.time = Math.min(dur - 0.02, f.stateT / 1000);
      } else {
        l.action.time = Math.min(dur - 0.01, (f.stateT / Math.max(f.stateDur, 1)) * dur * 0.85);
      }
    }

    // Orientation-warped duel stepping
    let warp = 0;
    let sign = 1;
    if (planar > 0.2 && !os) {
      const ang = angleDelta(f.yaw, Math.atan2(f.vel.x, f.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else warp = ang;
      warp = THREE.MathUtils.clamp(warp, -1.2, 1.2);
    }
    this.warp += (warp - this.warp) * (1 - Math.exp(-10 * dt));

    const baseW = os ? 0 : 1;
    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (blockPose) {
        if (key === 'lowerIdle') target = baseW * (1 - this.moveBlend);
        else if (key === 'lowerWalk') target = baseW * this.moveBlend;
        else if (key === `guard_${blockPose}`) target = baseW;
      } else {
        if (key === 'idle') target = baseW * (1 - this.moveBlend);
        else if (key === 'lowerWalk') target = baseW * this.moveBlend;
        else if (key === 'lowerIdle') target = 0;
      }
      const rate = key === os || os || blockPose ? 26 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }

    // Also blend neutral Sword_Idle upper body when walking without a block
    if (!os && !blockPose && this.moveBlend > 0.05) {
      const idle = this.layers.get('idle')!;
      idle.w = Math.max(idle.w, 0.35);
      idle.action.setEffectiveWeight(idle.w);
    }

    const walk = this.layers.get('lowerWalk')!.action;
    walk.timeScale = sign * Math.max(0.55, planar / 1.45);
    this.mixer.update(dt);

    const twistTarget = blockPose ? BLOCK_TWIST[blockPose] : 0;
    this.twist += (twistTarget - this.twist) * (1 - Math.exp(-16 * dt));
    if (this.hips && this.spine) {
      if (Math.abs(this.warp) > 0.01) rotateWorldY(this.hips, this.warp);
      if (Math.abs(this.twist - this.warp) > 0.005) rotateWorldY(this.spine, this.twist - this.warp);
    }
  }
}

export interface DuelEngagementOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clips: THREE.AnimationClip[];
  heightAt: (x: number, z: number) => number;
  playerRoot: THREE.Object3D;
  playerRigRoot: THREE.Object3D;
  enemyRoot: THREE.Object3D;
  enemyRigRoot: THREE.Object3D;
  resolveCollision: (pos: THREE.Vector3, radius: number) => void;
  getEnemyHp: () => number;
  getPlayerHp: () => number;
  isEnemyDown: () => boolean;
  isPlayerDown: () => boolean;
  setEnemyExternalDuel: (on: boolean) => void;
  syncExternalHp: (enemyHp: number, playerHp: number) => void;
  onEnter: () => void;
  onExit: (camYaw: number, camPitch: number) => void;
  onTutorialEvent: (event: string) => void;
}

export interface DuelStepInput {
  keys: Set<string>;
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
}

export interface DuelStepResult {
  yaw: number;
  speed: number;
  attacking: boolean;
  camYaw: number;
  camPitch: number;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.id = id;
  e.innerHTML = html;
  document.body.appendChild(e);
  return e;
}

/**
 * Self-contained 1:1 Duel Engagement Mode controller for /lab/world/.
 * Manages entry/exit, transient three-lane combat, 3D lane space visuals, AI, camera framing,
 * duel stepping, animations, sparks, SFX, and HUD.
 */
export class DuelEngagement {
  active = false;
  readonly player: LaneFighter;
  readonly foe: LaneFighter;
  readonly ai: LaneDuelAI;
  readonly tuning: Tuning = TUNINGS[0];

  private o: DuelEngagementOptions;
  private lanes: LaneSpaceVisual;
  private sparks: Sparks;
  private sfx: Sfx;
  private playerRig: DuelRigDriver;
  private enemyRig: DuelRigDriver;
  private lockRing: THREE.Mesh;

  readonly attackGesture = {
    active: false,
    dx: 0,
    dy: 0,
    lane: null as Lane | null,
    chargeMs: 0,
  };
  readonly blockGesture = {
    active: false,
    dx: 0,
    dy: 0,
    fired: false,
  };

  private hitstop = 0;
  private shake = 0;
  private hurtT = 0;
  private elapsed = 0;
  private manualDisengageCooldown = 0;

  private badgeEl: HTMLDivElement;
  private promptEl: HTMLDivElement;
  private staminaEl: HTMLDivElement;
  private staminaFill: HTMLDivElement;
  private calloutEl: HTMLDivElement;
  private vignetteEl: HTMLDivElement;
  private gestureEl: HTMLDivElement;
  private gestureCharge: HTMLDivElement;
  private gestureDot: HTMLDivElement;
  private gestureLbl: HTMLDivElement;
  private gestureDirs: Record<Lane, HTMLSpanElement>;

  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(o: DuelEngagementOptions) {
    this.o = o;
    const clipSet = buildClipSet(o.clips);
    this.player = new LaneFighter(this.tuning, false, 100);
    this.foe = new LaneFighter(this.tuning, true, 220);
    this.player.foe = this.foe;
    this.foe.foe = this.player;
    this.ai = new LaneDuelAI(this.foe);

    this.lanes = new LaneSpaceVisual();
    o.scene.add(this.lanes.group);

    this.sparks = new Sparks();
    o.scene.add(this.sparks.points);
    this.sfx = new Sfx();

    this.playerRig = new DuelRigDriver(o.playerRigRoot, clipSet);
    this.enemyRig = new DuelRigDriver(o.enemyRigRoot, clipSet);

    this.lockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.72, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0, depthWrite: false, fog: false }),
    );
    this.lockRing.renderOrder = 3;
    o.scene.add(this.lockRing);

    this.badgeEl = makeEl(
      'div',
      'duel-mode-badge',
      '1v1 Duel · Hold <kbd>LMB</kbd> + Drag Attack · <kbd>RMB</kbd> + Drag Block · <kbd>E</kbd> Leave',
    );
    this.promptEl = makeEl('div', 'duel-mode-prompt', 'Press <kbd>E</kbd> or <kbd>MMB</kbd> to enter 1:1 Duel');
    this.staminaEl = makeEl('div', 'duel-mode-stamina', '<div class="st-track"><div class="st-fill"></div></div>');
    this.staminaFill = this.staminaEl.querySelector('.st-fill')!;
    this.calloutEl = makeEl('div', 'duel-mode-callout');
    this.vignetteEl = makeEl('div', 'duel-mode-vignette');
    this.gestureEl = makeEl(
      'div',
      'duel-mode-gesture',
      '<div class="dg-ring"></div><div class="dg-charge"></div><div class="dg-center"></div><span class="dg-dir left">L</span><span class="dg-dir top">T</span><span class="dg-dir right">R</span><div class="dg-dot"></div><div class="dg-lbl"></div>',
    );
    this.gestureCharge = this.gestureEl.querySelector('.dg-charge')!;
    this.gestureDot = this.gestureEl.querySelector('.dg-dot')!;
    this.gestureLbl = this.gestureEl.querySelector('.dg-lbl')!;
    this.gestureDirs = {
      left: this.gestureEl.querySelector('.dg-dir.left')!,
      top: this.gestureEl.querySelector('.dg-dir.top')!,
      right: this.gestureEl.querySelector('.dg-dir.right')!,
    };

    const onEvent = (e: LaneEvent) => this.handleEvent(e);
    this.player.emit = onEvent;
    this.foe.emit = onEvent;
  }

  canEngage(): boolean {
    if (this.active || this.o.isEnemyDown() || this.o.isPlayerDown()) return false;
    return this.distance() <= ENGAGE_RANGE;
  }

  distance(): number {
    const p = this.o.playerRoot.position;
    const e = this.o.enemyRoot.position;
    return Math.hypot(e.x - p.x, e.z - p.z);
  }

  enter(playerYaw: number): boolean {
    if (!this.canEngage()) return false;
    this.active = true;
    this.sfx.unlock();
    const p = this.o.playerRoot.position;
    const e = this.o.enemyRoot.position;
    this.player.reset(p.x, p.y, p.z, playerYaw, this.o.getPlayerHp());
    this.foe.reset(e.x, e.y, e.z, this.o.enemyRoot.rotation.y, this.o.getEnemyHp());
    this.ai.reset();
    this.cancelGestures();
    this.hitstop = 0;
    this.shake = 0;
    this.o.setEnemyExternalDuel(true);
    this.playerRig.activate();
    this.enemyRig.activate();
    this.o.onEnter();
    this.o.onTutorialEvent('duel-enter');
    this.badgeEl.classList.add('on');
    this.promptEl.classList.remove('on');
    this.staminaEl.classList.add('on');
    this.vignetteEl.classList.add('on');
    return true;
  }

  exit(manual = false): void {
    if (!this.active) return;
    this.active = false;
    if (manual) this.manualDisengageCooldown = 1.6;
    this.cancelGestures();
    this.player.releaseAttack();
    this.playerRig.deactivate();
    this.enemyRig.deactivate();
    this.lanes.group.visible = false;
    (this.lockRing.material as THREE.MeshBasicMaterial).opacity = 0;
    this.badgeEl.classList.remove('on');
    this.staminaEl.classList.remove('on');
    this.vignetteEl.classList.remove('on', 'hurt');
    this.o.syncExternalHp(this.foe.hp, this.player.hp);
    this.o.setEnemyExternalDuel(false);

    // Hand current camera orientation back to free-roam cleanly.
    this.o.camera.getWorldDirection(this.fwd);
    const camYaw = Math.atan2(-this.fwd.x, -this.fwd.z);
    const camPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(-this.fwd.y, -0.8, 0.8)), -0.35, 0.9);
    this.o.onExit(camYaw, camPitch);
  }

  /** Update free-roam proximity prompt & optional close-range lock-on auto-engage. */
  updateIdle(dt: number, locked: boolean, isMeleeWeapon: boolean, playerYaw: number, worldActive: boolean): void {
    this.sparks.update(dt);
    if (this.manualDisengageCooldown > 0) this.manualDisengageCooldown -= dt;
    const showPrompt = worldActive && this.canEngage();
    this.promptEl.classList.toggle('on', showPrompt);
    if (showPrompt && locked && isMeleeWeapon && this.manualDisengageCooldown <= 0 && this.distance() <= AUTO_ENGAGE_RANGE) {
      this.enter(playerYaw);
    }
  }

  cancelGestures(): void {
    this.attackGesture.active = false;
    this.attackGesture.dx = 0;
    this.attackGesture.dy = 0;
    this.attackGesture.lane = null;
    this.attackGesture.chargeMs = 0;
    this.blockGesture.active = false;
    this.blockGesture.dx = 0;
    this.blockGesture.dy = 0;
    this.blockGesture.fired = false;
    this.gestureEl.classList.remove('on', 'heavy', 'block');
  }

  /** Mouse motion in duel mode: drags the active attack/block marker into a lane (camera stays locked). */
  onMouseMove(dx: number, dy: number): void {
    if (!this.active) return;
    if (this.attackGesture.active) {
      const g = this.attackGesture;
      g.dx += dx;
      g.dy += dy;
      const len = Math.hypot(g.dx, g.dy);
      if (len > DRAG_MAX_RADIUS) {
        const s = DRAG_MAX_RADIUS / len;
        g.dx *= s;
        g.dy *= s;
      }
      g.lane = this.dragToLane(g.dx, g.dy, DRAG_THRESHOLD, g.lane);
      this.syncGestureHud();
    }
    if (this.blockGesture.active && !this.blockGesture.fired) {
      const b = this.blockGesture;
      b.dx += dx;
      b.dy += dy;
      const len = Math.hypot(b.dx, b.dy);
      if (len > DRAG_MAX_RADIUS) {
        const s = DRAG_MAX_RADIUS / len;
        b.dx *= s;
        b.dy *= s;
      }
      const lane = this.dragToLane(b.dx, b.dy, BLOCK_DRAG_THRESHOLD, null);
      if (lane) {
        b.fired = true;
        b.active = false;
        if (this.player.startBlock(lane)) {
          this.o.onTutorialEvent('duel-block');
        }
      }
      this.syncGestureHud();
    }
  }

  onMouseDown(button: number, _timeStamp = performance.now()): void {
    if (!this.active) return;
    this.sfx.unlock();
    if (button === 0) {
      this.blockGesture.active = false;
      this.attackGesture.active = true;
      this.attackGesture.dx = 0;
      this.attackGesture.dy = 0;
      this.attackGesture.lane = null;
      this.attackGesture.chargeMs = 0;
      this.syncGestureHud();
    } else if (button === 2) {
      // Pressing RMB cancels any in-progress attack charge so you can immediately block.
      this.attackGesture.active = false;
      this.attackGesture.lane = null;
      this.attackGesture.chargeMs = 0;
      this.blockGesture.active = true;
      this.blockGesture.dx = 0;
      this.blockGesture.dy = 0;
      this.blockGesture.fired = false;
      this.syncGestureHud();
    }
  }

  onMouseUp(button: number, _timeStamp = performance.now()): void {
    if (!this.active) return;
    if (button === 0 && this.attackGesture.active) {
      const lane = this.attackGesture.lane;
      const holdMs = this.attackGesture.chargeMs;
      this.attackGesture.active = false;
      this.attackGesture.dx = 0;
      this.attackGesture.dy = 0;
      this.attackGesture.lane = null;
      this.attackGesture.chargeMs = 0;
      this.syncGestureHud();
      if (lane) {
        if (this.player.throwAttack(lane, holdMs)) {
          this.o.onTutorialEvent('duel-attack');
        }
      }
    } else if (button === 2) {
      this.blockGesture.active = false;
      this.blockGesture.dx = 0;
      this.blockGesture.dy = 0;
      this.blockGesture.fired = false;
      this.syncGestureHud();
    }
  }

  triggerDodge(): void {
    if (!this.active) return;
    this.player.dodge(this.player.move.lengthSq() > 0.01 ? this.player.move : new THREE.Vector3());
  }

  private dragToLane(dx: number, dy: number, threshold: number, current: Lane | null): Lane | null {
    const len = Math.hypot(dx, dy);
    if (len < DRAG_CANCEL_RADIUS) return null;
    if (len < threshold) return current;
    // Dragging straight down returns to cancel zone.
    if (dy > threshold * 0.7 && dy > Math.abs(dx) * 1.1) return null;
    const ax = Math.abs(dx);
    if (-dy > ax * 0.85) return 'top';
    return dx < 0 ? 'left' : 'right';
  }

  private syncGestureHud(): void {
    const ag = this.attackGesture;
    const bg = this.blockGesture;
    const showAttack = ag.active;
    const showBlock = !showAttack && bg.active && !bg.fired;
    this.gestureEl.classList.toggle('on', showAttack || showBlock);
    if (!showAttack && !showBlock) return;

    const dx = showAttack ? ag.dx : bg.dx;
    const dy = showAttack ? ag.dy : bg.dy;
    this.gestureDot.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;

    const T = this.tuning;
    const heavy = showAttack && ag.chargeMs >= T.holdMs;
    const maxHold = T.holdMs + T.maxChargeMs;
    const pct = showAttack ? clamp01(ag.chargeMs / maxHold) : 0;
    this.gestureEl.classList.toggle('heavy', heavy);
    this.gestureEl.classList.toggle('block', showBlock);
    this.gestureCharge.style.background = showAttack
      ? `conic-gradient(${heavy ? '#ffd35a' : '#ff8c66'} ${(pct * 360).toFixed(1)}deg, rgba(255,255,255,0.12) 0deg)`
      : 'none';

    const lane = showAttack ? ag.lane : null;
    for (const d of DIRS) this.gestureDirs[d].classList.toggle('active', lane === d);
    if (showBlock) {
      this.gestureLbl.textContent = 'BLOCK · DRAG L / U / R';
    } else if (!lane) {
      this.gestureLbl.textContent = heavy ? 'CHARGED · DRAG OR CANCEL' : 'DRAG L / U / R · CENTER CANCELS';
    } else {
      this.gestureLbl.textContent = heavy ? `HEAVY ${lane.toUpperCase()}` : `LIGHT ${lane.toUpperCase()}`;
    }
  }

  private callout(text: string, color: string): void {
    this.calloutEl.textContent = text;
    this.calloutEl.style.color = color;
    this.calloutEl.classList.remove('show');
    void this.calloutEl.offsetWidth;
    this.calloutEl.classList.add('show');
  }

  private handleEvent(e: LaneEvent): void {
    const T = this.tuning;
    switch (e.type) {
      case 'swing':
        this.sfx.whoosh(e.heavy);
        break;
      case 'hit': {
        const mine = e.who === this.player;
        const pt = this.lanes.worldPosition(e.lane);
        this.hitstop = e.heavy ? T.hitstopHeavy : T.hitstopLight;
        this.shake = Math.max(this.shake, (e.heavy ? 0.14 : 0.06) * T.shake);
        this.sfx.hit(e.heavy);
        this.sparks.burst(pt, mine ? 0xfff0c0 : 0xff5a3c, e.heavy ? 30 : 14, e.heavy ? 4.2 : 2.8);
        this.lanes.flash(e.lane, mine ? 0xffd35a : 0xff4030);
        if (!mine) this.hurtT = 0.35;
        if (e.heavy) this.callout(mine ? `Heavy ${e.damage}` : 'Hit', mine ? '#ffd35a' : '#ff6a5a');
        this.o.syncExternalHp(this.foe.hp, this.player.hp);
        break;
      }
      case 'block': {
        const mine = e.target === this.player;
        const pt = this.lanes.worldPosition(e.lane);
        this.hitstop = T.hitstopLight * 0.7;
        this.shake = Math.max(this.shake, 0.05 * T.shake);
        this.sfx.clang(e.heavy);
        this.sparks.burst(pt, 0xffe9a8, e.heavy ? 24 : 14, 3.8);
        this.lanes.flash(e.lane, 0xcfe9ff);
        this.callout('Blocked', mine ? '#cfe9ff' : '#e6edf3');
        this.o.syncExternalHp(this.foe.hp, this.player.hp);
        break;
      }
      case 'parry': {
        const mine = e.who === this.player;
        const pt = this.lanes.worldPosition(e.lane);
        this.hitstop = T.hitstopParry;
        this.shake = Math.max(this.shake, 0.12 * T.shake);
        this.sfx.parry();
        this.sparks.burst(pt, 0xa8e4ff, 54, 6.2);
        this.lanes.flash(e.lane, 0x9fe0ff);
        this.callout(mine ? 'Parry' : 'Parried', mine ? '#9fe0ff' : '#ff6a5a');
        break;
      }
      case 'clash': {
        const pt = this.lanes.worldPosition(e.lane);
        this.hitstop = T.hitstopParry * 0.85;
        this.shake = Math.max(this.shake, 0.1 * T.shake);
        this.sfx.clang(true);
        this.sparks.burst(pt, 0xffffff, 48, 5.8);
        this.lanes.flash(e.lane, 0xffffff);
        this.callout('Clash', '#fff5cc');
        break;
      }
      case 'death': {
        const playerDied = e.who === this.player;
        this.callout(playerDied ? 'Defeated' : 'Duelist Slain', playerDied ? '#ff7a66' : '#ffe9a0');
        this.o.syncExternalHp(this.foe.hp, this.player.hp);
        this.exit(false);
        break;
      }
    }
  }

  step(rawDt: number, inp: DuelStepInput): DuelStepResult {
    this.elapsed += rawDt;
    let dt = rawDt;
    if (this.hitstop > 0) {
      this.hitstop -= rawDt * 1000;
      dt *= 0.05;
    }

    // Advance attack charge continuously while LMB is held (in center or in a lane)
    if (this.attackGesture.active) {
      const maxHold = this.tuning.holdMs + this.tuning.maxChargeMs;
      this.attackGesture.chargeMs = Math.min(maxHold, this.attackGesture.chargeMs + rawDt * 1000);
      this.syncGestureHud();
    }

    // Duel stepping movement relative to the duel camera
    this.o.camera.getWorldDirection(this.fwd).setY(0).normalize();
    this.right.set(-this.fwd.z, 0, this.fwd.x);
    const f = (inp.keys.has('KeyW') ? 1 : 0) - (inp.keys.has('KeyS') ? 1 : 0);
    const r = (inp.keys.has('KeyD') ? 1 : 0) - (inp.keys.has('KeyA') ? 1 : 0);
    this.player.move.set(0, 0, 0).addScaledVector(this.fwd, f).addScaledVector(this.right, r);

    this.ai.update(dt);
    this.player.update(dt);
    this.foe.update(dt);

    // Keep fighters apart + resolve world obstacles + snap to terrain
    this.o.resolveCollision(this.player.pos, 0.42);
    this.tmp.subVectors(this.foe.pos, this.player.pos).setY(0);
    const dist = this.tmp.length();
    if (dist < 1.15 && dist > 1e-4 && !this.player.dead && !this.foe.dead) {
      this.tmp.multiplyScalar((1.15 - dist) / dist / 2);
      this.foe.pos.add(this.tmp);
      this.player.pos.sub(this.tmp);
    }
    this.player.pos.y = THREE.MathUtils.damp(
      this.player.pos.y,
      this.o.heightAt(this.player.pos.x, this.player.pos.z),
      24,
      rawDt,
    );
    this.foe.pos.y = THREE.MathUtils.damp(
      this.foe.pos.y,
      this.o.heightAt(this.foe.pos.x, this.foe.pos.z),
      24,
      rawDt,
    );

    // Write back to world transforms
    this.o.playerRoot.position.copy(this.player.pos);
    this.o.playerRoot.rotation.y = this.player.yaw;
    this.o.enemyRoot.position.copy(this.foe.pos);
    this.o.enemyRoot.rotation.y = this.foe.yaw;

    // Drive world animations
    this.playerRig.update(dt, this.player);
    this.enemyRig.update(dt, this.foe);

    // Update 3D lanes in the space between the fighters & sparks
    this.lanes.update(rawDt, this.player, this.foe, null, this.active);
    this.sparks.update(rawDt);

    // Lock-on ring under opponent
    this.lockRing.position.set(this.foe.pos.x, this.foe.pos.y + 0.04, this.foe.pos.z);
    (this.lockRing.material as THREE.MeshBasicMaterial).opacity = 0.72;
    this.lockRing.rotation.y = this.elapsed * 0.65;

    // Tighter duel camera framing (over right shoulder, both fighters + 3D lanes clearly framed)
    const T = this.tuning;
    this.tmp.subVectors(this.foe.pos, this.player.pos).setY(0);
    const dNow = Math.max(0.1, this.tmp.length());
    this.tmp.divideScalar(dNow);
    this.tmp2.set(-this.tmp.z, 0, this.tmp.x);

    const duelPos = new THREE.Vector3()
      .copy(this.player.pos)
      .addScaledVector(this.tmp, -T.camDist)
      .addScaledVector(this.tmp2, T.camSide);
    duelPos.y = Math.max(this.o.heightAt(duelPos.x, duelPos.z) + 0.45, this.player.pos.y + T.camHeight);

    const duelLook = new THREE.Vector3()
      .copy(this.player.pos)
      .addScaledVector(this.tmp, Math.min(dNow, 3.2) * 0.65);
    duelLook.y = (this.player.pos.y + this.foe.pos.y) * 0.5 + 1.32;

    const k = 1 - Math.exp(-9 * rawDt);
    inp.camPos.lerp(duelPos, k);
    inp.camLook.lerp(duelLook, k);

    this.shake = Math.max(0, this.shake - rawDt * 0.65);
    this.o.camera.position.copy(inp.camPos);
    if (this.shake > 0) {
      this.o.camera.position.add(
        this.tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake),
      );
    }
    this.o.camera.lookAt(inp.camLook);
    this.o.camera.fov += (T.camFov - this.o.camera.fov) * k;
    this.o.camera.updateProjectionMatrix();

    // HUD updates
    this.staminaFill.style.width = `${this.player.stamina}%`;
    this.staminaEl.classList.toggle('out', this.player.exhausted);
    this.hurtT = Math.max(0, this.hurtT - rawDt);
    this.vignetteEl.classList.toggle('hurt', this.hurtT > 0);

    // Auto-disengage if fighters separate beyond DISENGAGE_RANGE
    if (this.active && dNow > DISENGAGE_RANGE) {
      this.exit(false);
    }

    const camYaw = Math.atan2(-this.tmp.x, -this.tmp.z);
    return {
      yaw: this.player.yaw,
      speed: Math.hypot(this.player.vel.x, this.player.vel.z),
      attacking: this.player.state === 'attack',
      camYaw,
      camPitch: 0.18,
    };
  }
}
