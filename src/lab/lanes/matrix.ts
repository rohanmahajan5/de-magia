// Reusable data-driven interaction matrix for transient three-lane melee combat.
// Zero DOM / Three.js dependencies so any duel or world page can adopt it directly.

export type Lane = 'left' | 'top' | 'right';
export const LANES: readonly Lane[] = ['left', 'top', 'right'];

/** Convert a lane from one fighter's local view to the opposing fighter's local view. */
export const mirrorLane = (lane: Lane): Lane =>
  lane === 'left' ? 'right' : lane === 'right' ? 'left' : 'top';

/** Signed lateral direction for a lane in shared space (-1 = left, 0 = top, +1 = right). */
export const laneSign = (lane: Lane): number =>
  lane === 'left' ? -1 : lane === 'right' ? 1 : 0;

export type AttackKind = 'light' | 'heavy';

export type DefenderTiming =
  | 'open'
  | 'parry'
  | 'block'
  | 'block_early'
  | 'block_late'
  | 'light'
  | 'heavy';

export type MatrixColumnId =
  | 'open'
  | 'parry_same'
  | 'block_same'
  | 'early_same'
  | 'late_same'
  | 'block_wrong'
  | 'light_same'
  | 'heavy_same'
  | 'light_diff'
  | 'heavy_diff';

export type OutcomeId =
  | 'clean_hit_light'
  | 'clean_hit_heavy'
  | 'parry_light'
  | 'parry_heavy'
  | 'block_rebound'
  | 'heavy_block_push'
  | 'early_block_punish'
  | 'late_block_pierce'
  | 'wrong_lane_hit'
  | 'blade_clash'
  | 'heavy_overpower'
  | 'cross_trade';

export type OutcomeCategory = 'hit' | 'defense' | 'parry' | 'clash' | 'trade';
export type Advantage = 'attacker' | 'defender' | 'neutral';

export interface TimingConfig {
  /** Press shorter than this is light; holding at least this long commits heavy (ms). */
  holdMs: number;
  lightStartupMs: number;
  heavyStartupMs: number;
  strikeMs: number;
  lightRecoverMs: number;
  heavyRecoverMs: number;
  /** Discrete block startup before active defense begins; hit during this = late block. */
  blockStartupMs: number;
  /** Sweet-spot parry duration immediately after block startup. */
  parryWindowMs: number;
  /** Standard block duration after the parry sweet-spot expires. */
  blockActiveMs: number;
  /** Recovery tail after active block drops; hit during this = early block punish. */
  blockFadeMs: number;
  /** Max time gap between two strikes to register as a simultaneous clash or cross-trade. */
  clashWindowMs: number;
}

export const DEFAULT_TIMING: TimingConfig = {
  holdMs: 185,
  lightStartupMs: 420,
  heavyStartupMs: 700,
  strikeMs: 135,
  lightRecoverMs: 360,
  heavyRecoverMs: 560,
  blockStartupMs: 65,
  parryWindowMs: 175,
  blockActiveMs: 240,
  blockFadeMs: 200,
  clashWindowMs: 190,
};

export interface MatrixColumnMeta {
  id: MatrixColumnId;
  short: string;
  icon: string;
  laneRelation: 'none' | 'same' | 'diff';
  defenderState: DefenderTiming;
  group: 'open' | 'block' | 'attack';
}

export const MATRIX_COLUMNS: readonly MatrixColumnMeta[] = [
  { id: 'open', short: 'Open', icon: '○', laneRelation: 'none', defenderState: 'open', group: 'open' },
  { id: 'parry_same', short: 'Parry', icon: '✦', laneRelation: 'same', defenderState: 'parry', group: 'block' },
  { id: 'block_same', short: 'Block', icon: '⛨', laneRelation: 'same', defenderState: 'block', group: 'block' },
  { id: 'early_same', short: 'Early', icon: '◷', laneRelation: 'same', defenderState: 'block_early', group: 'block' },
  { id: 'late_same', short: 'Late', icon: '◴', laneRelation: 'same', defenderState: 'block_late', group: 'block' },
  { id: 'block_wrong', short: 'Wrong', icon: '⛨≠', laneRelation: 'diff', defenderState: 'block', group: 'block' },
  { id: 'light_same', short: 'Light =', icon: '⚔', laneRelation: 'same', defenderState: 'light', group: 'attack' },
  { id: 'heavy_same', short: 'Heavy =', icon: '❖', laneRelation: 'same', defenderState: 'heavy', group: 'attack' },
  { id: 'light_diff', short: 'Light ≠', icon: '⇄', laneRelation: 'diff', defenderState: 'light', group: 'attack' },
  { id: 'heavy_diff', short: 'Heavy ≠', icon: '⇅', laneRelation: 'diff', defenderState: 'heavy', group: 'attack' },
];

