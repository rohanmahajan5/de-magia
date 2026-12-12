# Terrain and landscaping lab

Page: `lab/terrain/index.html` (`npm run dev`, then `/lab/terrain/index.html`). Code in `src/lab/terrain/`, assets in `public/terrain/`.
Orbit/pan/zoom with the mouse, WASD/QE to fly (Shift = fast), H hides the UI. URL params: `?e=<exhibit>&cam=<1..3>&ui=0`.
The red capsule is a 1.8 m scale figure.

## References looked at

Reference images are not in the repo (copyright). They were pulled from the wiki pages below and compared side by side with the lab screenshots.

Genshin Impact
- Windrise: https://genshin-impact.fandom.com/wiki/Windrise
- Starfell Valley: https://genshin-impact.fandom.com/wiki/Starfell_Valley
- Starsnatch Cliff: https://genshin-impact.fandom.com/wiki/Starsnatch_Cliff
- Jueyun Karst: https://genshin-impact.fandom.com/wiki/Jueyun_Karst
- Huaguang Stone Forest: https://genshin-impact.fandom.com/wiki/Huaguang_Stone_Forest
- Qingyun Peak: https://genshin-impact.fandom.com/wiki/Qingyun_Peak
- Mt. Aocang, Guyun Stone Forest, Dihua Marsh, Chenyu Vale (same wiki)
- Screenshot map: https://www.genshingallery.com/map
- Gallery: https://www.chalgyr.com/2022/01/articles-genshinimpact-screenshotgallery2.html

Elden Ring
- Limgrave: https://eldenring.fandom.com/wiki/Limgrave
- Stormhill: https://eldenring.fandom.com/wiki/Stormhill
- Weeping Peninsula: https://eldenring.fandom.com/wiki/Weeping_Peninsula
- Liurnia of the Lakes: https://eldenring.fandom.com/wiki/Liurnia_of_the_Lakes
- Altus Plateau: https://eldenring.fandom.com/wiki/Altus_Plateau
- Mt. Gelmir: https://eldenring.fandom.com/wiki/Mt._Gelmir
- Screenshot guide: https://steamcommunity.com/sharedfiles/filedetails/?id=3246757361

What the references actually show (and what the lab answers):
- Genshin ground is flat, art-directed colour (saturated green, lighter sunlit patches, tan paths) with texture only as faint detail; cliffs are blue-grey with crisp planar facets and grass caps; distance fades to pale blue. -> "painted" look, plane-cut rocks, grass on up-facing faces.
- Genshin Liyue karst is about silhouette: tall stepped pillars standing in mist over a river valley. -> karst exhibit.
- Elden Ring outdoors is not dark: Limgrave is green and gold under a bright hazy sky, Altus is saturated gold, Liurnia is pale blue-violet mist over shallow water. Terrain has photo-scanned materials, stratified cliffs and eroded gullies; scale comes from haze layers. -> photo PBR look, erosion, height mist.
- Mt. Gelmir / Liurnia have leaning spikes and overhangs that a heightmap cannot represent. -> Blender-authored mesh landscape.

## Exhibits and verdicts

| Exhibit | What it is | Source / licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| 1. Windrise meadow | 400 m heightmap (numpy fBm, mesa rim, carved paths, light erosion) + generated splat map; painted look; Blender buttes/arch/boulders; pond | in-house + Poly Haven CC0 textures | keep | Closest to the Genshin read: colour blocks, readable paths, blue-grey cliffs. Needs vegetation to stop looking bare. |
| 2. Karst stone forest | Low river valley heightmap + 14 instanced Blender pillars, height mist, fogged backdrop pillars | in-house + CC0 textures | keep | Silhouette and mist layering work. Pillars are 3 meshes repeated and look stacked-blocky up close. |
| 3. Golden plateau | Terraced ridged fBm + ravine + hydraulic droplet erosion; splat derived from erosion/deposit; photo PBR; golden haze | in-house + CC0 textures | keep | Erosion gives believable gullies and fans; triplanar strata on cliffs. Ground tiling is visible at mid distance. |
| 4. Shard lake | One Blender-authored mesh (bpy script): terraced shore + leaning shard clusters with overhangs; slope/height shading, no splat | in-house | maybe | Proves mesh terrain + triplanar works where heightmaps fail, but the shards are plain cones/prisms and the scene is sparse. |
| Rock kit | 11 plane-cut rocks (270 to 2.6k tris, no UVs) | in-house | keep technique, redo pieces | Fast to generate, facets suit the Genshin cliff read. First-pass shapes; hero rocks need sculpting. |
| Erosion off | Plateau before erosion, same camera | in-house | erosion: keep | Flip against exhibit 3: erosion is the difference between noise and terrain. |
| Runtime fBm | Noise heightfield built at load, slope/height shading only | in-house | drop for play areas, maybe for far background | No paths, no composition; reads as generic noise. |
| Ground texture set | 9 Poly Haven sets on spheres and tiles | Poly Haven, CC0 | keep | 1k is enough under the painted look; photo look wants 2k and roughness/AO maps. |

