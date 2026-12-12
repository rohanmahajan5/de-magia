import * as THREE from 'three';
import { DIRS, mirror, type Dir, type Fighter } from './fighter';
import type { AiLevel } from './tuning';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/** Drives a Fighter through the same inputs the player has: stance, guard side, light, heavy (hold/release), feint, guard break. */
export class DuelAI {
  level: AiLevel;
  private me: Fighter;
  private attackIn = 2;
  private guardIn = 1;
  private strafe = 1;
  private strafeIn = 1;
  /** the incoming attack it has already made a decision about */
  private seen: unknown = null;
  private seenDir: Dir | null = null;
  private reactAt = Infinity;
  private plan: 'block' | 'parry' | 'none' = 'none';
  private feintAt = Infinity;
  private followUp: Dir | null = null;
  private clock = 0;
  passive = false;

  constructor(me: Fighter, level: AiLevel) {
    this.me = me;
    this.level = level;
  }

  reset(): void {
    this.attackIn = rnd(1.4, 2.4);
    this.seen = null;
    this.feintAt = Infinity;
    this.followUp = null;
  }

  update(dt: number): void {
    const me = this.me;
    const foe = me.foe;
    const L = this.level;
    this.clock += dt * 1000;
    me.move.set(0, 0, 0);
    if (me.dead || foe.dead) {
      me.setStance(false);
      return;
    }
    me.setStance(true);

    const to = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = to.length();
    to.normalize();
    const side = new THREE.Vector3(to.z, 0, -to.x);

    // footwork: hold ~2.1 m, circle
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafeIn = rnd(1.2, 3);
      this.strafe = pick([-1, 0, 1]);
    }
    if (dist > 2.5) me.move.copy(to);
    else if (dist < 1.6) me.move.copy(to).multiplyScalar(-1);
    else me.move.copy(side).multiplyScalar(this.strafe * 0.7);

    // ---- defence: react to the player's wind-up ----
    const fa = foe.state === 'attack' ? foe.attack : null;
    const threat = fa && fa.phase !== 'recover' && dist < 3.4 ? fa : null;
    if (threat) {
      const dir = mirror(threat.dir);
      if (this.seen !== threat) {
        this.seen = threat;
        this.seenDir = dir;
        this.reactAt = this.clock + L.react * rnd(0.85, 1.25);
        const r = Math.random();
        this.plan = r < L.parry ? 'parry' : r < L.parry + L.block ? 'block' : 'none';
      } else if (this.seenDir !== dir) {
        // the attacker switched sides mid wind-up
        this.seenDir = dir;
        if (Math.random() < L.feintFooled) this.plan = 'none';
        else this.reactAt = this.clock + L.react * 0.7;
      }
      if (this.clock >= this.reactAt && me.state === 'idle') {
        if (this.plan === 'block' || (this.plan === 'parry' && threat.free)) me.setGuard(dir);
        else if (this.plan === 'parry') {
          me.setGuard(dir);
          if (!threat.decided || !threat.heavy || foe.impactIn() < me.T.parryWindow + 250) {
            const lead = Math.max(me.T.holdMs + 20, foe.impactIn() - me.T.parryWindow * 0.5);
            me.startAttack(true);
            me.aiRelease = lead;
            this.plan = 'none';
          }
        }
      }
      return;
    }
    this.seen = null;

    // ---- its own feint: let go of a heavy mid wind-up, then come from another side ----
    if (me.state === 'attack' && me.attack && this.clock >= this.feintAt) {
      this.feintAt = Infinity;
      if (me.feint()) {
        this.followUp = pick(DIRS.filter((d) => d !== me.guard));
        this.attackIn = 0.12;
      }
    }
    if (me.state !== 'idle' || this.passive) return;

    // idle guard changes
    this.guardIn -= dt;
    if (this.guardIn <= 0) {
      this.guardIn = rnd(0.9, 2.6);
      me.setGuard(pick(DIRS));
    }

    // ---- offence ----
    this.attackIn -= dt;
    const punish = foe.state === 'stagger' || (foe.state === 'attack' && foe.attack?.phase === 'recover' && foe.stateT > 0);
    if (punish && dist < 2.7 && this.attackIn > 0.15 && Math.random() < dt * 6 * (1 - L.feintFooled * 0.6)) this.attackIn = 0.05;
    if (this.attackIn > 0 || dist > 2.7 || me.exhausted) return;

    this.attackIn = rnd(L.gap[0], L.gap[1]);
    if (this.followUp) {
      me.setGuard(this.followUp);
      this.followUp = null;
      me.startAttack(false);
      return;
    }
    if (foe.stance && foe.state === 'idle' && (foe.blocksInRow >= 2 || Math.random() < L.guardBreak * 0.5) && Math.random() < L.guardBreak * 2.2) {
      me.guardBreak();
      return;
    }
    // prefer the side the player is not guarding
    const open = DIRS.filter((d) => mirror(d) !== foe.guardEff);
    me.setGuard(Math.random() < 0.45 + (1 - L.feintFooled) * 0.4 ? pick(open) : pick(DIRS));
    const heavy = foe.state === 'stagger' || Math.random() < 0.38;
    me.startAttack(heavy, heavy ? rnd(0, me.T.maxChargeMs * 0.5) : 0);
    if (heavy && foe.state !== 'stagger' && Math.random() < L.feint) this.feintAt = this.clock + me.T.heavyStartup * me.telegraph * rnd(0.45, 0.7);
    else if (!heavy && Math.random() < 0.45) this.attackIn = 0.05; // chain a second light
  }
}
