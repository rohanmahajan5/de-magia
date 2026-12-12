export type Verdict = 'keep' | 'maybe' | 'drop' | '?';

export interface CharDef {
  id: string;
  name: string;
  group: string;
  url: string;
  format: 'gltf' | 'vrm';
  rig?: 'ual' | 'mixamo' | 'quaternius' | 'kaykit' | 'vrm';
  source: string;
  sourceUrl: string;
  licence: string;
  /** false = loaded from the upstream URL at runtime because the licence is outside CC0 / CC-BY / MIT. */
  committed: boolean;
  verdict: Verdict;
  notes: string;
  scale?: number;
  yaw?: number;
  /** Hide meshes parented under bones whose name matches (packs that ship weapons inside the character file). */
  hideUnder?: RegExp;
  defaultOwnClip?: string;
}

export interface WeaponDef {
  id: string;
  name: string;
  url: string;
  source: string;
  sourceUrl: string;
  licence: string;
  verdict: Verdict;
  notes: string;
  /** Final length in metres on a 1.75 m character. */
  length: number;
  /** Where the hand grips, as a fraction of the length from the pommel end. */
  grip: number;
  flip?: boolean;
  roll?: number;
}

const C = '/characters';
const THREE_EX = 'https://raw.githubusercontent.com/mrdoob/three.js/r172/examples/models/gltf';
const VRM_SPEC = 'https://raw.githubusercontent.com/vrm-c/vrm-specification/master/samples';
const PP = 'https://poly.pizza/m/';

