# Cloth, hair and secondary motion lab

Open `/lab/cloth/index.html` in `npm run dev`. Every technique drives the same code-built robe skirt, cape, sleeves, sash tails, hair and ornaments on the UAL mannequin, except the authored VRM character, which brings its own.

URL parameters for direct links: `?t=<technique>&m=<motion>&cam=back|side|front|close&ui=0`.

| What | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Verlet / position-based cloth, own solver with capsule collision, long-range attachments, drag and lift (`tech/verlet.ts`) | Scheme from https://threejs.org/examples/#webgl_animation_cloth and Jakobsen, "Advanced Character Physics" | MIT (three.js), own code | keep | Only option here that gives real folds and billow on wide pieces (robe skirt, cape). About 5 ms per frame on the CPU for 1000 particles in software WebGL test runs. Cape still flips over the shoulders in a sprint and the skirt tangles around the legs in the roll. |
| Spring bones, three-vrm solver on bone chains built in code (`tech/springbone.ts`) | https://github.com/pixiv/three-vrm | MIT | keep | Cheapest good result (0.3 ms). Best for narrow pieces: sash tails, hair, tassels, coat tails. Wide sheets behave like stiff panels and legs poke through the skirt because chains do not know about each other. |
| Authored VRM character with spring bones in the file (`tech/vrm.ts`) | https://github.com/pixiv/three-vrm, model `HairSample_Female.vrm` from https://github.com/madjin/vrm-samples | MIT (library), CC0 (model) | keep | Shows what artist-authored spring bones look like: hair and skirt move well with no tuning. Closest to the Genshin look. Retargeting from the mannequin is rough (shoulders, feet). |
| Bullet soft body through ammo.js (`tech/ammo.ts`) | https://threejs.org/examples/#physics_ammo_cloth, https://github.com/kripken/ammo.js | zlib (not on the CC0/CC-BY/MIT list; ships inside three.js) | maybe | Real cloth with self-stiffness, drapes well when standing. Collides only against spheres sampled along the body, so it snags and pops in fast moves; 5 to 7 ms; 1.5 MB of WASM. |
| Rapier rigid-body chains with spherical and rope joints (`tech/rapier.ts`) | https://rapier.rs/docs/user_guides/javascript/joints | Apache-2.0 (not on the CC0/CC-BY/MIT list) | drop | Rapier has no cloth. Chains jitter and crumple against the body colliders in a sprint. Would only make sense for a few heavy ornaments if Rapier is already in the game. |
| Wiggle bones, basic and spring mode (`tech/wiggle.ts`) | https://wiggle.three.tools/ | MIT | drop | No gravity, wind or collision: garments stick out stiffly behind the motion and pass through the body. Fine for ears or tails, not for cloth. |
| Vertex-shader sway (`tech/shaderwind.ts`) | Own shader chunk through `Material.onBeforeCompile`, https://threejs.org/docs/#api/en/materials/Material.onBeforeCompile | MIT (three.js) | maybe | Costs nothing and is enough for distant characters or banners. No collision, so the skirt cuts through the legs. |
| Rigid attach baseline | none | none | drop | Reference for "no secondary motion". |

## Visual references used

Not committed. Looked at for palette, garment construction and how the cloth moves.

- Genshin Impact in-game models: [Kazuha](https://static.wikia.nocookie.net/gensin-impact/images/8/8a/Character_Kaedehara_Kazuha_Game.png), [Zhongli](https://static.wikia.nocookie.net/gensin-impact/images/a/a6/Character_Zhongli_Game.png), [Xiao](https://static.wikia.nocookie.net/gensin-impact/images/d/d9/Character_Xiao_Game.png), [Ningguang](https://static.wikia.nocookie.net/gensin-impact/images/3/33/Character_Ningguang_Game.png)
- Genshin Impact combat clips: [Kazuha Chihayaburu midair](https://static.wikia.nocookie.net/gensin-impact/images/d/d9/Chihayaburu_Midair_Preview.mp4), [Xiao plunge](https://static.wikia.nocookie.net/gensin-impact/images/e/e9/Bane_of_All_Evil_Plunging_Preview.mp4), [Zhongli charged attack](https://static.wikia.nocookie.net/gensin-impact/images/5/50/Rain_of_Stone_Charged_Preview.mp4)
- Elden Ring: [Rennala phase 2](https://static.wikia.nocookie.net/eldenring/images/8/82/ER_Rennala_Phase_2.png), [Rennala phase 1](https://static.wikia.nocookie.net/eldenring/images/4/4b/ER_Rennala_Phase_1.png), [Ranni](https://static.wikia.nocookie.net/eldenring/images/0/00/ER_NPC_Ranni_%281.1%29.png)

What the references say about technique:

- Genshin garments are narrow separate panels: two coat tails with tassels (Zhongli), ribbons and a hip cloth (Xiao), split dress tails (Ningguang). That is bone-chain work, which matches the spring-bone results here.
- Rennala's floor-length robe with a red stole and gold trim is one wide heavy sheet. Only the particle cloth options produce that.
- Both use a saturated dark base (indigo, brown, black) with gold, cream and cyan trim under bright light. The lab palette was changed from cream-on-cream to indigo, teal, cream, red and gold after comparing.
