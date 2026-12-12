import * as THREE from 'three';
import type { Tuning } from './tuning';

/**
 * Lanes are named from the acting fighter's own point of view. An action in my left lane travels down the
 * left side of the space between us as I see it, which is my opponent's right lane: `mirror` converts.
 * Nothing about a lane belongs to a fighter between actions: a lane is only occupied while an attack is in
 * flight (press to impact) or a block is raised in it.
 */
export type Dir = 'left' | 'right' | 'top';
export const DIRS: Dir[] = ['left', 'top', 'right'];
export const mirror = (d: Dir): Dir => (d === 'left' ? 'right' : d === 'right' ? 'left' : 'top');

export type Tradition = 'kabbalah' | 'vedic' | 'daoist';
export type State = 'idle' | 'charge' | 'attack' | 'block' | 'bounce' | 'hit' | 'stagger' | 'grab' | 'held' | 'down' | 'dodge' | 'cast' | 'dead';
export type Phase = 'windup' | 'strike' | 'recover';

/** A slice of a UAL punch clip: t0 = guard, tw = full wind-up, th = impact, te = end of follow-through (seconds). */
interface PunchSpec {
  clip: string;
  t0: number;
  tw: number;
  th: number;
  te: number;
  /** a separate recovery clip played over the recovery phase */
  rec?: string;
  name: string;
}
/** Jab with the lead (left) hand down the left lane, hook with the rear hand down the right lane, cross down the top. */
export const PUNCH: Record<Dir, PunchSpec> = {
  left: { clip: 'Punch_Jab', t0: 0, tw: 0.1, th: 0.21, te: 0.62, name: 'Jab' },
  top: { clip: 'Punch_Cross', t0: 0.02, tw: 0.14, th: 0.26, te: 0.8, name: 'Cross' },
  right: { clip: 'Melee_Hook', t0: 0.02, tw: 0.18, th: 0.27, te: 0.47, rec: 'Melee_Hook_Rec', name: 'Hook' },
};
export const KICK_NAME: Record<Dir, string> = { left: 'Left roundhouse', top: 'Front kick', right: 'Right roundhouse' };

export interface Attack {
  lane: Dir;
  heavy: boolean;
  decided: boolean;
  held: boolean;
  counter: boolean;
  /** ms since the press */
  t: number;
  p: number;
  phase: Phase;
  phaseT: number;
  recover: number;
  chain: number;
  byAi: boolean;
  /** ms the button was held before release (the charge) */
  charged: number;
  /** 0..1 kick power from the charge */
  power: number;
  landed: boolean;
  whiffed: boolean;
}

export interface Block {
  lane: Dir;
  /** ms since the press */
  t: number;
  activeEnd: number;
  end: number;
  result: 'none' | 'block' | 'parry';
}

/** A Vedic fire bolt travelling down a lane. It is blocked like any other attack in that lane. */
export interface Bolt {
  lane: Dir;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  travelled: number;
  dist: number;
  /** furthest the bolt flies before it fizzles */
  range: number;
  speed: number;
  dead: boolean;
}

export type FistEvent =
  | { type: 'swing'; who: Fighter; heavy: boolean }
  | { type: 'hit'; who: Fighter; target: Fighter; heavy: boolean; lane: Dir; damage: number; point: THREE.Vector3; counter: boolean; move: string; talisman: boolean }
  | { type: 'block'; who: Fighter; target: Fighter; heavy: boolean; lane: Dir; point: THREE.Vector3 }
  | { type: 'parry'; who: Fighter; target: Fighter; lane: Dir; point: THREE.Vector3 }
  | { type: 'clash'; who: Fighter; target: Fighter; lane: Dir; point: THREE.Vector3 }
  | { type: 'whiff'; who: Fighter }
  | { type: 'slip'; who: Fighter }
  | { type: 'feint'; who: Fighter }
  | { type: 'blockWhiff'; who: Fighter }
  | { type: 'grab'; who: Fighter; target: Fighter; result: 'hold' | 'tech' | 'fail' | 'miss' | 'broken' }
  | { type: 'throw'; who: Fighter; target: Fighter; damage: number; point: THREE.Vector3 }
  | { type: 'knee'; who: Fighter; target: Fighter; damage: number; point: THREE.Vector3 }
  | { type: 'dodge'; who: Fighter }
  | { type: 'art'; who: Fighter; tradition: Tradition; lane: Dir }
  | { type: 'bolt'; who: Fighter; target: Fighter; result: 'hit' | 'block' | 'parry' | 'miss'; point: THREE.Vector3; damage: number }
  | { type: 'death'; who: Fighter };

const UPPER = /spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb/;
const boneOf = (track: THREE.KeyframeTrack) => track.name.slice(0, track.name.lastIndexOf('.'));

export function filterClip(clip: THREE.AnimationClip, name: string, upper: boolean): THREE.AnimationClip {
  return new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => UPPER.test(boneOf(t)) === upper));
}

/** Freeze one frame of a clip into a static pose clip; `upper` null keeps every bone. */
function poseClip(clip: THREE.AnimationClip, time: number, name: string, upper: boolean | null): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const t of clip.tracks) {
    if (upper !== null && UPPER.test(boneOf(t)) !== upper) continue;
    const interp = t.createInterpolant();
    const v = Array.from(interp.evaluate(Math.min(time, t.times[t.times.length - 1])) as ArrayLike<number>);
    const Ctor = t.constructor as new (n: string, times: number[], values: number[]) => THREE.KeyframeTrack;
    tracks.push(new Ctor(t.name, [0, 1], [...v, ...v]));
  }
  return new THREE.AnimationClip(name, 1, tracks);
}

export interface ClipSet {
  full: Map<string, THREE.AnimationClip>;
  guardUpper: THREE.AnimationClip;
  guardLower: THREE.AnimationClip;
  walkLower: THREE.AnimationClip;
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
    // the first frame of the jab is an orthodox boxing guard: left foot forward, fists at the chin
    guardUpper: poseClip(get('Punch_Jab'), 0, 'guard_upper', true),
    guardLower: poseClip(get('Punch_Jab'), 0, 'guard_lower', false),
    walkLower: filterClip(get('Walk_Loop'), 'walk_lower', false),
  };
}

interface Layer {
  action: THREE.AnimationAction;
  w: number;
}

