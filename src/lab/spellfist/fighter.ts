import * as THREE from 'three';
import {
  INCANTATIONS,
  type IncantSlot,
  type IncantationDef,
  type QualityTier,
  type TraditionId,
} from './incantations';
import type { Lane } from './fx';
import type { Tuning } from './tuning';

export const mirrorLane = (l: Lane): Lane => (l === 'left' ? 'right' : l === 'right' ? 'left' : 'top');

export type WeaponMode = 'fists' | 'blade';
export type State =
  | 'idle'
  | 'attack'
  | 'block'
  | 'incant'
  | 'cast'
  | 'hit'
  | 'bounce'
  | 'stagger'
  | 'dodge'
  | 'dash'
  | 'dead';
export type Phase = 'windup' | 'strike' | 'recover';

interface MoveSpec {
  clip: string;
  /** Fractions 0..1 of clip duration: start, full windup, impact, follow-through end. */
  f0: number;
  fw: number;
  fh: number;
  fe: number;
}

const FIST_MOVES: Record<Lane, MoveSpec> = {
  left: { clip: 'Punch_Jab', f0: 0.04, fw: 0.34, fh: 0.56, fe: 0.92 },
  right: { clip: 'Punch_Cross', f0: 0.04, fw: 0.36, fh: 0.58, fe: 0.92 },
  top: { clip: 'Melee_Hook', f0: 0.06, fw: 0.38, fh: 0.6, fe: 0.94 },
};

const BLADE_MOVES: Record<Lane, MoveSpec> = {
  left: { clip: 'Sword_Dash', f0: 0.16, fw: 0.36, fh: 0.52, fe: 0.85 },
  right: { clip: 'Sword_Attack', f0: 0.18, fw: 0.38, fh: 0.54, fe: 0.85 },
  top: { clip: 'Sword_Heavy_Combo', f0: 0.65, fw: 0.72, fh: 0.8, fe: 0.92 },
};

export interface Attack {
  /** Shared duel-space lane (player's left / top / right). */
  lane: Lane;
  spec: MoveSpec;
  heavy: boolean;
  decided: boolean;
  held: boolean;
  t: number;
  p: number;
  phase: Phase;
  phaseT: number;
  chargeT: number;
  byAi: boolean;
  landed: boolean;
  chain: number;
  recover: number;
  unblockable: boolean;
  empoweredMult: number;
  flameMult: number;
  talismanMult: number;
}

export interface LaneBlock {
  /** Shared duel-space lane. */
  lane: Lane;
  t: number;
  dur: number;
  recoverDur: number;
  phase: 'active' | 'recover';
  consumed: boolean;
}

export interface ActiveIncant {
  def: IncantationDef;
  t: number;
  dur: number;
  byAi: boolean;
}

export interface ActiveWard {
  kind: 'ward_parry' | 'solar_ward' | 'bagua_deflect';
  remaining: number;
  mult: number;
  tradition: TraditionId;
}

export type SpellfistEvent =
  | { type: 'swing'; who: Fighter; heavy: boolean; lane: Lane }
  | { type: 'block_throw'; who: Fighter; lane: Lane }
  | {
      type: 'hit';
      who: Fighter;
      target: Fighter;
      heavy: boolean;
      lane: Lane;
      damage: number;
      point: THREE.Vector3;
      empowered: boolean;
      unblockable: boolean;
      flame: boolean;
    }
  | { type: 'block'; who: Fighter; target: Fighter; heavy: boolean; lane: Lane; point: THREE.Vector3 }
  | { type: 'parry'; who: Fighter; target: Fighter; lane: Lane; point: THREE.Vector3; viaWard?: boolean }
  | { type: 'clash'; lane: Lane; point: THREE.Vector3 }
  | { type: 'whiff'; who: Fighter }
  | { type: 'dodge'; who: Fighter }
  | { type: 'incant_start'; who: Fighter; def: IncantationDef }
  | { type: 'incant_complete'; who: Fighter; def: IncantationDef; tier: QualityTier; mult: number }
  | { type: 'incant_interrupt'; who: Fighter; by: Fighter; def: IncantationDef; point: THREE.Vector3 }
  | { type: 'incant_fizzle'; who: Fighter; def: IncantationDef }
  | { type: 'spawn_chakram'; who: Fighter; damage: number }
  | { type: 'talisman_detonate'; target: Fighter; from: Fighter; damage: number; point: THREE.Vector3 }
  | { type: 'burn_tick'; target: Fighter; damage: number }
  | { type: 'death'; who: Fighter };

const UPPER = /spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb/;
const boneOf = (track: THREE.KeyframeTrack) => track.name.slice(0, track.name.lastIndexOf('.'));

export function filterClip(clip: THREE.AnimationClip, name: string, upper: boolean): THREE.AnimationClip {
  return new THREE.AnimationClip(
    name,
    clip.duration,
    clip.tracks.filter((t) => UPPER.test(boneOf(t)) === upper),
  );
}

