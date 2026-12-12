export type SourceId = 'ual1' | 'ual2' | 'kaykit' | 'cmu' | 'bandai' | 'authored';
export type Verdict = 'keep' | 'maybe' | 'drop';

export interface SourceInfo {
  label: string;
  url: string;
  licence: string;
  how: string;
}

export const SOURCES: Record<SourceId, SourceInfo> = {
  ual1: {
    label: 'Quaternius UAL 1', licence: 'CC0',
    url: 'https://quaternius.itch.io/universal-animation-library',
    how: 'native rig (already in repo)',
  },
  ual2: {
    label: 'Quaternius UAL 2', licence: 'CC0',
    url: 'https://quaternius.itch.io/universal-animation-library-2',
    how: 'same rig, bone names remapped (fingers kept)',
  },
  kaykit: {
    label: 'KayKit Character Animations 1.1', licence: 'CC0',
    url: 'https://kaylousberg.itch.io/kaykit-character-animations',
    how: 'retargeted from the chibi Rig_Medium (no fingers, no neck)',
  },
  cmu: {
    label: 'CMU Graphics Lab mocap (cgspeed BVH)', licence: 'CMU custom: free incl. commercial, not CC',
    url: 'http://mocap.cs.cmu.edu/',
    how: 'optical mocap, BVH resampled to 30 fps, retargeted (no fingers)',
  },
  bandai: {
    label: 'Bandai Namco Research Motiondataset 1', licence: 'CC BY-NC 4.0 (not committed, fetched from GitHub)',
    url: 'https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset',
    how: 'studio mocap BVH fetched at runtime, retargeted (no fingers)',
  },
  authored: {
    label: 'Authored in this lab', licence: 'repo code',
    url: 'https://github.com/rohanmahajan5/de-magia/tree/main/src/lab/animsets',
    how: 'finger poses layered over a library clip',
  },
};

export interface Entry {
  id: string;
  label: string;
  cat: string;
  src: SourceId;
  /** file inside the source (kaykit pack name, bvh file) */
  file?: string;
  /** one clip, or several played as a chain with crossfades */
  clips: string[];
  range?: [number, number];
  verdict: Verdict;
  why: string;
  loop?: boolean;
  sword?: boolean;
  mudra?: string;
}

export const CATEGORIES = [
  'Sword combos',
  'Strikes (fists, palms)',
  'Kicks',
  'Blocks and parries',
  'Dodges and dashes',
  'Lock-on locomotion (strafe, backstep)',
  'Spell casting',
  'Hand seals (mudra layer)',
  'Hit reactions and knockdowns',
  'Stances and forms',
];
const [SWORD, STRIKE, KICK, BLOCK, DODGE, LOCO, CAST, SEAL, HIT, STANCE] = CATEGORIES;

const BN = 'https://raw.githubusercontent.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset/master/dataset/Bandai-Namco-Research-Motiondataset-1/data/dataset-1_';
export const bandaiUrl = (f: string) => `${BN}${f}.bvh`;



