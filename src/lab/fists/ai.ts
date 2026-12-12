import * as THREE from 'three';
import { DIRS, mirror, type Attack, type Bolt, type Dir, type Fighter } from './fighter';
import type { AiLevel } from './tuning';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/**
 * Opponent AI. It only ever calls the same discrete inputs the player has: an attack into a lane, a timed
 * block into a lane, a grab, a dodge, the tradition art. It reads the player's attack lane from the lane
 * itself, with a reaction delay and a chance of misreading, and has to time its block like the player.
 */
export class FistAI {
  level: AiLevel;
  passive = false;
  private nextAttack = 1.2;
  private strafe = 1;
  private strafeT = 0;
  private range = 1.75;
  private seen: Attack | Bolt | null = null;
  private plan: { at: number; act: () => void } | null = null;
  private feintAt = -1;
  private feintInto: 'grab' | 'block' = 'grab';
  private kneeAt = -1;
  private techAt = -1;
  private grabSeen = false;
  private chainAt = -1;
  private chainLane: Dir = 'top';
  private t = 0;

  constructor(readonly me: Fighter, level: AiLevel) {
    this.level = level;
  }

  reset(): void {
    this.nextAttack = rand(0.8, 1.6);
    this.plan = null;
    this.seen = null;
    this.feintAt = -1;
    this.kneeAt = -1;
    this.techAt = -1;
    this.chainAt = -1;
  }

  private laneGuess(trueLane: Dir): Dir {
    // the lane as I must block it, in my own frame
    const right = mirror(trueLane);
    if (Math.random() < this.level.read) return right;
    return pick(DIRS.filter((d) => d !== right));
  }

