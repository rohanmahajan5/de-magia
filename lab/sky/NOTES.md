# Sky, atmosphere and weather lab

Page: `/lab/sky/index.html` (code in `src/lab/sky/`, assets in `public/sky/`).

- **Mood**: full looks built against a specific reference. **Solo exhibit**: one technique on its own with everything else off.
- Every value is a slider; drag to look, wheel to zoom, WASD/QE to fly (Shift = fast), H hides the UI, L forces a lightning strike.
- URL state for sharing a view: `?mood=<name>`, `?solo=<name>`, `?cam=x,y,z,tx,ty,tz`, `?p=key:value,...`, `?ui=0`, `?pr=<pixel ratio>`, `?freeze=<frames>`.

## References (looked at, not committed)

| Reference | What it was used for |
| --- | --- |
| [Genshin console rendering pipeline talk write-up](https://nugglet.github.io/posts/2022/12/console_graphics_rendering_pipeline_genshin_impact) | Stylised sky gradient, painted cloud shapes with a lit rim, height fog tinted toward the sun |
| [Genshin rendering breakdown (Habr)](https://habr.com/ru/articles/874866/) | Cloud colouring: two-tone lit/shade with soft band, not physically scattered |
| [Most beautiful locations in Genshin (screenshots)](https://progameguides.com/genshin-impact/most-beautiful-locations-in-genshin-impact/) | Noon cyan sky, Narukami pink dusk, Seirai purple storm, Dragonspine snow, starry night |
| [Genshin scene palettes](https://genshin.catforest.dev/en/scenes) | Region colour palettes, as a check on sky / fog colours |
| [Elden Ring CEDEC atmosphere talk (Game Watch)](https://game.watch.impress.co.jp/docs/kikaku/1434499.html) | Painted skybox plus volumetric fog, strong per-region colour grading, shafts through fog |
| [Elden Ring Limgrave photography](https://www.robhainescreative.space/visual-art/in-game-photography/elden-ring-limgrave/) | Erdtree gold haze, falling golden leaves, bright warm daylight |
| [Elden Ring Liurnia photography](https://www.robhainescreative.space/visual-art/in-game-photography/elden-ring-liurnia/) | Low lake mist, pale lavender sky, visible beams |
| Per-region screenshots found by image search (Genshin: Windrise, Starfell Lake, Jueyun Karst, Narukami, Seirai, Dragonspine, weather; Elden Ring: Limgrave, Liurnia, Caelid, Altus, Leyndell, Erdtree, Siofra, Nokron, Moonlight Altar). Source URLs were not recorded; the images are attached to the Devin session, not committed. | Per-mood palettes: red Caelid sky, gold Altus, false-star nebula ceiling, oversized blue moon, pink Narukami dusk, purple Seirai storm |

What the references say, against the earlier "dark and grim" reading: both games are high-key and saturated. Genshin skies are cyan to deep blue
with bright white cumulus and pastel haze; Elden Ring colours each region hard (gold, lavender, crimson, indigo, cyan) and fills the air with
light. None of the moods here drops below a mid-value, coloured ambient.

## What was tried

| # | Thing | Technique / source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- | --- |
| 1 | Stylised sky dome (`skyDome.ts`) | In-house shader: 3-stop gradient, sun disc and glow, sun-side horizon tint, palette keyframes for a day cycle | in-house | **keep** | Art-directable per region, which is how both references work. Cheap. |
| 2 | three.js `Sky` (Preetham) | `three/addons/objects/Sky.js` | MIT | **drop** | Physically plausible but washed out and one look only; cannot hit Genshin blue or any Elden Ring region colour. |
| 3 | HDRI skies | Poly Haven 2K pure-sky HDRIs (day, sunset, night) as background + environment; light direction taken from the brightest texel | CC0 | **maybe** | Best real clouds, but photographic, static, not tintable, 4-7 MB each. Useful as lighting reference or for a realistic branch, not for the stylised look. `scene.environment` is set, but the placeholder landscape uses Lambert materials that do not sample it, so image-based lighting is untested here. |
| 4 | Stars, nebula, moon | In-house: hashed star cells with twinkle, fbm nebula band, sphere-shaded moon with phase and size | in-house | **keep** | Nokron / Siofra and Moonlight Altar read immediately. Moon surface detail is thin close up. |
| 5 | Clouds A: 2D fbm layer on the dome | In-house, soft and toon-banded variants, cirrus streaks, drifts with wind | in-house | **keep** (overcast, storm, cirrus) | Good for full cover (storm, Caelid, snow). Flat when sparse: no parallax, no real shape. |
| 6 | Clouds B: raymarched volumetric | In-house: runtime 64³ value + Worley noise texture, slab raymarch with light march, optional toon bands. Technique after Schneider, "Real-time volumetric cloudscapes of Horizon Zero Dawn" (SIGGRAPH 2015) | in-house | **maybe** | Real parallax and lighting, and you can fly through it, but shapes are mushy at this noise resolution and it is by far the most expensive thing here (needs half-res + temporal reprojection to ship). |
| 7 | Clouds C: Blender six-way cumulus cards | In-house: `blender/make_clouds.py` builds puff clusters, converts to volume, renders two RGB-light passes in Cycles; shader relights from 6 directions, toon band + sun rim | in-house (CC0) | **keep** | Closest to Genshin's painted cumulus, relights correctly through the day cycle, very cheap. Only 4 shapes, and cards on the horizon ring only. |
| 8 | Clouds D: Blender cloud meshes | Same Blender clusters exported as decimated GLB, toon + fresnel rim shader | in-house (CC0) | **drop** (as is) | Reads as smooth blobs; needs hand-sculpted shapes and a soft-edge trick to work. |
| 9 | Cloud shadows on the ground | Same fbm field projected along the light in every lit material (`fogify`) | in-house | **keep** | Cheap, sells scale and wind. Does not match card / volumetric cloud positions, only the 2D field. |
| 10 | Fog: exp2 | Equivalent of `THREE.FogExp2` | in-house | **drop** | One colour, no height, flattens everything. |
| 11 | Fog: height fog with sun in-scatter | Analytic exponential height fog, colour shifts toward a sun colour near the sun direction (after Wenzel 2006 / Quilez "better fog") | in-house | **keep** | Gives the layered pastel distance of Genshin and the lake mist of Liurnia. Needs per-mood tuning; easy to over-wash (snow and Liurnia moods are close to that). |
| 12 | Shafts A: beam cards | Instanced additive quads aligned to the light | in-house | **maybe** | Works from the side, but reads as streaks on the sky rather than light in air; wants depth-fade and occluder-aware placement. |
| 13 | Shafts B: screen-space god rays | Radial blur of sky-mask from the sun's screen position (GPU Gems 3, ch. 13) in the composite pass | in-house | **keep** | Strongest single effect for the Erdtree look; real occlusion by pillars and trees. Only works with the sun on screen. |
| 14 | Rain | Instanced wind-slanted streaks in a camera-wrapped box | in-house | **keep** | Fine at distance. No splashes, ripples or wet surfaces. |
| 15 | Lightning | Procedural branching ribbon bolt + global flash on sky, clouds, fog | in-house | **maybe** | Flash works; the bolt is thin and has no glow / bloom. |
| 16 | Rainbow | Analytic primary + secondary arc at the anti-solar point | in-house | **maybe** | Correct placement; too crisp, needs to fade into haze. |
| 17 | Flakes: sakura, golden leaves, snow, motes | One instanced system, four shapes and motions, wind and gusts | in-house | **keep** | Petals and Erdtree leaves carry a lot of the mood. Particles are untextured quads, and motes need bloom. |
| 18 | Day cycle | Palette keyframes interpolated by hour, sun and moon arcs | in-house | **keep** | Smooth through dawn, gold, dusk, night. |

## What looks weak

- The landscape is a placeholder (flat-shaded pillars, cone trees); it makes every mood look more low-poly than the sky is.
- Volumetric clouds are soft and shapeless next to the Blender cards, and very slow without a GPU.
- Cloud meshes are blobs.
- Beam-card shafts look like streaks painted on the sky.
- Snow and Liurnia moods are close to a whiteout; the Erdtree mood is one flat yellow rather than gold light against a darker sky.
- No bloom, so sun, moon, motes and lightning lack glow (post-processing is another session's area).
- Moon surface, rain close to the camera and the rainbow are thin on detail.
- HDRIs do not blend with the stylised landscape and the night one lights the ground almost black.

## Regenerating the Blender assets

```
blender -b -P src/lab/sky/blender/make_clouds.py -- public/sky/clouds
```
