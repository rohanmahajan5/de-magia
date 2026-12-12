// Paired interaction sequence choreography for all 12 matrix outcomes.
// Each outcome synchronizes both fighters' animation clips, keyframes, torso twists,
// root spacing, VFX/SFX beats, brief slow-motion, and optional camera push-in.

import type { Lane, OutcomeId } from './matrix';

export interface PoseSample {
  clip: string;
  clipTime: number;
  /** Extra world-Y torso twist (radians) layered on spine001. */
  spineYaw: number;
  /** Extra torso pitch lean (radians, + = lean forward, - = lean back). */
  spinePitch: number;
  /** Offset along the duel axis toward (+) or away from (-) the midpoint (meters). */
  rootShift: number;
  /** Lateral offset perpendicular to the duel axis (meters). */
  rootSide: number;
  /** Rim emissive flash (0..1). */
  flash: number;
}

export interface SequenceCameraCue {
  /** Meters to push camera closer to the exchange midpoint at peakT. */
  pushIn: number;
  /** Lateral orbit shift (meters) to frame the blades cleanly. */
  sideShift: number;
  /** Vertical camera height offset (meters). */
  heightDelta: number;
  /** FOV change in degrees (negative = tighter telephoto push-in). */
  fovDelta: number;
  /** Subtle camera roll in degrees at peak impact. */
  rollDeg: number;
  /** Screen shake amplitude at impact. */
  shake: number;
  /** Normalized time (0..1) of peak camera drama. */
  peakT: number;
}

export interface SequenceVfxBeat {
  atT: number;
  kind: 'sparks' | 'ring';
  at: 'contact' | 'attacker' | 'defender';
  color: number;
  count: number;
  speed: number;
}

export interface SequenceSfxBeat {
  atT: number;
  kind: 'parry' | 'clang' | 'heavyClang' | 'hit' | 'heavyHit' | 'clash' | 'shove' | 'whoosh';
}

