import * as THREE from 'three';
import { DIRS, mirror, type Dir, type Fighter } from './fighter';
import { TRADITIONS } from './traditions';
import type { AiLevel } from './tuning';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/**
 * Drives a Fighter under the exact same transient 3-lane rules as the player:
 * no standing guard; discrete lane attacks, timed lane blocks/parries, feints,
 * guard breaks, counter-GBs, and magic imbues.
 */
export class DuelAI {
  level: AiLevel;
  private me: Fighter;
  private attackIn = 1.6;
  private strafe = 1;
  private strafeIn = 1;

  /** Incoming player attack currently being read */
  private seenAtk: unknown = null;
  private seenDir: Dir | null = null;
  private reactAt = Infinity;
  private plan: 'block' | 'parry' | 'none' = 'none';
  private fooledDir: Dir | null = null;
  private fooledAt = Infinity;

  /** Incoming player GB tracking */
  private seenGb = false;
  private cgbAt = Infinity;

  /** Own offense & mixup state */
  private feintAt = Infinity;
  private followUp: { kind: 'light'; dir: Dir } | { kind: 'gb' } | null = null;
  private lastMyDir: Dir | null = null;
  private chainLeft = 0;

  /** Direction reading: remembers player's recent attack & block lanes (in player's local coords) */
  private playerAtkHist: Dir[] = [];
  private playerBlkHist: Dir[] = [];
  private lastTrackedBlk: unknown = null;

  private clock = 0;
  passive = false;

  constructor(me: Fighter, level: AiLevel) {
    this.me = me;
    this.level = level;
  }

  reset(): void {
    this.attackIn = rnd(1.1, 2.0);
    this.seenAtk = null;
    this.seenDir = null;
    this.plan = 'none';
    this.fooledDir = null;
    this.fooledAt = Infinity;
    this.seenGb = false;
    this.cgbAt = Infinity;
    this.feintAt = Infinity;
    this.followUp = null;
    this.lastMyDir = null;
    this.chainLeft = 0;
    this.playerAtkHist = [];
    this.playerBlkHist = [];
    this.lastTrackedBlk = null;
  }

  private pushHist(arr: Dir[], d: Dir): void {
    arr.push(d);
    if (arr.length > 8) arr.shift();
  }

  /** Fraction (0..1) of recent actions in `arr` that used `d`. */
  private freq(arr: Dir[], d: Dir): number {
    if (arr.length === 0) return 0;
    let c = 0;
    for (const x of arr) if (x === d) c++;
    return c / arr.length;
  }

