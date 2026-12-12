// Duel tunings. Times are milliseconds unless noted. "Startup" is measured from the button press to the impact frame.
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
  /** how long before impact a released heavy from the matching side parries */
  parryWindow: number;
  parryStagger: number;
  /** damage of the automatic riposte after a parry (0 = no automatic riposte) */
  counterDamage: number;
  guardSwitchMs: number;
  gbStartup: number;
  gbStagger: number;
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
  /** multiplies the AI's wind-ups so attacks are easier to read (classic AC enemies telegraph) */
  aiTelegraph: number;
}

export const TUNINGS: Tuning[] = [
  {
    id: 'weighty',
    label: 'Weighty',
    note: 'For Honor timings: 500 ms lights, 800 ms heavies, long hit-stop, close low camera.',
    holdMs: 190,
    lightStartup: 500,
    heavyStartup: 800,
    maxChargeMs: 700,
    strikeMs: 150,
    lightRecover: 480,
    heavyRecover: 700,
    blockedRecover: 700,
    parryWindow: 270,
    parryStagger: 780,
    counterDamage: 0,
    guardSwitchMs: 100,
    gbStartup: 400,
    gbStagger: 1000,
    lightHitstun: 320,
    heavyHitstun: 560,
    lightDamage: 13,
    heavyDamage: 27,
    chargeBonus: 0.6,
    heavyChip: 5,
    chainMax: 2,
    hitstopLight: 80,
    hitstopHeavy: 150,
    hitstopParry: 190,
    walkSpeed: 2.1,
    dodgeSpeed: 6.2,
    staminaRegen: 20,
    camDist: 2.7,
    camFov: 44,
    camSide: 0.95,
    camHeight: 1.7,
    shake: 1,
    aiTelegraph: 1,
  },
  {
    id: 'swift',
    label: 'Swift',
    note: 'Faster and lighter: 320 ms lights that chain three times, 560 ms heavies, wider camera.',
    holdMs: 170,
    lightStartup: 320,
    heavyStartup: 560,
    maxChargeMs: 550,
    strikeMs: 110,
    lightRecover: 260,
    heavyRecover: 430,
    blockedRecover: 420,
    parryWindow: 220,
    parryStagger: 560,
    counterDamage: 0,
    guardSwitchMs: 60,
    gbStartup: 300,
    gbStagger: 700,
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
    camFov: 54,
    camSide: 0.8,
    camHeight: 1.95,
    shake: 0.6,
    aiTelegraph: 1,
  },
  {
    id: 'counter',
    label: 'Counter',
    note: 'Older Assassin\'s Creed: slow telegraphed enemy swings, a generous parry that turns into an automatic counter-strike.',
    holdMs: 170,
    lightStartup: 420,
    heavyStartup: 700,
    maxChargeMs: 600,
    strikeMs: 130,
    lightRecover: 380,
    heavyRecover: 600,
    blockedRecover: 600,
    parryWindow: 430,
    parryStagger: 900,
    counterDamage: 34,
    guardSwitchMs: 60,
    gbStartup: 350,
    gbStagger: 900,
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
    camDist: 3.3,
    camFov: 50,
    camSide: 0.9,
    camHeight: 1.8,
    shake: 0.8,
    aiTelegraph: 1.35,
  },
];

export interface AiLevel {
  id: string;
  label: string;
  /** ms before it reacts to an indicator */
  react: number;
  block: number;
  parry: number;
  /** chance to be fooled when the attacker changes side mid wind-up */
  feintFooled: number;
  /** seconds between its own attacks */
  gap: [number, number];
  feint: number;
  guardBreak: number;
}

export const AI_LEVELS: AiLevel[] = [
  { id: 'novice', label: 'Novice', react: 420, block: 0.45, parry: 0.03, feintFooled: 0.9, gap: [2.0, 3.4], feint: 0.05, guardBreak: 0.1 },
  { id: 'duelist', label: 'Duelist', react: 280, block: 0.72, parry: 0.15, feintFooled: 0.65, gap: [1.2, 2.4], feint: 0.2, guardBreak: 0.2 },
  { id: 'master', label: 'Master', react: 190, block: 0.9, parry: 0.35, feintFooled: 0.35, gap: [0.7, 1.7], feint: 0.35, guardBreak: 0.25 },
];