export interface ClipSet {
  full: Map<string, THREE.AnimationClip>;
  lowerIdle: THREE.AnimationClip;
  lowerWalk: THREE.AnimationClip;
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
  };
}

interface Layer {
  action: THREE.AnimationAction;
  w: number;
  target: number;
}

const ONE_SHOTS = [
  'Punch_Jab',
  'Punch_Cross',
  'Melee_Hook',
  'Sword_Attack',
  'Sword_Dash',
  'Sword_Heavy_Combo',
  'Sword_Block',
  'Spell_Simple_Idle_Loop',
  'Spell_Simple_Shoot',
  'Hit_Chest',
  'Hit_Head',
  'Idle_Shield_Break',
  'Shield_Dash',
  'Death01',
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
  readonly leftHandTip = new THREE.Object3D();
  readonly leftHandBase = new THREE.Object3D();
  readonly rightHandTip = new THREE.Object3D();
  readonly rightHandBase = new THREE.Object3D();
  readonly swordMesh: THREE.Object3D;
  readonly isPlayer: boolean;

  foe!: Fighter;
  T: Tuning;
  tradition: TraditionId;
  weaponMode: WeaponMode = 'fists';
  emit: (e: SpellfistEvent) => void = () => {};

  hp = 100;
  stamina = 100;
  exhausted = false;
  yaw = 0;

  state: State = 'idle';
  stateT = 0;
  stateDur = 0;
  attack: Attack | null = null;
  block: LaneBlock | null = null;
  incant: ActiveIncant | null = null;

  /** Multiplies this fighter's attack wind-ups (AI readability). */
  telegraph = 1;
  move = new THREE.Vector3();
  vel = new THREE.Vector3();
  flash = 0;

  // ---- Incantation buffs, debuffs, cooldowns ----
  cooldowns: [number, number, number] = [0, 0, 0];
  empowerCharges = 0;
  empowerMult = 1;
  flameCharges = 0;
  flameMult = 1;
  talismanCharge = false;
  talismanMult = 1;
  ward: ActiveWard | null = null;
  hasteTimer = 0;
  rootTimer = 0;
  slowTimer = 0;
  burn: { remaining: number; dps: number; tickAcc: number } | null = null;
  stickyTalisman: { remaining: number; damage: number; from: Fighter } | null = null;

  private buffered: { lane: Lane; holdMs: number } | null = null;
  private pressAt = 0;
  private chainCount = 0;
  private lastAttackEnd = -10;
  private clock = 0;
  private staminaDelay = 0;
  private dodgeDir = new THREE.Vector3();
  private dashTarget = new THREE.Vector3();
  aiRelease = Infinity;

  private mixer: THREE.AnimationMixer;
  private layers = new Map<string, Layer>();
  private oneShot: string | null = null;
  private hips?: THREE.Object3D;
  private spine?: THREE.Object3D;
  private leftHand?: THREE.Object3D;
  private rightHand?: THREE.Object3D;
  private walkPhaseSign = 1;
  private moveBlend = 0;
  private warp = 0;
  private twist = 0;
  private tints: THREE.MeshStandardMaterial[] = [];

  constructor(
    model: THREE.Object3D,
    sword: THREE.Object3D,
    clips: ClipSet,
    tuning: Tuning,
    tint: THREE.ColorRepresentation,
    tradition: TraditionId,
    isPlayer: boolean,
  ) {
    this.T = tuning;
    this.tradition = tradition;
    this.isPlayer = isPlayer;
    this.swordMesh = sword;
    this.group.add(model);

    model.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        const src = m.material as THREE.MeshStandardMaterial;
        const mat = new THREE.MeshStandardMaterial({
          color: tint,
          roughness: 0.62,
          metalness: 0.05,
          map: src.map ?? null,
        });
        m.material = mat;
        this.tints.push(mat);
      }
      if (n.name === 'DEF-hips') this.hips = n;
      if (n.name === 'DEF-spine001') this.spine = n;
      if (n.name === 'DEF-handL' || n.name === 'DEF-hand.L') this.leftHand = n;
      if (n.name === 'DEF-handR' || n.name === 'DEF-hand.R') this.rightHand = n;
    });

    // Attach optional sword (hidden in fists mode)
    sword.scale.setScalar(0.9);
    sword.rotation.set(Math.PI / 2, 0, 0);
    sword.position.set(0, 0.08, 0.03);
    this.rightHand?.add(sword);
    sword.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    sword.visible = false;

    // Trail anchor points on both hands
    this.leftHandBase.position.set(0, 0, 0);
    this.leftHandTip.position.set(0, 0.24, 0);
    this.leftHand?.add(this.leftHandBase, this.leftHandTip);

    this.rightHandBase.position.set(0, 0, 0);
    this.rightHandTip.position.set(0, 0.24, 0);
    this.rightHand?.add(this.rightHandBase, this.rightHandTip);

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
    add('idle', clips.full.get('Sword_Idle')!, 1);
    for (const n of ONE_SHOTS) {
      const c = clips.full.get(n);
      if (c) add(n, c, n === 'Spell_Simple_Idle_Loop' ? 1 : 0);
    }
  }

  setWeaponMode(mode: WeaponMode): void {
    this.weaponMode = mode;
    this.swordMesh.visible = mode === 'blade';
    this.rightHandTip.position.set(0, mode === 'blade' ? 0.95 : 0.24, 0);
  }

  get pos(): THREE.Vector3 {
    return this.group.position;
  }
  get dead(): boolean {
    return this.state === 'dead';
  }
  get invuln(): boolean {
    return (this.state === 'dodge' && this.stateT > 35 && this.stateT < 260) || this.state === 'dash';
  }
  get handLeftWorld(): THREE.Vector3 {
    return this.leftHandTip.getWorldPosition(new THREE.Vector3());
  }
  get handRightWorld(): THREE.Vector3 {
    return this.rightHandTip.getWorldPosition(new THREE.Vector3());
  }

  /** ms until this fighter's attack impacts, or Infinity. */
  impactIn(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return Infinity;
    if (a.phase === 'strike') return Math.max(0, this.T.strikeMs - a.phaseT);
    return Math.max(0, this.strikeStart(a) - a.t) + this.T.strikeMs;
  }

  /** 0..1 progress of an active attack in its lane (windup -> impact). */
  attackProgress(): number {
    const a = this.attack;
    if (this.state !== 'attack' || !a || a.phase === 'recover') return 0;
    const total = this.strikeStart(a) + this.T.strikeMs;
    const elapsed = a.phase === 'strike' ? total - Math.max(0, this.T.strikeMs - a.phaseT) : a.t;
    return clamp01(elapsed / Math.max(1, total));
  }

  /** Active lane currently occupied by an attack (windup/strike only), or null. */
  activeAttackLane(): Lane | null {
    const a = this.attack;
    return this.state === 'attack' && a && a.phase !== 'recover' ? a.lane : null;
  }

  /** Active lane currently occupied by a discrete block, or null. */
  activeBlockLane(): Lane | null {
    const b = this.block;
    return this.state === 'block' && b && b.phase === 'active' ? b.lane : null;
  }

  /** Color of active offensive hand buff, or null. */
  handBuffColor(): number | null {
    if (this.empowerCharges > 0) return 0x78c6ff;
    if (this.flameCharges > 0) return 0xff8e26;
    if (this.talismanCharge) return 0x36dca0;
    return null;
  }

  reset(x: number, z: number, yaw: number): void {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.hp = 100;
    this.stamina = 100;
    this.exhausted = false;
    this.state = 'idle';
    this.stateT = 0;
    this.stateDur = 0;
    this.attack = null;
    this.block = null;
    this.incant = null;
    this.oneShot = null;
    this.vel.set(0, 0, 0);
    this.buffered = null;
    this.cooldowns = [0, 0, 0];
    this.empowerCharges = 0;
    this.flameCharges = 0;
    this.talismanCharge = false;
    this.ward = null;
    this.hasteTimer = 0;
    this.rootTimer = 0;
    this.slowTimer = 0;
    this.burn = null;
    this.stickyTalisman = null;
    this.flash = 0;
  }

  // ---- Transient-lane inputs (identical rules for player and AI) ----

  /**
   * Hold-drag-release attack: player held LMB for `holdMs` (charging in centre and/or
   * after dragging into `lane`) and released with `lane` selected.
   */
  throwChargedAttack(lane: Lane, holdMs: number): boolean {
    if (this.dead) return false;
    if (this.state === 'attack' && this.attack && this.attack.phase !== 'windup') {
      this.buffered = { lane, holdMs };
      return true;
    }
    if (this.state !== 'idle') return false;
    this.beginChargedAttack(lane, holdMs);
    return true;
  }

  private beginChargedAttack(lane: Lane, holdMs: number): void {
    const heavy = holdMs >= this.T.holdMs && !this.exhausted;
    const chargeT = heavy ? Math.min(this.T.maxChargeMs, Math.max(0, holdMs - this.T.holdMs)) : 0;
    this.beginAttack(lane, false);
    const a = this.attack!;
    if (heavy) {
      a.heavy = true;
      a.chargeT = chargeT;
      this.spend(7); // beginAttack already spent 8; total heavy cost = 15
    }
  }

  /** Discrete, timed block thrown into one lane. */
  throwBlock(lane: Lane): boolean {
    if (this.dead) return false;
    if (this.state === 'incant') this.cancelIncant();
    if (this.state !== 'idle' || this.exhausted) return false;
    this.spend(5);
    this.block = {
      lane,
      t: 0,
      dur: this.T.blockActiveMs,
      recoverDur: this.T.blockRecoverMs,
      phase: 'active',
      consumed: false,
    };
    this.setState('block', this.T.blockActiveMs + this.T.blockRecoverMs, 'Sword_Block');
    this.emit({ type: 'block_throw', who: this, lane });
    return true;
  }

  dodge(dir: THREE.Vector3): boolean {
    if (this.dead || this.rootTimer > 0) return false;
    if (this.state === 'incant') this.cancelIncant();
    if (this.state !== 'idle' || this.exhausted) return false;
    this.spend(12);
    this.dodgeDir.copy(dir).setY(0);
    if (this.dodgeDir.lengthSq() < 0.01) this.dodgeDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.dodgeDir.normalize();
    this.setState('dodge', 310);
    this.emit({ type: 'dodge', who: this });
    return true;
  }

  /** Begin chanting an incantation in slot 0/1/2 (Q/E/R). */
  startIncant(slot: IncantSlot, byAi = false): IncantationDef | null {
    if (this.dead || this.state !== 'idle' || this.exhausted) return null;
    if (this.cooldowns[slot] > 0) return null;
    const def = INCANTATIONS[this.tradition][slot];
    if (this.stamina < def.staminaCost * 0.5) return null;
    this.incant = {
      def,
      t: 0,
      dur: byAi ? def.aiCastMs * this.telegraph : 99999,
      byAi,
    };
    this.setState('incant', this.incant.dur, 'Spell_Simple_Idle_Loop');
    this.emit({ type: 'incant_start', who: this, def });
    return def;
  }

  cancelIncant(fizzled = false): void {
    if (this.state !== 'incant' || !this.incant) return;
    const def = this.incant.def;
    this.incant = null;
    this.setState('idle', 0);
    if (fizzled) this.emit({ type: 'incant_fizzle', who: this, def });
  }

  /** Complete the active incantation with a quality tier & multiplier (0.7 / 1.0 / 1.35). */
  completeIncant(tier: QualityTier, mult: number): void {
    if (this.state !== 'incant' || !this.incant) return;
    const def = this.incant.def;
    this.incant = null;
    this.spend(def.staminaCost);
    if (tier === 'perfect') this.stamina = Math.min(100, this.stamina + 16);
    this.cooldowns[def.slot] = def.cooldown;

    const f = this.foe;
    switch (def.kind) {
      case 'empower_strike':
        this.empowerCharges = 1;
        this.empowerMult = mult;
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
      case 'root_bind':
        if (!f.dead) {
          f.rootTimer = Math.max(f.rootTimer, 2.6 * mult);
          f.vel.set(0, 0, 0);
        }
        this.setState('cast', 220, 'Spell_Simple_Shoot');
        break;
      case 'ward_parry':
        this.ward = { kind: 'ward_parry', remaining: 5.5 * mult, mult, tradition: 'kabbalah' };
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
      case 'flame_fists':
        this.flameCharges = 2;
        this.flameMult = mult;
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
      case 'ranged_chakram':
        this.setState('cast', 240, 'Spell_Simple_Shoot');
        this.emit({ type: 'spawn_chakram', who: this, damage: Math.round(22 * mult) });
        break;
      case 'solar_ward':
        this.ward = { kind: 'solar_ward', remaining: 5.0 * mult, mult, tradition: 'vedic' };
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
      case 'palm_talisman':
        this.talismanCharge = true;
        this.talismanMult = mult;
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
      case 'qi_step': {
        // Invulnerable jade dash to 1.55m in front of foe + stamina drain & slow
        const dir = _v.subVectors(f.pos, this.pos).setY(0);
        const dist = dir.length();
        if (dist > 0.01) dir.divideScalar(dist);
        this.dashTarget.copy(f.pos).addScaledVector(dir, -1.55);
        this.dashTarget.y = 0;
        if (!f.dead) {
          f.stamina = Math.max(0, f.stamina - Math.round(35 * mult));
          if (f.stamina <= 0) f.exhausted = true;
          f.slowTimer = Math.max(f.slowTimer, 1.9 * mult);
        }
        this.setState('dash', 220, 'Shield_Dash');
        break;
      }
      case 'bagua_deflect':
        this.ward = { kind: 'bagua_deflect', remaining: 4.5 * mult, mult, tradition: 'daoist' };
        this.setState('cast', 200, 'Spell_Simple_Shoot');
        break;
    }

    this.emit({ type: 'incant_complete', who: this, def, tier, mult });
  }

  /** AI helper: start an attack in a lane with pre-decided light/heavy. */
  startAttack(lane: Lane, heavy: boolean, holdExtraMs = 0): void {
    if (this.state !== 'idle') return;
    this.beginAttack(lane, heavy);
    const a = this.attack!;
    a.byAi = true;
    if (heavy) {
      a.decided = true;
      a.heavy = true;
      a.held = true;
      this.spend(15);
      this.aiRelease = this.T.heavyStartup * this.speedMul() - this.T.strikeMs + holdExtraMs;
    }
  }

  // ---- internals ----

  private spend(n: number): void {
    this.stamina = Math.max(0, this.stamina - n);
    this.staminaDelay = 850;
    if (this.stamina <= 0) this.exhausted = true;
  }

  private setState(s: State, dur: number, clip?: string): void {
    this.state = s;
    this.stateT = 0;
    this.stateDur = dur;
    this.oneShot = clip && this.layers.has(clip) ? clip : null;
    if (this.oneShot && this.oneShot !== 'Spell_Simple_Idle_Loop') {
      this.layers.get(this.oneShot)!.action.time = 0;
    }
  }

  private beginAttack(lane: Lane, held: boolean): void {
    const chained = this.clock - this.lastAttackEnd < 0.28;
    this.chainCount = chained ? this.chainCount + 1 : 0;
    const localLane = this.isPlayer ? lane : mirrorLane(lane);
    const moves = this.weaponMode === 'fists' ? FIST_MOVES : BLADE_MOVES;
    const spec = moves[localLane];

    const unblockable = this.empowerCharges > 0;
    const empoweredMult = this.empowerCharges > 0 ? this.empowerMult : 0;
    const flameMult = this.flameCharges > 0 ? this.flameMult : 0;
    const talismanMult = this.talismanCharge ? this.talismanMult : 0;

    if (this.empowerCharges > 0) this.empowerCharges--;
    if (this.flameCharges > 0) this.flameCharges--;
    if (this.talismanCharge) this.talismanCharge = false;

    this.attack = {
      lane,
      spec,
      heavy: false,
      decided: !held,
      held,
      t: 0,
      p: 0,
      phase: 'windup',
      phaseT: 0,
      chargeT: 0,
      byAi: false,
      landed: false,
      chain: this.chainCount,
      recover: this.T.lightRecover,
      unblockable,
      empoweredMult,
      flameMult,
      talismanMult,
    };
    if (!held) this.spend(8);
    this.setState('attack', 0, spec.clip);
  }

  private speedMul(): number {
    let mul = this.telegraph;
    if (this.exhausted) mul *= 1.3;
    if (this.rootTimer > 0) mul *= 1.22;
    if (this.hasteTimer > 0) mul *= 0.76;
    return mul;
  }

  private strikeStart(a: Attack): number {
    const startup = a.decided && !a.heavy ? this.T.lightStartup : this.T.heavyStartup;
    const chainMul = !a.heavy && a.chain > 0 ? 0.9 : 1;
    return Math.max(60, startup * this.speedMul() * chainMul - this.T.strikeMs);
  }

  getParried(): void {
    this.attack = null;
    this.buffered = null;
    this.spend(26);
    this.setState('stagger', this.T.parryStagger, 'Idle_Shield_Break');
  }

  private checkClash(a: Attack): boolean {
    const f = this.foe;
    const fa = f.attack;
    if (f.state !== 'attack' || !fa || fa.phase === 'recover') return false;
    if (fa.lane !== a.lane) return false;
    if (this.pos.distanceTo(f.pos) > 3.0) return false;
    // A fighter still holding a heavy charge hasn't released their swing yet, so don't clash early
    if (fa.phase === 'windup' && fa.heavy && fa.held && fa.chargeT < f.T.maxChargeMs) return false;
    // Clash if foe is in strike OR late windup (within clashWindowMs of strike)
    const foeTimeToStrike = fa.phase === 'strike' ? 0 : f.strikeStart(fa) - fa.t;
    if (foeTimeToStrike > this.T.clashWindowMs) return false;

    const point = this.pos.clone().lerp(f.pos, 0.5).setY(a.lane === 'top' ? 1.72 : 1.26);
    const push = _v.subVectors(f.pos, this.pos).setY(0).normalize();
    f.vel.addScaledVector(push, 2.8);
    this.vel.addScaledVector(push, -2.8);

    this.attack = null;
    f.attack = null;
    this.buffered = null;
    f.buffered = null;
    this.setState('bounce', 260);
    f.setState('bounce', 260);
    this.emit({ type: 'clash', lane: a.lane, point });
    return true;
  }

  /** Consume active ward and apply its tradition-specific parry bonus (stamina/haste/solar blast). */
  triggerWard(attacker: Fighter): boolean {
    if (!this.ward) return false;
    const w = this.ward;
    this.ward = null;
    this.stamina = Math.min(100, this.stamina + (w.kind === 'bagua_deflect' ? 35 : 18));
    if (w.kind === 'bagua_deflect') {
      this.hasteTimer = Math.max(this.hasteTimer, 4.0 * w.mult);
    } else if (w.kind === 'solar_ward') {
      const blast = Math.round(12 * w.mult);
      attacker.hp = Math.max(1, attacker.hp - blast);
      attacker.vel.addScaledVector(_v.subVectors(attacker.pos, this.pos).setY(0).normalize(), 4.5);
    }
    return true;
  }

  private impact(a: Attack): void {
    const f = this.foe;
    if (this.checkClash(a)) return;

    const dist = this.pos.distanceTo(f.pos);
    const point = f.pos.clone().lerp(this.pos, 0.25).setY(a.lane === 'top' ? 1.65 : 1.24);
    if (f.dead || dist > 2.8 || f.invuln) {
      this.emit({ type: 'whiff', who: this });
      return;
    }

    // 1. Check defender's Auto-Parry Ward (Kabbalah Magen / Vedic Kavacha / Daoist Bagua)
    if (f.ward && f.state !== 'stagger' && f.state !== 'hit') {
      f.triggerWard(this);
      this.getParried();
      this.emit({ type: 'parry', who: f, target: this, lane: a.lane, point, viaWard: true });
      return;
    }

    // 2. Check defender's discrete timed block in the SAME lane
    const b = f.state === 'block' ? f.block : null;
    if (!a.unblockable && b && b.phase === 'active' && b.lane === a.lane) {
      b.consumed = true;
      const isParry = b.t <= this.T.parryWindow;
      if (isParry) {
        this.getParried();
        f.block = null;
        f.setState('idle', 0);
        f.stamina = Math.min(100, f.stamina + 18);
        this.emit({ type: 'parry', who: f, target: this, lane: a.lane, point });
        return;
      }
      // Regular timed block
      f.flash = 0.7;
      f.vel.addScaledVector(_v.subVectors(f.pos, this.pos).setY(0).normalize(), a.heavy ? 3.0 : 1.3);
      if (a.heavy) {
        f.hp = Math.max(1, f.hp - this.T.heavyChip);
        f.spend(7);
      } else {
        a.recover = this.T.blockedRecover;
        this.state = 'bounce';
      }
      // Daoist Palm Talisman sticks even through a block!
      if (a.talismanMult > 0) {
        f.stickyTalisman = { remaining: 1.2, damage: Math.round(22 * a.talismanMult), from: this };
      }
      this.emit({ type: 'block', who: this, target: f, heavy: a.heavy, lane: a.lane, point });
      return;
    }

    // 3. Clean hit!
    const charge = clamp01(a.chargeT / this.T.maxChargeMs);
    let dmg = a.heavy ? this.T.heavyDamage * (1 + charge * this.T.chargeBonus) : this.T.lightDamage;
    if (a.empoweredMult > 0) dmg *= 1 + 0.65 * a.empoweredMult;
    if (a.flameMult > 0) dmg *= 1 + 0.42 * a.flameMult;
    const finalDmg = Math.round(dmg);

    a.landed = true;
    f.takeHit(finalDmg, a.heavy || a.empoweredMult > 0, a.lane, this, a.empoweredMult > 0 ? 5.2 : undefined);

    if (a.flameMult > 0 && !f.dead) {
      f.burn = { remaining: 3.5, dps: 4.5 * a.flameMult, tickAcc: 0 };
    }
    if (a.talismanMult > 0 && !f.dead) {
      f.stickyTalisman = { remaining: 1.2, damage: Math.round(24 * a.talismanMult), from: this };
    }

    this.emit({
      type: 'hit',
      who: this,
      target: f,
      heavy: a.heavy,
      lane: a.lane,
      damage: finalDmg,
      point,
      empowered: a.empoweredMult > 0,
      unblockable: a.unblockable,
      flame: a.flameMult > 0,
    });
  }

  takeHit(damage: number, heavy: boolean, lane: Lane, from: Fighter, customKnockback?: number): void {
    const wasIncant = this.state === 'incant' ? this.incant : null;
    this.hp = Math.max(0, this.hp - damage);
    this.attack = null;
    this.block = null;
    this.incant = null;
    this.buffered = null;
    this.flash = 1;

    const kb = customKnockback ?? (heavy ? 3.8 : 1.9);
    const pushDir = _v.subVectors(this.pos, from.pos).setY(0);
    if (pushDir.lengthSq() > 1e-5) this.vel.addScaledVector(pushDir.normalize(), kb);

    if (wasIncant) {
      from.stamina = Math.min(100, from.stamina + 15);
      this.emit({
        type: 'incant_interrupt',
        who: this,
        by: from,
        def: wasIncant.def,
        point: this.pos.clone().setY(1.35),
      });
    }

    if (this.hp <= 0) {
      this.setState('dead', 1e9, 'Death01');
      this.emit({ type: 'death', who: this });
      return;
    }

    if (wasIncant) {
      this.setState('stagger', this.T.interruptStagger, 'Idle_Shield_Break');
    } else {
      this.setState('hit', heavy ? this.T.heavyHitstun : this.T.lightHitstun, lane === 'top' ? 'Hit_Head' : 'Hit_Chest');
    }
  }

  update(dt: number): void {
    const ms = dt * 1000;
    this.clock += dt;
    this.stateT += ms;
    this.flash = Math.max(0, this.flash - dt * 5);

    const T = this.T;
    const f = this.foe;

    // Cooldowns & timed buffs/debuffs
    for (let i = 0; i < 3; i++) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    if (this.ward) {
      this.ward.remaining -= dt;
      if (this.ward.remaining <= 0) this.ward = null;
    }
    this.hasteTimer = Math.max(0, this.hasteTimer - dt);
    this.rootTimer = Math.max(0, this.rootTimer - dt);
    this.slowTimer = Math.max(0, this.slowTimer - dt);

    // Vedic Burn DoT
    if (this.burn && !this.dead) {
      this.burn.remaining -= dt;
      this.burn.tickAcc += dt;
      if (this.burn.tickAcc >= 0.7) {
        this.burn.tickAcc -= 0.7;
        const tickDmg = Math.max(1, Math.round(this.burn.dps * 0.7));
        this.hp = Math.max(1, this.hp - tickDmg);
        this.flash = 0.45;
        this.emit({ type: 'burn_tick', target: this, damage: tickDmg });
      }
      if (this.burn.remaining <= 0) this.burn = null;
    }

    // Daoist Sticky Talisman delayed detonation
    if (this.stickyTalisman && !this.dead) {
      this.stickyTalisman.remaining -= dt;
      if (this.stickyTalisman.remaining <= 0) {
        const tali = this.stickyTalisman;
        this.stickyTalisman = null;
        const pt = this.pos.clone().setY(1.35);
        this.takeHit(tali.damage, true, 'top', tali.from, 3.2);
        this.emit({ type: 'talisman_detonate', target: this, from: tali.from, damage: tali.damage, point: pt });
      }
    }

    // Stamina regen
    this.staminaDelay -= ms;
    if (this.staminaDelay <= 0 && !this.dead && this.state !== 'incant') {
      this.stamina = Math.min(100, this.stamina + T.staminaRegen * dt);
    }
    if (this.exhausted && this.stamina >= 42) this.exhausted = false;

    const toFoe = _v.subVectors(f.pos, this.pos).setY(0);
    const dist = toFoe.length();
    const foeYaw = Math.atan2(toFoe.x, toFoe.z);
    let wantYaw = foeYaw;
    let turn = 11;

    switch (this.state) {
      case 'idle': {
        const mv = this.move;
        const len = Math.min(1, mv.length());
        const moveMul = this.rootTimer > 0 ? 0 : (this.exhausted ? 0.72 : 1) * (this.slowTimer > 0 ? 0.65 : 1);
        const speed = T.walkSpeed * len * moveMul;
        if (len > 0.01 && moveMul > 0) {
          this.vel.lerp(_v.copy(mv).setY(0).normalize().multiplyScalar(speed), 1 - Math.exp(-14 * dt));
        } else {
          this.vel.multiplyScalar(Math.exp(-12 * dt));
        }
        if (this.buffered) {
          const next = this.buffered;
          this.buffered = null;
          this.beginChargedAttack(next.lane, next.holdMs);
        }
        break;
      }
      case 'attack': {
        const a = this.attack!;
        const layer = this.layers.get(a.spec.clip)!;
        const clipDur = layer.action.getClip().duration;
        this.oneShot = a.spec.clip;
        turn = a.phase === 'windup' ? 9 : 3;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        a.t += ms;

        if (a.phase === 'windup') {
          if (!a.decided && a.t >= T.holdMs && performance.now() - this.pressAt >= T.holdMs) {
            a.decided = true;
            a.heavy = !this.exhausted;
            this.spend(a.heavy ? 15 : 8);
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
              this.emit({ type: 'swing', who: this, heavy: a.heavy, lane: a.lane });
              if (this.checkClash(a)) break;
            }
          }
          const shake = a.chargeT > 0 ? Math.sin(this.clock * 55) * 0.006 * clamp01(a.chargeT / T.maxChargeMs) : 0;
          layer.action.time = lerp(a.spec.f0, a.spec.fw, smooth(a.p)) * clipDur + shake;
        } else if (a.phase === 'strike') {
          a.phaseT += ms;
          const k = clamp01(a.phaseT / T.strikeMs);
          layer.action.time = lerp(a.spec.fw, a.spec.fh, k) * clipDur;
          if (dist > 1.65 && this.rootTimer <= 0) {
            this.vel.addScaledVector(toFoe.normalize(), (a.heavy ? 24 : 18) * dt);
          }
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
          layer.action.time = lerp(a.spec.fh, a.spec.fe, 1 - (1 - k) * (1 - k)) * clipDur;
          if (k >= 1) this.endAttack(a);
        }
        break;
      }
      case 'block': {
        const b = this.block!;
        this.vel.multiplyScalar(Math.exp(-12 * dt));
        b.t += ms;
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) {
          const d = l.action.getClip().duration;
          l.action.time = Math.min(d * 0.45, (b.t / Math.max(1, b.dur)) * d * 0.45);
        }
        if (b.phase === 'active' && (b.t >= b.dur || (b.consumed && b.t >= 140))) {
          b.phase = 'recover';
        }
        if (b.t >= b.dur + b.recoverDur || (b.consumed && b.t >= 200)) {
          this.block = null;
          this.setState('idle', 0);
        }
        break;
      }
      case 'incant': {
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (this.incant) {
          this.incant.t += ms;
          // AI incantations auto-complete when their channel timer finishes (unless interrupted!)
          if (this.incant.byAi && this.incant.t >= this.incant.dur) {
            // Completed by AI loop with AI quality (handled via callback or default clean)
          }
        }
        break;
      }
      case 'cast': {
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) {
          const d = l.action.getClip().duration;
          l.action.time = Math.min(d - 0.01, (this.stateT / Math.max(1, this.stateDur)) * d * 0.85);
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'bounce': {
        const a = this.attack;
        this.vel.multiplyScalar(Math.exp(-10 * dt));
        if (a) {
          const l = this.layers.get(a.spec.clip)!;
          const d = l.action.getClip().duration;
          a.phaseT += ms;
          const k = clamp01(a.phaseT / a.recover);
          l.action.time = lerp(a.spec.fh, a.spec.fw, Math.sin(k * Math.PI) * 0.6) * d;
          if (k >= 1) this.endAttack(a);
        } else if (this.stateT >= this.stateDur) {
          this.setState('idle', 0);
        }
        break;
      }
      case 'hit':
      case 'stagger': {
        this.vel.multiplyScalar(Math.exp(-7 * dt));
        turn = 4;
        if (this.oneShot) {
          const l = this.layers.get(this.oneShot)!;
          const d = l.action.getClip().duration;
          l.action.time = Math.min(
            d - 0.01,
            (this.stateT / Math.max(this.stateDur, 1)) * d * (this.state === 'stagger' ? 0.8 : 1),
          );
        }
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dodge': {
        const k = this.stateT / Math.max(1, this.stateDur);
        this.vel.copy(this.dodgeDir).multiplyScalar(T.dodgeSpeed * (1 - k * k));
        if (this.stateT >= this.stateDur) this.setState('idle', 0);
        break;
      }
      case 'dash': {
        const k = clamp01(this.stateT / Math.max(1, this.stateDur));
        this.pos.lerp(this.dashTarget, 1 - Math.exp(-18 * dt));
        this.vel.set(0, 0, 0);
        if (k >= 1) this.setState('idle', 0);
        break;
      }
      case 'dead': {
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        const l = this.oneShot ? this.layers.get(this.oneShot) : undefined;
        if (l) l.action.time = Math.min(l.action.getClip().duration - 0.02, this.stateT / 1000);
        break;
      }
    }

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
    if (!canChain) this.buffered = null;
    this.setState('idle', 0);
  }

  private animate(dt: number): void {
    const planar = Math.hypot(this.vel.x, this.vel.z);
    const os = this.oneShot && this.state !== 'idle' && this.state !== 'dodge' ? this.oneShot : null;
    const baseW = os ? 0 : 1;
    const moving = this.state === 'idle' || this.state === 'dodge' ? clamp01(planar / 1.1) : 0;
    this.moveBlend += (moving - this.moveBlend) * (1 - Math.exp(-10 * dt));

    let warp = 0;
    let sign = 1;
    if (planar > 0.2) {
      const ang = angleDelta(this.yaw, Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(ang) > Math.PI * 0.6) {
        sign = -1;
        warp = angleDelta(Math.PI, ang);
      } else {
        warp = ang;
      }
      warp = THREE.MathUtils.clamp(warp, -1.25, 1.25);
    }
    this.warp += (warp * (os ? 0 : 1) - this.warp) * (1 - Math.exp(-9 * dt));
    this.walkPhaseSign = sign;

    for (const [key, l] of this.layers) {
      let target = 0;
      if (key === os) target = 1;
      else if (key === 'lowerIdle') target = baseW * (1 - this.moveBlend);
      else if (key === 'lowerWalk') target = baseW * this.moveBlend;
      else if (key === 'idle') target = baseW * (1 - this.moveBlend * 0.4);
      l.target = target;
      const rate = key === os || os ? 26 : 16;
      l.w += (target - l.w) * (1 - Math.exp(-rate * dt));
      if (l.w < 0.002 && target === 0) l.w = 0;
      l.action.setEffectiveWeight(l.w);
    }

    const walk = this.layers.get('lowerWalk')!.action;
    walk.timeScale = this.walkPhaseSign * Math.max(0.5, planar / 1.5);
    this.mixer.update(dt);

    // Subtle torso twist toward active block lane
    let twistTarget = 0;
    if (this.state === 'block' && this.block) {
      const localLane = this.isPlayer ? this.block.lane : mirrorLane(this.block.lane);
      twistTarget = localLane === 'left' ? 0.35 : localLane === 'right' ? -0.35 : 0;
    }
    this.twist += (twistTarget - this.twist) * (1 - Math.exp(-18 * dt));
    if (this.hips && this.spine) {
      if (Math.abs(this.warp) > 0.01) rotateWorldY(this.hips, this.warp);
      if (Math.abs(this.twist - this.warp) > 0.005) rotateWorldY(this.spine, this.twist - this.warp);
    }

    for (const m of this.tints) m.emissive.setScalar(this.flash * 0.6);
  }
}