const ONE_SHOTS = [
  'Punch_Jab', 'Punch_Cross', 'Melee_Hook', 'Melee_Hook_Rec', 'Hit_Chest', 'Hit_Head', 'Idle_Shield_Break',
  'Hit_Knockback', 'LayToIdle', 'Death01', 'Spell_Simple_Shoot',
];

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qm = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const lerp = THREE.MathUtils.lerp;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

export const TRADITION_COLOR: Record<Tradition, number> = { kabbalah: 0xa9c8ff, vedic: 0xffa726, daoist: 0x3fd99a };

export class Fighter {
  readonly group = new THREE.Group();
  readonly model: THREE.Object3D;
  foe!: Fighter;
  T: Tuning;
  emit: (e: FistEvent) => void = () => {};

  hp = 100;
  stamina = 100;
  exhausted = false;
  /** fills from landed hits, blocks, parries and dodges; at 100 the tradition art is ready */
  focus = 0;
  tradition: Tradition = 'daoist';
  yaw = 0;
  state: State = 'idle';
  stateT = 0;
  stateDur = 0;
  attack: Attack | null = null;
  blk: Block | null = null;
  move = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** remaining ms of Kabbalah binding: slower wind-ups and footwork */
  slowT = 0;
  talismans = 0;
  bolts: Bolt[] = [];
  /** per-lane count of recent blocks, own frame, decays; the AI reads the player's habits from it */
  blockHabit: Record<Dir, number> = { left: 0, top: 0, right: 0 };
  grabPhase: 'lunge' | 'hold' | 'recover' = 'lunge';
  heldBy: Fighter | null = null;
  throwLane: Dir = 'top';
  castLane: Dir = 'top';
  flash = 0;
  clock = 0;
  /** seconds on this fighter's clock until which a dodge counter is available */
  slipUntil = -1;
  stats = { thrown: 0, landed: 0, blocked: 0, parried: 0, clashes: 0, grabs: 0, slips: 0 };

  private buffered: { lane: Dir; held: number } | null = null;
  /** charging: ms held so far, and the lane the drag points at (null = still in the centre) */
  chargeT = 0;
  chargeLane: Dir | null = null;
  /** a press made during an attack's strike or recovery, charging until that attack ends */
  private queued = false;
  private queuedT = 0;
  private autoRelease: { lane: Dir | null; at: number } | null = null;
  private chainCount = 0;
  private lastAttackEnd = -10;
  private staminaDelay = 0;
  private artFired = false;
  private dodgeDir = new THREE.Vector3();
  private dodgeLocal = new THREE.Vector2();

  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, Layer>();
  private oneShot: string | null = null;
  private bones: Record<string, THREE.Object3D | undefined> = {};
  private moveBlend = 0;
  private warp = 0;
  private tints: THREE.MeshStandardMaterial[] = [];
  private handGlow: THREE.Mesh[] = [];
  private handMat: THREE.MeshBasicMaterial;
  /** debug: freeze a named pose for screenshots */
  debugPose: { kind: 'kick' | 'block' | 'grab' | 'punch'; lane: Dir; k: number } | null = null;

