import * as THREE from 'three';
import { LANES, otherLane, type Lane } from './matrix';
import type { LaneFighter } from './fighter';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

export interface LaneAiConfig {
  id: string;
  label: string;
  reactMs: number;
  parryChance: number;
  blockChance: number;
  clashChance: number;
  wrongLaneChance: number;
  attackGap: [number, number];
}

export const AI_PRESETS: LaneAiConfig[] = [
  { id: 'novice', label: 'Novice', reactMs: 360, parryChance: 0.08, blockChance: 0.35, clashChance: 0.1, wrongLaneChance: 0.25, attackGap: [1.8, 3.0] },
  { id: 'duelist', label: 'Duelist', reactMs: 240, parryChance: 0.22, blockChance: 0.45, clashChance: 0.16, wrongLaneChance: 0.12, attackGap: [1.1, 2.2] },
  { id: 'master', label: 'Master', reactMs: 170, parryChance: 0.38, blockChance: 0.42, clashChance: 0.18, wrongLaneChance: 0.05, attackGap: [0.8, 1.5] },
];

/**
 * AI opponent playing by the exact same transient three-lane rules:
 * no standing guard, discrete timed blocks, and charged directional attacks.
 */
export class LaneAI {
  cfg: LaneAiConfig;
  passive = false;
  private me: LaneFighter;
  private clockMs = 0;
  private attackIn = 1.6;
  private strafe = 1;
  private strafeIn = 1.5;
  private chargeReleaseAt = Infinity;
  private seenThreat: unknown = null;
  private reactAt = Infinity;
  private defensePlan: 'parry' | 'block' | 'wrong' | 'clash' | 'none' = 'none';

  constructor(me: LaneFighter, cfg: LaneAiConfig) {
    this.me = me;
    this.cfg = cfg;
  }

  reset(): void {
    this.attackIn = rnd(1.1, 2.0);
    this.chargeReleaseAt = Infinity;
    this.seenThreat = null;
    this.reactAt = Infinity;
    this.defensePlan = 'none';
  }

  update(dt: number): void {
    const me = this.me;
    const foe = me.foe;
    this.clockMs += dt * 1000;
    me.move.set(0, 0, 0);
    if (me.dead || foe.dead || me.state === 'paired' || me.state === 'stagger') return;

    const to = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = to.length();
    if (dist > 1e-4) to.normalize();
    const side = new THREE.Vector3(to.z, 0, -to.x);

    // Footwork: maintain ~1.95 m duel spacing
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafeIn = rnd(1.0, 2.4);
      this.strafe = pick([-1, 0, 1]);
    }
    if (dist > 2.3) me.move.copy(to);
    else if (dist < 1.55) me.move.copy(to).multiplyScalar(-1);
    else me.move.copy(side).multiplyScalar(this.strafe * 0.65);

    // Release own charged attack when timer completes
    if (me.state === 'charge' && this.clockMs >= this.chargeReleaseAt) {
      this.chargeReleaseAt = Infinity;
      me.releaseCharge();
      return;
    }

    // React to player's incoming strike or committed lane charge
    const incomingLane: Lane | null =
      foe.state === 'strike' && foe.strike && !foe.strike.resolved
        ? foe.strike.lane
        : foe.state === 'charge' && foe.charge?.lane && foe.charge.chargeMs > 180
          ? foe.charge.lane
          : null;
    const threatObj = foe.strike ?? foe.charge;

    if (incomingLane && threatObj && dist < 3.0) {
      if (this.seenThreat !== threatObj) {
        this.seenThreat = threatObj;
        this.reactAt = this.clockMs + this.cfg.reactMs * rnd(0.75, 1.15);
        const r = Math.random();
        if (r < this.cfg.parryChance) this.defensePlan = 'parry';
        else if (r < this.cfg.parryChance + this.cfg.blockChance) this.defensePlan = 'block';
        else if (r < this.cfg.parryChance + this.cfg.blockChance + this.cfg.clashChance) this.defensePlan = 'clash';
        else if (r < this.cfg.parryChance + this.cfg.blockChance + this.cfg.clashChance + this.cfg.wrongLaneChance) {
          this.defensePlan = 'wrong';
        } else {
          this.defensePlan = 'none';
        }
      }

      if (me.state === 'idle' && this.clockMs >= this.reactAt && this.defensePlan !== 'none') {
        if (this.defensePlan === 'parry') {
          // Wait until strike is actually flying so block lands in parry sweet-spot
          if (foe.state === 'strike') {
            me.startBlock(incomingLane);
            this.defensePlan = 'none';
          }
        } else if (this.defensePlan === 'block') {
          me.startBlock(incomingLane);
          this.defensePlan = 'none';
        } else if (this.defensePlan === 'wrong') {
          me.startBlock(otherLane(incomingLane));
          this.defensePlan = 'none';
        } else if (this.defensePlan === 'clash') {
          if (me.startCharge()) {
            me.setChargeLane(Math.random() < 0.65 ? incomingLane : otherLane(incomingLane));
            this.chargeReleaseAt = this.clockMs + 120;
          }
          this.defensePlan = 'none';
        }
      }
      return;
    }
    this.seenThreat = null;

    if (me.state !== 'idle' || this.passive) return;

    // Offense: pick a lane, visibly charge, then release light or heavy
    this.attackIn -= dt;
    if (foe.state === 'stagger' && dist < 2.4 && this.attackIn > 0.15) {
      this.attackIn = 0.12;
    }
    if (this.attackIn > 0 || dist > 2.45) return;

    this.attackIn = rnd(this.cfg.attackGap[0], this.cfg.attackGap[1]);
    if (me.startCharge()) {
      const lane = pick(LANES);
      me.setChargeLane(lane);
      const heavy = foe.state === 'stagger' || Math.random() < 0.4;
      this.chargeReleaseAt = this.clockMs + (heavy ? rnd(360, 560) : rnd(130, 175));
    }
  }
}