export interface PairedSequenceSpec {
  outcome: OutcomeId;
  durationMs: number;
  /** Target distance between attacker and defender at t = 0 (impact contact). */
  contactDist: number;
  /** Target distance between attacker and defender at t = 1 (end of exchange). */
  endDist: number;
  hitstopMs: number;
  slowMo: { startT: number; endT: number; scale: number } | null;
  camera: SequenceCameraCue;
  vfx: SequenceVfxBeat[];
  sfx: SequenceSfxBeat[];
  /** Sample attacker pose at normalized sequence progress t in [0..1]. */
  sampleAttacker: (t: number, lane: Lane, heavy: boolean) => PoseSample;
  /** Sample defender pose at normalized sequence progress t in [0..1]. */
  sampleDefender: (t: number, lane: Lane, heavy: boolean) => PoseSample;
  /** Honest quality flag for documentation/reporting. */
  stagingTier: 'signature' | 'paired' | 'standard';
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 2;
const bell = (x: number) => Math.sin(clamp01(x) * Math.PI);
const signOf = (lane: Lane) => (lane === 'left' ? -1 : lane === 'right' ? 1 : 0);

/** Attack clip & contact/rebound/follow-through timestamps per lane. */
function attackSlice(lane: Lane): { clip: string; tw: number; th: number; te: number } {
  if (lane === 'left') return { clip: 'Sword_Dash', tw: 0.27, th: 0.34, te: 0.52 };
  if (lane === 'top') return { clip: 'Sword_Heavy_Combo', tw: 2.52, th: 2.66, te: 2.95 };
  return { clip: 'Sword_Attack', tw: 0.34, th: 0.44, te: 0.64 };
}

export const PAIRED_SEQUENCES: Record<OutcomeId, PairedSequenceSpec> = {
  // 1. PARRY (LIGHT) — Crisp bind, outward blade sweep, attacker flung wide open + camera push-in + slow-mo
  parry_light: {
    outcome: 'parry_light',
    durationMs: 820,
    contactDist: 1.32,
    endDist: 1.95,
    hitstopMs: 135,
    slowMo: { startT: 0.08, endT: 0.48, scale: 0.34 },
    camera: { pushIn: 0.78, sideShift: 0.35, heightDelta: -0.14, fovDelta: -6.5, rollDeg: 2.2, shake: 0.11, peakT: 0.26 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'contact', color: 0x8cecff, count: 55, speed: 6.2 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0x7ce8ff, count: 1, speed: 3.4 },
      { atT: 0.26, kind: 'sparks', at: 'contact', color: 0xffffff, count: 24, speed: 4.5 },
    ],
    sfx: [
      { atT: 0.01, kind: 'parry' },
      { atT: 0.28, kind: 'whoosh' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      if (t < 0.22) {
        // Frozen at blade lock, beginning to lose leverage
        return {
          clip: sl.clip,
          clipTime: lerp(sl.th, sl.tw, t / 0.22 * 0.3),
          spineYaw: s * lerp(0.1, -0.35, t / 0.22),
          spinePitch: lerp(0.16, -0.05, t / 0.22),
          rootShift: 0.06,
          rootSide: s * 0.05,
          flash: 1 - t * 3.5,
        };
      }
      // Flung wide open into shield-break stagger
      const k = (t - 0.22) / 0.78;
      return {
        clip: 'Idle_Shield_Break',
        clipTime: lerp(0.08, 0.72, easeOut(k)),
        spineYaw: (s || 1) * lerp(-0.55, -0.25, k),
        spinePitch: lerp(-0.24, -0.08, k),
        rootShift: lerp(0.05, -0.32, easeOut(k)),
        rootSide: (s || 1) * lerp(0.18, 0.08, k),
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane);
      if (t < 0.24) {
        // Meet blade dead-on with Sword_Block
        return {
          clip: 'Sword_Block',
          clipTime: lerp(0.18, 0.26, t / 0.24),
          spineYaw: -s * 0.32,
          spinePitch: 0.08,
          rootShift: 0.08,
          rootSide: -s * 0.06,
          flash: 0.55 * (1 - t * 3),
        };
      }
      // Sweep attacker's blade aside and step in poised for riposte
      const k = (t - 0.24) / 0.76;
      return {
        clip: 'Sword_Regular_A_Rec',
        clipTime: lerp(0.04, 0.44, easeOut(k)),
        spineYaw: (s || 1) * lerp(0.55, 0.12, k),
        spinePitch: lerp(0.16, 0.04, k),
        rootShift: lerp(0.16, 0.06, k),
        rootSide: -(s || 1) * lerp(0.14, 0.04, k),
        flash: 0,
      };
    },
    stagingTier: 'signature',
  },

  // 2. PARRY (HEAVY) — Dramatic heavy deflection: deeper camera push-in, stronger slow-mo, bigger spin-out
  parry_heavy: {
    outcome: 'parry_heavy',
    durationMs: 960,
    contactDist: 1.28,
    endDist: 2.25,
    hitstopMs: 165,
    slowMo: { startT: 0.06, endT: 0.52, scale: 0.26 },
    camera: { pushIn: 0.98, sideShift: 0.48, heightDelta: -0.2, fovDelta: -9, rollDeg: 3.4, shake: 0.16, peakT: 0.25 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'contact', color: 0x60e4ff, count: 78, speed: 7.4 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0x60e4ff, count: 1, speed: 4.5 },
      { atT: 0.22, kind: 'sparks', at: 'contact', color: 0xffe9a0, count: 36, speed: 5.2 },
    ],
    sfx: [
      { atT: 0.01, kind: 'parry' },
      { atT: 0.12, kind: 'heavyClang' },
      { atT: 0.30, kind: 'whoosh' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane) || 1;
      const sl = attackSlice(lane);
      if (t < 0.20) {
        return {
          clip: sl.clip,
          clipTime: sl.th,
          spineYaw: s * lerp(0.18, -0.45, t / 0.2),
          spinePitch: 0.22,
          rootShift: 0.12,
          rootSide: s * 0.06,
          flash: 1 - t * 4,
        };
      }
      const k = (t - 0.20) / 0.80;
      return {
        clip: 'Idle_Shield_Break',
        clipTime: lerp(0.05, 0.88, easeOut(k)),
        spineYaw: s * lerp(-0.78, -0.32, k),
        spinePitch: lerp(-0.32, -0.1, k),
        rootShift: lerp(0.08, -0.48, easeOut(k)),
        rootSide: s * lerp(0.28, 0.14, k),
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane) || 1;
      if (t < 0.22) {
        return {
          clip: 'Sword_Block',
          clipTime: lerp(0.16, 0.28, t / 0.22),
          spineYaw: -s * 0.42,
          spinePitch: -0.06,
          rootShift: 0.05,
          rootSide: -s * 0.08,
          flash: 0.75 * (1 - t * 3.5),
        };
      }
      const k = (t - 0.22) / 0.78;
      return {
        clip: 'Sword_Regular_B_Rec',
        clipTime: lerp(0.04, 0.48, easeOut(k)),
        spineYaw: s * lerp(0.68, 0.15, k),
        spinePitch: lerp(0.2, 0.05, k),
        rootShift: lerp(0.2, 0.08, k),
        rootSide: -s * lerp(0.2, 0.05, k),
        flash: 0,
      };
    },
    stagingTier: 'signature',
  },