## Techniques and verdicts

| Technique | Where | Verdict | Why |
| --- | --- | --- | --- |
| 16-bit heightmap PNG (packed in R,G) + JSON meta | `heightfield.ts`, `tools/gen_heightmaps.py` | keep | Small, editable in any image tool, no 8-bit terracing. |
| Splat map (RGB = layers 1 to 3, remainder = layer 0), 4 layers | `terrainMaterial.ts` | keep | Gives art-directed paths and patches. 4 layers is tight; a second splat or an index map is the next step. |
| Height-blend (luminance-weighted layer transitions) | toggle "height blend" | keep | Sand creeps between grass clumps instead of a soft gradient. |
| Slope-based cliff layer with triplanar projection | toggle "triplanar" | keep | Removes stretching on steep faces; also lets the Blender rocks ship without UVs. |
| Anti-tiling (cross-fade with a rotated, larger second read) | toggle "anti-tiling" | maybe | Helps, but repetition is still visible on the plateau. Stochastic/hex tiling would be better. |
| Texture arrays (`DataArrayTexture`) for albedo + normal | `loadTextureArray` | keep | One material, 9 layers, 2 samplers. |
| Painted <-> photo look slider (tint replaces albedo, texture kept as detail) | slider "Look" | keep | Same terrain can be judged in both directions; this is the main Genshin vs Elden Ring switch. |
| Hydraulic droplet erosion (numba) | `gen_heightmaps.py` | keep | See exhibit 3 vs "erosion off". Needs clamping; unclamped it digs runaway pits. |
| Path carving into height + splat | `gen_heightmaps.py` | keep | Paths sit in the ground rather than being painted on. |
| Blender plane-cut rocks (bisect, bevel, weighted normals) via `blender -b -P` | `tools/build_rocks.py` | keep | Reproducible, in-house, tiny files. |
| Whole-landscape mesh authored in Blender | shard lake | maybe | Needed for overhangs/arches/caves; costs collision and LOD work a heightmap gets for free. |
| Height mist injected in the fog chunk | toggle "fog" | keep | Cheap depth layering; belongs to the sky/weather area long term. |
| Runtime noise terrain | exhibit "runtime" | drop | See above. |
| Terrain LOD (CLOD/quadtree), virtual texturing, third-party terrain libraries | not tried | - | Not built or evaluated; 400 m tiles at 512 squared did not need LOD for this lab. |

## External assets

| Asset | Source | Licence |
| --- | --- | --- |
| grass_ground, aerial_grass_rock, rock_face_03, mossy_rock, coast_sand_01, forest_leaves_04, rocky_trail, rock_boulder_dry, cliff_side (1k diffuse + GL normal JPG) | Poly Haven, `https://polyhaven.com/a/<name>` | CC0 |

Everything else (heightmaps, splat maps, all GLBs) is generated in-house by the two scripts in `src/lab/terrain/tools/`.

Regenerate:

    pip install numpy scipy numba pillow
    python3 src/lab/terrain/tools/gen_heightmaps.py
    blender -b -P src/lab/terrain/tools/build_rocks.py        # Blender 4.2
    blender -b -P src/lab/terrain/tools/render_kit.py -- kit.png   # optional contact sheet

## What looks weak

- No vegetation, so every landscape reads bare (grass is a flat colour; trees/grass belong to the vegetation area).
- Rocks are first-pass: pillars look like stacked blocks up close, shards are plain spikes, the same few meshes repeat.
- Mesa tops in the meadow are large flat green sheets when seen from above.
- Plateau ground shows texture tiling at mid distance despite anti-tiling.
- Water is a flat tinted plane (water area owns the real thing); sky is a plain gradient.
- Only albedo + normal maps: no roughness/AO, so the photo look is flatter than Elden Ring.
- No collision, LOD or streaming; reviewed only on a software renderer (no GPU), so real frame rate is untested.
