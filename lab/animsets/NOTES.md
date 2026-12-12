# Combat animation sets: notes

Viewer: `/lab/animsets/` (run `npm run dev`). 96 entries in 10 categories, all played on the UAL mannequin
(`public/models/AnimationLibrary_Godot_Standard.gltf`). The source rig is shown beside it for retargeted clips.
Per-clip verdicts and reasons are in the viewer and in `src/lab/animsets/catalog.ts`; this table is per source.

Verdicts were made from contact sheets of stills taken in the viewer, not from frame-by-frame review at speed.

| What | Source | Licence | How it gets onto the mannequin | Verdict | Why |
| --- | --- | --- | --- | --- | --- |
| Quaternius Universal Animation Library 2 (Standard), 43 clips | https://quaternius.itch.io/universal-animation-library-2 | CC0 | Identical rig to UAL 1, only bone names differ; tracks renamed, fingers kept | **keep** | Best fit by far. Adds a 3-hit sword string (A/B/C + recoveries), heavy combo, sword dash, sword block, shield guard / guard break / swat, hook punch, knockback + get-up, slide, ninja jump. No retarget error. Gaps: no kicks, no strafes, no new casts. |
| KayKit Character Animations 1.1 (Rig_Medium) | https://kaylousberg.itch.io/kaykit-character-animations | CC0 | World-space rotation retarget from a chibi rig (no neck, shoulders or fingers) | **keep** for strafes, 4-way dodges, kick, casts, block hit / riposte; **maybe** for sword swings | Only CC0 source for strafe loops, backpedal, directional dodges, a kick and several cast gestures. Stylised chibi timing: arms are held wide, clips are short and snappy, jumps are exaggerated after scaling. Hands are open (no finger data). |
| CMU Graphics Lab mocap, 19 clips (cgspeed BVH) | http://mocap.cs.cmu.edu/ | CMU terms: "free for all uses", may be included in commercial products, may not be resold as data. Not CC0/CC-BY/MIT | BVH resampled 120 to 30 fps, same retarget | **maybe** (tai chi 12_04 is a keep) | Real body weight, and the only source with tai chi, boxing footwork, acrobatics. But it is raw takes of 10 to 150 s with no game timing, no fingers, feet slide and ground contact floats without IK. Needs cutting and cleanup per move. Licence is permissive but is not one of the three we said are acceptable: confirm before shipping. |
| Bandai Namco Research Motiondataset 1, 8 clips | https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset | CC BY-NC 4.0 | Fetched from GitHub at runtime (not committed), same retarget using frame 0 as the reference pose | **drop** | Acted-for-games mocap with proper strafe walks, slash, punch, kick, dash. Non-commercial licence rules it out; in the viewer only as a quality yardstick. |
| Hand seals: finger-curl poses layered on a cast idle | this repo (`main.ts`, `MUDRAS`) | repo code | Procedural finger rotations on the UAL finger bones | **maybe** | No free pack found with mudra or hand-seal motion. Shows the rig can hold sword-fingers, jnana, karana and fist poses, but only the fingers move: there are no two-hand seals and no arm choreography. |
| UAL 1 clips already in the game | https://quaternius.itch.io/universal-animation-library | CC0 | native | **keep** | Listed as the baseline in each category. |
| Mixamo | https://www.mixamo.com/ | Adobe terms, not checked in this pass | not tried | **not tried** | Only searched for; nothing downloaded and the licence was not checked. Likely the largest catalogue of what is still missing (strafes, kicks, casts). |
| Rokoko free mocap, Truebones free packs, Kenney animated characters | https://www.rokoko.com/resources , https://truebones.gumroad.com/ , https://kenney.nl/assets | n/a | not tried | **not tried** | Not downloaded or evaluated in this pass. |

## Retargeting

`src/lab/animsets/retarget.ts`. Both skeletons are put in a shared reference pose (the mannequin's limbs are rotated to match
the source's limb directions), then each frame copies world-space rotation deltas bone by bone. Hip translation is scaled by
leg length and the clip is shifted so the lowest foot touches the ground. There is no IK, so feet slide when proportions differ,
and hands do not meet (two-handed grips, claps and seals drift apart).

## Visual references used

Not committed. Genshin Impact: normal-attack preview clips for Keqing, Jean, Xingqiu, Kazuha (sword) and Yanfei, Klee (catalyst)
from the Genshin Impact Fandom wiki. Elden Ring: official Gameplay Trailer and Colosseum Update trailer from the Steam store page.

What they show that this set does not have:

- Genshin sword strings travel: the Keqing preview has sweeping arcs, an aerial beat and a flash-step. The UAL2 string is three grounded swings.
- Genshin catalyst attacks (Yanfei) are repeated hand gestures throwing projectiles; KayKit `Ranged_Magic_Shoot` is the nearest match.
- Elden Ring sorcery is one arm thrust forward or overhead with a staff, wide stance, torso leaning into the cast, held for a beat.
  `Spell_Simple_*` and `Ranged_Magic_Raise` have the arm shape but not the lean or the hold.
- Both games are bright where it matters: saturated blue, white and gold magic against daylight or golden light. The viewer uses a daylight scene for that reason.