  constructor(model: THREE.Object3D, clips: ClipSet, tuning: Tuning, tint: THREE.ColorRepresentation) {
    this.T = tuning;
    this.model = model;
    this.group.add(model);
    const want = ['DEF-hips', 'DEF-spine001', 'DEF-spine003', 'DEF-thighL', 'DEF-thighR', 'DEF-shinL', 'DEF-shinR',
      'DEF-upper_armL', 'DEF-upper_armR', 'DEF-forearmL', 'DEF-forearmR', 'DEF-handL', 'DEF-handR', 'DEF-footL', 'DEF-footR', 'DEF-head'];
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
      const key = n.name.replace(/\./g, '');
      if (want.includes(key)) this.bones[key] = n;
    });
    // hand wraps that glow in the tradition colour
    this.handMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const h of ['DEF-handL', 'DEF-handR']) {
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), this.handMat);
      glow.position.set(0, 0.06, 0);
      this.bones[h]?.add(glow);
      this.handGlow.push(glow);
    }

    this.mixer = new THREE.AnimationMixer(model);
    const add = (key: string, clip: THREE.AnimationClip, timeScale: number) => {
      const action = this.mixer.clipAction(clip);
      action.timeScale = timeScale;
      action.setEffectiveWeight(0);
      action.play();
      this.layers.set(key, { action, w: 0 });
    };
    add('guardUpper', clips.guardUpper, 0);
    add('guardLower', clips.guardLower, 0);
    add('walkLower', clips.walkLower, 1);
    for (const n of ONE_SHOTS) {
      const c = clips.full.get(n);
      if (c) add(n, c, 0);
    }
  }

  setTradition(t: Tradition): void {
    this.tradition = t;
    this.handMat.color.setHex(TRADITION_COLOR[t]);
  }

  get pos(): THREE.Vector3 {
    return this.group.position;
  }
  get dead(): boolean {
    return this.state === 'dead';
  }
  get invuln(): boolean {
    return (this.state === 'dodge' && this.stateT > 40 && this.stateT < this.T.dodgeMs - 60) || this.state === 'down';
  }
  get blockPhase(): 'raise' | 'active' | 'recover' | null {
    const b = this.blk;
    if (this.state !== 'block' || !b) return null;
    if (b.t < this.T.blockStartup) return 'raise';
    if (b.t < b.activeEnd) return 'active';
    return 'recover';
  }
  get counterReady(): boolean {
    return this.clock < this.slipUntil;
  }
  get focusReady(): boolean {
    return this.focus >= 100;
  }
  /** ms until this fighter's attack lands, or Infinity */
  impactIn(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return Infinity;
    if (a.phase === 'strike') return this.T.strikeMs - a.phaseT;
    return Math.max(0, this.strikeStart(a) - a.t) + this.T.strikeMs;
  }
  /** fraction of the wind-up elapsed, 1 at impact */
  windupProgress(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a) return 0;
    if (a.phase === 'recover') return 1;
    const total = this.strikeStart(a) + this.T.strikeMs;
    return clamp01((a.phase === 'strike' ? total - (this.T.strikeMs - a.phaseT) : a.t) / total);
  }
  reach(a: Attack): number {
    return a.heavy ? this.T.kickReach : this.T.punchReach;
  }

  reset(x: number, z: number, yaw: number): void {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.hp = 100;
    this.stamina = 100;
    this.exhausted = false;
    this.focus = 0;
    this.state = 'idle';
    this.attack = null;
    this.blk = null;
    this.oneShot = null;
    this.vel.set(0, 0, 0);
    this.buffered = null;
    this.slowT = 0;
    this.talismans = 0;
    this.bolts = [];
    this.heldBy = null;
    this.slipUntil = -1;
  }

  // ---------- inputs (identical for the player and the AI) ----------

  /**
   * Left click down: start charging. No lane is taken while charging; the drag picks one (`aimAttack`) and
   * the release throws it (`releaseAttack`). Pressed during an attack's strike or recovery, the charge is
   * queued and continues once that attack ends.
   */
  pressAttack(_at = performance.now()): void {
    if (this.dead) return;
    if (this.state === 'grab' && this.grabPhase === 'hold') {
      this.knee();
      return;
    }
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'windup') {
      this.queued = true;
      this.queuedT = 0;
      this.chargeLane = null;
      return;
    }
    if (this.state !== 'idle') return;
    this.beginCharge(0);
  }

  /** the lane the drag currently points at, or null with the marker back in the centre */
  aimAttack(lane: Dir | null): void {
    this.chargeLane = lane;
  }

  /** Left click up: throw the charged strike into the aimed lane, or cancel if no lane was picked */
  releaseAttack(_at = performance.now()): void {
    const lane = this.chargeLane;
    if (this.queued) {
      this.queued = false;
      if (lane) this.buffered = { lane, held: this.queuedT };
      return;
    }
    if (this.state !== 'charge') return;
    if (!lane) {
      this.setState('idle', 0);
      this.emit({ type: 'feint', who: this });
      return;
    }
    this.throwAttack(lane, this.chargeT);
  }

  /** AI helper: charge for `holdFor` ms (a kick if past holdMs) and release into `lane` (null cancels: a feint) */
  startAttack(lane: Dir | null, heavy: boolean, holdFor?: number): boolean {
    if (this.state !== 'idle') return false;
    this.beginCharge(0);
    const T = this.T;
    const at = holdFor ?? (heavy && !this.exhausted ? T.holdMs + 40 + Math.random() * 260 : 70 + Math.random() * 90);
    this.autoRelease = { lane, at };
    return true;
  }

  private beginCharge(t0: number): void {
    this.setState('charge', 0);
    this.chargeT = t0;
    this.chargeLane = null;
  }

  private throwAttack(lane: Dir, held: number): void {
    const T = this.T;
    this.beginAttack(lane, false);
    const a = this.attack!;
    a.decided = true;
    a.charged = held;
    a.heavy = held >= T.holdMs && !a.counter && !this.exhausted;
    a.power = a.heavy ? clamp01((held - T.holdMs) / Math.max(1, T.chargeFull - T.holdMs)) : 0;
    this.spend(a.heavy ? 12 : 6);
  }

  private get free(): boolean {
    return this.state === 'idle' || this.state === 'charge';
  }

  pressBlock(lane: Dir): boolean {
    if (this.dead) return false;
    // a block thrown during a kick's wind-up cancels the kick: the feint
    if (!this.feint() && !this.free) {
      const reblock = this.state === 'block' && this.blk && this.blk.result !== 'none' && this.blockPhase === 'recover';
      if (!reblock) return false;
    }
    this.spend(4);
    this.blk = { lane, t: 0, activeEnd: this.T.blockStartup + this.T.blockActive, end: this.T.blockStartup + this.T.blockActive + this.T.blockRecover, result: 'none' };
    this.setState('block', 0);
    return true;
  }

  pressGrab(): boolean {
    if (this.dead) return false;
    if (this.state === 'held') {
      this.techRequest = true;
      return true;
    }
    if (!this.feint() && !this.free) return false;
    if (this.exhausted) return false;
    this.spend(12);
    this.grabPhase = 'lunge';
    this.setState('grab', this.T.grabStartup);
    return true;
  }
  techRequest = false;

  /** cancels a kick during its wind-up */
  feint(): boolean {
    const a = this.attack;
    if (this.state !== 'attack' || !a || !a.decided || !a.heavy || a.phase !== 'windup') return false;
    this.spend(6);
    this.attack = null;
    this.setState('idle', 0);
    this.lastAttackEnd = this.clock;
    this.emit({ type: 'feint', who: this });
    return true;
  }

  dodge(dir: THREE.Vector3): boolean {
    if (!this.free || this.exhausted || this.dead) return false;
    this.spend(12);
    this.dodgeDir.copy(dir).setY(0);
    if (this.dodgeDir.lengthSq() < 0.01) this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.dodgeDir.normalize();
    // in local terms, for the lean
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.dodgeLocal.set(this.dodgeDir.x * fz - this.dodgeDir.z * fx, this.dodgeDir.x * fx + this.dodgeDir.z * fz);
    this.setState('dodge', this.T.dodgeMs);
    this.emit({ type: 'dodge', who: this });
    return true;
  }

  castArt(lane: Dir): boolean {
    if (!this.free || this.focus < 100 || this.dead) return false;
    this.focus = 0;
    this.castLane = lane;
    this.artFired = false;
    this.setState('cast', 560, 'Spell_Simple_Shoot');
    return true;
  }

  // ---------- internals ----------
  spend(n: number): void {
    this.stamina = Math.max(0, this.stamina - n);
    this.staminaDelay = 900;
    if (this.stamina <= 0) this.exhausted = true;
  }

  addFocus(n: number): void {
    this.focus = Math.min(100, this.focus + n);
  }

  private setState(s: State, dur: number, clip?: string): void {
    this.state = s;
    this.stateT = 0;
    this.stateDur = dur;
    this.oneShot = clip && this.layers.has(clip) ? clip : null;
    if (this.oneShot) this.layers.get(this.oneShot)!.action.time = 0;
    if (s !== 'block') this.blk = null;
    if (s !== 'attack' && s !== 'bounce') this.attack = null;
    if (s !== 'charge') this.autoRelease = null;
    if (s !== 'attack') this.queued = false;
  }

  private beginAttack(lane: Dir, held: boolean): void {
    const chained = this.clock - this.lastAttackEnd < 0.25;
    this.chainCount = chained ? this.chainCount + 1 : 0;
    const counter = this.counterReady;
    if (counter) this.slipUntil = -1;
    this.setState('attack', 0, PUNCH[lane].clip);
    this.attack = {
      lane, heavy: false, decided: counter, held: held && !counter, counter,
      t: 0, p: 0, phase: 'windup', phaseT: 0, recover: this.T.lightRecover, chain: this.chainCount,
      byAi: false, charged: 0, power: 0, landed: false, whiffed: false,
    };
    if (counter) this.spend(6);
    this.stats.thrown++;
  }

  private speedMul(): number {
    return (this.exhausted ? 1.3 : 1) * (this.slowT > 0 ? 1.45 : 1);
  }

  private strikeStart(a: Attack): number {
    // a kick's charge already showed it coming, so its flight after release shrinks with the charge, down to kickFlight at full power
    const startup = a.counter ? this.T.counterStartup : !a.heavy ? this.T.lightStartup : lerp(this.T.heavyStartup, this.T.kickFlight, a.power);
    const chainMul = !a.heavy && a.chain > 0 ? 0.9 : 1;
    return Math.max(50, startup * this.speedMul() * chainMul - this.T.strikeMs);
  }

  private contactPoint(lane: Dir, heavy: boolean): THREE.Vector3 {
    const f = this.foe;
    const fwd = _v.subVectors(f.pos, this.pos).setY(0).normalize();
    const left = _v2.set(fwd.z, 0, -fwd.x);
    const side = lane === 'left' ? 0.42 : lane === 'right' ? -0.42 : 0;
    return this.pos.clone().lerp(f.pos, 0.5).addScaledVector(left, side).setY(lane === 'top' ? 1.72 : heavy ? 1.05 : 1.3);
  }

  /** the foe's block covers this lane right now */
  private blockedBy(f: Fighter, lane: Dir): boolean {
    return f.blockPhase === 'active' && f.blk!.lane === mirror(lane);
  }

  private resolveBlock(f: Fighter, lane: Dir, heavy: boolean): 'block' | 'parry' {
    const b = f.blk!;
    const parry = b.t - this.T.blockStartup < this.T.parryMs;
    b.result = parry ? 'parry' : 'block';
    b.activeEnd = b.t;
    b.end = b.t + this.T.blockSuccessRecover;
    f.blockHabit[b.lane] += 1;
    if (parry) {
      f.addFocus(20);
      f.stamina = Math.min(100, f.stamina + 10);
      f.stats.parried++;
    } else {
      f.addFocus(8);
      f.stats.blocked++;
      if (heavy) {
        f.hp = Math.max(1, f.hp - this.T.heavyChip);
        f.spend(8);
      }
    }
    void lane;
    return b.result;
  }

  private impact(a: Attack): void {
    const f = this.foe;
    const dist = this.pos.distanceTo(f.pos);
    const reach = this.reach(a);
    const point = this.contactPoint(a.lane, a.heavy);

    // two attacks in the same lane at the same moment meet in the middle
    const fa = f.attack;
    if (f.state === 'attack' && fa && fa.phase !== 'recover' && fa.lane === mirror(a.lane) && f.impactIn() <= this.T.clashWindow && dist < reach + 0.4) {
      this.stats.clashes++;
      f.stats.clashes++;
      if (a.heavy === fa.heavy) {
        this.bounceOff(this.T.clashStun);
        f.bounceOff(this.T.clashStun);
        this.emit({ type: 'clash', who: this, target: f, lane: a.lane, point });
        return;
      }
      if (!a.heavy) {
        this.bounceOff(this.T.clashStun);
        this.emit({ type: 'clash', who: this, target: f, lane: a.lane, point });
        return;
      }
      f.bounceOff(this.T.clashStun);
      this.emit({ type: 'clash', who: this, target: f, lane: a.lane, point });
    }

    if (f.dead || dist > reach || f.invuln) {
      a.whiffed = true;
      a.recover += this.T.whiffExtra;
      if (f.state === 'dodge' && dist < reach + 0.8) {
        f.slipUntil = f.clock + this.T.slipMs / 1000;
        f.addFocus(15);
        f.stats.slips++;
        this.emit({ type: 'slip', who: f });
      }
      this.emit({ type: 'whiff', who: this });
      return;
    }
    if (this.blockedBy(f, a.lane)) {
      const r = this.resolveBlock(f, a.lane, a.heavy);
      if (r === 'parry') {
        this.getParried();
        this.emit({ type: 'parry', who: f, target: this, lane: f.blk?.lane ?? mirror(a.lane), point });
        return;
      }
      f.flash = 0.6;
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), a.heavy ? 3.4 : 1.4);
      if (!a.heavy) {
        a.recover = this.T.blockedRecover;
        this.state = 'bounce';
      }
      this.emit({ type: 'block', who: this, target: f, heavy: a.heavy, lane: a.lane, point });
      return;
    }
    // strikes in different lanes that land on the same frame both connect: a trade, independent of update order
    if (f.state === 'attack' && fa && fa.phase === 'strike' && f.impactIn() <= this.T.tradeMs) {
      fa.phase = 'recover';
      fa.phaseT = 0;
      fa.recover = fa.heavy ? this.T.heavyRecover : this.T.lightRecover;
      f.impact(fa);
    }
    let damage = a.heavy ? this.T.heavyDamage * (0.85 + 0.35 * a.power) : this.T.lightDamage;
    if (a.counter) damage *= this.T.counterMul;
    damage = Math.round(damage);
    a.landed = true;
    const talisman = this.applyTalisman(f);
    this.stats.landed++;
    this.addFocus(a.heavy ? 14 : 9);
    f.takeHit(damage, a.heavy, a.lane, this);
    this.emit({ type: 'hit', who: this, target: f, heavy: a.heavy, lane: a.lane, damage, point, counter: a.counter, move: a.heavy ? KICK_NAME[a.lane] : PUNCH[a.lane].name, talisman });
  }

  private applyTalisman(f: Fighter): boolean {
    if (this.talismans <= 0) return false;
    this.talismans--;
    f.spend(20);
    this.hp = Math.min(100, this.hp + 4);
    return true;
  }

  private bounceOff(stun: number): void {
    this.attack = null;
    this.buffered = null;
    this.lastAttackEnd = this.clock;
    this.setState('bounce', stun, 'Hit_Chest');
    this.vel.addScaledVector(_v.subVectors(this.pos, this.foe.pos).setY(0).normalize(), 2.6);
    this.spend(5);
  }

  getParried(): void {
    this.attack = null;
    this.buffered = null;
    this.spend(20);
    this.setState('stagger', this.T.parryStagger, 'Idle_Shield_Break');
  }

  takeHit(damage: number, heavy: boolean, lane: Dir, from: Fighter): void {
    this.hp = Math.max(0, this.hp - damage);
    this.attack = null;
    this.buffered = null;
    this.flash = 1;
    if (this.heldBy) this.heldBy = null;
    this.vel.addScaledVector(_v.subVectors(this.pos, from.pos).setY(0).normalize(), heavy ? 4.4 : 2);
    if (this.hp <= 0) {
      this.setState('dead', 1e9, 'Death01');
      this.emit({ type: 'death', who: this });
      return;
    }
    this.setState('hit', heavy ? this.T.heavyHitstun : this.T.lightHitstun, lane === 'top' ? 'Hit_Head' : 'Hit_Chest');
  }

  private resolveGrab(): void {
    const f = this.foe;
    const dist = this.pos.distanceTo(f.pos);
    if (f.dead || dist > this.T.grabReach || f.invuln || f.state === 'held') {
      if (f.state === 'dodge' && dist < this.T.grabReach + 1) {
        f.slipUntil = f.clock + this.T.slipMs / 1000;
        f.stats.slips++;
        this.emit({ type: 'slip', who: f });
      }
      this.grabPhase = 'recover';
      this.stateT = 0;
      this.stateDur = this.T.grabMissRecover;
      this.emit({ type: 'grab', who: this, target: f, result: 'miss' });
      return;
    }
    if (f.state === 'grab' && f.grabPhase === 'lunge') {
      this.bounceOff(420);
      f.bounceOff(420);
      this.emit({ type: 'grab', who: this, target: f, result: 'tech' });
      return;
    }
    if (f.state === 'attack' && f.attack && f.attack.phase !== 'recover') {
      this.grabPhase = 'recover';
      this.stateT = 0;
      this.stateDur = this.T.grabMissRecover;
      this.emit({ type: 'grab', who: this, target: f, result: 'fail' });
      return;
    }
    this.stats.grabs++;
    f.attack = null;
    f.techRequest = false;
    f.heldBy = this;
    f.setState('held', this.T.grabHold + 1000, 'Hit_Chest');
    this.grabPhase = 'hold';
    this.stateT = 0;
    this.stateDur = this.T.grabHold;
    this.emit({ type: 'grab', who: this, target: f, result: 'hold' });
  }

  private knee(): void {
    const f = this.foe;
    if (f.state !== 'held' || f.heldBy !== this) return;
    this.grabPhase = 'recover';
    this.stateT = 0;
    this.stateDur = 420;
    f.heldBy = null;
    const damage = this.T.kneeDamage;
    this.applyTalisman(f);
    this.addFocus(10);
    f.takeHit(damage, true, 'top', this);
    this.emit({ type: 'knee', who: this, target: f, damage, point: this.pos.clone().lerp(f.pos, 0.5).setY(1.0) });
  }

  private throwFoe(): void {
    const f = this.foe;
    this.grabPhase = 'recover';
    this.stateT = 0;
    this.stateDur = 380;
    if (f.state !== 'held' || f.heldBy !== this) return;
    f.heldBy = null;
    const fwd = _v.subVectors(f.pos, this.pos).setY(0).normalize();
    const left = _v2.set(fwd.z, 0, -fwd.x);
    // left / right throws sling the foe to that side, top throws straight back
    const side = this.throwLane === 'left' ? 1 : this.throwLane === 'right' ? -1 : 0;
    const dir = fwd.clone().multiplyScalar(side ? 0.45 : 1).addScaledVector(left, side * 0.9).normalize();
    f.hp = Math.max(0, f.hp - this.T.throwDamage);
    f.spend(15);
    f.flash = 1;
    this.addFocus(10);
    this.emit({ type: 'throw', who: this, target: f, damage: this.T.throwDamage, point: f.pos.clone().setY(1) });
    if (f.hp <= 0) {
      f.setState('dead', 1e9, 'Death01');
      this.emit({ type: 'death', who: f });
      return;
    }
    f.setState('down', this.T.downMs, 'Hit_Knockback');
    f.vel.copy(dir).multiplyScalar(5.2);
  }

  private fireArt(): void {
    const f = this.foe;
    this.emit({ type: 'art', who: this, tradition: this.tradition, lane: this.castLane });
    if (this.tradition === 'kabbalah') {
      f.slowT = 4500;
    } else if (this.tradition === 'daoist') {
      this.talismans = 3;
    } else {
      const fwd = new THREE.Vector3().subVectors(f.pos, this.pos).setY(0).normalize();
      const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const side = this.castLane === 'left' ? 0.42 : this.castLane === 'right' ? -0.42 : 0;
      const pos = this.pos.clone().addScaledVector(fwd, 0.5).addScaledVector(left, side).setY(this.castLane === 'top' ? 1.72 : 1.3);
      this.bolts.push({ lane: this.castLane, pos, dir: fwd, travelled: 0, dist: Math.max(0.3, this.pos.distanceTo(f.pos) - 0.9), range: 8, speed: 7.5, dead: false });
    }
  }

  /** ms until a bolt reaches the foe, for the AI and the lane display */
  boltImpactIn(b: Bolt): number {
    return ((b.dist - b.travelled) / b.speed) * 1000;
  }

  private updateBolts(dt: number): void {
    const f = this.foe;
    for (const b of this.bolts) {
      if (b.dead) continue;
      // the bolt homes along the line between the fighters so its lane stays readable
      const fwd = _v.subVectors(f.pos, this.pos).setY(0).normalize();
      b.dir.copy(fwd);
      b.pos.addScaledVector(b.dir, b.speed * dt);
      b.travelled += b.speed * dt;
      const reach = b.travelled + Math.max(0, Math.hypot(f.pos.x - b.pos.x, f.pos.z - b.pos.z) - 0.45);
      b.dist = Math.min(b.range, reach);
      if (b.travelled < b.dist) continue;
      b.dead = true;
      const point = b.pos.clone();
      if (reach > b.range + 0.01) {
        this.emit({ type: 'bolt', who: this, target: f, result: 'miss', point, damage: 0 });
        continue;
      }
      if (f.invuln || f.dead) {
        if (f.state === 'dodge') {
          f.slipUntil = f.clock + this.T.slipMs / 1000;
          f.stats.slips++;
          this.emit({ type: 'slip', who: f });
        }
        this.emit({ type: 'bolt', who: this, target: f, result: 'miss', point, damage: 0 });
        continue;
      }
      if (this.blockedBy(f, b.lane)) {
        const r = this.resolveBlock(f, b.lane, false);
        this.emit({ type: 'bolt', who: this, target: f, result: r, point, damage: 0 });
        continue;
      }
      const damage = 16;
      f.takeHit(damage, true, b.lane, this);
      this.emit({ type: 'bolt', who: this, target: f, result: 'hit', point, damage });
    }
    this.bolts = this.bolts.filter((b) => !b.dead);
  }

  update(dt: number): void {
    const ms = dt * 1000;
    const T = this.T;
    const f = this.foe;
    this.clock += dt;
    this.stateT += ms;
    this.flash = Math.max(0, this.flash - dt * 5);
    this.slowT = Math.max(0, this.slowT - ms);
    for (const d of DIRS) this.blockHabit[d] *= Math.exp(-dt / 12);

    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && !this.dead) this.stamina = Math.min(100, this.stamina + T.staminaRegen * dt);
    if (this.exhausted && this.stamina >= 40) this.exhausted = false;

    const toFoe = _v.subVectors(f.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = Math.atan2(toFoe.x, toFoe.z);
    toFoe.normalize();
    let wantYaw = foeYaw;
    let turn = 10;
    const walk = (mul: number) => {
      const mv = this.move;
      const len = Math.min(1, mv.length());
      const speed = T.walkSpeed * len * mul * (this.exhausted ? 0.7 : 1) * (this.slowT > 0 ? 0.6 : 1);
      if (len > 0.01) this.vel.lerp(_v2.copy(mv).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
      else this.vel.multiplyScalar(Math.exp(-12 * dt));
    };

    switch (this.state) {
      case 'idle': {
        walk(1);
        if (this.buffered) {
          const { lane, held } = this.buffered;
          this.buffered = null;
          this.throwAttack(lane, held);
        }
        break;
      }
      case 'charge': {
        walk(0.5);
        this.chargeT += ms;
        const spec = PUNCH[this.chargeLane ?? 'top'];
        if (this.layers.has(spec.clip) && this.oneShot !== spec.clip) this.oneShot = spec.clip;
        this.scrub(spec.clip, lerp(spec.t0, spec.tw, 0.4));
        const ar = this.autoRelease;
        if (ar && this.chargeT >= ar.at) {
          this.autoRelease = null;
          this.chargeLane = ar.lane;
          this.releaseAttack();
        }
        break;
      }
      case 'attack': {
        const a = this.attack!;
        const spec = PUNCH[a.lane];
        turn = a.phase === 'windup' ? 9 : 3;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        a.t += ms;
        if (this.queued) this.queuedT += ms;
        // the counter after a slip closes the distance the dodge opened
        if (a.counter && a.phase !== 'recover' && dist > 1.3) this.vel.lerp(_v2.copy(toFoe).multiplyScalar(6), 1 - Math.exp(-16 * dt));
        if (a.phase === 'windup') {
          const remaining = this.strikeStart(a) - a.t;
          if (remaining > 0) a.p += (1 - a.p) * Math.min(1, ms / remaining);
          else {
            a.p = 1;
            a.phase = 'strike';
            a.phaseT = 0;
            if (!a.decided) {
              a.decided = true;
              a.heavy = false;
            }
            this.emit({ type: 'swing', who: this, heavy: a.heavy });
          }
          if (!a.heavy) this.scrub(spec.clip, lerp(spec.t0, spec.tw, smooth(a.p) * (a.decided ? 1 : 0.5)));
        } else if (a.phase === 'strike') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / T.strikeMs);
          if (!a.heavy) this.scrub(spec.clip, lerp(spec.tw, spec.th, k));
          // step in so the strike reaches
          if (dist > (a.heavy ? 1.9 : 1.55)) this.vel.addScaledVector(toFoe, (a.heavy ? 22 : 18) * dt);
          if (k >= 1) {
            a.phase = 'recover';
            a.phaseT = 0;
            a.recover = a.heavy ? T.heavyRecover : T.lightRecover;
            this.impact(a);
          }
        }
        if (this.attack === a && a.phase === 'recover' && this.state === 'attack') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          if (!a.heavy) {
            if (spec.rec) {
              const rec = this.layers.get(spec.rec)!;
              if (this.oneShot !== spec.rec) this.oneShot = spec.rec;
              rec.action.time = k * rec.action.getClip().duration * 0.98;
            } else this.scrub(spec.clip, lerp(spec.th, spec.te, 1 - (1 - k) * (1 - k)));
          }
          if (k >= 1) this.endAttack(a);
        }
        break;
      }
      case 'bounce': {
        const a = this.attack;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (a) {
          const spec = PUNCH[a.lane];
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          if (this.layers.has(spec.clip)) {
            this.oneShot = spec.clip;
            this.scrub(spec.clip, lerp(spec.th, spec.tw, Math.sin(k * Math.PI) * 0.7));
          }
          if (k >= 1) this.endAttack(a);
        } else {
          if (this.oneShot) this.scrub(this.oneShot, (this.stateT / Math.max(1, this.stateDur)) * 0.3);
          if (this.stateT >= this.stateDur) this.setState('idle', 0);
        }
        break;
      }
      case 'block': {
        const b = this.blk!;
        b.t += ms;
        walk(0.4);
        if (b.result === 'none' && b.t >= b.activeEnd && b.t - ms < b.activeEnd) this.emit({ type: 'blockWhiff', who: this });
        if (b.t >= b.end) this.setState('idle', 0);
        break;
      }
      case 'hit':
      case 'stagger': {
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        turn = 4;
        if (this.oneShot) {
          const d = this.layers.get(this.oneShot)!.action.getClip().duration;
          this.scrub(this.oneShot, Math.min(d - 0.01, (this.stateT / Math.max(this.stateDur, 1)) * d * (this.state === 'stagger' ? 0.8 : 1)));
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'grab': {
        if (this.grabPhase === 'lunge') {
          if (dist > 1.05) this.vel.lerp(_v2.copy(toFoe).multiplyScalar(5.5), 1 - Math.exp(-20 * dt));
          else this.vel.multiplyScalar(Math.exp(-20 * dt));
          if (this.stateT >= T.grabStartup) this.resolveGrab();
        } else if (this.grabPhase === 'hold') {
          this.vel.multiplyScalar(Math.exp(-14 * dt));
          if (f.state !== 'held' || f.heldBy !== this) {
            this.grabPhase = 'recover';
            this.stateT = 0;
            this.stateDur = 300;
          } else if (f.techRequest && this.stateT < T.techMs) {
            f.techRequest = false;
            f.heldBy = null;
            this.bounceOff(420);
            f.bounceOff(420);
            this.emit({ type: 'grab', who: f, target: this, result: 'broken' });
          } else if (this.stateT >= this.stateDur) this.throwFoe();
        } else {
          this.vel.multiplyScalar(Math.exp(-10 * dt));
          if (this.stateT >= this.stateDur) this.setState('idle', 0);
        }
        break;
      }
      case 'held': {
        const g = this.heldBy;
        if (!g || g.state !== 'grab') {
          this.heldBy = null;
          this.setState('idle', 0);
          break;
        }
        // pinned at arm's length in front of the grabber
        const gf = _v2.subVectors(this.pos, g.pos).setY(0).normalize();
        this.pos.lerp(_v.copy(g.pos).addScaledVector(gf, 0.9), 1 - Math.exp(-18 * dt));
        this.vel.set(0, 0, 0);
        if (this.oneShot) this.scrub(this.oneShot, 0.12);
        break;
      }
      case 'down': {
        this.vel.multiplyScalar(Math.exp(-4 * dt));
        turn = 0;
        const fall = 700;
        if (this.stateT < fall) this.scrub('Hit_Knockback', (this.stateT / fall) * 0.8);
        else {
          this.oneShot = 'LayToIdle';
          this.scrub('LayToIdle', Math.min(1.52, ((this.stateT - fall) / (this.stateDur - fall)) * 1.53));
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dodge': {
        const k = this.stateT / this.stateDur;
        this.vel.copy(this.dodgeDir).multiplyScalar(T.dodgeSpeed * (1 - k * k));
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'cast': {
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        this.scrub('Spell_Simple_Shoot', Math.min(0.49, (this.stateT / this.stateDur) * 0.5));
        if (!this.artFired && this.stateT >= 260) {
          this.artFired = true;
          this.fireArt();
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dead': {
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        if (this.oneShot) this.scrub(this.oneShot, Math.min(2.36, this.stateT / 1000));
        break;
      }
    }
    this.updateBolts(dt);

    this.pos.addScaledVector(this.vel, dt);
    if (turn > 0) this.yaw += angleDelta(this.yaw, wantYaw) * (1 - Math.exp(-turn * dt));
    this.group.rotation.y = this.yaw;
    this.animate(dt);
  }

  private scrub(clip: string, time: number): void {
    const l = this.layers.get(clip);
    if (l) l.action.time = time;
  }

  private endAttack(a: Attack): void {
    this.lastAttackEnd = this.clock;
    this.attack = null;
    const canChain = this.buffered && a.chain + 1 < this.T.chainMax && !a.heavy;
    if (!canChain) this.buffered = null;
    const queued = this.queued ? this.queuedT : -1;
    this.setState('idle', 0);
    if (queued >= 0 && !this.buffered) {
      const lane = this.chargeLane;
      this.beginCharge(queued);
      this.chargeLane = lane;
    }
  }

  // ---------- animation ----------
  private animate(dt: number): void {
    const planar = Math.hypot(this.vel.x, this.vel.z);
    const a = this.attack;
    const chargingKick = this.state === 'charge' && this.chargeT >= this.T.holdMs;
    const kicking = (this.state === 'attack' && a && a.heavy) || chargingKick;
    const os = this.oneShot && !kicking && this.state !== 'idle' && this.state !== 'block' && this.state !== 'dodge' && this.state !== 'grab' ? this.oneShot : null;
    const baseW = os ? 0 : 1;
    const moving = this.state === 'idle' || this.state === 'dodge' || this.state === 'block' ? clamp01(planar / 1.2) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    let warp = 0;
    let sign = 1;
    if (planar > 0.2 && !os) {
      const ang = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else warp = ang;
      warp = THREE.MathUtils.clamp(warp, -1.1, 1.1);
    }
    this.warp += (warp - this.warp) * (1 - Math.exp(-9 * dt));

    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (key === 'guardUpper') target = baseW;
      else if (key === 'guardLower') target = baseW * (1 - this.moveBlend);
      else if (key === 'walkLower') target = baseW * this.moveBlend;
      const rate = key === os || os ? 28 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }
    this.layers.get('walkLower')!.action.timeScale = sign * Math.max(0.5, planar / 1.5);
    this.mixer.update(dt);
    this.overlay(os);
    for (const m of this.tints) m.emissive.setScalar(this.flash * 0.6);
    const glow = this.talismans > 0 || this.focus >= 100 ? 1 : 0.35 + this.focus / 200;
    this.handMat.opacity = glow * (0.6 + 0.4 * Math.sin(this.clock * 8) ** 2);
    for (const h of this.handGlow) h.scale.setScalar(this.talismans > 0 ? 1.5 : 1);
  }

  /** rotate a bone about an axis given in the model's own frame (x = left, y = up, z = forward) */
  private rot(name: string, axis: THREE.Vector3, angle: number): void {
    const bone = this.bones[name];
    if (!bone || !bone.parent || Math.abs(angle) < 1e-4) return;
    this.model.getWorldQuaternion(_qm);
    const w = _v.copy(axis).applyQuaternion(_qm);
    bone.parent.getWorldQuaternion(_q);
    _q2.setFromAxisAngle(w, angle);
    bone.quaternion.premultiply(_q).premultiply(_q2).premultiply(_q.invert());
  }

  /** procedural layers on top of the clips: kicks, blocks, grabs, strafing and the boxer's bounce */
  private overlay(os: string | null): void {
    this.model.rotation.set(0, 0, 0);
    this.model.position.set(0, 0, 0);
    const a = this.attack;
    const dbg = this.debugPose;

    // strafe warp: legs turn toward the step, torso stays on the opponent
    if (Math.abs(this.warp) > 0.01) {
      this.rot('DEF-hips', AY, this.warp);
      this.rot('DEF-spine001', AY, -this.warp);
    }
    if (!os && (this.state === 'idle' || this.state === 'block')) this.model.position.y = Math.abs(Math.sin(this.clock * 6.5)) * 0.025 - 0.012;

    // kicks
    let kick: { lane: Dir; c: number; e: number } | null = null;
    if (dbg?.kind === 'kick') kick = { lane: dbg.lane, c: dbg.k < 0.5 ? smooth(dbg.k * 2) : 1, e: dbg.k < 0.5 ? 0 : (dbg.k - 0.5) * 2 };
    else if (this.state === 'attack' && a && a.heavy) {
      if (a.phase === 'windup') kick = { lane: a.lane, c: smooth(a.p), e: 0 };
      else if (a.phase === 'strike') kick = { lane: a.lane, c: 1, e: smooth(clamp01(a.phaseT / this.T.strikeMs)) };
      else {
        const k = clamp01(a.phaseT / a.recover);
        kick = { lane: a.lane, c: 1 - smooth(clamp01((k - 0.25) / 0.75)), e: 1 - smooth(clamp01(k / 0.5)) };
      }
    } else if (this.state === 'bounce' && a && a.heavy) kick = { lane: a.lane, c: 0.5, e: 0 };
    else if (this.state === 'charge' && this.chargeT >= this.T.holdMs) kick = { lane: this.chargeLane ?? 'top', c: 0.25 + 0.3 * clamp01((this.chargeT - this.T.holdMs) / Math.max(1, this.T.chargeFull - this.T.holdMs)), e: 0 };
    if (kick) this.kickPose(kick.lane, kick.c, kick.e);

    // blocks
    let block: { lane: Dir; w: number } | null = null;
    if (dbg?.kind === 'block') block = { lane: dbg.lane, w: dbg.k };
    else if (this.state === 'block' && this.blk) {
      const b = this.blk;
      const T = this.T;
      const w = b.t < T.blockStartup ? b.t / T.blockStartup : b.t < b.activeEnd ? 1 : 1 - (b.t - b.activeEnd) / Math.max(1, b.end - b.activeEnd);
      block = { lane: b.lane, w: smooth(clamp01(w)) };
    }
    if (block) this.blockPose(block.lane, block.w);

    // grab: both arms reach, body leans in
    let grab = 0;
    if (dbg?.kind === 'grab') grab = dbg.k;
    else if (this.state === 'grab') grab = this.grabPhase === 'recover' ? 1 - clamp01(this.stateT / this.stateDur) : this.grabPhase === 'lunge' ? smooth(clamp01(this.stateT / 160)) : 1;
    if (grab > 0) {
      this.rot('DEF-spine001', AX, 0.32 * grab);
      this.rot('DEF-upper_armL', AX, -0.75 * grab);
      this.rot('DEF-upper_armR', AX, -0.75 * grab);
      this.rot('DEF-forearmL', AY, -0.5 * grab);
      this.rot('DEF-forearmR', AY, 0.5 * grab);
      if (this.state === 'grab' && this.grabPhase === 'recover' && this.foe.state === 'down') {
        // the throw: twist toward the side the foe was slung
        const side = this.throwLane === 'left' ? 1 : this.throwLane === 'right' ? -1 : 0;
        this.rot('DEF-spine001', AY, side * 0.7 * grab);
      }
    }

    // overhand: the top lane cross comes down over the guard
    if (this.state === 'attack' && a && !a.heavy && a.lane === 'top') {
      const k = a.phase === 'windup' ? smooth(a.p) : a.phase === 'strike' ? 1 : 1 - clamp01(a.phaseT / a.recover);
      this.rot('DEF-upper_armR', AZ, 0.35 * k);
      this.rot('DEF-spine001', AX, 0.22 * k);
    }

    // dodge lean
    if (this.state === 'dodge') {
      const k = Math.sin(clamp01(this.stateT / this.stateDur) * Math.PI);
      this.rot('DEF-spine001', AZ, -this.dodgeLocal.x * 0.45 * k);
      this.rot('DEF-spine001', AX, (this.dodgeLocal.y < -0.3 ? -0.3 : 0.25) * k);
      this.model.position.y = -0.12 * k;
    }
    // held: arched back in the grip
    if (this.state === 'held') this.rot('DEF-spine001', AX, -0.25);
  }

  /** c = chamber (knee up), e = extension (shin snaps out) */
  private kickPose(lane: Dir, c: number, e: number): void {
    if (lane === 'top') {
      // front push kick with the rear (right) leg
      this.rot('DEF-shinR', AX, 1.9 * c * (1 - e));
      this.rot('DEF-thighR', AX, -(1.25 * c + 0.3 * e));
      this.rot('DEF-spine001', AX, -0.28 * c);
      this.model.rotation.y = 0.25 * c;
      return;
    }
    // roundhouse: lead leg for the left lane, rear leg for the right lane
    const s = lane === 'left' ? 1 : -1;
    const L = lane === 'left' ? 'L' : 'R';
    this.rot(`DEF-shin${L}`, AX, 2.0 * c * (1 - e));
    this.rot(`DEF-thigh${L}`, AZ, s * (1.0 * c + 0.35 * e));
    this.rot(`DEF-thigh${L}`, AX, -(0.75 * c + 0.25 * e));
    this.rot('DEF-spine001', AZ, s * 0.4 * c);
    this.model.rotation.y = -s * (0.25 * c + 0.75 * e);
  }

  private blockPose(lane: Dir, w: number): void {
    if (lane === 'top') {
      // forearms up over the head, chin tucked
      this.rot('DEF-upper_armL', AX, -0.95 * w);
      this.rot('DEF-upper_armR', AX, -0.95 * w);
      this.rot('DEF-upper_armL', AZ, -0.25 * w);
      this.rot('DEF-upper_armR', AZ, 0.25 * w);
      this.rot('DEF-spine001', AX, 0.15 * w);
      return;
    }
    // cover the side: turn the torso into it and raise that elbow so the forearm shields the head
    const s = lane === 'left' ? 1 : -1;
    const L = lane === 'left' ? 'L' : 'R';
    this.rot('DEF-spine001', AY, s * 0.45 * w);
    this.rot('DEF-spine001', AZ, -s * 0.12 * w);
    this.rot(`DEF-upper_arm${L}`, AZ, s * 0.75 * w);
    this.rot(`DEF-forearm${L}`, AX, -0.35 * w);
  }
}