export const CHARACTERS: CharDef[] = [
  // ---- Anime (VRM) ----
  {
    id: 'vroid-vivi', name: 'VRoid Vivi', group: 'Anime (VRM)', url: `${C}/vroid/Vivi.vrm`, format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/360014900273',
    licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Closest proportions and shading to the Genshin in-game character renders (tall cel-shaded body, large eyes, spring-bone hair and skirt). Retarget is clean, 52/52 bones incl. fingers. Outfit is a casual dress, not layered fantasy robes; character reads young.',
  },
  {
    id: 'vroid-victoria', name: 'VRoid Victoria Rubin', group: 'Anime (VRM)', url: `${C}/vroid/Victoria_Rubin.vrm`, format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/360014900233',
    licence: 'CC0', committed: true, verdict: 'keep', notes: 'Best anime candidate: adult proportions, frilled dress with moving hair and skirt, clean retarget incl. fingers. Still a modern outfit, no gold trim or cloth layers like the Genshin references.',
  },
  {
    id: 'vroid-fumiriya', name: 'VRoid Sakurada Fumiriya', group: 'Anime (VRM)', url: `${C}/vroid/Sakurada_Fumiriya.vrm`, format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/4402614652569',
    licence: 'CC0', committed: true, verdict: 'keep', notes: 'Male counterpart, tall build near the Zhongli reference silhouette, clean retarget. Waistcoat and tie outfit is office wear, needs a coat or robe.',
  },
  {
    id: 'vroid-sample-a', name: 'VRoid AvatarSample A', group: 'Anime (VRM)', url: 'https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/stable/AvatarSample_A.vrm', format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/4402394424089',
    licence: 'pixiv sample-model conditions of use (not CC0)', committed: false, verdict: 'maybe', notes: 'Current VRoid Studio sample, better textures than the beta samples. pixiv conditions of use are not CC0/CC-BY/MIT, so it is only loaded from upstream here.',
  },
  {
    id: 'vroid-sample-b', name: 'VRoid AvatarSample B', group: 'Anime (VRM)', url: 'https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/stable/AvatarSample_B.vrm', format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/4402394424089',
    licence: 'pixiv sample-model conditions of use (not CC0)', committed: false, verdict: 'maybe', notes: 'Long hair and layered outfit move well. Same pixiv conditions of use, not committed.',
  },
  {
    id: 'vroid-sample-c', name: 'VRoid AvatarSample C', group: 'Anime (VRM)', url: 'https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/stable/AvatarSample_C.vrm', format: 'vrm', rig: 'vrm',
    source: 'VRoid Studio sample model (pixiv), file via madjin/vrm-samples', sourceUrl: 'https://vroid.pixiv.help/hc/en-us/articles/4402394424089',
    licence: 'pixiv sample-model conditions of use (not CC0)', committed: false, verdict: 'maybe', notes: 'Male sample with a long coat, the closest outfit to the references. Same pixiv conditions of use, not committed.',
  },
  {
    id: 'vrm1-pixiv', name: 'pixiv VRM1 sample', group: 'Anime (VRM)', url: `${VRM_SPEC}/VRM1_Constraint_Twist_Sample/vrm/VRM1_Constraint_Twist_Sample.vrm`, format: 'vrm', rig: 'vrm',
    source: 'vrm-c/vrm-specification samples', sourceUrl: 'https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample',
    licence: 'VRM Public License 1.0', committed: false, verdict: 'drop', notes: 'Plain T-shirt test model for VRM 1.0 constraints; works, but nothing to offer visually and the VRM Public License is outside the allowed set.',
  },
  {
    id: 'seed-san', name: 'Seed-san (VRM1)', group: 'Anime (VRM)', url: `${VRM_SPEC}/Seed-san/vrm/Seed-san.vrm`, format: 'vrm', rig: 'vrm',
    source: 'VirtualCast, via vrm-c/vrm-specification samples', sourceUrl: 'https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san',
    licence: 'VRM Public License 1.0 (credit required)', committed: false, verdict: 'drop', notes: 'VRM 1.0 mascot with a robot arm on the back; retarget works, style is sci-fi and the licence needs credit under VRM Public License.',
  },
  // ---- Stylised low-poly ----
  {
    id: 'ual', name: 'UAL mannequin (baseline)', group: 'Stylised low-poly', url: '/models/AnimationLibrary_Godot_Standard.gltf', format: 'gltf', rig: 'ual',
    source: 'Quaternius Universal Animation Library', sourceUrl: 'https://quaternius.com/packs/universalanimationlibrary.html',
    licence: 'CC0', committed: true, verdict: 'keep', notes: 'Animation source for everything else. Featureless mannequin, not a character.',
  },
  ...(['Mage', 'Knight', 'Rogue_Hooded', 'Barbarian'] as const).map((n): CharDef => ({
    id: 'kaykit-' + n.toLowerCase(), name: 'KayKit ' + n.replace('_', ' '), group: 'Stylised low-poly', url: `${C}/kaykit/${n}.glb`, format: 'gltf', rig: 'kaykit',
    source: 'KayKit Adventurers 1.0 (Kay Lousberg)', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0',
    licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Rig, 76 own clips (melee, spellcast, dodge, block) and UAL retarget all work; bright readable colours. Chibi proportions (head a third of the height) are far from both references, and 18 mapped bones means no fingers or neck.', hideUnder: /handslot/i, defaultOwnClip: 'Spellcasting',
  })),
  {
    id: 'q-king', name: 'Quaternius King', group: 'Stylised low-poly', url: `${C}/quaternius/q_king.glb`, format: 'gltf', rig: 'quaternius',
    source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'I1gTjmuK2m', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Semi-realistic low-poly armour; retarget works after auto T-pose, but 19 bones only, no fingers, and the feet and knees twist in wide stances. Dark, grim palette, the wrong direction per the references.',
  },
  {
    id: 'q-adventurer', name: 'Quaternius Character Animated', group: 'Stylised low-poly', url: `${C}/quaternius/q_character_animated.glb`, format: 'gltf', rig: 'quaternius',
    source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'DgOCW9ZCRJ', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Bright stylised adventurer, retargets, fist hands only. Chunky proportions sit between KayKit and VRoid.',
  },
  {
    id: 'q-monk', name: 'Quaternius Monk (static)', group: 'Stylised low-poly', url: `${C}/quaternius/q_monk.glb`, format: 'gltf',
    source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'P5FzFYgG5z', licence: 'CC0', committed: true, verdict: 'drop', notes: 'Poly Pizza file is a static mesh with no skeleton, so no animation; kept only to show what the monk outfit looks like.',
  },
  {
    id: 'robot', name: 'RobotExpressive', group: 'Stylised low-poly', url: `${C}/quaternius/RobotExpressive.glb`, format: 'gltf', rig: 'quaternius',
    source: 'Tomás Laulhé (Quaternius), via three.js examples', sourceUrl: 'https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive',
    licence: 'CC0', committed: true, verdict: 'drop', notes: 'Retargets, but a robot is off-theme and the hands are claws.',
  },
  // ---- Realistic / semi-realistic ----
  {
    id: 'rpm', name: 'Ready Player Me avatar', group: 'Realistic / semi-realistic', url: `${THREE_EX}/readyplayer.me.glb`, format: 'gltf', rig: 'mixamo',
    source: 'Ready Player Me, via three.js examples', sourceUrl: 'https://github.com/mrdoob/three.js/blob/dev/examples/webgl_morphtargets_webcam.html',
    licence: 'Ready Player Me terms (CC BY-NC-SA for non-partners)', committed: false, verdict: 'maybe', notes: 'Semi-realistic full-body avatar, 52/52 bones, clean retarget. Ready Player Me terms are not a free licence, so not committed. Style is neither anime nor Elden Ring.',
  },
  {
    id: 'soldier', name: 'Mixamo Soldier (Vanguard)', group: 'Realistic / semi-realistic', url: `${THREE_EX}/Soldier.glb`, format: 'gltf', rig: 'mixamo', yaw: Math.PI,
    source: 'Adobe Mixamo, via three.js examples', sourceUrl: 'https://www.mixamo.com/', licence: 'Adobe Mixamo terms (no raw redistribution)', committed: false, verdict: 'drop', notes: 'Modern soldier; retarget works after a 180 degree yaw fix. Off-theme and Mixamo files cannot be redistributed raw.',
  },
  {
    id: 'michelle', name: 'Mixamo Michelle', group: 'Realistic / semi-realistic', url: `${THREE_EX}/Michelle.glb`, format: 'gltf', rig: 'mixamo',
    source: 'Adobe Mixamo, via three.js examples', sourceUrl: 'https://www.mixamo.com/', licence: 'Adobe Mixamo terms (no raw redistribution)', committed: false, verdict: 'maybe', notes: 'Stylised realistic proportions, bright colours, clean retarget with fingers. Mixamo terms prevent committing the file.',
  },
  {
    id: 'xbot', name: 'Mixamo X Bot', group: 'Realistic / semi-realistic', url: `${THREE_EX}/Xbot.glb`, format: 'gltf', rig: 'mixamo',
    source: 'Adobe Mixamo, via three.js examples', sourceUrl: 'https://www.mixamo.com/', licence: 'Adobe Mixamo terms (no raw redistribution)', committed: false, verdict: 'drop', notes: 'Mixamo mannequin, retarget reference only.',
  },
  {
    id: 'cesium-man', name: 'Cesium Man', group: 'Realistic / semi-realistic', url: `${C}/khronos/CesiumMan.glb`, format: 'gltf',
    source: 'Cesium, via Khronos glTF-Sample-Assets', sourceUrl: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan',
    licence: 'CC-BY 4.0', committed: true, verdict: 'drop', notes: 'Walk-cycle test asset with non-standard bone names; no rig map written, plays only its own clip.',
  },
  // ---- Enemies and creatures ----
  ...(['Skeleton_Mage', 'Skeleton_Warrior'] as const).map((n): CharDef => ({
    id: 'kaykit-' + n.toLowerCase(), name: 'KayKit ' + n.replace('_', ' '), group: 'Enemies and creatures', url: `${C}/kaykit/${n}.glb`, format: 'gltf', rig: 'kaykit',
    source: 'KayKit Skeletons 1.0 (Kay Lousberg)', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0',
    licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Same rig as the adventurers with 95 own clips including spawn and awaken; good low-tier enemy. Chibi proportions as above.', hideUnder: /handslot/i, defaultOwnClip: 'Skeletons_Awaken_Floor',
  })),
  {
    id: 'q-blue-demon', name: 'Quaternius Blue Demon', group: 'Enemies and creatures', url: `${C}/quaternius/c_blue_demon.glb`, format: 'gltf', rig: 'quaternius',
    source: 'Quaternius Ultimate Monsters, via Poly Pizza', sourceUrl: PP + 'S7jYW6Amye', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Bright cartoon imp with club; biped, so UAL clips retarget, but long arms and no neck make sword clips clip through the body.',
  },
  {
    id: 'q-demon', name: 'Quaternius Demon', group: 'Enemies and creatures', url: `${C}/quaternius/c_demon.glb`, format: 'gltf', rig: 'quaternius',
    source: 'Quaternius Ultimate Monsters, via Poly Pizza', sourceUrl: PP + 'LnfIziKv4o', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Red imp with trident; same rig and same limits as the blue demon.',
  },
  {
    id: 'q-dragon-evolved', name: 'Quaternius Dragon Evolved', group: 'Enemies and creatures', url: `${C}/quaternius/c_dragon_evolved.glb`, format: 'gltf',
    source: 'Quaternius Ultimate Monsters, via Poly Pizza', sourceUrl: PP + 'LlwD0QNUPj', licence: 'CC0', committed: true, verdict: 'keep', notes: 'Winged creature with 8 own clips (fly, attack, hit, death); bright and readable. Cartoon tone, more Genshin hilichurl-tier than Elden Ring.', defaultOwnClip: 'Flying_Idle',
  },
  {
    id: 'q-dragon', name: 'Quaternius Dragon', group: 'Enemies and creatures', url: `${C}/quaternius/c_dragon.glb`, format: 'gltf',
    source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'VBvzjFIYws', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Small faceted dragon with own flying clips; lower detail than Dragon Evolved.', defaultOwnClip: 'Dragon_Flying',
  },
  {
    id: 'q-ghost-skull', name: 'Quaternius Ghost Skull', group: 'Enemies and creatures', url: `${C}/quaternius/c_ghost_skull.glb`, format: 'gltf',
    source: 'Quaternius Ultimate Monsters, via Poly Pizza', sourceUrl: PP + 'TX8r9WBXpe', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Floating skull with own clips; usable as a summoned familiar.', defaultOwnClip: 'Flying_Idle',
  },
  {
    id: 'q-goleling', name: 'Quaternius Goleling', group: 'Enemies and creatures', url: `${C}/quaternius/c_goleling.glb`, format: 'gltf',
    source: 'Quaternius Ultimate Monsters, via Poly Pizza', sourceUrl: PP + '71gomWolax', licence: 'CC0', committed: true, verdict: 'maybe', notes: 'Small flying bat creature with own clips; very simple.', defaultOwnClip: 'Flying_Idle',
  },
  {
    id: 'fox', name: 'Fox', group: 'Enemies and creatures', url: `${C}/khronos/Fox.glb`, format: 'gltf',
    source: 'PixelMannen / tomkranis, via Khronos glTF-Sample-Assets', sourceUrl: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox',
    licence: 'CC0 (model), CC-BY 4.0 (rig and animation)', committed: true, verdict: 'maybe', notes: 'Low-poly fox with walk, run and survey clips; a possible spirit animal. Rig and animation are CC-BY 4.0.', scale: 0.012, defaultOwnClip: 'Survey',
  },
];

