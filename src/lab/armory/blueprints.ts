/**
 * Weapon blueprints and variant definitions for De Magia.
 *
 * Pure data + stat/move resolution helpers with no DOM or Three.js dependencies,
 * ready to be wired directly into `/lab/world/` and `/lab/duel/` later.
 *
 * Model orientation convention (glTF Y-up, matching `src/lab/world/weapons.ts`):
 *   - Origin at the primary hand grip (or palm hover center for grimoires).
 *   - +Y toward the weapon tip / top limb / book top.
 *   - +X toward the primary cutting edge / bow forward aim / open page face.
 */

export type WeaponClassId = 'sword' | 'bow' | 'grimoire';

export type InputSlot = 'leftTap' | 'leftHold' | 'rightClick' | 'rightClickLeft';

export type TraditionAffinity = 'none' | 'kabbalah' | 'vedic' | 'daoist';

export type WeaponRarity = 'Standard' | 'Artisan' | 'Relic' | 'Esoteric';

export interface MoveSpec {
  slot: InputSlot;
  inputLabel: string;
  name: string;
  summary: string;
  /** Multiplier applied to effective weapon damage (0 for utility/stance moves). */
  damageMult: number;
  /** Milliseconds from input to active frame / release. */
  startupMs: number;
  /** Milliseconds of recovery after active frame. */
  recoveryMs: number;
  /** Prana (stamina) cost. */
  staminaCost: number;
  /** Effective reach or projectile range in meters. */
  rangeM: number;
  /** Multiplier on weapon posture break (0 if move deals no posture damage). */
  postureMult: number;
  /** Short gameplay tags (e.g. "3-hit chain", "Feintable", "Hyper-armor"). */
  properties: string[];
}

export interface BaseStats {
  /** Base hit damage in HP before move multipliers. */
  damage: number;
  /** Attack cadence multiplier (1.0 = baseline, higher = faster startup & recovery). */
  speed: number;
  /** Effective reach or optimal range in meters. */
  range: number;
  /** Weapon mass in kg (influences swing commitment and poise). */
  weight: number;
  /** Base critical strike chance in percent (0–100). */
  critChance: number;
  /** Base posture damage per standard hit. */
  postureBreak: number;
  /** Arcane / tradition scaling multiplier (1.0 = 100%). */
  focusPower: number;
  /** Stamina cost multiplier (1.0 = baseline, lower = more efficient). */
  staminaCostMult: number;
}

export interface StatModifiers {
  damageMult?: number;
  speedMult?: number;
  rangeDelta?: number;
  weightDelta?: number;
  critBonus?: number;
  postureBreakMult?: number;
  focusPowerMult?: number;
  staminaCostMult?: number;
}

export interface MoveOverride {
  name?: string;
  summary?: string;
  damageMultDelta?: number;
  startupMsDelta?: number;
  recoveryMsDelta?: number;
  staminaCostDelta?: number;
  rangeMDelta?: number;
  postureMultDelta?: number;
  addProperties?: string[];
  removeProperties?: string[];
}

export interface BehaviorMod {
  id: string;
  title: string;
  /** Which of the four inputs this variant alters (or 'passive' if global). */
  affects: InputSlot | 'passive';
  description: string;
  /** Concrete adjustments applied to the affected move when resolving moves. */
  moveOverride?: MoveOverride;
  /** Structured gameplay parameters for combat systems to consume. */
  params: Record<string, number | string | boolean>;
}

export interface ViewerFrame {
  /** Look-at height as fraction of model bounding-box height. */
  target: number;
  /** Camera distance as multiple of bounding sphere / max extent. */
  dist: number;
  /** Camera elevation factor. */
  elev: number;
  /** Optional presentation tilt [rx, ry, rz] in radians. */
  tilt?: [number, number, number];
  /** Vertical lift above the turntable floor in meters. */
  lift?: number;
}

export interface WeaponVariant {
  id: string;
  blueprintId: WeaponClassId;
  name: string;
  subtitle: string;
  rarity: WeaponRarity;
  traditionAffinity: TraditionAffinity;
  /** Public URL path to the in-house Blender GLB. */
  modelPath: string;
  palette: {
    primary: string;
    accent: string;
    glow: string;
  };
  lore: string;
  statMods: StatModifiers;
  behavior: BehaviorMod;
  viewerFrame: ViewerFrame;
}