  /** Pick an offensive lane that mixes away from our last lane and avoids the player's most-blocked lane. */
  pickAttackLane(avoid?: Dir | null): Dir {
    const weights = DIRS.map((d) => {
      let w = 1.0;
      if (d === this.lastMyDir) w *= 0.25; // strongly mix directions
      if (avoid && d === avoid) w *= 0.1;
      // Player blocks in mirror(d) to stop our attack in d
      const playerBlkRate = this.freq(this.playerBlkHist, mirror(d));
      w *= Math.max(0.2, 1.15 - playerBlkRate * 1.1);
      return w;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < DIRS.length; i++) {
      r -= weights[i];
      if (r <= 0) return DIRS[i];
    }
    return pick(DIRS);
  }

  update(dt: number): void {
    const me = this.me;
    const foe = me.foe;
    const L = this.level;
    this.clock += dt * 1000;
    me.move.set(0, 0, 0);
    if (me.dead || foe.dead) return;

    // Record player's discrete blocks for habit reading
    if (foe.state === 'block' && foe.block && foe.block !== this.lastTrackedBlk) {
      this.lastTrackedBlk = foe.block;
      this.pushHist(this.playerBlkHist, foe.block.dir);
    }

    const to = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = to.length();
    if (dist > 1e-4) to.divideScalar(dist);
    const side = new THREE.Vector3(to.z, 0, -to.x);

    // Footwork: maintain ~2.1 m duel spacing and circle
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafeIn = rnd(1.1, 2.8);
      this.strafe = pick([-1, 0, 1]);
    }
    const wantDist = me.tradition === 'vedic' && me.isImbued ? 3.1 : 2.1;
    if (dist > wantDist + 0.4) me.move.copy(to);
    else if (dist < 1.55) me.move.copy(to).multiplyScalar(-1);
    else me.move.copy(side).multiplyScalar(this.strafe * 0.72);

    // ---- Counter Guard Break (tech) ----
    if (me.gbVulnerableT > 0 && !this.seenGb) {
      this.seenGb = true;
      if (Math.random() < L.cgb) {
        this.cgbAt = this.clock + rnd(40, Math.max(50, me.T.cgbWindowMs * 0.75));
      } else {
        this.cgbAt = Infinity;
      }
    }
    if (me.gbVulnerableT > 0 && this.clock >= this.cgbAt) {
      this.cgbAt = Infinity;
      me.guardBreak();
      return;
    }
    if (me.gbVulnerableT <= 0 && foe.state !== 'gb') this.seenGb = false;

    // ---- Feint bait follow-through (fooled AI still whiffs a block into the feinted lane!) ----
    if (this.fooledDir && this.clock >= this.fooledAt && me.state === 'idle') {
      const d = this.fooledDir;
      this.fooledDir = null;
      this.fooledAt = Infinity;
      me.throwBlock(d);
      return;
    }

    // ---- Defense: read incoming player attack in a lane ----
    const fa = foe.state === 'attack' ? foe.attack : null;
    const foeReach = 2.9 + (fa?.imbued ? TRADITIONS[fa.imbued].extraReach : 0);
    const threat = fa && fa.phase !== 'recover' && dist < foeReach + 0.6 ? fa : null;

    if (threat) {
      const defDir = mirror(threat.dir);
      if (this.seenAtk !== threat) {
        this.seenAtk = threat;
        this.seenDir = defDir;
        this.fooledDir = null;
        this.pushHist(this.playerAtkHist, threat.dir);

        // Habit bonus: if player keeps attacking from the same lane, AI reads it faster and parries more
        const habit = this.freq(this.playerAtkHist, threat.dir);
        const speedBonus = habit > 0.5 ? 0.78 : 1.0;
        const parryChance = Math.min(0.65, L.parry + (habit > 0.5 ? 0.14 : 0));
        const blockChance = Math.min(0.95, L.block + (habit > 0.5 ? 0.1 : 0));

        this.reactAt = this.clock + L.react * speedBonus * rnd(0.85, 1.2);
        const r = Math.random();
        this.plan = r < parryChance ? 'parry' : r < parryChance + blockChance ? 'block' : 'none';
      }

      if (this.clock >= this.reactAt && me.state === 'idle') {
        const imp = foe.impactIn();
        if (this.plan === 'parry' && imp <= me.T.parryWindow * 0.85) {
          me.throwBlock(defDir);
          this.plan = 'none';
          return;
        } else if (this.plan === 'block' && imp <= me.T.blockActiveMs * 0.82) {
          me.throwBlock(defDir, false);
          this.plan = 'none';
          return;
        }
      }
      return;
    } else if (this.seenAtk !== null) {
      // The player's attack disappeared before landing — was it a feint?
      if (this.seenDir && this.plan !== 'none' && foe.state === 'idle' && Math.random() < L.feintFooled) {
        // Fooled by feint: throw a whiffed block into that lane shortly
        this.fooledDir = this.seenDir;
        this.fooledAt = this.clock + rnd(40, 110);
      }
      this.seenAtk = null;
      this.seenDir = null;
      this.plan = 'none';
    }

    // ---- Own feint mid heavy wind-up ----
    if (me.state === 'attack' && me.attack && this.clock >= this.feintAt) {
      this.feintAt = Infinity;
      const feintedDir = me.attack.dir;
      if (me.feint()) {
        // Mix between feint -> Guard Break (catches block) and feint -> opposite-lane light
        if (Math.random() < 0.42 && dist < 2.4) {
          this.followUp = { kind: 'gb' };
        } else {
          this.followUp = { kind: 'light', dir: this.pickAttackLane(feintedDir) };
        }
        this.attackIn = 0.08;
      }
    }

    if (me.state !== 'idle' || this.passive) return;

    // ---- Offense ----
    this.attackIn -= dt;
    const punish =
      foe.state === 'stagger' ||
      (foe.state === 'block' && foe.block?.phase === 'recover') ||
      (foe.state === 'attack' && foe.attack?.phase === 'recover');
    if (punish && dist < 2.75 && this.attackIn > 0.12 && Math.random() < dt * 7) {
      this.attackIn = 0.04;
    }

    const maxAttackDist = me.tradition === 'vedic' && (me.isImbued || me.mana >= 35) ? 3.65 : 2.65;
    if (this.attackIn > 0 || dist > maxAttackDist || me.exhausted) return;

    // Execute queued feint follow-up
    if (this.followUp) {
      const fu = this.followUp;
      this.followUp = null;
      this.attackIn = rnd(L.gap[0], L.gap[1]);
      if (fu.kind === 'gb') {
        me.guardBreak();
      } else {
        this.lastMyDir = fu.dir;
        me.startAttack(fu.dir, false);
      }
      return;
    }

    // Chain follow-up in a DIFFERENT lane
    if (this.chainLeft > 0 && dist < 2.65) {
      this.chainLeft--;
      const dir = this.pickAttackLane(this.lastMyDir);
      this.lastMyDir = dir;
      const heavyFinisher = this.chainLeft === 0 && Math.random() < 0.35;
      me.startAttack(dir, heavyFinisher, heavyFinisher ? rnd(0, me.T.maxChargeMs * 0.4) : 0);
      if (heavyFinisher && Math.random() < L.feint) {
        this.feintAt = this.clock + me.T.heavyStartup * me.telegraph * rnd(0.45, 0.68);
      }
      this.attackIn = this.chainLeft > 0 ? 0.06 : rnd(L.gap[0], L.gap[1]);
      return;
    }

    this.attackIn = rnd(L.gap[0], L.gap[1]);

    // Guard break if player is actively blocking or blocking repeatedly
    if (
      dist < 2.25 &&
      (foe.state === 'block' || foe.blocksInRow >= 2 || Math.random() < L.guardBreak * 0.45) &&
      Math.random() < L.guardBreak * 2.1
    ) {
      me.guardBreak();
      return;
    }

    // Optionally imbue with tradition magic when mana is available
    const spec = TRADITIONS[me.tradition];
    const wantVedicRange = me.tradition === 'vedic' && dist > 2.65;
    if ((wantVedicRange || Math.random() < L.imbue) && !me.isImbued && me.mana >= spec.manaCost) {
      me.armImbue();
    }

    const dir = this.pickAttackLane();
    this.lastMyDir = dir;
    const heavy = foe.state === 'stagger' || Math.random() < 0.38;
    me.startAttack(dir, heavy, heavy ? rnd(0, me.T.maxChargeMs * 0.5) : 0);

    if (heavy && foe.state !== 'stagger' && Math.random() < L.feint) {
      this.feintAt = this.clock + me.T.heavyStartup * me.telegraph * rnd(0.42, 0.68);
    } else if (!heavy && Math.random() < 0.5) {
      this.chainLeft = Math.min(me.T.chainMax - 1, Math.random() < 0.35 ? 2 : 1);
      this.attackIn = 0.05;
    }
  }
}
