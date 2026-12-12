import * as THREE from 'three';

export type Direction = 'left' | 'high' | 'right';
export type TraditionId = 'kabbalah' | 'vedic' | 'daoist';
export type AIStyle = 'duelist' | 'mystic' | 'aggressive';

export type PathwayType = 'crown' | 'arms' | 'root';

export interface PathwayDisruption {
  type: PathwayType;
  label: string;
  remaining: number;
}

export type ActionType =
  | 'idle'
  | 'light_melee'
  | 'heavy_melee'
  | 'ranged_bolt'
  | 'ranged_heavy'
  | 'guard_break'
  | 'art_kabbalah'
  | 'art_vedic'
  | 'art_daoist'
  | 'dash'
  | 'stagger'
  | 'parry_success';

export interface ActiveAction {
  type: ActionType;
  direction: Direction;
  tradition?: TraditionId;
  elapsed: number;
  windup: number;
  active: number;
  recovery: number;
  damage: number;
  postureDamage: number;
  hasHit: boolean;
  canParry: boolean;
  canFeint: boolean;
  unblockable?: boolean;
}

export interface FighterState {
  id: 'player' | 'rival';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facing: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  posture: number;
  maxPosture: number;
  channel: Direction;
  blocking: boolean;
  parryWindow: number;
  parryCooldown: number;
  invulnTimer: number;
  action: ActiveAction | null;
  cooldowns: Record<TraditionId, number>;
  pathways: PathwayDisruption[];
  wardActive: number;
  bindTimer: number;
  comboCount: number;
  hitFlash: number;
}

export interface Projectile {
  id: number;
  owner: 'player' | 'rival';
  tradition: TraditionId;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  damage: number;
  postureDamage: number;
  piercing: boolean;
  heavy: boolean;
  life: number;
  mesh: THREE.Group;
}

export interface Pillar {
  id: number;
  pos: THREE.Vector3;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  mesh: THREE.Group;
  crackMat: THREE.MeshStandardMaterial;
}

export interface SkillNode {
  id: string;
  tradition: TraditionId;
  tier: 1 | 2 | 3;
  name: string;
  effectShort: string;
  description: string;
  requires?: string;
}
