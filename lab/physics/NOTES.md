# Physics and destruction lab: notes

Page: `lab/physics/index.html` (dev: `npm run dev`, then `/lab/physics/index.html`). Each row below is selectable in the sidebar unless marked "survey only".

Recommendation: **Rapier** (`@dimforge/rapier3d-compat`). It is the only one of the three that ships a kinematic character controller with autostep and snap-to-ground, and it also covers joints for ragdolls, CCD for fast projectiles, collision events, convex hulls for fracture pieces and sleeping for debris. Jolt is the fallback if large stacked destruction becomes the main feature.

## Engines

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Rapier 0.21 (`@dimforge/rapier3d-compat`) | https://rapier.rs | Apache-2.0 | keep | Character controller, joints, CCD, events, hulls and debug render in one package; WASM is inlined so there is no loader config. All gameplay demos run on it. |
| Jolt 1.1 (`jolt-physics`, wasm-compat build) | https://github.com/jrouwe/JoltPhysics.js | MIT | maybe | Stable stacking and good ragdoll/vehicle features upstream, but the JS API is raw embind (manual `destroy`, layer filters set up by hand) and it has a larger download. Worth a second look for big collapse scenes. |
| cannon-es 0.20 | https://github.com/pmndrs/cannon-es | MIT | drop | Pure JS and easy to read, but no CCD, no character controller, no convex-hull performance to speak of, and it is not maintained. |
| three.js `RapierPhysics` addon | https://github.com/mrdoob/three.js/blob/dev/examples/jsm/physics/RapierPhysics.js | MIT | drop | Fine for boxes and spheres in ten lines. No character controller, joints, events, raycasts, hulls or body removal, runs its own timer, and fetches an old Rapier from a CDN at runtime. |
| three.js `JoltPhysics` / `AmmoPhysics` addons (survey only) | https://github.com/mrdoob/three.js/tree/dev/examples/jsm/physics | MIT | drop | Same shape and limits as the Rapier addon; read, not wired into the page. |

## Techniques

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Kinematic character controller (capsule, autostep, snap-to-ground, slope limit, pushes dynamic bodies) | https://rapier.rs/docs/user_guides/javascript/character_controller | Apache-2.0 | keep | Stairs, ramps, moving platform and pushable props work with the stock controller. |
| Ragdoll on the UAL mannequin (13 capsules, hinge + ball joints, hand-written cone limits, blend back to animation) | own code on Rapier joints | Apache-2.0 | maybe | Works and reacts to hits, but Rapier's JS build has no cone-twist limit, so limits are penalty torques and limbs can over-rotate. Get-up is a pose blend, not a get-up animation. |
| Knockback (light stagger on the kinematic capsule, heavy hit hands over to ragdoll) | own code | n/a | keep | The split between "stagger" and "launch" is what both reference games do; cheap and readable. |
| Runtime Voronoi fracture (`@dgreenheck/three-pinata` 2.0) | https://github.com/dgreenheck/three-pinata | MIT | keep | Fractures imported meshes with inner-face material, impact-biased, re-fracturable. Cost is tens of ms per break on CPU, so use it for hero props, not crowds. |
| Pre-fractured pillars (fracture at load, pieces fixed until hit, support rule releases what is above) | own code on three-pinata + Rapier | MIT / Apache-2.0 | keep | No hitch at impact and collapse is controllable. Support rule is a height band, not real stress. |
| Instanced debris with sleeping and lifetime despawn | own code on Rapier | Apache-2.0 | keep | Hundreds of pieces in one draw call; rubble-vs-rubble collision can be switched off to cap cost. |
| Projectiles (CCD bolt, ballistic rocks, bouncing orb, piercing sensor wave, area meteor) | own code on Rapier | Apache-2.0 | keep | Collision events drive hit reactions, breakage and impact effects. |
| Soft-tissue spring bones (bust, glutes) | own solver, same scheme as VRM spring bones: https://github.com/vrm-c/vrm-specification/tree/master/specification/VRMC_springBone-1.0 | n/a | maybe | Solver runs on any `Breast.*` / `Glute.*` helper bones. Shown on the UAL mannequin with bones added in code, and on the in-house adult female fighter (`public/inhouse/fighter.glb`, added by the in-house art PR) when that file is present. Spring values are first guesses and need tuning by eye at full frame rate. |
| `@pixiv/three-vrm` spring bones on the VRoid sample "Victoria Rubin" | https://github.com/pixiv/three-vrm | MIT / CC0 | drop | Loaded and worked, but the sample character looks like a teenager and has no stated age, so it was removed and is not used for this. |

## Assets

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Marble bust 01 | https://polyhaven.com/a/marble_bust_01 | CC0 | keep | Good hero breakable. |
| Antique ceramic vase 01 | https://polyhaven.com/a/antique_ceramic_vase_01 | CC0 | keep | Thin shell; shatters convincingly. |
| Wine barrel 01 | https://polyhaven.com/a/wine_barrel_01 | CC0 | maybe | Fine as a pushable prop; Voronoi shards look like stone, wood needs plank splitting. |
| Textures: marble 01, stone tiles 02, large sandstone blocks 01 | https://polyhaven.com/textures | CC0 | keep | Used on floor, pillars and walls. |
| Universal Animation Library mannequin | https://quaternius.com/packs/universalanimationlibrary.html | CC0 | keep | Already in the repo; rig used for ragdoll and hit reactions. |

## Visual references used

Looked at for hit reactions, breakables and projectiles (not committed; attached to the session and PR):

- Genshin Impact: Geo constructs and shatter, Zhongli pillar and meteor, Ningguang gem projectiles, breakable crates and ore.
- Elden Ring: gravity sorcery (Rock Sling, Meteorite), Glintstone Pebble / Comet, breakable statues and pots.

## What is weak

- Ragdoll joint limits are approximate; limbs can twist past human range.
- Runtime fracture has a visible hitch on large meshes and shards have flat inner faces.
- No GPU on the machine this was built on, so everything was viewed at about 10 fps in software rendering; performance numbers in the HUD are physics step time only.
- Impact effects are placeholder sprites; the spell-effects lab owns real ones.
- Jiggle on the in-house fighter only shows once the in-house art PR is merged too; spring values are untuned and there is no collision against the arms or torso.
