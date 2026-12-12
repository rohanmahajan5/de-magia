# Sourced characters and weapons: lab notes

Page: `/lab/characters/index.html` (run `npm run dev`). Pick a character, a weapon and a clip; `[` `]` step characters, `,` `.` step weapons. URL parameters `?c=<id>&w=<id>&a=<clip>&m=ual|own|rest` select a combination directly.

## How it works

- `src/lab/characters/retarget.ts` copies the mannequin's (Quaternius UAL) current pose onto any humanoid each frame, as world-space rotation deltas from a shared T-pose. Rigs are matched by a bone-name map (UAL, Mixamo / Ready Player Me, older Quaternius, KayKit) or by the VRM humanoid table. Models authored in an A-pose are straightened to a T-pose first.
- All 46 UAL clips are available on every mapped humanoid. Models that ship their own clips can play those instead.
- Weapons are normalised (longest axis, fixed length, grip point) and parented to the right hand bone.
- Files whose licence is not CC0 / CC-BY / MIT are **not in the repo**; the page fetches them from their upstream URL so they can still be judged. They are marked `(remote)` in the list and `no` in the table.

## Characters and creatures

| Asset | Group | Source | Licence | In repo | Verdict | Why |
| --- | --- | --- | --- | --- | --- | --- |
| VRoid Vivi | Anime (VRM) | [VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/360014900273) | CC0 | yes | **maybe** | Closest proportions and shading to the Genshin in-game character renders (tall cel-shaded body, large eyes, spring-bone hair and skirt). Retarget is clean, 52/52 bones incl. fingers. Outfit is a casual dress, not layered fantasy robes; character reads young. |
| VRoid Victoria Rubin | Anime (VRM) | [VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/360014900233) | CC0 | yes | **keep** | Best anime candidate: adult proportions, frilled dress with moving hair and skirt, clean retarget incl. fingers. Still a modern outfit, no gold trim or cloth layers like the Genshin references. |
| VRoid Sakurada Fumiriya | Anime (VRM) | [VRoid Studio beta sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/4402614652569) | CC0 | yes | **keep** | Male counterpart, tall build near the Zhongli reference silhouette, clean retarget. Waistcoat and tie outfit is office wear, needs a coat or robe. |
| VRoid AvatarSample A | Anime (VRM) | [VRoid Studio sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/4402394424089) | pixiv sample-model conditions of use (not CC0) | no | **maybe** | Current VRoid Studio sample, better textures than the beta samples. pixiv conditions of use are not CC0/CC-BY/MIT, so it is only loaded from upstream here. |
| VRoid AvatarSample B | Anime (VRM) | [VRoid Studio sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/4402394424089) | pixiv sample-model conditions of use (not CC0) | no | **maybe** | Long hair and layered outfit move well. Same pixiv conditions of use, not committed. |
| VRoid AvatarSample C | Anime (VRM) | [VRoid Studio sample model (pixiv), file via madjin/vrm-samples](https://vroid.pixiv.help/hc/en-us/articles/4402394424089) | pixiv sample-model conditions of use (not CC0) | no | **maybe** | Male sample with a long coat, the closest outfit to the references. Same pixiv conditions of use, not committed. |
| pixiv VRM1 sample | Anime (VRM) | [vrm-c/vrm-specification samples](https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample) | VRM Public License 1.0 | no | **drop** | Plain T-shirt test model for VRM 1.0 constraints; works, but nothing to offer visually and the VRM Public License is outside the allowed set. |
| Seed-san (VRM1) | Anime (VRM) | [VirtualCast, via vrm-c/vrm-specification samples](https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san) | VRM Public License 1.0 (credit required) | no | **drop** | VRM 1.0 mascot with a robot arm on the back; retarget works, style is sci-fi and the licence needs credit under VRM Public License. |
| UAL mannequin (baseline) | Stylised low-poly | [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) | CC0 | yes | **keep** | Animation source for everything else. Featureless mannequin, not a character. |
| KayKit Mage | Stylised low-poly | [KayKit Adventurers 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Rig, 76 own clips (melee, spellcast, dodge, block) and UAL retarget all work; bright readable colours. Chibi proportions (head a third of the height) are far from both references, and 18 mapped bones means no fingers or neck. |
| KayKit Knight | Stylised low-poly | [KayKit Adventurers 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Rig, 76 own clips (melee, spellcast, dodge, block) and UAL retarget all work; bright readable colours. Chibi proportions (head a third of the height) are far from both references, and 18 mapped bones means no fingers or neck. |
| KayKit Rogue Hooded | Stylised low-poly | [KayKit Adventurers 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Rig, 76 own clips (melee, spellcast, dodge, block) and UAL retarget all work; bright readable colours. Chibi proportions (head a third of the height) are far from both references, and 18 mapped bones means no fingers or neck. |
| KayKit Barbarian | Stylised low-poly | [KayKit Adventurers 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Rig, 76 own clips (melee, spellcast, dodge, block) and UAL retarget all work; bright readable colours. Chibi proportions (head a third of the height) are far from both references, and 18 mapped bones means no fingers or neck. |
| Quaternius King | Stylised low-poly | [Quaternius, via Poly Pizza](https://poly.pizza/m/I1gTjmuK2m) | CC0 | yes | **maybe** | Semi-realistic low-poly armour; retarget works after auto T-pose, but 19 bones only, no fingers, and the feet and knees twist in wide stances. Dark, grim palette, the wrong direction per the references. |
| Quaternius Character Animated | Stylised low-poly | [Quaternius, via Poly Pizza](https://poly.pizza/m/DgOCW9ZCRJ) | CC0 | yes | **maybe** | Bright stylised adventurer, retargets, fist hands only. Chunky proportions sit between KayKit and VRoid. |
| Quaternius Monk (static) | Stylised low-poly | [Quaternius, via Poly Pizza](https://poly.pizza/m/P5FzFYgG5z) | CC0 | yes | **drop** | Poly Pizza file is a static mesh with no skeleton, so no animation; kept only to show what the monk outfit looks like. |
| RobotExpressive | Stylised low-poly | [Tomás Laulhé (Quaternius), via three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive) | CC0 | yes | **drop** | Retargets, but a robot is off-theme and the hands are claws. |
| Ready Player Me avatar | Realistic / semi-realistic | [Ready Player Me, via three.js examples](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_morphtargets_webcam.html) | Ready Player Me terms (CC BY-NC-SA for non-partners) | no | **maybe** | Semi-realistic full-body avatar, 52/52 bones, clean retarget. Ready Player Me terms are not a free licence, so not committed. Style is neither anime nor Elden Ring. |
| Mixamo Soldier (Vanguard) | Realistic / semi-realistic | [Adobe Mixamo, via three.js examples](https://www.mixamo.com/) | Adobe Mixamo terms (no raw redistribution) | no | **drop** | Modern soldier; retarget works after a 180 degree yaw fix. Off-theme and Mixamo files cannot be redistributed raw. |
| Mixamo Michelle | Realistic / semi-realistic | [Adobe Mixamo, via three.js examples](https://www.mixamo.com/) | Adobe Mixamo terms (no raw redistribution) | no | **maybe** | Stylised realistic proportions, bright colours, clean retarget with fingers. Mixamo terms prevent committing the file. |
| Mixamo X Bot | Realistic / semi-realistic | [Adobe Mixamo, via three.js examples](https://www.mixamo.com/) | Adobe Mixamo terms (no raw redistribution) | no | **drop** | Mixamo mannequin, retarget reference only. |
| Cesium Man | Realistic / semi-realistic | [Cesium, via Khronos glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan) | CC-BY 4.0 | yes | **drop** | Walk-cycle test asset with non-standard bone names; no rig map written, plays only its own clip. |
| KayKit Skeleton Mage | Enemies and creatures | [KayKit Skeletons 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0) | CC0 | yes | **maybe** | Same rig as the adventurers with 95 own clips including spawn and awaken; good low-tier enemy. Chibi proportions as above. |
| KayKit Skeleton Warrior | Enemies and creatures | [KayKit Skeletons 1.0 (Kay Lousberg)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0) | CC0 | yes | **maybe** | Same rig as the adventurers with 95 own clips including spawn and awaken; good low-tier enemy. Chibi proportions as above. |
| Quaternius Blue Demon | Enemies and creatures | [Quaternius Ultimate Monsters, via Poly Pizza](https://poly.pizza/m/S7jYW6Amye) | CC0 | yes | **maybe** | Bright cartoon imp with club; biped, so UAL clips retarget, but long arms and no neck make sword clips clip through the body. |
| Quaternius Demon | Enemies and creatures | [Quaternius Ultimate Monsters, via Poly Pizza](https://poly.pizza/m/LnfIziKv4o) | CC0 | yes | **maybe** | Red imp with trident; same rig and same limits as the blue demon. |
| Quaternius Dragon Evolved | Enemies and creatures | [Quaternius Ultimate Monsters, via Poly Pizza](https://poly.pizza/m/LlwD0QNUPj) | CC0 | yes | **keep** | Winged creature with 8 own clips (fly, attack, hit, death); bright and readable. Cartoon tone, more Genshin hilichurl-tier than Elden Ring. |
| Quaternius Dragon | Enemies and creatures | [Quaternius, via Poly Pizza](https://poly.pizza/m/VBvzjFIYws) | CC0 | yes | **maybe** | Small faceted dragon with own flying clips; lower detail than Dragon Evolved. |
| Quaternius Ghost Skull | Enemies and creatures | [Quaternius Ultimate Monsters, via Poly Pizza](https://poly.pizza/m/TX8r9WBXpe) | CC0 | yes | **maybe** | Floating skull with own clips; usable as a summoned familiar. |
| Quaternius Goleling | Enemies and creatures | [Quaternius Ultimate Monsters, via Poly Pizza](https://poly.pizza/m/71gomWolax) | CC0 | yes | **maybe** | Small flying bat creature with own clips; very simple. |
| Fox | Enemies and creatures | [PixelMannen / tomkranis, via Khronos glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) | CC0 (model), CC-BY 4.0 (rig and animation) | yes | **maybe** | Low-poly fox with walk, run and survey clips; a possible spirit animal. Rig and animation are CC-BY 4.0. |

## Weapons

| Asset | Kind | Source | Licence | In repo | Verdict | Why |
| --- | --- | --- | --- | --- | --- | --- |
| Antique Katana (Poly Haven) | weapon | [Poly Haven](https://polyhaven.com/a/antique_katana_01) | CC0 | yes | **keep** | Photoscanned katana, closest in shape to the Moonveil reference; realistic PBR steel, no glow. |
| Antique Estoc (Poly Haven) | weapon | [Poly Haven](https://polyhaven.com/a/antique_estoc) | CC0 | yes | **keep** | Slim thrusting sword, realistic. |
| Wooden Handle Saber (Poly Haven) | weapon | [Poly Haven](https://polyhaven.com/a/wooden_handle_saber) | CC0 | yes | **maybe** | Curved saber, realistic; reads as cavalry rather than wuxia. |
| Ornate Medieval Dagger (Poly Haven) | weapon | [Poly Haven](https://polyhaven.com/a/ornate_medieval_dagger) | CC0 | yes | **maybe** | Ornate dagger; detail is lost at gameplay distance. |
| Ornate Medieval Mace (Poly Haven) | weapon | [Poly Haven](https://polyhaven.com/a/ornate_medieval_mace) | CC0 | yes | **maybe** | Ornate mace; could pass as a ritual sceptre. |
| Katana (Pichuliru) | weapon | [Pichuliru, via Poly Pizza](https://poly.pizza/m/15A7InejC7) | CC0 | yes | **maybe** | Low-poly katana, flat colours. |
| Katana (CreativeTrio) | weapon | [CreativeTrio, via Poly Pizza](https://poly.pizza/m/9CCcEXCUZH) | CC0 | yes | **maybe** | Low-poly katana with red wrap; needed flipping. |
| Tanto (Pichuliru) | weapon | [Pichuliru, via Poly Pizza](https://poly.pizza/m/zDziDFMftn) | CC0 | yes | **drop** | Too small to read in hand. |
| Claymore (Quaternius) | weapon | [Quaternius, via Poly Pizza](https://poly.pizza/m/BBhN1O6TOL) | CC0 | yes | **maybe** | Chunky low-poly two-hander with a red blade; right scale for the Dark Moon Greatsword silhouette, none of its detail. |
| Sword (Quaternius) | weapon | [Quaternius, via Poly Pizza](https://poly.pizza/m/9lLmH8Et4K) | CC0 | yes | **maybe** | Generic low-poly sword. |
| Cutlass (Quaternius) | weapon | [Quaternius, via Poly Pizza](https://poly.pizza/m/tzwQ8g5dBy) | CC0 | yes | **drop** | Pirate cutlass, off-theme. |
| Dagger (Quaternius) | weapon | [Quaternius, via Poly Pizza](https://poly.pizza/m/kSMpR711Y2) | CC0 | yes | **drop** | Too small and plain. |
| Staff (Quaternius) | weapon | [Quaternius, via Poly Pizza](https://poly.pizza/m/PnGRvO4Lwd) | CC0 | yes | **maybe** | Wooden crook staff; much thicker than the Carian Regal Scepter reference. |
| Magic Wand (khiem012156) | weapon | [khiem012156, via Poly Pizza](https://poly.pizza/m/xKWspE6uOZ) | CC0 | yes | **maybe** | Small gem wand; plain. |
| Staff (KayKit) | weapon | [KayKit Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **keep** | Bright green-orb staff, the only sourced weapon with the saturated colour accents seen on Genshin weapons; chunky. |
| Skeleton Staff (KayKit) | weapon | [KayKit Skeletons](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0) | CC0 | yes | **maybe** | Skull staff for enemies. |
| Wand (KayKit) | weapon | [KayKit Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Simple wand. |
| Sword 1H (KayKit) | weapon | [KayKit Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Stylised one-hander, matches KayKit characters only. |
| Sword 2H (KayKit) | weapon | [KayKit Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 | yes | **maybe** | Stylised two-hander. |
| Skeleton Blade (KayKit) | weapon | [KayKit Skeletons](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0) | CC0 | yes | **maybe** | Jagged enemy blade. |

## Sources looked at but not imported

| Source | Result |
| --- | --- |
| VRoid Hub / VRoid Studio current samples (AvatarSample A, B, C) | pixiv's conditions of use are not CC0 (https://vroid.pixiv.help/hc/en-us/articles/4402394424089), so remote only. The older beta samples are CC0 and are committed. |
| Mixamo characters | Free to use in a game, but Adobe does not allow redistributing the raw files, so remote only (copies hosted in the three.js examples). |
| Ready Player Me | Avatar terms are not a free licence, so remote only. |
| Kenney, OpenGameArt, Sketchfab CC0 / CC-BY | Not imported in this pass. |

## Against the references

References viewed (not committed): Genshin Impact in-game character renders of Kamisato Ayaka, Xiao, Zhongli and Raiden Shogun, weapon renders of Mistsplitter Reforged, Primordial Jade Winged-Spear and Lost Prayer to the Sacred Winds, and the Xiao and Ayaka attack previews (genshin-impact.fandom.com); Elden Ring Astrologer class art, Ranni and Rennala concept art, and the Carian Regal Scepter, Moonveil and Dark Moon Greatsword icons (eldenring.fandom.com). Links are in the PR description.

- Body and shading: only the VRoid models share the Genshin look (tall proportions, flat cel shading with outlines, large eyes, moving hair and skirts). KayKit and Quaternius are chibi or faceted low-poly and do not.
- Outfits: every Genshin reference has layered cloth, long sleeves or coat tails, gold trim and one saturated accent colour. None of the sourced characters has this; the VRoid outfits are casual modern clothes.
- Elden Ring sorcerers (Astrologer, Ranni, Rennala) are defined by robes, wide hats and pale blue glintstone. Only the KayKit Mage hat echoes that silhouette, in chibi form. No sourced character has a robe.
- Weapons: the Poly Haven katana and estoc match the shape of Moonveil, but the reference weapons all carry colour and glow (purple and gold on Mistsplitter, jade on the spear, blue crystal on the Carian sceptre and Dark Moon Greatsword). The sourced weapons are plain steel or flat low-poly.
- Free libraries have no staff close to the slim, twisted Carian Regal Scepter, and no catalyst book like Lost Prayer.

## Known weak points

- Weapon grip is one generic offset; the blade edge is not aligned per weapon and hands do not close around thick shafts.
- No foot IK, so chibi and long-armed rigs slide and intersect themselves on wide stances.
- KayKit and older Quaternius rigs have no finger, neck or shoulder bones, so those parts of each clip are lost.
- VRM spring bones (hair, skirt) are not collision-tuned for combat clips; skirts flare and clip through legs.
- The stage lighting is a plain daylight set-up for inspection, not a render style.
