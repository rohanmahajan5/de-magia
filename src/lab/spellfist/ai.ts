import * as THREE from 'three';
import { classifyQuality, type IncantSlot } from './incantations';
import { LANES, type Lane } from './fx';
import type { Fighter } from './fighter';
import type { AiLevel } from './tuning';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/**
 * Drives a Fighter through the exact same transient three-lane + incantation rules as the player:
 * discrete lane attacks, timed lane blocks/parries, same-lane clashes, and interruptible incantations.
 */
export class SpellfistAI {
  level: AiLevel;
  private me: Fighter;
  private attackIn = 1.8;
  private incantIn = 5.5;
  private strafe = 1;
  private strafeIn = 1.2;
  private seen: unknown = null;
  private reactAt = Infinity;
  private plan: 'block' | 'parry' | 'clash' | 'dodge' | 'none' = 'none';
  private clock = 0;
  passive = false;

  constructor(me: Fighter, level: AiLevel) {
    this.me = me;
    this.level = level;
  }

  reset(): void {
    this.attackIn = rnd(1.3, 2.2);
    this.incantIn = rnd(this.level.incantGap[0], this.level.incantGap[1]);
    this.seen = null;
    this.plan = 'none';
  }

  update(dt: number): void {
    const me = this.me;
    const foe = me.foe;
    const L = this.level;
    this.clock += dt * 1000;
    me.move.set(0, 0, 0);

    if (me.dead || foe.dead) return;

    // Complete AI's own incantation once its visible channel finishes (if not interrupted!)
    if (me.state === 'incant' && me.incant && me.incant.byAi) {
      if (me.incant.t >= me.incant.dur) {
        const q = classifyQuality(Math.min(0.95, Math.max(0.35, (L.incantQuality - 0.65) / 0.7)));
        me.completeIncant(q.tier, L.incantQuality);
      }
      return;
    }

    const to = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = to.length();
    if (dist > 1e-4) to.divideScalar(dist);
    const side = new THREE.Vector3(to.z, 0, -to.x);

    // Footwork: hold ~2.1m, circle, or rush in when player is incanting
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafeIn = rnd(1.1, 2.6);
      this.strafe = pick([-1, 0, 1]);
    }
    const rushInterrupt = !this.passive && foe.state === 'incant' && Math.random() < L.interruptChance;
    if (rushInterrupt || dist > 2.45) me.move.copy(to);
    else if (dist < 1.55) me.move.copy(to).multiplyScalar(-1);
    else me.move.copy(side).multiplyScalar(this.strafe * 0.72);

    // ---- Defence: react to an incoming attack in a lane ----
    const fa = foe.state === 'attack' ? foe.attack : null;
    const threat = fa && fa.phase !== 'recover' && dist < 3.4 ? fa : null;
    if (threat) {
      if (this.seen !== threat) {
        this.seen = threat;
        this.reactAt = this.clock + L.react * rnd(0.85, 1.2);
        const r = Math.random();
        if (threat.unblockable) {
          this.plan = r < L.block ? 'dodge' : 'none';
        } else if (r < L.parry) {
          this.plan = 'parry';
        } else if (r < L.parry + L.block) {
          this.plan = 'block';
        } else if (r < L.parry + L.block + L.clash && !this.passive) {
          this.plan = 'clash';
        } else {
          this.plan = 'none';
        }
      }
      if (this.clock >= this.reactAt && me.state === 'idle' && !me.ward) {
        const impact = foe.impactIn();
        if (this.plan === 'dodge' && impact < 280) {
          me.dodge(side.clone().multiplyScalar(this.strafe || 1));
          this.plan = 'none';
        } else if (this.plan === 'parry' && impact <= me.T.parryWindow * 0.78) {
          me.throwBlock(threat.lane);
          this.plan = 'none';
        } else if (this.plan === 'block' && impact > me.T.parryWindow + 15 && impact <= me.T.blockActiveMs * 0.85) {
          me.throwBlock(threat.lane);
          this.plan = 'none';
        } else if (this.plan === 'clash' && impact <= me.T.lightStartup * me.telegraph + 60) {
          me.startAttack(threat.lane, false);
          this.plan = 'none';
        }
      }
      return;
    }
    this.seen = null;

    if (me.state !== 'idle' || this.passive) return;

    // ---- Interrupt player's incantation ----
    if (foe.state === 'incant') {
      if (dist <= 2.75 && !me.exhausted) {
        me.startAttack(pick(LANES), false);
        this.attackIn = rnd(0.6, 1.1);
        return;
      }
      // Vedic AI can snipe an incanting player from range with Chakra Astra!
      if (me.tradition === 'vedic' && dist > 2.8 && me.cooldowns[1] <= 0 && !me.exhausted) {
        me.startIncant(1, true);
        this.incantIn = rnd(L.incantGap[0], L.incantGap[1]);
        return;
      }
    }

    // ---- AI's own incantations (visible tell the player can interrupt!) ----
    this.incantIn -= dt;
    if (this.incantIn <= 0 && !me.exhausted && (dist > 2.2 || foe.state === 'stagger')) {
      const slot = this.pickIncantSlot(dist);
      if (slot !== null && me.startIncant(slot, true)) {
        this.incantIn = rnd(L.incantGap[0], L.incantGap[1]);
        return;
      }
      this.incantIn = 1.2;
    }

    // ---- Melee offence ----
    this.attackIn -= dt;
    const punish = foe.state === 'stagger' || (foe.state === 'block' && foe.block?.phase === 'recover');
    if (punish && dist < 2.7 && this.attackIn > 0.15) this.attackIn = 0.08;
    if (this.attackIn > 0 || dist > 2.75 || me.exhausted) return;

    this.attackIn = rnd(L.gap[0], L.gap[1]);
    const lane: Lane = pick(LANES);
    const heavy = foe.state === 'stagger' || me.empowerCharges > 0 || Math.random() < 0.34;
    me.startAttack(lane, heavy, heavy ? rnd(0, me.T.maxChargeMs * 0.45) : 0);
    if (!heavy && Math.random() < 0.42) this.attackIn = 0.08;
  }

  private pickIncantSlot(dist: number): IncantSlot | null {
    const me = this.me;
    const avail: IncantSlot[] = ([0, 1, 2] as IncantSlot[]).filter((s) => me.cooldowns[s] <= 0);
    if (!avail.length) return null;
    if (!me.ward && me.hp < 70 && avail.includes(2) && Math.random() < 0.55) return 2;
    if (dist > 2.6 && avail.includes(1) && Math.random() < 0.65) return 1;
    if (avail.includes(0) && me.empowerCharges === 0 && me.flameCharges === 0 && !me.talismanCharge) return 0;
    return pick(avail);
  }
}