export const ATTACK_ROWS: readonly { id: AttackKind; label: string; icon: string }[] = [
  { id: 'light', label: 'Light', icon: '⚡' },
  { id: 'heavy', label: 'Heavy', icon: '◆' },
];

export interface InteractionResult {
  outcome: OutcomeId;
  attack: AttackKind;
  column: MatrixColumnId;
  label: string;
  category: OutcomeCategory;
  icon: string;
  accent: string;
  attackerDamage: number;
  defenderDamage: number;
  attackerStaminaDelta: number;
  defenderStaminaDelta: number;
  attackerStaggerMs: number;
  defenderStaggerMs: number;
  advantage: Advantage;
  /** True when the defender is actually the winner of the clash (e.g. Light vs Heavy same-lane). */
  swapRolesForSequence?: boolean;
}

interface OutcomeTemplate {
  label: string;
  category: OutcomeCategory;
  icon: string;
  accent: string;
  attackerDamage: number;
  defenderDamage: number;
  attackerStaminaDelta: number;
  defenderStaminaDelta: number;
  attackerStaggerMs: number;
  defenderStaggerMs: number;
  advantage: Advantage;
  swapRolesForSequence?: boolean;
}

/**
 * Full 2 x 10 data table: Attacker Action (light | heavy) x Defender State & Lane.
 * Every cell resolves to a concrete outcome, combat deltas, and paired sequence id.
 */