export interface WeaponBlueprint {
  id: WeaponClassId;
  name: string;
  role: string;
  summary: string;
  gripConvention: string;
  baseStats: BaseStats;
  moves: Record<InputSlot, MoveSpec>;
  variants: WeaponVariant[];
}

export interface ResolvedMove extends MoveSpec {
  /** Computed HP damage for this variant + move (rounded). */
  resolvedDamage: number;
  /** Computed posture damage for this variant + move (rounded). */
  resolvedPosture: number;
  /** True when the variant's unique behavior directly modifies this move. */
  modifiedByVariant: boolean;
}

export const INPUT_SLOT_ORDER: InputSlot[] = [
  'leftTap',
  'leftHold',
  'rightClick',
  'rightClickLeft',
];

export const TRADITION_META: Record<
  TraditionAffinity,
  { label: string; color: string; role: string }
> = {
  none: { label: 'Unaligned', color: '#8b9bb4', role: 'Martial baseline' },
  kabbalah: { label: 'Kabbalah', color: '#6cb4ff', role: 'Control · silver-blue' },
  vedic: { label: 'Vedic', color: '#f59e2d', role: 'Ranged · saffron-gold' },
  daoist: { label: 'Daoist', color: '#27c48b', role: 'Close range · jade' },
};

export const WEAPON_BLUEPRINTS: WeaponBlueprint[] = [
  {
    id: 'sword',
    name: 'Sword',
    role: 'Directional melee duel',
    summary:
      'Three-guard melee weapon built on the /lab/duel/ rules: directional lights, feintable charged heavies, timed heavy parries, and guard breaks.',
    gripConvention: 'Origin at leather grip center; +Y blade tip, +X primary edge.',
    baseStats: {
      damage: 20,
      speed: 1.0,
      range: 1.5,
      weight: 1.4,
      critChance: 10,
      postureBreak: 18,
      focusPower: 0.75,
      staminaCostMult: 1.0,
    },
    moves: {
      leftTap: {
        slot: 'leftTap',
        inputLabel: 'Left Tap',
        name: 'Directional Light',
        summary: 'Fast cut from the active left, top, or right guard; chains up to 3 hits.',
        damageMult: 0.75,
        startupMs: 420,
        recoveryMs: 360,
        staminaCost: 12,
        rangeM: 1.5,
        postureMult: 0.65,
        properties: ['3-hit chain', 'Directional guard'],
      },
      leftHold: {
        slot: 'leftHold',
        inputLabel: 'Left Hold',
        name: 'Charged Heavy',
        summary: 'High-commitment directional cleave. Release right click mid wind-up to feint; timed release from matching guard parries.',
        damageMult: 1.65,
        startupMs: 760,
        recoveryMs: 620,
        staminaCost: 24,
        rangeM: 1.85,
        postureMult: 1.55,
        properties: ['Feintable', 'Parry on match', 'Chip damage'],
      },
      rightClick: {
        slot: 'rightClick',
        inputLabel: 'Right Click',
        name: 'Guard Stance / Break',
        summary: 'Hold to lock on and steer left/top/right guard with the mouse; tap to shove and guard-break a blocking foe.',
        damageMult: 0.2,
        startupMs: 360,
        recoveryMs: 420,
        staminaCost: 16,
        rangeM: 1.15,
        postureMult: 2.1,
        properties: ['Hold: 3-guard lock', 'Tap: Guard break'],
      },
      rightClickLeft: {
        slot: 'rightClickLeft',
        inputLabel: 'Right Click + Left',
        name: 'Stance Thrust',
        summary: 'Guard-locked lunging thrust that closes distance and punishes recovery frames.',
        damageMult: 1.25,
        startupMs: 500,
        recoveryMs: 480,
        staminaCost: 20,
        rangeM: 2.35,
        postureMult: 1.15,
        properties: ['Gap closer', 'Linear pierce'],
      },
    },
    variants: [
      {
        id: 'sword_moonwater',
        blueprintId: 'sword',
        name: 'Moonwater Jian',
        subtitle: 'Balanced ritual straight sword',
        rarity: 'Standard',
        traditionAffinity: 'daoist',
        modelPath: '/armory/sword_moonwater.glb',
        palette: { primary: '#b8cbe0', accent: '#c9a45c', glow: '#3ee0a8' },
        lore: 'A double-edged jade-channelled jian forged for measured footwork and clean parry-ripostes.',
        statMods: {
          damageMult: 1.0,
          speedMult: 1.05,
          rangeDelta: 0.05,
          weightDelta: -0.1,
          critBonus: 3,
          postureBreakMult: 1.0,
          focusPowerMult: 1.15,
          staminaCostMult: 0.95,
        },
        behavior: {
          id: 'flowing_riposte',
          title: 'Flowing Riposte',
          affects: 'rightClickLeft',
          description:
            'Stance Thrust recovers 140 ms faster and chains directly into a directional light finisher.',
          moveOverride: {
            name: 'Flowing Thrust',
            recoveryMsDelta: -140,
            addProperties: ['Chains to Light'],
          },
          params: { recoveryReductionMs: 140, chainsIntoLight: true },
        },
        viewerFrame: { target: 0.5, dist: 1.28, elev: 0.08, tilt: [0, 0, -0.45], lift: 0.22 },
      },
      {
        id: 'sword_sunbreaker',
        blueprintId: 'sword',
        name: 'Sunbreaker Greatsword',
        subtitle: 'Heavy two-handed solar blade',
        rarity: 'Artisan',
        traditionAffinity: 'vedic',
        modelPath: '/armory/sword_sunbreaker.glb',
        palette: { primary: '#d4b886', accent: '#b85b22', glow: '#ff9d2e' },
        lore: 'Broad twin-fullered greatsword with a flared brass sun-guard; slow to wind up, devastating on impact.',
        statMods: {
          damageMult: 1.38,
          speedMult: 0.78,
          rangeDelta: 0.45,
          weightDelta: 1.8,
          critBonus: -2,
          postureBreakMult: 1.48,
          focusPowerMult: 1.05,
          staminaCostMult: 1.25,
        },
        behavior: {
          id: 'shattering_cleave',
          title: 'Shattering Cleave',
          affects: 'leftHold',
          description:
            'Charged Heavy gains hyper-armor during the strike arc and deals +35% bonus heavy damage and +45% posture break, at +220 ms slower startup.',
          moveOverride: {
            name: 'Shattering Cleave',
            damageMultDelta: 0.35,
            startupMsDelta: 220,
            postureMultDelta: 0.45,
            addProperties: ['Hyper-armor'],
          },
          params: { hyperArmorDuringStrike: true, bonusHeavyMult: 0.35, bonusPostureMult: 0.45 },
        },
        viewerFrame: { target: 0.5, dist: 1.35, elev: 0.08, tilt: [0, 0, -0.42], lift: 0.16 },
      },
      {
        id: 'sword_seraph_rapier',
        blueprintId: 'sword',
        name: 'Seraphic Estoc',
        subtitle: 'Long-reach silver thrusting blade',
        rarity: 'Relic',
        traditionAffinity: 'kabbalah',
        modelPath: '/armory/sword_seraph_rapier.glb',
        palette: { primary: '#d7e6f5', accent: '#6999d6', glow: '#7cc6ff' },
        lore: 'A needle-tapered diamond-section estoc guarded by swept silver-blue basket arcs etched with control sigils.',
        statMods: {
          damageMult: 0.88,
          speedMult: 1.18,
          rangeDelta: 0.4,
          weightDelta: -0.45,
          critBonus: 12,
          postureBreakMult: 0.82,
          focusPowerMult: 1.25,
          staminaCostMult: 0.88,
        },
        behavior: {
          id: 'needle_counter',
          title: 'Needle Counter',
          affects: 'rightClickLeft',
          description:
            'Stance Thrust extends reach by +0.7 m and deals +25% counter-hit damage against foes caught mid wind-up.',
          moveOverride: {
            name: 'Needle Counter',
            rangeMDelta: 0.7,
            startupMsDelta: -60,
            addProperties: ['Counter-hit +25%'],
          },
          params: { bonusReachM: 0.7, counterHitDamageMult: 1.25 },
        },
        viewerFrame: { target: 0.5, dist: 1.32, elev: 0.08, tilt: [0, 0, -0.45], lift: 0.2 },
      },
      {
        id: 'sword_crimson_dao',
        blueprintId: 'sword',
        name: 'Jade-Edge Dao',
        subtitle: 'Curved saber built for relentless chains',
        rarity: 'Esoteric',
        traditionAffinity: 'daoist',
        modelPath: '/armory/sword_crimson_dao.glb',
        palette: { primary: '#384b49', accent: '#c94038', glow: '#2ae39c' },
        lore: 'Single-edged curved dao with a weighted clipped tip and jade-inlaid spine built to overwhelm guards through tempo.',
        statMods: {
          damageMult: 0.94,
          speedMult: 1.24,
          rangeDelta: -0.15,
          weightDelta: -0.25,
          critBonus: 6,
          postureBreakMult: 0.92,
          focusPowerMult: 1.1,
          staminaCostMult: 0.82,
        },
        behavior: {
          id: 'whirling_chain',
          title: 'Whirling Chain',
          affects: 'leftTap',
          description:
            'Directional Light expands from a 3-hit to a 4-hit chain; each consecutive light cuts startup by 12%.',
          moveOverride: {
            name: 'Whirling Light',
            startupMsDelta: -50,
            removeProperties: ['3-hit chain'],
            addProperties: ['4-hit chain', 'Accelerating'],
          },
          params: { chainLength: 4, startupSpeedupPerHit: 0.12 },
        },
        viewerFrame: { target: 0.5, dist: 1.26, elev: 0.08, tilt: [0, 0, -0.45], lift: 0.24 },
      },
    ],
  },
  {
    id: 'bow',
    name: 'Bow',
    role: 'Precision ranged & mobility',
    summary:
      'Fluid draw-and-loose weapon: mobile snap shots on tap, high-velocity piercing draws on hold, and over-the-shoulder aiming on right click.',
    gripConvention: 'Origin at riser grip; +Y upper limb, +X forward aim direction.',
    baseStats: {
      damage: 18,
      speed: 1.0,
      range: 24.0,
      weight: 1.1,
      critChance: 15,
      postureBreak: 14,
      focusPower: 0.9,
      staminaCostMult: 1.0,
    },
    moves: {
      leftTap: {
        slot: 'leftTap',
        inputLabel: 'Left Tap',
        name: 'Snap Shot',
        summary: 'Quick hip-level arrow loosed on the move with minimal slowdown.',
        damageMult: 0.7,
        startupMs: 260,
        recoveryMs: 280,
        staminaCost: 10,
        rangeM: 18,
        postureMult: 0.5,
        properties: ['Full move speed', 'Fast draw'],
      },
      leftHold: {
        slot: 'leftHold',
        inputLabel: 'Left Hold',
        name: 'Full Draw',
        summary: 'Draws the string to full tension for flat trajectory, high velocity, and heavy impact.',
        damageMult: 1.75,
        startupMs: 740,
        recoveryMs: 360,
        staminaCost: 22,
        rangeM: 32,
        postureMult: 1.4,
        properties: ['Charge scaling', 'High velocity'],
      },
      rightClick: {
        slot: 'rightClick',
        inputLabel: 'Right Click',
        name: 'Over-Shoulder Aim',
        summary: 'Hold to draw into tight over-shoulder sightlines, cutting spread and enabling weak-point crits.',
        damageMult: 0,
        startupMs: 140,
        recoveryMs: 120,
        staminaCost: 0,
        rangeM: 34,
        postureMult: 0,
        properties: ['Weak-point crits', 'Tight reticle'],
      },
      rightClickLeft: {
        slot: 'rightClickLeft',
        inputLabel: 'Right Click + Left',
        name: 'Precision Loose',
        summary: 'Sighted release with zero hip-spread and bonus weak-point multiplier.',
        damageMult: 1.35,
        startupMs: 420,
        recoveryMs: 300,
        staminaCost: 16,
        rangeM: 34,
        postureMult: 1.1,
        properties: ['Zero spread', 'Weak-point x1.5'],
      },
    },
    variants: [
      {
        id: 'bow_ash_recurve',
        blueprintId: 'bow',
        name: 'Windrise Recurve',
        subtitle: 'Laminated ash and horn hunter bow',
        rarity: 'Standard',
        traditionAffinity: 'none',
        modelPath: '/armory/bow_ash_recurve.glb',
        palette: { primary: '#8c6239', accent: '#dfd3bc', glow: '#a9d8ff' },
        lore: 'A reliable laminated ash recurve wrapped in stitched calfskin, balanced for skirmishing across open meadows.',
        statMods: {
          damageMult: 1.0,
          speedMult: 1.06,
          rangeDelta: 0,
          weightDelta: -0.1,
          critBonus: 2,
          postureBreakMult: 1.0,
          focusPowerMult: 1.0,
          staminaCostMult: 0.92,
        },
        behavior: {
          id: 'nimble_draw',
          title: 'Nimble Draw',
          affects: 'leftTap',
          description:
            'Snap Shot suffers zero movement bloom and refunds 20% of its stamina cost on hit.',
          moveOverride: {
            name: 'Nimble Snap',
            staminaCostDelta: -2,
            addProperties: ['Zero move bloom', '20% stamina refund'],
          },
          params: { moveSpreadMult: 0, staminaRefundOnHit: 0.2 },
        },
        viewerFrame: { target: 0.5, dist: 1.32, elev: 0.06, tilt: [0, 0.35, -0.1], lift: 0.12 },
      },
      {
        id: 'bow_surya_greatbow',
        blueprintId: 'bow',
        name: 'Surya Greatbow',
        subtitle: 'Heavy solar warbow with brass limb fins',
        rarity: 'Artisan',
        traditionAffinity: 'vedic',
        modelPath: '/armory/bow_surya_greatbow.glb',
        palette: { primary: '#d99a32', accent: '#4a2b1d', glow: '#ff9626' },
        lore: 'An oversized brass-reinforced warbow crowned with radiant fins; every full draw rings like a temple gong.',
        statMods: {
          damageMult: 1.42,
          speedMult: 0.74,
          rangeDelta: 10.0,
          weightDelta: 1.2,
          critBonus: 4,
          postureBreakMult: 1.55,
          focusPowerMult: 1.25,
          staminaCostMult: 1.3,
        },
        behavior: {
          id: 'solar_piercer',
          title: 'Solar Piercer',
          affects: 'leftHold',
          description:
            'Full Draw pierces up to 2 targets in a line and deals +40% posture damage, at +320 ms longer draw.',
          moveOverride: {
            name: 'Solar Piercer',
            damageMultDelta: 0.3,
            startupMsDelta: 320,
            postureMultDelta: 0.4,
            rangeMDelta: 10,
            addProperties: ['Pierces 2 foes', 'Flame trail'],
          },
          params: { pierceCount: 2, bonusPostureMult: 0.4, extraDrawMs: 320 },
        },
        viewerFrame: { target: 0.5, dist: 1.38, elev: 0.06, tilt: [0, 0.35, -0.08], lift: 0.08 },
      },
      {
        id: 'bow_zephyr_shortbow',
        blueprintId: 'bow',
        name: 'Bamboo Swallow Shortbow',
        subtitle: 'Compact lacquer-and-jade horsebow',
        rarity: 'Relic',
        traditionAffinity: 'daoist',
        modelPath: '/armory/bow_zephyr_shortbow.glb',
        palette: { primary: '#2d6b56', accent: '#b8322a', glow: '#36e3a1' },
        lore: 'Asymmetric reflex horsebow of lacquered bamboo and jade tips, tuned for rapid close-mid skirmishing.',
        statMods: {
          damageMult: 0.84,
          speedMult: 1.28,
          rangeDelta: -5.0,
          weightDelta: -0.35,
          critBonus: 5,
          postureBreakMult: 0.85,
          focusPowerMult: 1.15,
          staminaCostMult: 0.82,
        },
        behavior: {
          id: 'twin_nock',
          title: 'Twin Nock',
          affects: 'rightClickLeft',
          description:
            'Precision Loose fires two arrows in a tight vertical pair (65% damage each), doubling on-hit procs.',
          moveOverride: {
            name: 'Twin Nock',
            damageMultDelta: 0.15,
            startupMsDelta: -60,
            addProperties: ['2 arrows (65% ea)', '2x proc'],
          },
          params: { projectileCount: 2, perArrowDamageMult: 0.65 },
        },
        viewerFrame: { target: 0.5, dist: 1.28, elev: 0.06, tilt: [0, 0.35, -0.12], lift: 0.18 },
      },
      {
        id: 'bow_sephirot_arbalest',
        blueprintId: 'bow',
        name: 'Astral Sight Bow',
        subtitle: 'Silver-alloy geometric bow with focus prisms',
        rarity: 'Esoteric',
        traditionAffinity: 'kabbalah',
        modelPath: '/armory/bow_sephirot_arbalest.glb',
        palette: { primary: '#cfdced', accent: '#365682', glow: '#75c2ff' },
        lore: 'Twin silver-blue sighting rings suspend sapphire prisms along the riser, painting geometric trajectories in mid-air.',
        statMods: {
          damageMult: 1.06,
          speedMult: 0.94,
          rangeDelta: 6.0,
          weightDelta: 0.25,
          critBonus: 10,
          postureBreakMult: 1.05,
          focusPowerMult: 1.38,
          staminaCostMult: 1.05,
        },
        behavior: {
          id: 'harmonic_lock',
          title: 'Harmonic Lock',
          affects: 'rightClick',
          description:
            'Holding Over-Shoulder Aim for 0.6 s paints a control mark; the next shot curves slightly toward the target for +25% damage.',
          moveOverride: {
            name: 'Harmonic Sight',
            addProperties: ['0.6s lock mark', 'Homing +25%'],
          },
          params: { lockTimeSec: 0.6, markedDamageMult: 1.25, homingStrength: 0.35 },
        },
        viewerFrame: { target: 0.5, dist: 1.34, elev: 0.06, tilt: [0, 0.35, -0.1], lift: 0.12 },
      },
    ],
  },
  {
    id: 'grimoire',
    name: 'Grimoire',
    role: 'Arcane focus & tradition amplifier',
    summary:
      'Floating spellcasting codex that channels tradition arts: crisp glyph bolts on tap, charged page verses on hold, and a focused reading ward on right click.',
    gripConvention: 'Origin at spine hover center; +Y book top, +X open pages facing target.',
    baseStats: {
      damage: 16,
      speed: 1.0,
      range: 18.0,
      weight: 0.9,
      critChance: 12,
      postureBreak: 12,
      focusPower: 1.35,
      staminaCostMult: 1.0,
    },
    moves: {
      leftTap: {
        slot: 'leftTap',
        inputLabel: 'Left Tap',
        name: 'Glyph Bolt',
        summary: 'Crisp arcane projectile flicked from the open pages; weaves cleanly between dodges.',
        damageMult: 0.85,
        startupMs: 310,
        recoveryMs: 290,
        staminaCost: 11,
        rangeM: 18,
        postureMult: 0.6,
        properties: ['Mobile cast', 'Tradition-tinted'],
      },
      leftHold: {
        slot: 'leftHold',
        inputLabel: 'Left Hold',
        name: 'Incantation Burst',
        summary: 'Channels a fuller page verse into a charged AoE detonation or amplified tradition spell.',
        damageMult: 1.85,
        startupMs: 820,
        recoveryMs: 520,
        staminaCost: 26,
        rangeM: 20,
        postureMult: 1.45,
        properties: ['AoE burst', 'Charge scaling'],
      },
      rightClick: {
        slot: 'rightClick',
        inputLabel: 'Right Click',
        name: 'Arcane Ward / Focus',
        summary: 'Raises the grimoire into a steady reading stance, projecting a directional ward and aim reticle.',
        damageMult: 0,
        startupMs: 180,
        recoveryMs: 160,
        staminaCost: 4,
        rangeM: 22,
        postureMult: 0,
        properties: ['Directional ward', 'Aim reticle'],
      },
      rightClickLeft: {
        slot: 'rightClickLeft',
        inputLabel: 'Right Click + Left',
        name: 'Focused Invocation',
        summary: 'Places a precision sigil or fires a concentrated beam directly at the aimed reticle point.',
        damageMult: 1.45,
        startupMs: 460,
        recoveryMs: 400,
        staminaCost: 20,
        rangeM: 24,
        postureMult: 1.1,
        properties: ['Reticle target', 'Tradition synergy'],
      },
    },
    variants: [
      {
        id: 'grimoire_sefer',
        blueprintId: 'grimoire',
        name: 'Sefer Yetzirah Codex',
        subtitle: 'Indigo-leather tome with sapphire rune ring',
        rarity: 'Standard',
        traditionAffinity: 'kabbalah',
        modelPath: '/armory/grimoire_sefer.glb',
        palette: { primary: '#223357', accent: '#c9d7e8', glow: '#78c3ff' },
        lore: 'Bound in silver-clasped indigo leather with ten raised sephirot nodes and an orbiting geometric halo.',
        statMods: {
          damageMult: 1.0,
          speedMult: 1.04,
          rangeDelta: 2.0,
          weightDelta: 0,
          critBonus: 4,
          postureBreakMult: 1.0,
          focusPowerMult: 1.15,
          staminaCostMult: 0.94,
        },
        behavior: {
          id: 'resonant_margin',
          title: 'Resonant Margin',
          affects: 'rightClickLeft',
          description:
            'Focused Invocation leaves a 3 s ground control sigil that slows enemies inside by 30%.',
          moveOverride: {
            name: 'Binding Invocation',
            addProperties: ['3s slow sigil (-30%)'],
          },
          params: { sigilDurationSec: 3.0, slowPercent: 30 },
        },
        viewerFrame: { target: 0.5, dist: 1.42, elev: 0.14, tilt: [0.18, -0.38, 0.06], lift: 0.28 },
      },
      {
        id: 'grimoire_agni_sutra',
        blueprintId: 'grimoire',
        name: 'Agni Mandala Folio',
        subtitle: 'Saffron & brass wide-leaf solar scripture',
        rarity: 'Artisan',
        traditionAffinity: 'vedic',
        modelPath: '/armory/grimoire_agni_sutra.glb',
        palette: { primary: '#c45b1a', accent: '#ebb84b', glow: '#ffaa2b' },
        lore: 'Wide palm-folio leaves bound between gilded mandala plates that radiate intense solar heat when opened.',
        statMods: {
          damageMult: 1.32,
          speedMult: 0.84,
          rangeDelta: 4.0,
          weightDelta: 0.45,
          critBonus: 3,
          postureBreakMult: 1.25,
          focusPowerMult: 1.32,
          staminaCostMult: 1.22,
        },
        behavior: {
          id: 'solar_overcharge',
          title: 'Solar Overcharge',
          affects: 'leftHold',
          description:
            'Incantation Burst widens its blast radius by +45% and ignites foes for burn damage, at +25% stamina cost.',
          moveOverride: {
            name: 'Solar Incantation',
            damageMultDelta: 0.25,
            staminaCostDelta: 6,
            addProperties: ['+45% radius', 'Ignites'],
          },
          params: { radiusMult: 1.45, appliesBurn: true, extraStaminaMult: 1.25 },
        },
        viewerFrame: { target: 0.5, dist: 1.44, elev: 0.14, tilt: [0.2, -0.35, 0.05], lift: 0.28 },
      },
      {
        id: 'grimoire_jade_scroll',
        blueprintId: 'grimoire',
        name: 'Verdant Talisman Compendium',
        subtitle: 'Jade-lacquered accordion folio with paper talismans',
        rarity: 'Relic',
        traditionAffinity: 'daoist',
        modelPath: '/armory/grimoire_jade_scroll.glb',
        palette: { primary: '#1e6e58', accent: '#c73a32', glow: '#32e6a4' },
        lore: 'An accordion-fold jade-backed scripture trailing vermilion cords and glowing talisman slips for rapid close-quarters casting.',
        statMods: {
          damageMult: 0.9,
          speedMult: 1.25,
          rangeDelta: -4.0,
          weightDelta: -0.25,
          critBonus: 6,
          postureBreakMult: 0.92,
          focusPowerMult: 1.12,
          staminaCostMult: 0.85,
        },
        behavior: {
          id: 'snap_talisman',
          title: 'Snap Talisman',
          affects: 'leftTap',
          description:
            'Glyph Bolt fans out 3 close-range talisman slips with 35% faster startup (45% damage per slip).',
          moveOverride: {
            name: 'Talisman Fan',
            startupMsDelta: -100,
            rangeMDelta: -5,
            addProperties: ['3-slip fan', 'Close range'],
          },
          params: { fanCount: 3, perSlipDamageMult: 0.45, startupMult: 0.65 },
        },
        viewerFrame: { target: 0.5, dist: 1.42, elev: 0.14, tilt: [0.18, -0.38, 0.05], lift: 0.28 },
      },
      {
        id: 'grimoire_obsidian_lexicon',
        blueprintId: 'grimoire',
        name: 'Hollow Lexicon',
        subtitle: 'Chained basalt codex with recessed ember core',
        rarity: 'Esoteric',
        traditionAffinity: 'none',
        modelPath: '/armory/grimoire_obsidian_lexicon.glb',
        palette: { primary: '#2a2d38', accent: '#b88b4a', glow: '#c87dff' },
        lore: 'A heavy slate-and-brass grimoire bound in notched iron clasps; its ward snaps shut to turn enemy spells back.',
        statMods: {
          damageMult: 1.26,
          speedMult: 0.8,
          rangeDelta: -1.0,
          weightDelta: 0.85,
          critBonus: 8,
          postureBreakMult: 1.42,
          focusPowerMult: 1.28,
          staminaCostMult: 1.18,
        },
        behavior: {
          id: 'rift_recitation',
          title: 'Rift Recitation',
          affects: 'rightClick',
          description:
            'Raising Arcane Ward within 280 ms of an incoming projectile reflects it back as a heavy stagger bolt.',
          moveOverride: {
            name: 'Rift Ward',
            addProperties: ['280ms spell reflect', 'High stagger'],
          },
          params: { reflectWindowMs: 280, reflectedPostureMult: 1.6 },
        },
        viewerFrame: { target: 0.5, dist: 1.44, elev: 0.14, tilt: [0.18, -0.38, 0.05], lift: 0.28 },
      },
    ],
  },
];

