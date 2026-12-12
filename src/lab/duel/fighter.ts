import * as THREE from 'three';
import type { Tuning } from './tuning';

export type Dir = 'left' | 'right' | 'top';
export const DIRS: Dir[] = ['left', 'top', 'right'];
/** An attack from my left side arrives on the defender's right side. */
export const mirror = (d: Dir): Dir => (d === 'left' ? 'right' : d === 'right' ? 'left' : 'top');

export type State = 'idle' | 'attack' | 'hit' | 'bounce' | 'stagger' | 'gb' | 'dodge' | 'dead';
export type Phase = 'windup' | 'strike' | 'recover';
type MoveId = Dir | 'freeA' | 'freeB';

/** A slice of a UAL sword clip: t0 = guard pose, tw = full wind-up, th = impact, te = end of follow-through (seconds). */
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
  freeA: { clip: 'Sword_Regular_A', t0: 0, tw: 0.18, th: 0.26, te: 0.42 },
  freeB: { clip: 'Sword_Regular_B', t0: 0, tw: 0.2, th: 0.28, te: 0.5 },
};
/** Frames the guard poses are frozen from. */
const GUARD_POSE: Record<Dir, [string, number]> = {
  right: ['Pistol_Reload', 1.4],
  left: ['Sword_Regular_B', 0.04],
  top: ['Sword_Regular_A_Rec', 0.08],
};
/** extra torso turn that pushes each guard further to its side */
const GUARD_TWIST: Record<Dir, number> = { left: 0.42, top: 0, right: -0.3 };

export interface Attack {
  move: MoveId;
  dir: Dir;
  free: boolean;
  heavy: boolean;
  decided: boolean;
  held: boolean;
  /** ms since the button went down */
  t: number;
  p: number;
  phase: Phase;
  phaseT: number;
  chargeT: number;
  parrying: boolean;
  byAi: boolean;
  landed: boolean;
  chain: number;
  recover: number;
}

export type DuelEvent =
  | { type: 'swing'; who: Fighter; heavy: boolean }
  | { type: 'hit'; who: Fighter; target: Fighter; heavy: boolean; dir: Dir; damage: number; point: THREE.Vector3 }
  | { type: 'block'; who: Fighter; target: Fighter; heavy: boolean; crushed: boolean; point: THREE.Vector3 }
  | { type: 'parry'; who: Fighter; target: Fighter; point: THREE.Vector3 }
  | { type: 'whiff'; who: Fighter }
  | { type: 'feint'; who: Fighter }
  | { type: 'gb'; who: Fighter; target: Fighter; result: 'break' | 'tech' | 'fail' | 'miss' }
  | { type: 'dodge'; who: Fighter }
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
  guard: Record<Dir, THREE.AnimationClip>;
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
    guard: {
      left: poseClip(get(GUARD_POSE.left[0]), GUARD_POSE.left[1], 'guard_left'),
      right: poseClip(get(GUARD_POSE.right[0]), GUARD_POSE.right[1], 'guard_right'),
      top: poseClip(get(GUARD_POSE.top[0]), GUARD_POSE.top[1], 'guard_top'),
    },
  };
}

interface Layer {
  action: THREE.AnimationAction;
  w: number;
  target: number;
}

