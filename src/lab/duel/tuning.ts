// Duel tunings for the transient 3-lane model. Times are milliseconds unless noted.
// "Startup" is measured from button press to impact frame.
export interface Tuning {
  id: string;
  label: string;
  note: string;
  /** press shorter than this is a light, longer becomes a heavy */
  holdMs: number;
  lightStartup: number;
  heavyStartup: number;
  /** extra time a heavy can be held at full wind-up for more damage */
  maxChargeMs: number;
  /** blade travel time from full wind-up to impact */
  strikeMs: number;
  lightRecover: number;
  heavyRecover: number;
  blockedRecover: number;
  /** active duration of a discrete timed block thrown into a lane */
  blockActiveMs: number;
  /** recovery after a whiffed block expires */
  blockRecoverMs: number;
  /** how close to impact a matching-lane block counts as a timed parry */
  parryWindow: number;
  parryStagger: number;
  /** damage of the automatic riposte after a parry (0 = no automatic riposte) */
  counterDamage: number;
  /** recoil time when two same-lane attacks clash */
  clashRecoverMs: number;
  gbStartup: number;
  gbStagger: number;
  /** window after being guard-broken to counter-shove (tech) */
  cgbWindowMs: number;
  lightHitstun: number;
  heavyHitstun: number;
  lightDamage: number;
  heavyDamage: number;
  /** fully charged heavy multiplies damage by 1 + this */
  chargeBonus: number;
  heavyChip: number;
  chainMax: number;
  hitstopLight: number;
  hitstopHeavy: number;
  hitstopParry: number;
  walkSpeed: number;
  dodgeSpeed: number;
  staminaRegen: number;
  camDist: number;
  camFov: number;
  camSide: number;
  camHeight: number;
  shake: number;
  /** multiplies the AI's wind-ups so attacks are easier to read */
  aiTelegraph: number;
}

export const TUNINGS: Tuning[] = [
  {
    id: 'weighty',
    label: 'Weighty',
    note: 'Deliberate 3-lane timings: 500 ms lights, 800 ms heavies, 380 ms timed blocks, 260 ms parry window.',
    holdMs: 190,
    lightStartup: 500,
    heavyStartup: 800,
    maxChargeMs: 700,
    strikeMs: 150,
    lightRecover: 440,
    heavyRecover: 660,
    blockedRecover: 640,
    blockActiveMs: 380,
    blockRecoverMs: 200,
    parryWindow: 260,
    parryStagger: 780,
    counterDamage: 0,
    clashRecoverMs: 300,
    gbStartup: 380,
    gbStagger: 950,
    cgbWindowMs: 220,
    lightHitstun: 320,
    heavyHitstun: 540,
    lightDamage: 13,
    heavyDamage: 27,
    chargeBonus: 0.6,
    heavyChip: 5,
    chainMax: 2,
    hitstopLight: 80,
    hitstopHeavy: 150,
    hitstopParry: 190,
    walkSpeed: 2.3,
    dodgeSpeed: 6.4,
    staminaRegen: 22,
    camDist: 3.1,
    camFov: 46,
    camSide: 0.9,
    camHeight: 1.75,
    shake: 1,
    aiTelegraph: 1,
  },
  {
    id: 'swift',
    label: 'Swift',
    note: 'Faster exchanges: 340 ms lights chaining 3x, 560 ms heavies, 280 ms blocks, 210 ms parry window.',
    holdMs: 170,
    lightStartup: 340,
    heavyStartup: 560,
    maxChargeMs: 550,
    strikeMs: 110,
    lightRecover: 260,
    heavyRecover: 430,
    blockedRecover: 420,
    blockActiveMs: 280,
    blockRecoverMs: 150,
    parryWindow: 210,
    parryStagger: 560,
    counterDamage: 0,
    clashRecoverMs: 230,
    gbStartup: 300,
    gbStagger: 700,
    cgbWindowMs: 190,
    lightHitstun: 220,
    heavyHitstun: 380,
    lightDamage: 9,
    heavyDamage: 20,
    chargeBonus: 0.6,
    heavyChip: 3,
    chainMax: 3,
    hitstopLight: 45,
    hitstopHeavy: 85,
    hitstopParry: 110,
    walkSpeed: 3.4,
    dodgeSpeed: 8.2,
    staminaRegen: 30,
    camDist: 3.6,
    camFov: 52,
    camSide: 0.85,
    camHeight: 1.9,
    shake: 0.6,
    aiTelegraph: 1,
  },
  {
    id: 'counter',
    label: 'Counter',
    note: 'Generous timed blocks (500 ms) and parries (400 ms) with automatic riposte on parry.',
    holdMs: 170,
    lightStartup: 440,
    heavyStartup: 720,
    maxChargeMs: 600,
    strikeMs: 130,
    lightRecover: 380,
    heavyRecover: 580,
    blockedRecover: 560,
    blockActiveMs: 500,
    blockRecoverMs: 180,
    parryWindow: 400,
    parryStagger: 900,
    counterDamage: 34,
    clashRecoverMs: 280,
    gbStartup: 350,
    gbStagger: 900,
    cgbWindowMs: 260,
    lightHitstun: 300,
    heavyHitstun: 480,
    lightDamage: 11,
    heavyDamage: 24,
    chargeBonus: 0.6,
    heavyChip: 3,
    chainMax: 2,
    hitstopLight: 60,
    hitstopHeavy: 120,
    hitstopParry: 240,
    walkSpeed: 2.6,
    dodgeSpeed: 7,
    staminaRegen: 24,
    camDist: 3.4,
    camFov: 50,
    camSide: 0.9,
    camHeight: 1.8,
    shake: 0.8,
    aiTelegraph: 1.3,
  },
];

export interface AiLevel {
  id: string;
  label: string;
  /** ms before it reacts to an incoming lane attack */
  react: number;
  block: number;
  parry: number;
  /** chance to be fooled by a feint (throwing a whiffed block/parry into the feinted lane) */
  feintFooled: number;
  /** seconds between its own attacks */
  gap: [number, number];
  feint: number;
  guardBreak: number;
  /** chance to tech (counter-GB) a player guard break */
  cgb: number;
  /** chance to imbue when mana is available */
  imbue: number;
}

export const AI_LEVELS: AiLevel[] = [
  { id: 'novice', label: 'Novice', react: 390, block: 0.45, parry: 0.05, feintFooled: 0.85, gap: [1.8, 3.0], feint: 0.08, guardBreak: 0.12, cgb: 0.15, imbue: 0.2 },
  { id: 'duelist', label: 'Duelist', react: 260, block: 0.7, parry: 0.18, feintFooled: 0.6, gap: [1.1, 2.2], feint: 0.25, guardBreak: 0.22, cgb: 0.45, imbue: 0.4 },
  { id: 'master', label: 'Master', react: 180, block: 0.85, parry: 0.34, feintFooled: 0.35, gap: [0.65, 1.5], feint: 0.38, guardBreak: 0.28, cgb: 0.72, imbue: 0.6 },
];
