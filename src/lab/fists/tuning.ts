// Fist-duel tunings. Times are milliseconds. "Startup" runs from the button press to the impact frame.
export interface Tuning {
  id: string;
  label: string;
  note: string;
  /** a press shorter than this is a punch; held longer it becomes a kick */
  /** held at least this long before release, a strike is a kick */
  holdMs: number;
  /** charge at which a kick reaches full power */
  chargeFull: number;
  /** shortest flight of a kick after release, however long it was charged */
  kickFlight: number;
  lightStartup: number;
  heavyStartup: number;
  /** startup of the counter punch thrown right after a successful dodge */
  counterStartup: number;
  /** limb travel time from full wind-up to impact */
  strikeMs: number;
  lightRecover: number;
  heavyRecover: number;
  /** extra recovery when an attack hits nothing */
  whiffExtra: number;
  blockedRecover: number;
  /** a block: time to raise the arms, time it stays up, time to come back down */
  blockStartup: number;
  blockActive: number;
  blockRecover: number;
  /** recovery after a block that actually stopped something */
  blockSuccessRecover: number;
  /** a block whose active window is this young at impact is a parry */
  parryMs: number;
  parryStagger: number;
  /** two attacks in the same lane whose impacts fall within this of each other clash */
  clashWindow: number;
  /** strikes in different lanes landing within this of each other both connect */
  tradeMs: number;
  clashStun: number;
  grabStartup: number;
  grabMissRecover: number;
  /** how long the grabber holds before throwing; a knee can be thrown during it */
  grabHold: number;
  /** the held fighter can break the grab with their own grab press this early in the hold */
  techMs: number;
  downMs: number;
  slipMs: number;
  lightHitstun: number;
  heavyHitstun: number;
  lightDamage: number;
  heavyDamage: number;
  counterMul: number;
  heavyChip: number;
  kneeDamage: number;
  throwDamage: number;
  chainMax: number;
  punchReach: number;
  kickReach: number;
  grabReach: number;
  hitstopLight: number;
  hitstopHeavy: number;
  hitstopParry: number;
  walkSpeed: number;
  dodgeMs: number;
  dodgeSpeed: number;
  staminaRegen: number;
  camDist: number;
  camFov: number;
  camSide: number;
  camHeight: number;
  shake: number;
}

const base: Tuning = {
  id: 'measured',
  label: 'Measured',
  note: '420 ms punch flight, 760 ms kick flight falling to 540 ms at full charge, a 300 ms block window whose first 120 ms parries.',
  holdMs: 300,
  chargeFull: 1100,
  kickFlight: 540,
  lightStartup: 420,
  heavyStartup: 760,
  counterStartup: 250,
  strikeMs: 120,
  lightRecover: 360,
  heavyRecover: 620,
  whiffExtra: 240,
  blockedRecover: 520,
  blockStartup: 60,
  blockActive: 300,
  blockRecover: 320,
  blockSuccessRecover: 110,
  parryMs: 120,
  parryStagger: 760,
  clashWindow: 150,
  tradeMs: 25,
  clashStun: 420,
  grabStartup: 320,
  grabMissRecover: 560,
  grabHold: 650,
  techMs: 280,
  downMs: 1700,
  slipMs: 600,
  lightHitstun: 320,
  heavyHitstun: 540,
  lightDamage: 9,
  heavyDamage: 21,
  counterMul: 1.6,
  heavyChip: 4,
  kneeDamage: 15,
  throwDamage: 8,
  chainMax: 3,
  punchReach: 1.95,
  kickReach: 2.35,
  grabReach: 1.65,
  hitstopLight: 60,
  hitstopHeavy: 130,
  hitstopParry: 180,
  walkSpeed: 2.5,
  dodgeMs: 340,
  dodgeSpeed: 4.8,
  staminaRegen: 24,
  camDist: 3.1,
  camFov: 48,
  camSide: 1.05,
  camHeight: 2.0,
  shake: 1,
};

export const TUNINGS: Tuning[] = [
  base,
  {
    ...base,
    id: 'swift',
    label: 'Swift',
    note: '300 ms punch flight, 560 ms kick flight falling to 420 ms at full charge, a tighter 220 ms block window (90 ms parry), shorter stuns.',
    holdMs: 260,
    chargeFull: 950,
    kickFlight: 420,
    lightStartup: 300,
    heavyStartup: 560,
    counterStartup: 200,
    strikeMs: 95,
    lightRecover: 260,
    heavyRecover: 440,
    whiffExtra: 180,
    blockedRecover: 380,
    blockStartup: 45,
    blockActive: 220,
    blockRecover: 240,
    parryMs: 90,
    parryStagger: 560,
    clashWindow: 120,
    clashStun: 320,
    grabStartup: 260,
    grabHold: 520,
    techMs: 220,
    downMs: 1300,
    lightHitstun: 240,
    heavyHitstun: 420,
    lightDamage: 7,
    heavyDamage: 17,
    walkSpeed: 3.3,
    dodgeMs: 300,
    dodgeSpeed: 5.6,
    staminaRegen: 30,
    camDist: 3.4,
    camFov: 50,
    shake: 0.7,
  },
];

export interface AiLevel {
  id: string;
  label: string;
  /** ms before it reacts to an attack in a lane */
  react: number;
  /** chance it reads the lane correctly */
  read: number;
  block: number;
  /** of the blocks, chance it aims for the parry window */
  parry: number;
  /** chance it dodges a kick instead of blocking it */
  dodge: number;
  /** chance it breaks a grab */
  tech: number;
  /** seconds between its own attacks */
  gap: [number, number];
  /** chance a kick is a feint into a block or a grab */
  feint: number;
  grab: number;
}

export const AI_LEVELS: AiLevel[] = [
  { id: 'novice', label: 'Novice', react: 300, read: 0.7, block: 0.6, parry: 0.05, dodge: 0.1, tech: 0.1, gap: [1.8, 3.2], feint: 0.05, grab: 0.08 },
  { id: 'fighter', label: 'Fighter', react: 260, read: 0.82, block: 0.75, parry: 0.2, dodge: 0.25, tech: 0.3, gap: [1.1, 2.2], feint: 0.18, grab: 0.16 },
  { id: 'master', label: 'Master', react: 180, read: 0.92, block: 0.88, parry: 0.4, dodge: 0.35, tech: 0.55, gap: [0.6, 1.5], feint: 0.3, grab: 0.22 },
];