const PH = (id: string) => `${C}/polyhaven/${id}/${id}.gltf`;
const PHU = (id: string) => `https://polyhaven.com/a/${id}`;

export const WEAPONS: WeaponDef[] = [
  { id: 'ph-katana', name: 'Antique Katana (Poly Haven)', url: PH('antique_katana_01'), source: 'Poly Haven', sourceUrl: PHU('antique_katana_01'), licence: 'CC0', verdict: 'keep', notes: 'Photoscanned katana, closest in shape to the Moonveil reference; realistic PBR steel, no glow.', length: 1.02, grip: 0.14 },
  { id: 'ph-estoc', name: 'Antique Estoc (Poly Haven)', url: PH('antique_estoc'), source: 'Poly Haven', sourceUrl: PHU('antique_estoc'), licence: 'CC0', verdict: 'keep', notes: 'Slim thrusting sword, realistic.', length: 1.15, grip: 0.1 },
  { id: 'ph-saber', name: 'Wooden Handle Saber (Poly Haven)', url: PH('wooden_handle_saber'), source: 'Poly Haven', sourceUrl: PHU('wooden_handle_saber'), licence: 'CC0', verdict: 'maybe', notes: 'Curved saber, realistic; reads as cavalry rather than wuxia.', length: 0.95, grip: 0.1 },
  { id: 'ph-dagger', name: 'Ornate Medieval Dagger (Poly Haven)', url: PH('ornate_medieval_dagger'), source: 'Poly Haven', sourceUrl: PHU('ornate_medieval_dagger'), licence: 'CC0', verdict: 'maybe', notes: 'Ornate dagger; detail is lost at gameplay distance.', length: 0.45, grip: 0.16 },
  { id: 'ph-mace', name: 'Ornate Medieval Mace (Poly Haven)', url: PH('ornate_medieval_mace'), source: 'Poly Haven', sourceUrl: PHU('ornate_medieval_mace'), licence: 'CC0', verdict: 'maybe', notes: 'Ornate mace; could pass as a ritual sceptre.', length: 0.7, grip: 0.12 },
  { id: 'pp-katana-a', name: 'Katana (Pichuliru)', url: `${C}/weapons/w_katana_pichuliru.glb`, source: 'Pichuliru, via Poly Pizza', sourceUrl: PP + '15A7InejC7', licence: 'CC0', verdict: 'maybe', notes: 'Low-poly katana, flat colours.', length: 1.0, grip: 0.14 },
  { id: 'pp-katana-b', name: 'Katana (CreativeTrio)', url: `${C}/weapons/w_katana_creativetrio.glb`, source: 'CreativeTrio, via Poly Pizza', sourceUrl: PP + '9CCcEXCUZH', licence: 'CC0', verdict: 'maybe', notes: 'Low-poly katana with red wrap; needed flipping.', length: 1.0, grip: 0.14, flip: true },
  { id: 'pp-tanto', name: 'Tanto (Pichuliru)', url: `${C}/weapons/w_tanto.glb`, source: 'Pichuliru, via Poly Pizza', sourceUrl: PP + 'zDziDFMftn', licence: 'CC0', verdict: 'drop', notes: 'Too small to read in hand.', length: 0.42, grip: 0.18 },
  { id: 'q-claymore', name: 'Claymore (Quaternius)', url: `${C}/weapons/w_claymore.glb`, source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'BBhN1O6TOL', licence: 'CC0', verdict: 'maybe', notes: 'Chunky low-poly two-hander with a red blade; right scale for the Dark Moon Greatsword silhouette, none of its detail.', length: 1.35, grip: 0.14 },
  { id: 'q-sword', name: 'Sword (Quaternius)', url: `${C}/weapons/w_sword.glb`, source: 'Quaternius, via Poly Pizza', sourceUrl: PP + '9lLmH8Et4K', licence: 'CC0', verdict: 'maybe', notes: 'Generic low-poly sword.', length: 0.95, grip: 0.12 },
  { id: 'q-cutlass', name: 'Cutlass (Quaternius)', url: `${C}/weapons/w_cutlass.glb`, source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'tzwQ8g5dBy', licence: 'CC0', verdict: 'drop', notes: 'Pirate cutlass, off-theme.', length: 0.85, grip: 0.12 },
  { id: 'q-dagger', name: 'Dagger (Quaternius)', url: `${C}/weapons/w_dagger.glb`, source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'kSMpR711Y2', licence: 'CC0', verdict: 'drop', notes: 'Too small and plain.', length: 0.4, grip: 0.18 },
  { id: 'q-staff', name: 'Staff (Quaternius)', url: `${C}/weapons/w_staff.glb`, source: 'Quaternius, via Poly Pizza', sourceUrl: PP + 'PnGRvO4Lwd', licence: 'CC0', verdict: 'maybe', notes: 'Wooden crook staff; much thicker than the Carian Regal Scepter reference.', length: 1.7, grip: 0.45 },
  { id: 'pp-wand', name: 'Magic Wand (khiem012156)', url: `${C}/weapons/w_wand.glb`, source: 'khiem012156, via Poly Pizza', sourceUrl: PP + 'xKWspE6uOZ', licence: 'CC0', verdict: 'maybe', notes: 'Small gem wand; plain.', length: 0.45, grip: 0.12 },
  { id: 'kk-staff', name: 'Staff (KayKit)', url: `${C}/kaykit/staff.gltf`, source: 'KayKit Adventurers', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0', licence: 'CC0', verdict: 'keep', notes: 'Bright green-orb staff, the only sourced weapon with the saturated colour accents seen on Genshin weapons; chunky.', length: 1.75, grip: 0.45 },
  { id: 'kk-skel-staff', name: 'Skeleton Staff (KayKit)', url: `${C}/kaykit/Skeleton_Staff.gltf`, source: 'KayKit Skeletons', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0', licence: 'CC0', verdict: 'maybe', notes: 'Skull staff for enemies.', length: 1.75, grip: 0.45 },
  { id: 'kk-wand', name: 'Wand (KayKit)', url: `${C}/kaykit/wand.gltf`, source: 'KayKit Adventurers', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0', licence: 'CC0', verdict: 'maybe', notes: 'Simple wand.', length: 0.5, grip: 0.12 },
  { id: 'kk-sword1', name: 'Sword 1H (KayKit)', url: `${C}/kaykit/sword_1handed.gltf`, source: 'KayKit Adventurers', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0', licence: 'CC0', verdict: 'maybe', notes: 'Stylised one-hander, matches KayKit characters only.', length: 0.95, grip: 0.12 },
  { id: 'kk-sword2', name: 'Sword 2H (KayKit)', url: `${C}/kaykit/sword_2handed.gltf`, source: 'KayKit Adventurers', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0', licence: 'CC0', verdict: 'maybe', notes: 'Stylised two-hander.', length: 1.4, grip: 0.14 },
  { id: 'kk-blade', name: 'Skeleton Blade (KayKit)', url: `${C}/kaykit/Skeleton_Blade.gltf`, source: 'KayKit Skeletons', sourceUrl: 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0', licence: 'CC0', verdict: 'maybe', notes: 'Jagged enemy blade.', length: 0.95, grip: 0.12 },
];