const ONE_SHOTS = [
  'Sword_Attack', 'Sword_Dash', 'Sword_Heavy_Combo', 'Sword_Regular_A', 'Sword_Regular_B',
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
  // local = parent^-1 * delta * parent * local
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
  exhausted = false;
  yaw = 0;
  stance = false;
  guard: Dir = 'right';
  /** guard that actually blocks; trails `guard` by the guard-switch time */
  guardEff: Dir = 'right';
  private guardT = 0;
  state: State = 'idle';
  stateT = 0;
  stateDur = 0;
  attack: Attack | null = null;
  /** multiplies this fighter's wind-up times */
  telegraph = 1;
  move = new THREE.Vector3();
  sprint = false;
  vel = new THREE.Vector3();
  private buffered = false;
  private pressAt = 0;
  private bufferedHeld = false;
  private chainCount = 0;
  private lastAttackEnd = -10;
  private clock = 0;
  private staminaDelay = 0;
  private gbDone = false;
  private dodgeDir = new THREE.Vector3();
  private freeCombo = 0;
  blocksInRow = 0;
  flash = 0;

  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, Layer>();
  private oneShot: string | null = null;
  private hips?: THREE.Object3D;
  private spine?: THREE.Object3D;
  private walkPhaseSign = 1;
  private moveBlend = 0;
  private warp = 0;
  private twist = 0;
  private stanceBlend = 0;
  private tints: THREE.MeshStandardMaterial[] = [];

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
        const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.62, metalness: 0.05, map: src.map ?? null });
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
    add('guard_left', clips.guard.left, 0);
    add('guard_right', clips.guard.right, 0);
    add('guard_top', clips.guard.top, 0);
    add('freeIdle', clips.full.get('Idle_Loop')!, 1);
    add('freeJog', clips.full.get('Jog_Fwd_Loop')!, 1);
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
    return this.state === 'dodge' && this.stateT > 40 && this.stateT < 260;
  }
  get busy(): boolean {
    return this.state !== 'idle';
  }
  /** 0..1 heavy charge, for HUD */
  get charge(): number {
    const a = this.attack;
    return a && a.heavy ? clamp01(a.chargeT / this.T.maxChargeMs) : 0;
  }
  /** ms until this fighter's attack lands, or Infinity */
  impactIn(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return Infinity;
    if (a.phase === 'strike') return this.T.strikeMs - a.phaseT;
    return Math.max(0, this.strikeStart(a) - a.t) + this.T.strikeMs;
  }
  /** fraction of the wind-up that has elapsed, for the indicator fill */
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
    this.exhausted = false;
    this.state = 'idle';
    this.attack = null;
    this.oneShot = null;
    this.vel.set(0, 0, 0);
    this.buffered = false;
    this.blocksInRow = 0;
  }

  // ---- inputs (identical for the player and the AI) ----
  setStance(on: boolean): void {
    if (this.stance === on) return;
    this.stance = on;
    // letting go of the stance during a heavy wind-up is a feint
    if (!on) this.feint();
  }

  setGuard(d: Dir): void {
    if (this.guard === d) return;
    this.guard = d;
    this.guardT = this.T.guardSwitchMs;
    const a = this.attack;
    // the side can still be changed while the blade is being drawn back
    if (this.state === 'attack' && a && !a.free && a.phase === 'windup') {
      a.dir = d;
      a.move = d;
      a.p = Math.min(a.p, 0.35);
    }
  }

  /** `at` is the input event's timestamp (ms); tap-versus-hold is judged on real time, not on frames */
  pressAttack(at = performance.now()): void {
    if (this.dead) return;
    this.pressAt = at;
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'windup') {
      this.buffered = true;
      this.bufferedHeld = true;
      return;
    }
    if (this.state !== 'idle') return;
    this.beginAttack(true);
  }

  releaseAttack(at = performance.now()): void {
    this.bufferedHeld = false;
    const quick = at - this.pressAt < this.T.holdMs;
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.held) return;
    a.held = false;
    if (!a.decided) {
      a.decided = true;
      a.heavy = false;
      this.spend(8);
      return;
    }
    if (a.heavy && quick && a.phase === 'windup' && !a.byAi) {
      // the release was a tap that a slow frame had already counted as a hold
      a.heavy = false;
      this.stamina = Math.min(100, this.stamina + 8);
      return;
    }
    if (a.heavy && a.phase === 'windup') this.tryParry(a);
  }

  feint(): boolean {
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.heavy || a.phase !== 'windup' || a.free) return false;
    this.spend(6);
    this.attack = null;
    this.setState('idle', 0);
    this.lastAttackEnd = this.clock;
    this.emit({ type: 'feint', who: this });
    return true;
  }

  guardBreak(): void {
    if (this.state !== 'idle' || this.exhausted) return;
    this.spend(12);
    this.gbDone = false;
    this.setState('gb', this.T.gbStartup + 260, 'Shield_Dash');
  }

  dodge(dir: THREE.Vector3): void {
    if (this.state !== 'idle' || this.exhausted) return;
    this.spend(12);
    this.dodgeDir.copy(dir).setY(0);
    if (this.dodgeDir.lengthSq() < 0.01) this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.dodgeDir.normalize();
    this.setState('dodge', 320);
    this.emit({ type: 'dodge', who: this });
  }

  // ---- internals ----
  private spend(n: number): void {
    this.stamina = Math.max(0, this.stamina - n);
    this.staminaDelay = 900;
    if (this.stamina <= 0) this.exhausted = true;
  }

  private setState(s: State, dur: number, clip?: string): void {
    this.state = s;
    this.stateT = 0;
    this.stateDur = dur;
    this.oneShot = clip && this.layers.has(clip) ? clip : null;
    if (this.oneShot) this.layers.get(this.oneShot)!.action.time = 0;
  }

  private beginAttack(held: boolean): void {
    const free = !this.stance;
    const chained = this.clock - this.lastAttackEnd < 0.25;
    this.chainCount = chained ? this.chainCount + 1 : 0;
    let move: MoveId = this.guard;
    if (free) {
      move = this.freeCombo % 2 === 0 ? 'freeA' : 'freeB';
      this.freeCombo++;
    }
    this.attack = {
      move, dir: this.guard, free, heavy: false, decided: false, held,
      t: 0, p: 0, phase: 'windup', phaseT: 0, chargeT: 0, parrying: false, byAi: false, landed: false,
      chain: this.chainCount, recover: this.T.lightRecover,
    };
    if (!held) {
      this.attack.decided = true;
    }
    this.setState('attack', 0, MOVES[move].clip);
  }

  /** AI helper: start an attack whose button is already resolved. */
  startAttack(heavy: boolean, holdExtraMs = 0): void {
    if (this.state !== 'idle') return;
    this.beginAttack(heavy);
    const a = this.attack!;
    a.byAi = true;
    if (heavy) {
      a.decided = true;
      a.heavy = true;
      a.held = true;
      this.spend(16);
      this.aiRelease = this.T.heavyStartup * this.speedMul() - this.T.strikeMs + holdExtraMs;
    } else {
      this.spend(8);
    }
  }
  /** ms after the press at which an AI-held heavy is let go */
  aiRelease = Infinity;

  private speedMul(): number {
    return this.telegraph * (this.exhausted ? 1.35 : 1);
  }

  private strikeStart(a: Attack): number {
    const startup = a.decided && !a.heavy ? this.T.lightStartup : this.T.heavyStartup;
    const chainMul = !a.heavy && a.chain > 0 ? 0.9 : 1;
    return Math.max(60, startup * this.speedMul() * chainMul - this.T.strikeMs);
  }

  private tryParry(a: Attack): boolean {
    const f = this.foe;
    const fa = f.attack;
    if (!fa || f.state !== 'attack' || fa.phase === 'recover' || fa.parrying) return false;
    if (!fa.free && mirror(fa.dir) !== a.dir) return false;
    if (f.impactIn() > this.T.parryWindow) return false;
    if (this.pos.distanceTo(f.pos) > 3.1) return false;
    a.parrying = true;
    a.p = 1;
    a.phase = 'strike';
    a.phaseT = this.T.strikeMs * 0.45;
    const point = this.pos.clone().lerp(f.pos, 0.5).setY(1.35);
    f.getParried();
    this.stamina = Math.min(100, this.stamina + 15);
    this.emit({ type: 'parry', who: this, target: f, point });
    return true;
  }

  getParried(): void {
    this.attack = null;
    this.spend(30);
    this.setState('stagger', this.T.parryStagger, 'Idle_Shield_Break');
  }

  private impact(a: Attack): void {
    const f = this.foe;
    const dist = this.pos.distanceTo(f.pos);
    const point = f.pos.clone().lerp(this.pos, 0.22).setY(a.dir === 'top' && !a.free ? 1.62 : 1.25);
    if (a.parrying) {
      if (this.T.counterDamage > 0 && !f.dead && dist < 3.2) {
        a.landed = true;
        f.takeHit(this.T.counterDamage, true, a.dir, this);
        this.emit({ type: 'hit', who: this, target: f, heavy: true, dir: a.dir, damage: this.T.counterDamage, point });
      }
      return;
    }
    if (f.dead || dist > 2.75 || f.invuln) {
      this.emit({ type: 'whiff', who: this });
      return;
    }
    const charge = clamp01(a.chargeT / this.T.maxChargeMs);
    const blocks = f.state === 'idle' && f.stance && (a.free || f.guardEff === mirror(a.dir));
    if (blocks) {
      const crushed = a.heavy && charge > 0.95;
      f.blocksInRow++;
      f.flash = 1;
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), a.heavy ? 3.2 : 1.4);
      if (a.heavy) {
        f.hp = Math.max(1, f.hp - this.T.heavyChip);
        f.spend(8);
        if (crushed) f.setState('stagger', 380, 'Idle_Shield_Break');
      } else {
        a.recover = this.T.blockedRecover;
        this.state = 'bounce';
      }
      this.emit({ type: 'block', who: this, target: f, heavy: a.heavy, crushed, point });
      return;
    }
    const damage = Math.round(a.heavy ? this.T.heavyDamage * (1 + charge * this.T.chargeBonus) : this.T.lightDamage);
    a.landed = true;
    f.takeHit(damage, a.heavy, a.dir, this);
    this.emit({ type: 'hit', who: this, target: f, heavy: a.heavy, dir: a.dir, damage, point });
  }

  takeHit(damage: number, heavy: boolean, dir: Dir, from: Fighter): void {
    this.hp = Math.max(0, this.hp - damage);
    this.attack = null;
    this.buffered = false;
    this.blocksInRow = 0;
    this.flash = 1;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), heavy ? 4.2 : 2);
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
    if (f.dead || dist > 2.0 || f.invuln || f.state === 'dodge') result = 'miss';
    else if (f.state === 'gb') {
      result = 'tech';
      f.setState('bounce', 420);
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), 3);
      this.vel.addScaledVector(_v.negate(), 3);
      this.setState('bounce', 420);
    } else if (f.state === 'attack' && f.attack && f.attack.phase !== 'recover') result = 'fail';
    else if (f.state === 'stagger') result = 'miss';
    else {
      result = 'break';
      f.attack = null;
      f.blocksInRow = 0;
      f.flash = 1;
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

    // stamina
    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && !this.dead) this.stamina = Math.min(100, this.stamina + T.staminaRegen * dt);
    if (this.exhausted && this.stamina >= 45) this.exhausted = false;

    // guard settle
    if (this.guardEff !== this.guard) {
      this.guardT -= ms;
      if (this.guardT <= 0) this.guardEff = this.guard;
    }

    const toFoe = _v.subVectors(f.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = Math.atan2(toFoe.x, toFoe.z);
    let speed = 0;
    let wantYaw = this.yaw;
    let turn = 10;

    switch (this.state) {
      case 'idle': {
        const mv = this.move;
        const len = Math.min(1, mv.length());
        if (this.stance) {
          wantYaw = foeYaw;
          speed = T.walkSpeed * len * (this.exhausted ? 0.7 : 1);
        } else {
          speed = (this.sprint ? 6.4 : 4.4) * len;
          if (len > 0.05) wantYaw = Math.atan2(mv.x, mv.z);
        }
        if (len > 0.01) this.vel.lerp(_v.copy(mv).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
        else this.vel.multiplyScalar(Math.exp(-12 * dt));
        if (this.buffered) {
          this.buffered = false;
          this.beginAttack(this.bufferedHeld);
        }
        break;
      }
      case 'attack': {
        const a = this.attack!;
        const spec = MOVES[a.move];
        const layer = this.layers.get(spec.clip)!;
        this.oneShot = spec.clip;
        wantYaw = foeYaw;
        turn = a.phase === 'windup' ? 9 : 3;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        a.t += ms;
        if (a.phase === 'windup') {
          if (!a.decided && a.t >= T.holdMs && performance.now() - this.pressAt >= T.holdMs) {
            a.decided = true;
            a.heavy = !a.free && !this.exhausted;
            this.spend(a.heavy ? 16 : 8);
          }
          if (a.heavy && a.held && a.t >= this.aiRelease) {
            a.held = false;
            this.tryParry(a);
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
              this.emit({ type: 'swing', who: this, heavy: a.heavy });
            }
          }
          const shake = a.chargeT > 0 ? Math.sin(this.clock * 55) * 0.006 * clamp01(a.chargeT / T.maxChargeMs) : 0;
          layer.action.time = lerp(spec.t0, spec.tw, smooth(a.p)) + shake;
        } else if (a.phase === 'strike') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / T.strikeMs);
          layer.action.time = lerp(spec.tw, spec.th, k);
          // step in so the blade reaches
          if (dist > 1.7) this.vel.addScaledVector(toFoe.normalize(), (a.heavy ? 26 : 18) * dt);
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
          layer.action.time = bounce ? lerp(spec.th, spec.tw, Math.sin(k * Math.PI) * 0.55) : lerp(spec.th, spec.te, 1 - (1 - k) * (1 - k));
          if (k >= 1) this.endAttack(a);
        }
        break;
      }
      case 'bounce': {
        // blocked light: the blade rebounds toward the wind-up
        const a = this.attack;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        wantYaw = foeYaw;
        if (a) {
          const spec = MOVES[a.move];
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          this.layers.get(spec.clip)!.action.time = lerp(spec.th, spec.tw, Math.sin(k * Math.PI) * 0.6);
          if (k >= 1) this.endAttack(a);
        } else if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'hit':
      case 'stagger': {
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        wantYaw = foeYaw;
        turn = 4;
        if (this.oneShot) {
          const l = this.layers.get(this.oneShot)!;
          const d = l.action.getClip().duration;
          l.action.time = Math.min(d - 0.01, (this.stateT / Math.max(this.stateDur, 1)) * d * (this.state === 'stagger' ? 0.8 : 1));
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'gb': {
        wantYaw = foeYaw;
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) l.action.time = Math.min(l.action.getClip().duration - 0.01, (this.stateT / this.stateDur) * 0.95);
        if (!this.gbDone) {
          if (dist > 1.25) this.vel.lerp(toFoe.normalize().multiplyScalar(5.5), 1 - Math.exp(-20 * dt));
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
        wantYaw = this.stance ? foeYaw : this.yaw;
        const k = this.stateT / this.stateDur;
        this.vel.copy(this.dodgeDir).multiplyScalar(T.dodgeSpeed * (1 - k * k));
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dead': {
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) l.action.time = Math.min(l.action.getClip().duration - 0.02, this.stateT / 1000);
        break;
      }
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
    const canChain = this.buffered && a.chain + 1 < this.T.chainMax && !a.heavy;
    if (!canChain) this.buffered = false;
    this.setState('idle', 0);
  }

  private animate(dt: number): void {
    const planar = Math.hypot(this.vel.x, this.vel.z);
    const stanceLike = this.stance || this.state !== 'idle';
    this.stanceBlend += ((stanceLike ? 1 : 0) - this.stanceBlend) * (1 - Math.exp(-10 * dt));
    const os = this.oneShot && this.state !== 'idle' && this.state !== 'dodge' ? this.oneShot : null;
    const baseW = os ? 0 : 1;
    const moving = this.state === 'idle' || this.state === 'dodge' ? clamp01(planar / 1.2) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    // local movement direction for the strafe warp
    let warp = 0;
    let sign = 1;
    if (planar > 0.2 && this.stance) {
      const ang = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else warp = ang;
      warp = THREE.MathUtils.clamp(warp, -1.25, 1.25);
    }
    this.warp += (warp * (os ? 0 : 1) - this.warp) * (1 - Math.exp(-9 * dt));
    this.walkPhaseSign = sign;

    const s = this.stanceBlend;
    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (key === 'lowerIdle') target = baseW * s * (1 - this.moveBlend);
      else if (key === 'lowerWalk') target = baseW * s * this.moveBlend;
      else if (key === `guard_${this.guard}`) target = baseW * s;
      else if (key === 'freeIdle') target = baseW * (1 - s) * (1 - this.moveBlend);
      else if (key === 'freeJog') target = baseW * (1 - s) * this.moveBlend;
      l.target = target;
      const rate = key === os || os ? 26 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }
    const walk = this.layers.get('lowerWalk')!.action;
    walk.timeScale = this.walkPhaseSign * Math.max(0.5, planar / 1.5);
    this.layers.get('freeJog')!.action.timeScale = Math.max(0.6, planar / 4.4);
    this.mixer.update(dt);

    const twistTarget = os ? 0 : GUARD_TWIST[this.guard] * s;
    this.twist += (twistTarget - this.twist) * (1 - Math.exp(-14 * dt));
    if (this.hips && this.spine) {
      if (Math.abs(this.warp) > 0.01) rotateWorldY(this.hips, this.warp);
      if (Math.abs(this.twist - this.warp) > 0.005) rotateWorldY(this.spine, this.twist - this.warp);
    }
    // dodge lean
    this.group.rotation.z = 0;
    for (const m of this.tints) m.emissive.setScalar(this.flash * 0.6);
  }
}