export const ENTRIES: Entry[] = [
  { id: 'ual1-sword', label: 'Sword_Attack (current game clip)', cat: SWORD, src: 'ual1', clips: ['Sword_Attack'], verdict: 'keep', why: 'Baseline. One clean diagonal slash; nothing to chain it with.', sword: true },
  { id: 'ual2-sword-a', label: 'Sword_Regular_A', cat: SWORD, src: 'ual2', clips: ['Sword_Regular_A'], verdict: 'keep', why: 'First hit of a 3-hit string, same rig so fingers grip correctly.', sword: true },
  { id: 'ual2-sword-b', label: 'Sword_Regular_B', cat: SWORD, src: 'ual2', clips: ['Sword_Regular_B'], verdict: 'keep', why: 'Backhand follow-up, reads clearly from behind.', sword: true },
  { id: 'ual2-sword-c', label: 'Sword_Regular_C', cat: SWORD, src: 'ual2', clips: ['Sword_Regular_C'], verdict: 'keep', why: 'Finisher of the string.', sword: true },
  { id: 'ual2-sword-combo', label: 'Sword_Regular_Combo (A-B-C baked)', cat: SWORD, src: 'ual2', clips: ['Sword_Regular_Combo'], verdict: 'keep', why: 'The closest thing here to a Genshin 3-hit normal string, but grounded: no hop, spin or aerial beat.', sword: true },
  { id: 'ual2-sword-chain', label: 'A > B > C chained with cancels', cat: SWORD, src: 'ual2', clips: ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C'], verdict: 'keep', why: 'Same three clips cut on input instead of baked: this is how the game would play them.', sword: true },
  { id: 'ual2-sword-heavy', label: 'Sword_Heavy_Combo', cat: SWORD, src: 'ual2', clips: ['Sword_Heavy_Combo'], verdict: 'keep', why: 'Charged / heavy string with big wind-ups; good for a slow Elden-Ring-weight attack.', sword: true },
  { id: 'ual2-sword-dash', label: 'Sword_Dash', cat: SWORD, src: 'ual2', clips: ['Sword_Dash'], verdict: 'keep', why: 'Gap-closing thrust, the only attack with real forward travel.', sword: true },
  { id: 'kk-1h-chop', label: '1H Chop', cat: SWORD, src: 'kaykit', clips: ['Melee_1H_Attack_Chop'], verdict: 'maybe', why: 'Snappy but chibi-timed (very few frames); stiff on adult proportions.', file: 'CombatMelee', sword: true },
  { id: 'kk-1h-diag', label: '1H Slice Diagonal', cat: SWORD, src: 'kaykit', clips: ['Melee_1H_Attack_Slice_Diagonal'], verdict: 'maybe', why: 'Usable as an extra combo hit.', file: 'CombatMelee', sword: true },
  { id: 'kk-1h-horiz', label: '1H Slice Horizontal', cat: SWORD, src: 'kaykit', clips: ['Melee_1H_Attack_Slice_Horizontal'], verdict: 'maybe', why: 'Usable as an extra combo hit.', file: 'CombatMelee', sword: true },
  { id: 'kk-1h-stab', label: '1H Stab', cat: SWORD, src: 'kaykit', clips: ['Melee_1H_Attack_Stab'], verdict: 'maybe', why: 'Only thrust besides Sword_Dash.', file: 'CombatMelee', sword: true },
  { id: 'kk-1h-jump', label: '1H Jump Chop', cat: SWORD, src: 'kaykit', clips: ['Melee_1H_Attack_Jump_Chop'], verdict: 'maybe', why: 'Only aerial / plunging attack found in any CC0 pack. Jump height is exaggerated by the leg-length scaling in the retarget.', file: 'CombatMelee', sword: true },
  { id: 'kk-2h-spin', label: '2H Spin', cat: SWORD, src: 'kaykit', clips: ['Melee_2H_Attack_Spin'], verdict: 'maybe', why: 'Spin slash, the most Genshin-like flourish in the CC0 packs.', file: 'CombatMelee', sword: true },
  { id: 'kk-2h-chop', label: '2H Chop', cat: SWORD, src: 'kaykit', clips: ['Melee_2H_Attack_Chop'], verdict: 'maybe', why: 'Overhead greatsword chop.', file: 'CombatMelee', sword: true },
  { id: 'kk-2h-slice', label: '2H Slice', cat: SWORD, src: 'kaykit', clips: ['Melee_2H_Attack_Slice'], verdict: 'maybe', why: 'Two-handed sweep.', file: 'CombatMelee', sword: true },
  { id: 'kk-dual-slice', label: 'Dual-wield Slice', cat: SWORD, src: 'kaykit', clips: ['Melee_Dualwield_Attack_Slice'], verdict: 'drop', why: 'Needs a second weapon; left hand looks empty.', file: 'CombatMelee', sword: true },
  { id: 'cmu-sword', label: 'CMU 02_07 swordplay (mocap)', cat: SWORD, src: 'cmu', clips: ['02_07'], verdict: 'drop', why: 'Two-handed prop swordplay that looks like practice drills. Long take, would need cutting; the one-handed prop leaves the left hand floating.', file: '02_07', sword: true },
  { id: 'bn-slash1', label: 'Bandai slash_normal_001 (mocap)', cat: SWORD, src: 'bandai', clips: ['slash_normal_001'], verdict: 'drop', why: 'Best-looking slash here (acted for games), but CC BY-NC: cannot ship. Shown for comparison only, not committed.', file: 'slash_normal_001', sword: true },
  { id: 'bn-slash2', label: 'Bandai slash_normal_002 (mocap)', cat: SWORD, src: 'bandai', clips: ['slash_normal_002'], verdict: 'drop', why: 'Same: good motion, non-commercial licence.', file: 'slash_normal_002', sword: true },
  { id: 'ual1-jab', label: 'Punch_Jab (current)', cat: STRIKE, src: 'ual1', clips: ['Punch_Jab'], verdict: 'keep', why: 'Baseline.' },
  { id: 'ual1-cross', label: 'Punch_Cross (current)', cat: STRIKE, src: 'ual1', clips: ['Punch_Cross'], verdict: 'keep', why: 'Baseline.' },
  { id: 'ual-fist-chain', label: 'Jab > Cross > Hook chained', cat: STRIKE, src: 'ual2', clips: ['Punch_Jab', 'Punch_Cross', 'Melee_Hook'], verdict: 'keep', why: 'UAL1 + UAL2 clips chain into a 3-hit fist string because they share a rig and guard pose.' },
  { id: 'ual2-hook', label: 'Melee_Hook', cat: STRIKE, src: 'ual2', clips: ['Melee_Hook'], verdict: 'keep', why: 'Wide hook; third hit for the fist string.' },
  { id: 'kk-punch', label: 'Unarmed Punch A', cat: STRIKE, src: 'kaykit', clips: ['Melee_Unarmed_Attack_Punch_A'], verdict: 'drop', why: 'Weaker than the UAL punches.', file: 'CombatMelee' },
  { id: 'cmu-punch', label: 'CMU 02_05 punch / strike', cat: STRIKE, src: 'cmu', clips: ['02_05'], verdict: 'maybe', why: 'Believable weight shift; needs trimming and a guard pose to be usable.', file: '02_05' },
  { id: 'cmu-boxing', label: 'CMU 14_01 boxing', cat: STRIKE, src: 'cmu', clips: ['14_01'], verdict: 'maybe', why: 'Long boxing take: footwork and guard are real, individual punches are small and fast.', file: '14_01' },
  { id: 'cmu-punchkick', label: 'CMU 113_13 punch and kick', cat: STRIKE, src: 'cmu', clips: ['113_13'], verdict: 'maybe', why: 'Karate-style drill; could be cut into single strikes.', file: '113_13' },
  { id: 'bn-punch', label: 'Bandai punch_normal_001', cat: STRIKE, src: 'bandai', clips: ['punch_normal_001'], verdict: 'drop', why: 'Clean game-ready punch; CC BY-NC.', file: 'punch_normal_001' },
  { id: 'kk-kick', label: 'Unarmed Kick', cat: KICK, src: 'kaykit', clips: ['Melee_Unarmed_Attack_Kick'], verdict: 'keep', why: 'Only CC0 kick found. Front kick, short, works after retarget.', file: 'CombatMelee' },
  { id: 'cmu-kick', label: 'CMU 74_03 low kick', cat: KICK, src: 'cmu', clips: ['74_03'], verdict: 'drop', why: 'Mostly a walk-up with a small leg lift; does not read as an attack.', file: '74_03' },
  { id: 'cmu-acro1', label: 'CMU 85_05 acrobatic kick/flip', cat: KICK, src: 'cmu', clips: ['85_05'], verdict: 'maybe', why: 'Capoeira-like motion; feet slide after retarget.', file: '85_05' },
  { id: 'cmu-acro2', label: 'CMU 88_06 acrobatics', cat: KICK, src: 'cmu', clips: ['88_06'], verdict: 'maybe', why: 'Flips; needs foot IK to be usable.', file: '88_06' },
  { id: 'bn-kick', label: 'Bandai kick_normal_001', cat: KICK, src: 'bandai', clips: ['kick_normal_001'], verdict: 'drop', why: 'Long take with a lot of stance around the kick; CC BY-NC so not shippable anyway.', file: 'kick_normal_001' },
  { id: 'ual2-sword-block', label: 'Sword_Block', cat: BLOCK, src: 'ual2', clips: ['Sword_Block'], verdict: 'keep', why: 'Raised-blade guard with impact; best block found.', sword: true },
  { id: 'ual2-shield-loop', label: 'Idle_Shield_Loop', cat: BLOCK, src: 'ual2', clips: ['Idle_Shield_Loop'], verdict: 'keep', why: 'Held guard stance; could hold a ward instead of a shield.' },
  { id: 'ual2-shield-break', label: 'Idle_Shield_Break (guard break)', cat: BLOCK, src: 'ual2', clips: ['Idle_Shield_Break'], verdict: 'keep', why: 'Guard-break stagger: needed for a stamina/posture system.' },
  { id: 'ual2-shield-oneshot', label: 'Shield_OneShot (parry swat)', cat: BLOCK, src: 'ual2', clips: ['Shield_OneShot'], verdict: 'keep', why: 'Quick swat, the only thing here that reads as a parry.' },
  { id: 'ual2-shield-dash', label: 'Shield_Dash', cat: BLOCK, src: 'ual2', clips: ['Shield_Dash'], verdict: 'maybe', why: 'Shoulder charge.' },
  { id: 'kk-block', label: 'Melee_Block', cat: BLOCK, src: 'kaykit', clips: ['Melee_Block'], verdict: 'maybe', why: 'Enter-guard.', file: 'CombatMelee', sword: true },
  { id: 'kk-blocking', label: 'Melee_Blocking (loop)', cat: BLOCK, src: 'kaykit', clips: ['Melee_Blocking'], verdict: 'maybe', why: 'Held guard.', file: 'CombatMelee', loop: true, sword: true },
  { id: 'kk-block-hit', label: 'Melee_Block_Hit', cat: BLOCK, src: 'kaykit', clips: ['Melee_Block_Hit'], verdict: 'keep', why: 'Blocked-impact recoil; UAL has no equivalent.', file: 'CombatMelee', sword: true },
  { id: 'kk-block-attack', label: 'Melee_Block_Attack (riposte)', cat: BLOCK, src: 'kaykit', clips: ['Melee_Block_Attack'], verdict: 'keep', why: 'Counter out of guard: a guard-counter like Elden Ring.', file: 'CombatMelee', sword: true },
  { id: 'cmu-defend', label: 'CMU 102_27 defensive movement', cat: BLOCK, src: 'cmu', clips: ['102_27'], verdict: 'drop', why: 'Basketball defence shuffle, not a combat guard.', file: '102_27' },
  { id: 'ual1-roll', label: 'Roll (current)', cat: DODGE, src: 'ual1', clips: ['Roll'], verdict: 'keep', why: 'Baseline forward roll.' },
  { id: 'kk-dodge-f', label: 'Dodge_Forward', cat: DODGE, src: 'kaykit', clips: ['Dodge_Forward'], verdict: 'keep', why: 'Short hop-dash; with Back/Left/Right gives a 4-way dodge set.', file: 'MovementAdvanced' },
  { id: 'kk-dodge-b', label: 'Dodge_Backward', cat: DODGE, src: 'kaykit', clips: ['Dodge_Backward'], verdict: 'keep', why: 'Backstep.', file: 'MovementAdvanced' },
  { id: 'kk-dodge-l', label: 'Dodge_Left', cat: DODGE, src: 'kaykit', clips: ['Dodge_Left'], verdict: 'keep', why: 'Side-step left.', file: 'MovementAdvanced' },
  { id: 'kk-dodge-r', label: 'Dodge_Right', cat: DODGE, src: 'kaykit', clips: ['Dodge_Right'], verdict: 'keep', why: 'Side-step right.', file: 'MovementAdvanced' },
  { id: 'ual2-slide', label: 'Slide Start > Loop > Exit', cat: DODGE, src: 'ual2', clips: ['Slide_Start', 'Slide_Loop', 'Slide_Exit'], verdict: 'maybe', why: 'Low slide; could be an evade under a sweep.' },
  { id: 'ual2-ninja', label: 'NinjaJump Start > Idle > Land', cat: DODGE, src: 'ual2', clips: ['NinjaJump_Start', 'NinjaJump_Idle_Loop', 'NinjaJump_Land'], verdict: 'maybe', why: 'Tucked leap; qinggong-style evade.' },
  { id: 'cmu-duck', label: 'CMU 77_09 duck', cat: DODGE, src: 'cmu', clips: ['77_09'], verdict: 'maybe', why: 'Natural duck under an object.', file: '77_09' },
  { id: 'cmu-sidestep', label: 'CMU 127_13 running side-step', cat: DODGE, src: 'cmu', clips: ['127_13'], verdict: 'maybe', why: 'Running juke.', file: '127_13' },
  { id: 'bn-dash', label: 'Bandai dash_normal_001', cat: DODGE, src: 'bandai', clips: ['dash_normal_001'], verdict: 'drop', why: 'CC BY-NC.', file: 'dash_normal_001' },
  { id: 'kk-strafe-l', label: 'Running_Strafe_Left', cat: LOCO, src: 'kaykit', clips: ['Running_Strafe_Left'], verdict: 'keep', why: 'Only CC0 strafe loop found. Fills the lock-on gap, but the arms stay held wide (chibi source pose) even after pulling them in.', file: 'MovementAdvanced', loop: true },
  { id: 'kk-strafe-r', label: 'Running_Strafe_Right', cat: LOCO, src: 'kaykit', clips: ['Running_Strafe_Right'], verdict: 'keep', why: 'Mirror of the above.', file: 'MovementAdvanced', loop: true },
  { id: 'kk-back', label: 'Walking_Backwards', cat: LOCO, src: 'kaykit', clips: ['Walking_Backwards'], verdict: 'keep', why: 'Backpedal for lock-on.', file: 'MovementAdvanced', loop: true },
  { id: 'ual1-jog', label: 'Jog_Fwd_Loop (current)', cat: LOCO, src: 'ual1', clips: ['Jog_Fwd_Loop'], verdict: 'keep', why: 'Baseline forward loop for comparison with the strafes.', loop: true },
  { id: 'cmu-sidestep83', label: 'CMU 83_33 sidestep', cat: LOCO, src: 'cmu', clips: ['83_33'], verdict: 'maybe', why: 'Real side-step; not a loop, would need cutting.', file: '83_33' },
  { id: 'bn-walk-l', label: 'Bandai walk-left', cat: LOCO, src: 'bandai', clips: ['walk-left_normal_001'], verdict: 'drop', why: 'Proper strafe walk; CC BY-NC.', file: 'walk-left_normal_001' },
  { id: 'bn-walk-r', label: 'Bandai walk-right', cat: LOCO, src: 'bandai', clips: ['walk-right_normal_001'], verdict: 'drop', why: 'CC BY-NC.', file: 'walk-right_normal_001' },
  { id: 'bn-walk-b', label: 'Bandai walk-back', cat: LOCO, src: 'bandai', clips: ['walk-back_normal_001'], verdict: 'drop', why: 'CC BY-NC.', file: 'walk-back_normal_001' },
  { id: 'ual1-spell', label: 'Spell_Simple Enter > Idle > Shoot > Exit (current)', cat: CAST, src: 'ual1', clips: ['Spell_Simple_Enter', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot', 'Spell_Simple_Exit'], verdict: 'keep', why: 'Baseline one-hand cast; closest to an Elden Ring staff-point cast.' },
  { id: 'kk-magic-shoot', label: 'Ranged_Magic_Shoot', cat: CAST, src: 'kaykit', clips: ['Ranged_Magic_Shoot'], verdict: 'keep', why: 'Quick projectile flick; fits a Glintstone Pebble / catalyst normal attack.', file: 'CombatRanged' },
  { id: 'kk-magic-raise', label: 'Ranged_Magic_Raise', cat: CAST, src: 'kaykit', clips: ['Ranged_Magic_Raise'], verdict: 'keep', why: 'Arm raised overhead; fits a summon-from-above or incantation.', file: 'CombatRanged' },
  { id: 'kk-magic-cast', label: 'Ranged_Magic_Spellcasting', cat: CAST, src: 'kaykit', clips: ['Ranged_Magic_Spellcasting'], verdict: 'keep', why: 'Short two-hand channel with the arms held apart.', file: 'CombatRanged' },
  { id: 'kk-magic-long', label: 'Ranged_Magic_Spellcasting_Long', cat: CAST, src: 'kaykit', clips: ['Ranged_Magic_Spellcasting_Long'], verdict: 'keep', why: 'Long channel; fits a Comet Azur-style sustained cast.', file: 'CombatRanged' },
  { id: 'kk-magic-summon', label: 'Ranged_Magic_Summon', cat: CAST, src: 'kaykit', clips: ['Ranged_Magic_Summon'], verdict: 'keep', why: 'Ground summon gesture.', file: 'CombatRanged' },
  { id: 'ual2-throw', label: 'OverhandThrow', cat: CAST, src: 'ual2', clips: ['OverhandThrow'], verdict: 'maybe', why: 'Works as a lobbed spell (Klee-style bomb toss).' },
  { id: 'kk-throw', label: 'Throw', cat: CAST, src: 'kaykit', clips: ['Throw'], verdict: 'maybe', why: 'Second throw variant.', file: 'General' },
  { id: 'seal-sword', label: 'Sword-fingers seal (jian jue) over cast idle', cat: SEAL, src: 'authored', clips: ['Spell_Simple_Idle_Loop'], verdict: 'maybe', why: "Finger pose layered on the UAL cast idle. No free pack has hand seals; this shows the rig's fingers can do them.", mudra: 'sword', loop: true },
  { id: 'seal-jnana', label: 'Jnana / chin mudra over cast idle', cat: SEAL, src: 'authored', clips: ['Spell_Simple_Idle_Loop'], verdict: 'maybe', why: 'Thumb-index ring, other fingers open.', mudra: 'jnana', loop: true },
  { id: 'seal-fist', label: 'Vajra fist over shield stance', cat: SEAL, src: 'authored', clips: ['Idle_Shield_Loop'], verdict: 'maybe', why: 'Closed fists on the guard stance.', mudra: 'fist', loop: true },
  { id: 'seal-horns', label: 'Karana mudra over magic raise', cat: SEAL, src: 'authored', clips: ['Spell_Simple_Idle_Loop'], verdict: 'maybe', why: 'Index and pinky extended.', mudra: 'karana', loop: true },
  { id: 'seal-cycle', label: 'Seal sequence (cycles four seals)', cat: SEAL, src: 'authored', clips: ['Spell_Simple_Idle_Loop'], verdict: 'maybe', why: 'Fingers blend between seals every 0.6 s; arms do not move, so it does not read as a Naruto-style two-hand seal chain.', mudra: 'cycle', loop: true },
  { id: 'cmu-taichi', label: 'CMU 12_04 tai chi', cat: SEAL, src: 'cmu', clips: ['12_04'], verdict: 'keep', why: 'Real tai chi form: the only source with Daoist-looking slow circular arm work. Good base for channelled casts.', file: '12_04' },
  { id: 'cmu-yoga', label: 'CMU 111_38 yoga', cat: SEAL, src: 'cmu', clips: ['111_38'], verdict: 'maybe', why: 'Yoga posture flow; possible meditation / charge pose.', file: '111_38' },
  { id: 'ual1-hit-chest', label: 'Hit_Chest (current)', cat: HIT, src: 'ual1', clips: ['Hit_Chest'], verdict: 'keep', why: 'Baseline light flinch.' },
  { id: 'ual1-hit-head', label: 'Hit_Head (current)', cat: HIT, src: 'ual1', clips: ['Hit_Head'], verdict: 'keep', why: 'Baseline light flinch.' },
  { id: 'ual2-knockback', label: 'Hit_Knockback', cat: HIT, src: 'ual2', clips: ['Hit_Knockback'], verdict: 'keep', why: 'Heavy hit that throws the body back and down: the missing knockdown.' },
  { id: 'ual2-knock-getup', label: 'Hit_Knockback > LayToIdle', cat: HIT, src: 'ual2', clips: ['Hit_Knockback', 'LayToIdle'], verdict: 'keep', why: 'Knockdown plus get-up, chains cleanly.' },
  { id: 'ual1-death', label: 'Death01 (current)', cat: HIT, src: 'ual1', clips: ['Death01'], verdict: 'keep', why: 'Baseline.' },
  { id: 'kk-hit-a', label: 'Hit_A', cat: HIT, src: 'kaykit', clips: ['Hit_A'], verdict: 'maybe', why: 'Extra flinch variant.', file: 'General' },
  { id: 'kk-hit-b', label: 'Hit_B', cat: HIT, src: 'kaykit', clips: ['Hit_B'], verdict: 'maybe', why: 'Extra flinch variant.', file: 'General' },
  { id: 'kk-death-a', label: 'Death_A', cat: HIT, src: 'kaykit', clips: ['Death_A'], verdict: 'maybe', why: 'Fall backwards.', file: 'General' },
  { id: 'kk-death-b', label: 'Death_B', cat: HIT, src: 'kaykit', clips: ['Death_B'], verdict: 'maybe', why: 'Fall forwards.', file: 'General' },
  { id: 'cmu-fall', label: 'CMU 90_05 cartwheel / tumble', cat: HIT, src: 'cmu', clips: ['90_05'], verdict: 'maybe', why: 'Acrobatic tumble rather than a knockdown; hands and feet float off the ground after retarget.', file: '90_05' },
  { id: 'cmu-fall2', label: 'CMU 87_01 handspring / acrobatics', cat: HIT, src: 'cmu', clips: ['87_01'], verdict: 'maybe', why: 'Same caveat: acrobatics, not a hit reaction.', file: '87_01' },
  { id: 'ual1-sword-idle', label: 'Sword_Idle (current)', cat: STANCE, src: 'ual1', clips: ['Sword_Idle'], verdict: 'keep', why: 'Baseline armed stance.', sword: true, loop: true },
  { id: 'ual1-punch-enter', label: 'Punch_Enter (guard)', cat: STANCE, src: 'ual1', clips: ['Punch_Enter'], verdict: 'keep', why: 'Fist guard.' },
  { id: 'kk-2h-idle', label: 'Melee_2H_Idle', cat: STANCE, src: 'kaykit', clips: ['Melee_2H_Idle'], verdict: 'maybe', why: 'Two-handed stance.', file: 'CombatMelee', sword: true, loop: true },
  { id: 'kk-unarmed-idle', label: 'Melee_Unarmed_Idle', cat: STANCE, src: 'kaykit', clips: ['Melee_Unarmed_Idle'], verdict: 'maybe', why: 'Bouncy fist stance.', file: 'CombatMelee', loop: true },
  { id: 'cmu-09', label: 'CMU 09_12 run', cat: STANCE, src: 'cmu', clips: ['09_12'], verdict: 'drop', why: 'Sanity-check clip for the BVH retarget, not combat.', file: '09_12' },
  { id: 'cmu-76', label: 'CMU 76_02 walk back then strike', cat: STANCE, src: 'cmu', clips: ['76_02'], verdict: 'maybe', why: 'Avoid-then-counter sequence.', file: '76_02' },
  { id: 'cmu-86', label: 'CMU 86_01 jumps, kicks, punches', cat: STANCE, src: 'cmu', clips: ['86_01'], verdict: 'maybe', why: 'Long mixed take; a mine for single moves.', file: '86_01' },
  { id: 'cmu-111', label: 'CMU 111_07 lie down on ground', cat: STANCE, src: 'cmu', clips: ['111_07'], verdict: 'maybe', why: 'Ends lying on the ground; could be cut into a slow collapse.', file: '111_07' },
];