  // 3. BLADE CLASH — Symmetric same-lane blade lock, brief trembling bind, then mutual recoil
  blade_clash: {
    outcome: 'blade_clash',
    durationMs: 780,
    contactDist: 1.24,
    endDist: 2.15,
    hitstopMs: 130,
    slowMo: { startT: 0.08, endT: 0.46, scale: 0.38 },
    camera: { pushIn: 0.72, sideShift: 0.55, heightDelta: -0.1, fovDelta: -5.5, rollDeg: 1.8, shake: 0.14, peakT: 0.24 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'contact', color: 0xffe888, count: 65, speed: 6.4 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0xffe57f, count: 1, speed: 3.8 },
      { atT: 0.34, kind: 'sparks', at: 'contact', color: 0xffffff, count: 28, speed: 4.2 },
    ],
    sfx: [
      { atT: 0.01, kind: 'clash' },
      { atT: 0.34, kind: 'clang' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      const tremble = t < 0.42 ? Math.sin(t * 95) * 0.04 : 0;
      if (t < 0.42) {
        return {
          clip: sl.clip,
          clipTime: sl.th + tremble * 0.25,
          spineYaw: s * 0.24 + tremble,
          spinePitch: 0.2,
          rootShift: 0.12,
          rootSide: s * 0.06,
          flash: 0.5 * (1 - t * 2),
        };
      }
      const k = (t - 0.42) / 0.58;
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.tw, Math.sin(k * Math.PI * 0.85) * 0.8),
        spineYaw: s * lerp(0.24, -0.18, easeOut(k)),
        spinePitch: lerp(0.18, -0.18, easeOut(k)),
        rootShift: lerp(0.12, -0.35, easeOut(k)),
        rootSide: s * lerp(0.06, 0, k),
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane === 'left' ? 'right' : lane === 'right' ? 'left' : 'top');
      const tremble = t < 0.42 ? -Math.sin(t * 95) * 0.04 : 0;
      if (t < 0.42) {
        return {
          clip: sl.clip,
          clipTime: sl.th + tremble * 0.25,
          spineYaw: -s * 0.24 + tremble,
          spinePitch: 0.2,
          rootShift: 0.12,
          rootSide: -s * 0.06,
          flash: 0.5 * (1 - t * 2),
        };
      }
      const k = (t - 0.42) / 0.58;
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.tw, Math.sin(k * Math.PI * 0.85) * 0.8),
        spineYaw: -s * lerp(0.24, -0.18, easeOut(k)),
        spinePitch: lerp(0.18, -0.18, easeOut(k)),
        rootShift: lerp(0.12, -0.35, easeOut(k)),
        rootSide: -s * lerp(0.06, 0, k),
        flash: 0,
      };
    },
    stagingTier: 'signature',
  },

  // 4. HEAVY OVERPOWER — Heavy blade smashes straight through a same-lane light swing
  heavy_overpower: {
    outcome: 'heavy_overpower',
    durationMs: 840,
    contactDist: 1.34,
    endDist: 2.45,
    hitstopMs: 120,
    slowMo: { startT: 0.08, endT: 0.40, scale: 0.36 },
    camera: { pushIn: 0.65, sideShift: 0.3, heightDelta: -0.08, fovDelta: -5, rollDeg: -2.0, shake: 0.16, peakT: 0.22 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'contact', color: 0xffb347, count: 58, speed: 6.5 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0xffae42, count: 1, speed: 3.6 },
      { atT: 0.22, kind: 'sparks', at: 'defender', color: 0xff5a3c, count: 32, speed: 4.8 },
    ],
    sfx: [
      { atT: 0.01, kind: 'heavyClang' },
      { atT: 0.20, kind: 'heavyHit' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: s * lerp(0.15, -0.35, easeOut(t)),
        spinePitch: lerp(0.24, 0.08, t),
        rootShift: lerp(0.14, 0.26, easeOut(t)),
        rootSide: s * 0.05,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane) || 1;
      if (t < 0.18) {
        const sl = attackSlice(lane === 'left' ? 'right' : lane === 'right' ? 'left' : 'top');
        return {
          clip: sl.clip,
          clipTime: sl.th,
          spineYaw: -s * 0.2,
          spinePitch: 0.1,
          rootShift: 0.05,
          rootSide: 0,
          flash: 0.9,
        };
      }
      const k = (t - 0.18) / 0.82;
      return {
        clip: 'Hit_Knockback',
        clipTime: lerp(0.06, 0.78, easeOut(k)),
        spineYaw: s * lerp(0.55, 0.15, k),
        spinePitch: lerp(-0.34, -0.1, k),
        rootShift: lerp(0.0, -0.62, easeOut(k)),
        rootSide: s * 0.12,
        flash: Math.max(0, 1 - k * 2.5),
      };
    },
    stagingTier: 'signature',
  },

  // 5. BLOCK REBOUND — Same-lane block stops light; attacker's blade bounces back, defender stays grounded
  block_rebound: {
    outcome: 'block_rebound',
    durationMs: 560,
    contactDist: 1.4,
    endDist: 1.75,
    hitstopMs: 65,
    slowMo: null,
    camera: { pushIn: 0.28, sideShift: 0.15, heightDelta: 0, fovDelta: -2, rollDeg: 0.8, shake: 0.06, peakT: 0.15 },
    vfx: [{ atT: 0.02, kind: 'sparks', at: 'contact', color: 0xffe9a8, count: 28, speed: 4.4 }],
    sfx: [{ atT: 0.01, kind: 'clang' }],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.tw, bell(t) * 0.78),
        spineYaw: s * lerp(0.15, -0.22, bell(t)),
        spinePitch: lerp(0.12, -0.14, bell(t)),
        rootShift: lerp(0.08, -0.18, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane);
      return {
        clip: 'Sword_Block',
        clipTime: lerp(0.18, 0.34, easeOut(t)),
        spineYaw: -s * lerp(0.36, 0.2, t),
        spinePitch: -0.12 * bell(t),
        rootShift: lerp(0, -0.12, easeOut(t)),
        rootSide: 0,
        flash: 0.25 * (1 - t * 3),
      };
    },
    stagingTier: 'paired',
  },

  // 6. HEAVY BLOCK PUSH — Defender blocks heavy in same lane, driven back in a skidding brace with chip sparks
  heavy_block_push: {
    outcome: 'heavy_block_push',
    durationMs: 700,
    contactDist: 1.38,
    endDist: 2.25,
    hitstopMs: 95,
    slowMo: { startT: 0.06, endT: 0.28, scale: 0.55 },
    camera: { pushIn: 0.42, sideShift: 0.2, heightDelta: -0.06, fovDelta: -3.5, rollDeg: -1.4, shake: 0.11, peakT: 0.18 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'contact', color: 0xffd084, count: 44, speed: 5.5 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0xffd084, count: 1, speed: 2.8 },
    ],
    sfx: [
      { atT: 0.01, kind: 'heavyClang' },
      { atT: 0.14, kind: 'shove' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: s * lerp(0.2, -0.25, easeOut(t)),
        spinePitch: lerp(0.22, 0.06, t),
        rootShift: lerp(0.14, 0.24, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane);
      return {
        clip: 'Sword_Block',
        clipTime: lerp(0.2, 0.42, easeOut(t)),
        spineYaw: -s * lerp(0.45, 0.22, t),
        spinePitch: lerp(-0.28, -0.1, easeOut(t)),
        rootShift: lerp(0.0, -0.62, easeOut(t)),
        rootSide: -s * 0.08,
        flash: 0.45 * (1 - t * 2.5),
      };
    },
    stagingTier: 'paired',
  },

  // 7. WRONG LANE HIT — Defender visibly blocks the WRONG lane while attacker slices cleanly through the open lane
  wrong_lane_hit: {
    outcome: 'wrong_lane_hit',
    durationMs: 620,
    contactDist: 1.44,
    endDist: 1.98,
    hitstopMs: 85,
    slowMo: null,
    camera: { pushIn: 0.4, sideShift: 0.22, heightDelta: 0, fovDelta: -3, rollDeg: 1.5, shake: 0.1, peakT: 0.16 },
    vfx: [{ atT: 0.03, kind: 'sparks', at: 'defender', color: 0xff4b6a, count: 34, speed: 4.8 }],
    sfx: [{ atT: 0.02, kind: 'hit' }],
    sampleAttacker(t, lane) {
      const s = signOf(lane);
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: s * lerp(0.1, -0.32, easeOut(t)),
        spinePitch: lerp(0.16, 0.04, t),
        rootShift: lerp(0.1, 0.18, easeOut(t)),
        rootSide: s * 0.06,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane) || 1;
      if (t < 0.22) {
        // Still committed to blocking the opposite/wrong lane!
        return {
          clip: 'Sword_Block',
          clipTime: 0.24,
          spineYaw: s * 0.62,
          spinePitch: 0.05,
          rootShift: 0,
          rootSide: s * 0.12,
          flash: 1 - t * 3,
        };
      }
      const k = (t - 0.22) / 0.78;
      return {
        clip: lane === 'top' ? 'Hit_Head' : 'Hit_Chest',
        clipTime: lerp(0.04, 0.56, easeOut(k)),
        spineYaw: -s * lerp(0.35, 0.1, k),
        spinePitch: lerp(-0.24, -0.05, k),
        rootShift: lerp(0, -0.34, easeOut(k)),
        rootSide: -s * 0.06,
        flash: Math.max(0, 0.8 - k * 2.5),
      };
    },
    stagingTier: 'paired',
  },

  // 8. EARLY BLOCK PUNISH — Defender's block drops just before impact; strike cuts through the lowering guard
  early_block_punish: {
    outcome: 'early_block_punish',
    durationMs: 580,
    contactDist: 1.46,
    endDist: 1.92,
    hitstopMs: 75,
    slowMo: null,
    camera: { pushIn: 0.3, sideShift: 0.14, heightDelta: 0, fovDelta: -2.5, rollDeg: 1.0, shake: 0.09, peakT: 0.18 },
    vfx: [{ atT: 0.03, kind: 'sparks', at: 'defender', color: 0xff965a, count: 28, speed: 4.4 }],
    sfx: [{ atT: 0.02, kind: 'hit' }],
    sampleAttacker(t, lane) {
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.1, -0.26, t),
        spinePitch: lerp(0.15, 0.03, t),
        rootShift: lerp(0.1, 0.16, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      if (t < 0.14) {
        return {
          clip: 'Sword_Block',
          clipTime: lerp(0.42, 0.55, t / 0.14),
          spineYaw: 0,
          spinePitch: 0.06,
          rootShift: 0,
          rootSide: 0,
          flash: 0.8,
        };
      }
      const k = (t - 0.14) / 0.86;
      return {
        clip: lane === 'top' ? 'Hit_Head' : 'Hit_Chest',
        clipTime: lerp(0.04, 0.54, easeOut(k)),
        spineYaw: signOf(lane) * lerp(0.32, 0.06, k),
        spinePitch: lerp(-0.22, -0.04, k),
        rootShift: lerp(0, -0.28, easeOut(k)),
        rootSide: 0,
        flash: Math.max(0, 0.7 - k * 2.5),
      };
    },
    stagingTier: 'paired',
  },

  // 9. LATE BLOCK PIERCE — Defender raises blade too late; sparks clip the rising steel then hit lands
  late_block_pierce: {
    outcome: 'late_block_pierce',
    durationMs: 560,
    contactDist: 1.44,
    endDist: 1.88,
    hitstopMs: 70,
    slowMo: null,
    camera: { pushIn: 0.28, sideShift: 0.14, heightDelta: 0, fovDelta: -2, rollDeg: 0.9, shake: 0.08, peakT: 0.15 },
    vfx: [
      { atT: 0.01, kind: 'sparks', at: 'contact', color: 0xffe099, count: 14, speed: 3.6 },
      { atT: 0.05, kind: 'sparks', at: 'defender', color: 0xff7043, count: 22, speed: 4.2 },
    ],
    sfx: [
      { atT: 0.01, kind: 'clang' },
      { atT: 0.05, kind: 'hit' },
    ],
    sampleAttacker(t, lane) {
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.12, -0.24, t),
        spinePitch: lerp(0.14, 0.04, t),
        rootShift: lerp(0.1, 0.15, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      if (t < 0.16) {
        // Half-raised block caught during startup
        return {
          clip: 'Sword_Block',
          clipTime: lerp(0.03, 0.12, t / 0.16),
          spineYaw: -signOf(lane) * 0.18,
          spinePitch: -0.05,
          rootShift: 0,
          rootSide: 0,
          flash: 0.85,
        };
      }
      const k = (t - 0.16) / 0.84;
      return {
        clip: lane === 'top' ? 'Hit_Head' : 'Hit_Chest',
        clipTime: lerp(0.05, 0.52, easeOut(k)),
        spineYaw: signOf(lane) * lerp(0.28, 0.05, k),
        spinePitch: lerp(-0.2, -0.04, k),
        rootShift: lerp(0, -0.24, easeOut(k)),
        rootSide: 0,
        flash: Math.max(0, 0.65 - k * 2.5),
      };
    },
    stagingTier: 'paired',
  },

  // 10. CROSS-LANE TRADE — Both fighters strike through different lanes simultaneously and mutually stagger
  cross_trade: {
    outcome: 'cross_trade',
    durationMs: 740,
    contactDist: 1.5,
    endDist: 2.2,
    hitstopMs: 115,
    slowMo: { startT: 0.06, endT: 0.36, scale: 0.45 },
    camera: { pushIn: 0.52, sideShift: 0.4, heightDelta: 0.05, fovDelta: -4.5, rollDeg: 0, shake: 0.15, peakT: 0.2 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'attacker', color: 0xe08aff, count: 32, speed: 5.0 },
      { atT: 0.02, kind: 'sparks', at: 'defender', color: 0xff6a4a, count: 32, speed: 5.0 },
      { atT: 0.02, kind: 'ring', at: 'contact', color: 0xe08aff, count: 1, speed: 3.5 },
    ],
    sfx: [
      { atT: 0.01, kind: 'hit' },
      { atT: 0.05, kind: 'heavyHit' },
    ],
    sampleAttacker(t, lane) {
      const s = signOf(lane) || 1;
      const sl = attackSlice(lane);
      if (t < 0.22) {
        return {
          clip: sl.clip,
          clipTime: lerp(sl.th, sl.te, t / 0.22 * 0.5),
          spineYaw: s * 0.15,
          spinePitch: 0.16,
          rootShift: 0.1,
          rootSide: s * 0.12,
          flash: 1 - t * 3,
        };
      }
      const k = (t - 0.22) / 0.78;
      return {
        clip: 'Hit_Chest',
        clipTime: lerp(0.05, 0.58, easeOut(k)),
        spineYaw: -s * lerp(0.32, 0.08, k),
        spinePitch: lerp(-0.24, -0.06, k),
        rootShift: lerp(0.08, -0.32, easeOut(k)),
        rootSide: s * lerp(0.12, 0.04, k),
        flash: Math.max(0, 0.7 - k * 2.4),
      };
    },
    sampleDefender(t, lane) {
      const s = signOf(lane) || 1;
      const sl = attackSlice(lane); // same local lane = opposite shared lane!
      if (t < 0.22) {
        return {
          clip: sl.clip,
          clipTime: lerp(sl.th, sl.te, t / 0.22 * 0.5),
          spineYaw: s * 0.15,
          spinePitch: 0.16,
          rootShift: 0.1,
          rootSide: -s * 0.12,
          flash: 1 - t * 3,
        };
      }
      const k = (t - 0.22) / 0.78;
      return {
        clip: 'Hit_Chest',
        clipTime: lerp(0.05, 0.58, easeOut(k)),
        spineYaw: -s * lerp(0.32, 0.08, k),
        spinePitch: lerp(-0.24, -0.06, k),
        rootShift: lerp(0.08, -0.32, easeOut(k)),
        rootSide: -s * lerp(0.12, 0.04, k),
        flash: Math.max(0, 0.7 - k * 2.4),
      };
    },
    stagingTier: 'signature',
  },

  // 11. CLEAN HIT (LIGHT) — Fast lane-matched strike + directional flinch
  clean_hit_light: {
    outcome: 'clean_hit_light',
    durationMs: 480,
    contactDist: 1.48,
    endDist: 1.82,
    hitstopMs: 55,
    slowMo: null,
    camera: { pushIn: 0.2, sideShift: 0.1, heightDelta: 0, fovDelta: -1.5, rollDeg: 0.6, shake: 0.07, peakT: 0.14 },
    vfx: [{ atT: 0.02, kind: 'sparks', at: 'defender', color: 0xffd89b, count: 20, speed: 3.8 }],
    sfx: [{ atT: 0.01, kind: 'hit' }],
    sampleAttacker(t, lane) {
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.1, -0.2, t),
        spinePitch: lerp(0.12, 0.02, t),
        rootShift: lerp(0.08, 0.12, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      return {
        clip: lane === 'top' ? 'Hit_Head' : 'Hit_Chest',
        clipTime: lerp(0.04, 0.48, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.28, 0.04, t),
        spinePitch: lerp(-0.18, -0.03, t),
        rootShift: lerp(0, -0.22, easeOut(t)),
        rootSide: 0,
        flash: Math.max(0, 0.9 - t * 3),
      };
    },
    stagingTier: 'standard',
  },

  // 12. CLEAN HIT (HEAVY) — Heavy cleave with knockback stagger + brief slow-mo
  clean_hit_heavy: {
    outcome: 'clean_hit_heavy',
    durationMs: 740,
    contactDist: 1.44,
    endDist: 2.38,
    hitstopMs: 110,
    slowMo: { startT: 0.06, endT: 0.30, scale: 0.48 },
    camera: { pushIn: 0.5, sideShift: 0.22, heightDelta: -0.06, fovDelta: -4, rollDeg: -1.8, shake: 0.14, peakT: 0.18 },
    vfx: [
      { atT: 0.02, kind: 'sparks', at: 'defender', color: 0xff5a3c, count: 42, speed: 5.2 },
      { atT: 0.02, kind: 'ring', at: 'defender', color: 0xff5a3c, count: 1, speed: 3.0 },
    ],
    sfx: [{ atT: 0.01, kind: 'heavyHit' }],
    sampleAttacker(t, lane) {
      const sl = attackSlice(lane);
      return {
        clip: sl.clip,
        clipTime: lerp(sl.th, sl.te, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.18, -0.36, easeOut(t)),
        spinePitch: lerp(0.22, 0.06, t),
        rootShift: lerp(0.12, 0.22, easeOut(t)),
        rootSide: 0,
        flash: 0,
      };
    },
    sampleDefender(t, lane) {
      return {
        clip: 'Hit_Knockback',
        clipTime: lerp(0.05, 0.76, easeOut(t)),
        spineYaw: signOf(lane) * lerp(0.45, 0.1, t),
        spinePitch: lerp(-0.32, -0.08, t),
        rootShift: lerp(0, -0.58, easeOut(t)),
        rootSide: signOf(lane) * 0.08,
        flash: Math.max(0, 1 - t * 2.5),
      };
    },
    stagingTier: 'paired',
  },
};