export function getBlueprint(id: WeaponClassId): WeaponBlueprint {
  const bp = WEAPON_BLUEPRINTS.find((b) => b.id === id);
  if (!bp) throw new Error(`Unknown weapon blueprint: ${id}`);
  return bp;
}

export function getVariant(id: string): { blueprint: WeaponBlueprint; variant: WeaponVariant } {
  for (const blueprint of WEAPON_BLUEPRINTS) {
    const variant = blueprint.variants.find((v) => v.id === id);
    if (variant) return { blueprint, variant };
  }
  throw new Error(`Unknown weapon variant: ${id}`);
}

export function getAllVariants(): WeaponVariant[] {
  return WEAPON_BLUEPRINTS.flatMap((b) => b.variants);
}

/**
 * Resolve a variant's effective stats from its parent blueprint's base stats.
 */
export function resolveVariantStats(
  blueprint: WeaponBlueprint,
  variant: WeaponVariant,
): BaseStats {
  const b = blueprint.baseStats;
  const m = variant.statMods;
  return {
    damage: Math.round(b.damage * (m.damageMult ?? 1) * 10) / 10,
    speed: Math.round(b.speed * (m.speedMult ?? 1) * 100) / 100,
    range: Math.max(0.5, Math.round((b.range + (m.rangeDelta ?? 0)) * 100) / 100),
    weight: Math.max(0.2, Math.round((b.weight + (m.weightDelta ?? 0)) * 100) / 100),
    critChance: Math.max(0, Math.min(100, Math.round(b.critChance + (m.critBonus ?? 0)))),
    postureBreak: Math.round(b.postureBreak * (m.postureBreakMult ?? 1) * 10) / 10,
    focusPower: Math.round(b.focusPower * (m.focusPowerMult ?? 1) * 100) / 100,
    staminaCostMult: Math.round(b.staminaCostMult * (m.staminaCostMult ?? 1) * 100) / 100,
  };
}