  /** decide how to answer an incoming strike that lands in `impactIn` ms */
  private answer(lane: Dir, impactIn: number, heavy: boolean, isBolt: boolean): void {
    const L = this.level;
    const me = this.me;
    const T = me.T;
    const delay = L.react * rand(0.85, 1.2);
    if (heavy && !isBolt && Math.random() < L.dodge) {
      const at = this.t + Math.max(delay, impactIn - rand(120, 200)) / 1000;
      this.plan = {
        at,
        act: () => {
          const f = me.foe;
          const toFoe = new THREE.Vector3().subVectors(f.pos, me.pos).setY(0).normalize();
          const side = new THREE.Vector3(toFoe.z, 0, -toFoe.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
          me.dodge(side.addScaledVector(toFoe, -0.3));
        },
      };
      return;
    }
    if (Math.random() > L.block) return;
    const lane2 = this.laneGuess(lane);
    // age of my block window when the strike arrives: young enough is a parry
    const age = Math.random() < L.parry ? rand(20, T.parryMs - 20) : rand(T.parryMs + 20, T.blockActive - 40);
    let pressIn = impactIn - T.blockStartup - age;
    if (pressIn < delay) {
      // too slow to place the block where it wanted; reacting late lands either in the parry window or after
      // impact, and only a skilled fighter turns that into a parry instead of a flinch
      pressIn = delay;
      const late = impactIn - T.blockStartup - pressIn;
      if (late < 0) return;
      if (late < T.parryMs && Math.random() > L.parry) pressIn = impactIn - T.blockStartup + rand(10, 60);
    }
    this.plan = { at: this.t + pressIn / 1000, act: () => me.pressBlock(lane2) };
  }

  update(dt: number): void {
    const me = this.me;
    const f = me.foe;
    const L = this.level;
    this.t += dt;
    const toFoe = new THREE.Vector3().subVectors(f.pos, me.pos).setY(0);
    const dist = toFoe.length();
    toFoe.normalize();
    const side = new THREE.Vector3(toFoe.z, 0, -toFoe.x);
    me.move.set(0, 0, 0);
    if (me.dead || f.dead) return;

    // ---------- footwork ----------
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafe = Math.random() < 0.3 ? 0 : Math.random() < 0.5 ? 1 : -1;
      this.strafeT = rand(0.7, 1.8);
      this.range = rand(1.55, 2.05);
    }
    if (me.state === 'idle' || me.state === 'block') {
      const gap = dist - this.range;
      me.move.addScaledVector(toFoe, THREE.MathUtils.clamp(gap * 1.4, -0.8, 1));
      me.move.addScaledVector(side, this.strafe * 0.45);
    }

    // ---------- held in a grab: try to break it ----------
    if (me.state === 'held') {
      if (this.techAt < 0) this.techAt = Math.random() < L.tech ? this.t + (L.react * rand(0.7, 1.05)) / 1000 : 1e9;
      if (this.t >= this.techAt) {
        me.pressGrab();
        this.techAt = 1e9;
      }
      return;
    }
    this.techAt = -1;

    // ---------- holding the opponent: knee or throw ----------
    if (me.state === 'grab' && me.grabPhase === 'hold') {
      if (this.kneeAt < 0) {
        me.throwLane = pick(DIRS);
        this.kneeAt = Math.random() < 0.45 ? this.t + rand(0.12, 0.35) : 1e9;
      }
      if (this.t >= this.kneeAt) {
        me.pressAttack();
        me.releaseAttack();
        this.kneeAt = 1e9;
      }
      return;
    }
    this.kneeAt = -1;

    // ---------- answer what is coming down the lanes ----------
    const a = f.state === 'attack' ? f.attack : null;
    if (a && a.phase !== 'recover' && a !== this.seen) {
      this.seen = a;
      this.plan = null;
      // a kick is only told apart from a punch once the button has been held; read it as that by then
      const heavy = a.decided ? a.heavy : f.T.heavyStartup - a.t > 400;
      if (me.state === 'idle' || me.state === 'attack') this.answer(a.lane, f.impactIn(), heavy, false);
    } else if (a && a === this.seen && a.decided && a.heavy && this.plan === null && me.state === 'idle' && a.phase === 'windup' && Math.random() < dt * 2) {
      // a kick still winding up: a second look
      this.answer(a.lane, f.impactIn(), true, false);
    }
    for (const b of f.bolts) {
      if (b === this.seen) continue;
      this.seen = b;
      this.answer(b.lane, f.boltImpactIn(b), false, true);
    }
    if (f.state === 'grab' && f.grabPhase === 'lunge' && !this.grabSeen) {
      this.grabSeen = true;
      const left = f.T.grabStartup - f.stateT - L.react * rand(0.85, 1.2);
      if (left > 40 && Math.random() < L.block) {
        // jab the grabber as they reach, or step back out of it
        if (Math.random() < 0.55 && me.state === 'idle' && !this.passive) me.startAttack(pick(DIRS), false);
        else me.dodge(toFoe.clone().multiplyScalar(-1));
      }
    }
    if (f.state !== 'grab') this.grabSeen = false;

    if (this.plan && this.t >= this.plan.at) {
      const p = this.plan;
      this.plan = null;
      p.act();
    }

    // ---------- feints: a kick that becomes a grab or a block ----------
    if (this.feintAt > 0 && me.state === 'attack' && me.attack?.heavy && me.attack.phase === 'windup' && me.attack.t >= this.feintAt) {
      this.feintAt = -1;
      if (this.feintInto === 'grab') me.pressGrab();
      else me.pressBlock(pick(DIRS));
    }
    if (me.state !== 'attack') this.feintAt = -1;

    if (this.chainAt > 0 && this.t >= this.chainAt) {
      this.chainAt = -1;
      if (me.state === 'attack') {
        me.pressAttack();
        me.aimAttack(this.chainLane);
        me.releaseAttack();
      }
    }

    if (this.passive) return;

    // ---------- art ----------
    if (me.focusReady && me.state === 'idle' && dist < 4 && f.state !== 'attack' && Math.random() < dt * 0.8) {
      me.castArt(pick(DIRS));
      return;
    }

    // ---------- counter after a slip ----------
    if (me.counterReady && me.state === 'idle' && dist < me.T.punchReach + 0.4) {
      me.startAttack(pick(DIRS), false);
      return;
    }

    // ---------- offence ----------
    this.nextAttack -= dt;
    if (this.nextAttack > 0 || me.state !== 'idle' || this.plan) return;
    if (f.state === 'attack' && f.attack && f.attack.phase !== 'recover' && Math.random() < 0.7) return;
    // aim at the lane the player has blocked least lately (their blocks are in their frame; mine mirror them)
    const habit = DIRS.map((d) => ({ d, w: 1 / (1 + f.blockHabit[mirror(d)]) + Math.random() * 0.6 }));
    habit.sort((x, y) => y.w - x.w);
    const lane = habit[0].d;
    const punished = f.state === 'stagger' || f.state === 'down' || (f.state === 'attack' && f.attack?.whiffed);
    const r = Math.random();
    if (dist < me.T.grabReach + 0.15 && (r < L.grab || (f.state === 'block' && r < 0.5))) {
      me.pressGrab();
    } else if (dist < me.T.kickReach - 0.1 && (r < 0.35 || (punished && r < 0.6))) {
      if (Math.random() < L.feint * 0.5) me.startAttack(null, true, rand(300, 650)); // charge, then let go in the centre: a feint
      else if (me.startAttack(lane, !me.exhausted) && Math.random() < L.feint) {
        this.feintAt = rand(120, me.T.kickFlight - 200);
        this.feintInto = Math.random() < 0.6 ? 'grab' : 'block';
      }
    } else if (dist < me.T.punchReach) {
      me.startAttack(lane, false);
      // sometimes chain a second punch into another lane
      if (Math.random() < 0.35) {
        this.chainLane = pick(DIRS.filter((d) => d !== lane));
        this.chainAt = this.t + (me.T.lightStartup + 220) / 1000;
      }
    } else return;
    this.nextAttack = rand(L.gap[0], L.gap[1]) * (punished ? 0.5 : 1);
  }
}
