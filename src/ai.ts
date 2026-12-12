import * as THREE from 'three';
import { AIStyle, Direction, FighterState, Pillar } from './types';

const DIRS: Direction[] = ['left', 'high', 'right'];

export interface AIDecision {
  moveX: number; // strafe relative to player (-1..1)
  moveZ: number; // forward/back relative to player (-1..1)
  channel: Direction;
  blocking: boolean;
  triggerAction?:
    | 'light_melee'
    | 'heavy_melee'
    | 'guard_break'
    | 'ranged_bolt'
    | 'ranged_heavy'
    | 'dash';
}

export class RivalAI {
  public style: AIStyle = 'duelist';
  private decisionTimer = 0.6;
  private strafeDir = 1;
  private strafeTimer = 1.4;
  private attackCooldown = 1.1;
  private desiredChannel: Direction = 'high';
  private wantsBlock = false;

  public reset(): void {
    this.decisionTimer = 0.5;
    this.attackCooldown = 1.0;
    this.desiredChannel = 'high';
    this.wantsBlock = false;
  }

  public update(
    dt: number,
    rival: FighterState,
    player: FighterState,
    _pillars: Pillar[],
    dist: number
  ): AIDecision {
    this.decisionTimer -= dt;
    this.strafeTimer -= dt;
    this.attackCooldown -= dt;

    if (this.strafeTimer <= 0) {
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
      this.strafeTimer = 1.1 + Math.random() * 1.4;
    }

    // Reactive guard matching when player attacks in melee
    if (
      dist < 6.0 &&
      player.action &&
      (player.action.type === 'light_melee' || player.action.type === 'heavy_melee') &&
      player.action.elapsed < player.action.windup
    ) {
      const reactChance = this.style === 'duelist' ? 0.55 : this.style === 'aggressive' ? 0.25 : 0.4;
      if (this.decisionTimer < 0.25 && Math.random() < reactChance) {
        this.desiredChannel = player.action.direction;
        this.wantsBlock = true;
      }
    }

    const meleeRange = 4.6;
    const preferredDist =
      this.style === 'mystic' ? 13.5 : this.style === 'aggressive' ? 3.2 : 5.5;

    let moveZ = 0;
    if (dist > preferredDist + 1.4) moveZ = 1;
    else if (dist < preferredDist - 1.4) moveZ = -0.75;

    let moveX = this.strafeDir * (dist < 6 ? 0.72 : 0.9);

    if (rival.action) {
      return {
        moveX: 0,
        moveZ: 0,
        channel: this.desiredChannel,
        blocking: false,
      };
    }

    let triggerAction: AIDecision['triggerAction'];

    if (this.decisionTimer <= 0) {
      this.decisionTimer = 0.35 + Math.random() * 0.35;
      this.wantsBlock = Math.random() < (this.style === 'duelist' ? 0.42 : 0.2);

      // Rotate melee stance intentionally
      if (Math.random() < 0.65) {
        this.desiredChannel = DIRS[Math.floor(Math.random() * DIRS.length)];
      }
    }

    if (this.attackCooldown <= 0 && rival.stamina >= 18) {
      if (dist <= meleeRange) {
        // Close quarters directional melee
        this.wantsBlock = false;
        this.desiredChannel = DIRS[Math.floor(Math.random() * DIRS.length)];
        const roll = Math.random();
        if (player.blocking && roll < 0.35) {
          triggerAction = 'guard_break';
        } else if (roll < 0.62) {
          triggerAction = 'light_melee';
        } else {
          triggerAction = 'heavy_melee';
        }
        this.attackCooldown =
          this.style === 'aggressive'
            ? 0.85 + Math.random() * 0.55
            : 1.15 + Math.random() * 0.75;
      } else if (dist > meleeRange + 1.2) {
        // Mid/Long range esoteric casting
        const castRoll = Math.random();
        const castFreq = this.style === 'mystic' ? 0.82 : this.style === 'duelist' ? 0.52 : 0.32;
        if (castRoll < castFreq) {
          triggerAction = Math.random() < 0.36 ? 'ranged_heavy' : 'ranged_bolt';
          this.attackCooldown =
            this.style === 'mystic' ? 1.1 + Math.random() * 0.65 : 1.7 + Math.random() * 0.9;
        } else if (dist > 9 && Math.random() < 0.45) {
          triggerAction = 'dash';
          this.attackCooldown = 1.0;
        }
      }
    }

    // Stay inside arena rim
    const distFromCenter = Math.hypot(rival.pos.x, rival.pos.z);
    if (distFromCenter > 19.5) {
      const toCenter = new THREE.Vector3(-rival.pos.x, 0, -rival.pos.z).normalize();
      const forward = new THREE.Vector3(Math.sin(rival.facing), 0, Math.cos(rival.facing));
      moveZ = toCenter.dot(forward) > 0 ? 0.8 : -0.8;
    }

    return {
      moveX,
      moveZ,
      channel: this.desiredChannel,
      blocking: this.wantsBlock,
      triggerAction,
    };
  }
}