/**
 * Resolve all four input moves for a variant, applying stat scaling and the variant's behavior override.
 */
export function resolveVariantMoves(
  blueprint: WeaponBlueprint,
  variant: WeaponVariant,
): Record<InputSlot, ResolvedMove> {
  const stats = resolveVariantStats(blueprint, variant);
  const speedRatio = stats.speed / blueprint.baseStats.speed;
  const rangeDelta = stats.range - blueprint.baseStats.range;
  const out = {} as Record<InputSlot, ResolvedMove>;

  for (const slot of INPUT_SLOT_ORDER) {
    const base = blueprint.moves[slot];
    const isAffected = variant.behavior.affects === slot;
    const ov = isAffected ? variant.behavior.moveOverride : undefined;

    const damageMult = Math.max(0, +(base.damageMult + (ov?.damageMultDelta ?? 0)).toFixed(2));
    const postureMult = Math.max(0, +(base.postureMult + (ov?.postureMultDelta ?? 0)).toFixed(2));
    const startupMs = Math.max(
      80,
      Math.round(base.startupMs / speedRatio + (ov?.startupMsDelta ?? 0)),
    );
    const recoveryMs = Math.max(
      80,
      Math.round(base.recoveryMs / speedRatio + (ov?.recoveryMsDelta ?? 0)),
    );
    const staminaCost = Math.max(
      0,
      Math.round(base.staminaCost * stats.staminaCostMult + (ov?.staminaCostDelta ?? 0)),
    );
    const rangeM = Math.max(
      0.5,
      Math.round((base.rangeM + rangeDelta + (ov?.rangeMDelta ?? 0)) * 100) / 100,
    );
    const removed = new Set(ov?.removeProperties ?? []);
    const baseProps = base.properties.filter((p) => !removed.has(p));
    const properties = ov?.addProperties
      ? [...baseProps, ...ov.addProperties]
      : baseProps;

    out[slot] = {
      ...base,
      name: ov?.name ?? base.name,
      summary: ov?.summary ?? base.summary,
      damageMult,
      postureMult,
      startupMs,
      recoveryMs,
      staminaCost,
      rangeM,
      properties,
      resolvedDamage: Math.round(stats.damage * damageMult),
      resolvedPosture: Math.round(stats.postureBreak * postureMult),
      modifiedByVariant: isAffected,
    };
  }

  return out;
}
