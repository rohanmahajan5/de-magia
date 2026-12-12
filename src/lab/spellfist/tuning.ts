// Spellfist tunings for the transient three-lane combat + incantation model.
// Times are in milliseconds unless noted.

export interface Tuning {
  id: string;
  label: string;
  note: string;
  /** Press shorter than this is a light, longer becomes a heavy. */
  holdMs: number;
  lightStartup: number;
  heavyStartup: number;
  maxChargeMs: number;
  strikeMs: number;
  lightRecover: number;
  heavyRecover: number;
  blockedRecover: number;
  /** Discrete block active duration (ms) in the chosen lane. */
  blockActiveMs: number;
  /** Recovery (ms) after a block finishes without catching an attack. */
  blockRecoverMs: number;
  /** If an attack impacts within this many ms from the start of a block, it is a Parry. */
  parryWindow: number;
  /** Overlapping window (ms) for two same-lane attacks to clash. */
  clashWindowMs: number;
  parryStagger: number;
  interruptStagger: number;
  lightHitstun: number;
  heavyHitstun: number;
  lightDamage: number;
  heavyDamage: number;
  chargeBonus: number;
  heavyChip: number;
  chainMax: number;
  hitstopLight: number;
  hitstopHeavy: number;
  hitstopParry: number;
  hitstopClash: number;
  /** Time scale while the player is actively tracing an incantation. */
  incantSlowMo: number;
  walkSpeed: number;
  dodgeSpeed: number;
  staminaRegen: number;
  camDist: number;
  camFov: number;
  camSide: number;
  camHeight: number;
  shake: number;
  /** Multiplies AI wind-ups for readability. */
  aiTelegraph: number;
}

export const TUNINGS: Tuning[] = [
  {
    id: 'balanced',
    label: 'Spellfist',
    note: 'Crisp hand-to-hand exchanges (400 ms lights, 680 ms heavies), 195 ms parry window, 0.36× slow-mo while tracing.',
    holdMs: 185,
    lightStartup: 400,
    heavyStartup: 680,
    maxChargeMs: 600,
    strikeMs: 130,
    lightRecover: 340,
    heavyRecover: 540,
    blockedRecover: 500,
    blockActiveMs: 420,
    blockRecoverMs: 170,
    parryWindow: 195,
    clashWindowMs: 165,
    parryStagger: 760,
    interruptStagger: 680,
    lightHitstun: 270,
    heavyHitstun: 480,
    lightDamage: 11,
    heavyDamage: 24,
    chargeBonus: 0.55,
    heavyChip: 4,
    chainMax: 3,
    hitstopLight: 55,
    hitstopHeavy: 120,
    hitstopParry: 170,
    hitstopClash: 130,
    incantSlowMo: 0.36,
    walkSpeed: 2.9,
    dodgeSpeed: 7.4,
    staminaRegen: 25,
    camDist: 3.25,
    camFov: 50,
    camSide: 0.92,
    camHeight: 1.82,
    shake: 0.85,
    aiTelegraph: 1.08,
  },
  {
    id: 'weighty',
    label: 'Weighty',
    note: 'Slower, heavier blows (490 ms lights, 800 ms heavies), longer parry & interrupt windows, heavy hitstop.',
    holdMs: 195,
    lightStartup: 490,
    heavyStartup: 800,
    maxChargeMs: 700,
    strikeMs: 150,
    lightRecover: 450,
    heavyRecover: 660,
    blockedRecover: 620,
    blockActiveMs: 470,
    blockRecoverMs: 200,
    parryWindow: 240,
    clashWindowMs: 190,
    parryStagger: 860,
    interruptStagger: 780,
    lightHitstun: 320,
    heavyHitstun: 560,
    lightDamage: 13,
    heavyDamage: 27,
    chargeBonus: 0.6,
    heavyChip: 5,
    chainMax: 2,
    hitstopLight: 80,
    hitstopHeavy: 150,
    hitstopParry: 200,
    hitstopClash: 150,
    incantSlowMo: 0.32,
    walkSpeed: 2.3,
    dodgeSpeed: 6.4,
    staminaRegen: 22,
    camDist: 2.85,
    camFov: 46,
    camSide: 0.95,
    camHeight: 1.72,
    shake: 1.0,
    aiTelegraph: 1.15,
  },
  {
    id: 'swift',
    label: 'Swift',
    note: 'Fast martial arts tempo (320 ms lights, 540 ms heavies), rapid lane blocks and brisk spell-weaving.',
    holdMs: 165,
    lightStartup: 320,
    heavyStartup: 540,
    maxChargeMs: 500,
    strikeMs: 105,
    lightRecover: 250,
    heavyRecover: 420,
    blockedRecover: 390,
    blockActiveMs: 360,
    blockRecoverMs: 130,
    parryWindow: 170,
    clashWindowMs: 145,
    parryStagger: 600,
    interruptStagger: 560,
    lightHitstun: 220,
    heavyHitstun: 380,
    lightDamage: 9,
    heavyDamage: 20,
    chargeBonus: 0.55,
    heavyChip: 3,
    chainMax: 3,
    hitstopLight: 40,
    hitstopHeavy: 85,
    hitstopParry: 120,
    hitstopClash: 95,
    incantSlowMo: 0.42,
    walkSpeed: 3.5,
    dodgeSpeed: 8.4,
    staminaRegen: 30,
    camDist: 3.55,
    camFov: 54,
    camSide: 0.85,
    camHeight: 1.95,
    shake: 0.6,
    aiTelegraph: 1.0,
  },
];

export interface AiLevel {
  id: string;
  label: string;
  /** Reaction delay (ms) before throwing a lane block against an incoming attack. */
  react: number;
  /** Probability of attempting a timed block. */
  block: number;
  /** Probability of timing the block inside the parry window. */
  parry: number;
  /** Probability of trying to clash an incoming attack in the same lane. */
  clash: number;
  /** Seconds between melee attacks. */
  gap: [number, number];
  /** Seconds between AI incantation attempts. */
  incantGap: [number, number];
  /** Quality multiplier of completed AI incantations (0.7..1.25). */
  incantQuality: number;
  /** Probability of rushing to interrupt when the player starts incanting. */
  interruptChance: number;
}

export const AI_LEVELS: AiLevel[] = [
  {
    id: 'novice',
    label: 'Novice',
    react: 390,
    block: 0.36,
    parry: 0.04,
    clash: 0.06,
    gap: [1.8, 3.0],
    incantGap: [6.5, 9.5],
    incantQuality: 0.78,
    interruptChance: 0.35,
  },
  {
    id: 'duelist',
    label: 'Duelist',
    react: 265,
    block: 0.56,
    parry: 0.14,
    clash: 0.12,
    gap: [1.1, 2.2],
    incantGap: [4.8, 7.2],
    incantQuality: 1.0,
    interruptChance: 0.68,
  },
  {
    id: 'master',
    label: 'Master',
    react: 195,
    block: 0.72,
    parry: 0.26,
    clash: 0.16,
    gap: [0.75, 1.5],
    incantGap: [3.8, 6.0],
    incantQuality: 1.22,
    interruptChance: 0.88,
  },
];