export const INTERACTION_MATRIX: Record<AttackKind, Record<MatrixColumnId, { outcome: OutcomeId } & OutcomeTemplate>> = {
  light: {
    open: {
      outcome: 'clean_hit_light',
      label: 'CLEAN HIT',
      category: 'hit',
      icon: '╱',
      accent: '#ff7b54',
      attackerDamage: 0,
      defenderDamage: 12,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -4,
      attackerStaggerMs: 0,
      defenderStaggerMs: 240,
      advantage: 'attacker',
    },
    parry_same: {
      outcome: 'parry_light',
      label: 'PARRY',
      category: 'parry',
      icon: '✦',
      accent: '#7ce8ff',
      attackerDamage: 0,
      defenderDamage: 0,
      attackerStaminaDelta: -24,
      defenderStaminaDelta: 12,
      attackerStaggerMs: 760,
      defenderStaggerMs: 0,
      advantage: 'defender',
    },
    block_same: {
      outcome: 'block_rebound',
      label: 'REBOUND',
      category: 'defense',
      icon: '⛨',
      accent: '#d8e6f5',
      attackerDamage: 0,
      defenderDamage: 0,
      attackerStaminaDelta: -10,
      defenderStaminaDelta: -6,
      attackerStaggerMs: 360,
      defenderStaggerMs: 0,
      advantage: 'defender',
    },
    early_same: {
      outcome: 'early_block_punish',
      label: 'EARLY BLOCK',
      category: 'hit',
      icon: '◷',
      accent: '#ff965a',
      attackerDamage: 0,
      defenderDamage: 12,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -10,
      attackerStaggerMs: 0,
      defenderStaggerMs: 300,
      advantage: 'attacker',
    },
    late_same: {
      outcome: 'late_block_pierce',
      label: 'LATE BLOCK',
      category: 'hit',
      icon: '◴',
      accent: '#ffb25a',
      attackerDamage: 0,
      defenderDamage: 9,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -8,
      attackerStaggerMs: 0,
      defenderStaggerMs: 260,
      advantage: 'attacker',
    },
    block_wrong: {
      outcome: 'wrong_lane_hit',
      label: 'WRONG LANE',
      category: 'hit',
      icon: '✕',
      accent: '#ff5d6c',
      attackerDamage: 0,
      defenderDamage: 14,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -12,
      attackerStaggerMs: 0,
      defenderStaggerMs: 340,
      advantage: 'attacker',
    },
    light_same: {
      outcome: 'blade_clash',
      label: 'BLADE CLASH',
      category: 'clash',
      icon: '⚔',
      accent: '#ffe57f',
      attackerDamage: 0,
      defenderDamage: 0,
      attackerStaminaDelta: -10,
      defenderStaminaDelta: -10,
      attackerStaggerMs: 220,
      defenderStaggerMs: 220,
      advantage: 'neutral',
    },
    heavy_same: {
      outcome: 'heavy_overpower',
      label: 'OVERPOWERED',
      category: 'clash',
      icon: '▼',
      accent: '#ffae42',
      attackerDamage: 16,
      defenderDamage: 0,
      attackerStaminaDelta: -18,
      defenderStaminaDelta: -6,
      attackerStaggerMs: 520,
      defenderStaggerMs: 0,
      advantage: 'defender',
      swapRolesForSequence: true,
    },
    light_diff: {
      outcome: 'cross_trade',
      label: 'CROSS TRADE',
      category: 'trade',
      icon: '⇄',
      accent: '#e08aff',
      attackerDamage: 11,
      defenderDamage: 11,
      attackerStaminaDelta: -6,
      defenderStaminaDelta: -6,
      attackerStaggerMs: 240,
      defenderStaggerMs: 240,
      advantage: 'neutral',
    },
    heavy_diff: {
      outcome: 'cross_trade',
      label: 'HEAVY TRADE',
      category: 'trade',
      icon: '⇅',
      accent: '#d66bff',
      attackerDamage: 22,
      defenderDamage: 11,
      attackerStaminaDelta: -10,
      defenderStaminaDelta: -6,
      attackerStaggerMs: 420,
      defenderStaggerMs: 180,
      advantage: 'defender',
    },
  },
  heavy: {
    open: {
      outcome: 'clean_hit_heavy',
      label: 'HEAVY HIT',
      category: 'hit',
      icon: '◆',
      accent: '#ff4e3a',
      attackerDamage: 0,
      defenderDamage: 26,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -12,
      attackerStaggerMs: 0,
      defenderStaggerMs: 480,
      advantage: 'attacker',
    },
    parry_same: {
      outcome: 'parry_heavy',
      label: 'HEAVY PARRY',
      category: 'parry',
      icon: '✦✦',
      accent: '#5ce1ff',
      attackerDamage: 0,
      defenderDamage: 0,
      attackerStaminaDelta: -34,
      defenderStaminaDelta: 18,
      attackerStaggerMs: 920,
      defenderStaggerMs: 0,
      advantage: 'defender',
    },
    block_same: {
      outcome: 'heavy_block_push',
      label: 'GUARD PUSH',
      category: 'defense',
      icon: '⛨»',
      accent: '#ffd084',
      attackerDamage: 0,
      defenderDamage: 5,
      attackerStaminaDelta: -6,
      defenderStaminaDelta: -18,
      attackerStaggerMs: 120,
      defenderStaggerMs: 280,
      advantage: 'attacker',
    },
    early_same: {
      outcome: 'early_block_punish',
      label: 'EARLY BLOCK',
      category: 'hit',
      icon: '◷',
      accent: '#ff7043',
      attackerDamage: 0,
      defenderDamage: 26,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -16,
      attackerStaggerMs: 0,
      defenderStaggerMs: 500,
      advantage: 'attacker',
    },
    late_same: {
      outcome: 'late_block_pierce',
      label: 'LATE BLOCK',
      category: 'hit',
      icon: '◴',
      accent: '#ff8f43',
      attackerDamage: 0,
      defenderDamage: 20,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -14,
      attackerStaggerMs: 0,
      defenderStaggerMs: 440,
      advantage: 'attacker',
    },
    block_wrong: {
      outcome: 'wrong_lane_hit',
      label: 'WRONG LANE',
      category: 'hit',
      icon: '✕',
      accent: '#ff3b5c',
      attackerDamage: 0,
      defenderDamage: 28,
      attackerStaminaDelta: 0,
      defenderStaminaDelta: -18,
      attackerStaggerMs: 0,
      defenderStaggerMs: 540,
      advantage: 'attacker',
    },
    light_same: {
      outcome: 'heavy_overpower',
      label: 'OVERPOWER',
      category: 'clash',
      icon: '▲',
      accent: '#ffae42',
      attackerDamage: 0,
      defenderDamage: 16,
      attackerStaminaDelta: -6,
      defenderStaminaDelta: -18,
      attackerStaggerMs: 0,
      defenderStaggerMs: 520,
      advantage: 'attacker',
    },
    heavy_same: {
      outcome: 'blade_clash',
      label: 'HEAVY CLASH',
      category: 'clash',
      icon: '⚔',
      accent: '#ffd84d',
      attackerDamage: 0,
      defenderDamage: 0,
      attackerStaminaDelta: -18,
      defenderStaminaDelta: -18,
      attackerStaggerMs: 360,
      defenderStaggerMs: 360,
      advantage: 'neutral',
    },
    light_diff: {
      outcome: 'cross_trade',
      label: 'HEAVY TRADE',
      category: 'trade',
      icon: '⇄',
      accent: '#d66bff',
      attackerDamage: 11,
      defenderDamage: 22,
      attackerStaminaDelta: -6,
      defenderStaminaDelta: -10,
      attackerStaggerMs: 180,
      defenderStaggerMs: 420,
      advantage: 'attacker',
    },
    heavy_diff: {
      outcome: 'cross_trade',
      label: 'BRUTAL TRADE',
      category: 'trade',
      icon: '⇅',
      accent: '#c252ff',
      attackerDamage: 24,
      defenderDamage: 24,
      attackerStaminaDelta: -14,
      defenderStaminaDelta: -14,
      attackerStaggerMs: 440,
      defenderStaggerMs: 440,
      advantage: 'neutral',
    },
  },
};

