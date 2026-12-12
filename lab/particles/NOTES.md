# Particle lab notes

Open `/lab/particles/` in `npm run dev`. Pick a technique, an effect, a palette, a particle-count multiplier and a backdrop; drag to orbit. The overlay shows fps, frame time, CPU update time, particle count and draw calls. The URL hash holds the selection, so a view can be linked (`#tech=quarks&fx=stream&pal=glintstone&env=dusk`).

All techniques draw from the same effect descriptions (`presets.ts`) and the same five palettes (`types.ts`), so differences on screen come from the technique. The three library-free techniques share exactly one preset per effect; the three.quarks and three-nebula versions are authored in each library's own vocabulary to show what authoring there is like.

## What was tried

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| three.quarks 0.16 | https://github.com/Alchemist0823/three.quarks | MIT | **keep** | Best looking results for the least code: layered emitters, colour/size/rotation over life, noise, trails, bursts, all batched into a few draw calls. Has a visual editor (https://quarks.art) that exports JSON. Simulation is on the CPU: 2.5 ms per frame at 3k particles, 13 ms at 14k, 53 ms at 72k, so it is for hero effects in the hundreds to low thousands, not for clouds. 0.18 needs three >= 0.182; 0.16 is the newest that works with our three 0.172. |
| three-nebula 13.3 | https://github.com/creativelifeform/three-nebula | MIT | **drop** | Readable API and a desktop editor, but its sprite renderer makes one `THREE.Sprite` and one draw call per particle (1,500 draw calls for the 1.5k dust effect, 5,000 at 5k). No atlas tiles, no stretched billboards, no trails. Works in centimetre-like units, so every number needs scaling. Last feature work was years ago. |
| Stateless shader particles (in-house) | technique: https://threejs.org/examples/#webgl_buffergeometry_instancing_billboards | n/a (own code) | **keep** | Position is a closed-form function of seed and time in the vertex shader. One draw call, zero CPU per frame at any count. Cannot react to anything (no collisions, no moving targets after launch, forces must be integrable), so it suits ambient dust, embers, sparks and bursts. |
| GPU compute, FBO ping-pong (`GPUComputationRenderer`) | https://threejs.org/examples/#webgl_gpgpu_birds | MIT (three.js) | **maybe** | Real per-particle state in float textures, so forces can depend on position (attractors, swirl, curl). One draw call plus two small compute passes; CPU cost stays near 0.2 ms at 300k. Costs a second code path in GLSL and counts round up to squares. Worth it only when an effect needs hundreds of thousands of interacting particles on WebGL. |
| WebGPU / TSL compute particles | https://threejs.org/examples/#webgpu_compute_particles | MIT (three.js) | **maybe** | Same idea as the FBO version in a third of the code, written once in TSL and run as a real compute pass. Needs `WebGPURenderer` for the whole game, which is a project-level decision (materials and post-processing all move to node versions). Could only be run here on the WebGL2 fallback, where it was the slowest option; not measured on real WebGPU. |
| Flipbook sprite sheets | https://opengameart.org/content/explosion-sheet , https://opengameart.org/content/animated-flame-fire-sprite-sheet , https://opengameart.org/content/fire-smoke-animations | CC0 | **maybe** | A whole fire or explosion in 1 to 3 quads, with detail no particle system gives for free. Looks only as good as the sheet: these free ones are realistic/pixel-ish and read as "explosion from another game" next to stylised magic, even when recoloured through the palette. Keep the technique (cross-faded frames, palette remap) for when we have sheets painted for this game. |
| Kenney Particle Pack | https://kenney.nl/assets/particle-pack | CC0 | **keep** | Clean white-on-transparent shapes (glows, stars, flames, smoke puffs, traces) that tint to any palette. 16 of them are packed into `public/particles/kenney/atlas4x4.png` and used by every technique except the flipbooks, so it is not a separate entry in the page. |

## Recommendation

Use **three.quarks** as the authoring system for spell effects (fire, streams, hit bursts, anything layered and timed), fed by the **Kenney** atlas until we have our own textures, and keep the **stateless shader** for high-count ambient layers (dust, embers, spark showers) where zero CPU cost matters. Hold the TSL compute version in reserve: if the project moves to WebGPURenderer it replaces both in-house WebGL techniques. Drop three-nebula.

## Measurements

Taken on a VM with no GPU (Chrome software WebGL, 1100x800 viewport). Frame rates here are limited by software fill rate and say nothing about real hardware; they are not listed. CPU update time and draw calls do carry over.

| Technique | Effect | Particles | Draw calls | CPU update per frame |
| --- | --- | --- | --- | --- |
| three.quarks | dust | 2,900 | 5 | 2.5 ms |
| three.quarks | dust x5 | 14,300 | 5 | 13.0 ms |
| three.quarks | dust x25 | 71,500 | 5 | 53.3 ms |
| three-nebula | dust | 1,560 | 1,501 | 3.0 ms |
| three-nebula | dust x5 | 5,250 | 5,037 | 9.7 ms |
| stateless shader | dust x100 | 300,000 | 5 | 0.0 ms |
| GPU compute (FBO) | dust x100 | 300,300 | 5 | 0.2 ms |
| TSL compute (WebGL2 fallback) | dust x25 | 75,000 | 26 | 0.1 ms |
| flipbook | fire | 3 cards | 5 | 0.0 ms |

Draw calls include 4 for the backdrop and mannequin.

## Ease of authoring

| Technique | Lines for all effects | How an effect is made |
| --- | --- | --- |
| three.quarks | ~290 for 7 | Stack emitters and behaviours in code, or build in the quarks.art editor and load JSON. |
| three-nebula | ~190 for 7 | Emitters with initializers and behaviours; fewer building blocks. |
| stateless / GPU compute / TSL | ~60 shared for 7 | One row of numbers per effect in `presets.ts`; anything outside that vocabulary means editing a shader. |
| flipbook | ~20 for 3 | Pick a sheet and place cards; the art is the effect. |

## Visual references

Tuned against Genshin Impact elemental burst previews (Bennett, Diluc, Hu Tao for Pyro; Raiden for Electro; Nahida for Dendro; Ganyu for Cryo) and Elden Ring screenshots of glintstone sorcery, Rennala's second phase, Astel and the Elden Beast, all from the two games' Fandom wikis. What was taken from them: white-hot cores with a saturated rim, one strong hue per effect, star-shaped glints in bursts, long streaks along the direction of travel, and effects that stay readable on a bright daytime backdrop. The reference images are not in the repo.

## Weak points

- Fire is the least convincing effect in every technique: soft blobs, no licking tongues or shape. It needs painted flame shapes or a mesh-plus-shader approach, not more particles.
- Smoke is flat and unlit.
- Nothing is lit by or lights the scene, nothing collides, and there are no soft-particle depth fades, so effects clip hard against the ground.
- The free flipbook sheets do not match the palette-driven look.
- The TSL technique has not been seen on real WebGPU.