/** Direct matrix lookup for Viewer mode or unit tests. */
export function resolveMatrixCell(attack: AttackKind, column: MatrixColumnId): InteractionResult {
  const cell = INTERACTION_MATRIX[attack][column];
  return { ...cell, attack, column };
}

/** Classify a discrete timed block by its elapsed age (ms) at the moment an attack arrives. */
export function classifyBlockTiming(blockAgeMs: number, cfg: TimingConfig = DEFAULT_TIMING): DefenderTiming {
  if (blockAgeMs < 0) return 'open';
  if (blockAgeMs < cfg.blockStartupMs) return 'block_late';
  const parryEnd = cfg.blockStartupMs + cfg.parryWindowMs;
  if (blockAgeMs < parryEnd) return 'parry';
  const activeEnd = parryEnd + cfg.blockActiveMs;
  if (blockAgeMs < activeEnd) return 'block';
  const fadeEnd = activeEnd + cfg.blockFadeMs;
  if (blockAgeMs < fadeEnd) return 'block_early';
  return 'open';
}

export interface LiveInteractionInput {
  attack: AttackKind;
  /** Shared-space lane occupied by the attacker's strike. */
  attackLane: Lane;
  /** Defender's discrete block, if one was thrown recently. */
  defenderBlock?: {
    /** Shared-space lane occupied by the defender's block. */
    lane: Lane;
    ageMs: number;
  } | null;
  /** Defender's own active/imminent strike, if throwing an attack simultaneously. */
  defenderAttack?: {
    kind: AttackKind;
    /** Shared-space lane occupied by the defender's strike. */
    lane: Lane;
    /** Time until defender's strike impacts (ms); <= clashWindowMs triggers clash/trade. */
    impactInMs: number;
  } | null;
}

/** Resolve a real-time exchange into a matrix cell using the exact same table as the Viewer. */
export function resolveLiveInteraction(
  input: LiveInteractionInput,
  cfg: TimingConfig = DEFAULT_TIMING,
): InteractionResult {
  // 1. Simultaneous attack clash / cross-lane trade takes precedence when both blades are in flight.
  if (input.defenderAttack && input.defenderAttack.impactInMs <= cfg.clashWindowMs) {
    const same = input.defenderAttack.lane === input.attackLane;
    const col: MatrixColumnId =
      input.defenderAttack.kind === 'heavy'
        ? same
          ? 'heavy_same'
          : 'heavy_diff'
        : same
          ? 'light_same'
          : 'light_diff';
    return resolveMatrixCell(input.attack, col);
  }

  // 2. Discrete timed block evaluation.
  if (input.defenderBlock) {
    const timing = classifyBlockTiming(input.defenderBlock.ageMs, cfg);
    if (timing !== 'open') {
      const same = input.defenderBlock.lane === input.attackLane;
      if (!same) {
        return resolveMatrixCell(input.attack, 'block_wrong');
      }
      if (timing === 'parry') return resolveMatrixCell(input.attack, 'parry_same');
      if (timing === 'block') return resolveMatrixCell(input.attack, 'block_same');
      if (timing === 'block_early') return resolveMatrixCell(input.attack, 'early_same');
      if (timing === 'block_late') return resolveMatrixCell(input.attack, 'late_same');
    }
  }

  // 3. Uncontested clean hit.
  return resolveMatrixCell(input.attack, 'open');
}

/** Pick an alternative lane (used in Viewer mode for wrong-lane and cross-trade demonstrations). */
export function otherLane(lane: Lane): Lane {
  if (lane === 'left') return 'right';
  if (lane === 'right') return 'left';
  return 'right';
}
