# Vegetation lab notes

Page: `lab/vegetation/index.html` (dev: `npm run dev`, then `/lab/vegetation/index.html`).
Every exhibit is selectable in the left list; `#ex=<id>&pal=<palette>&ui=0` in the URL deep-links one.
Camera: drag to orbit, wheel to zoom, right-drag to pan, WASD/QE to fly, Shift for speed, H hides the UI.
The right panel changes palette, wind, the foliage shader and grass live.

Sky and ground on this page are stand-ins; those belong to other work areas.

## References

No reference images are committed. The frames used are attached to the Devin session and come from these pages:

| Id | What it shows | Source page |
| --- | --- | --- |
| G1 | Genshin, Mondstadt overview: rounded clustered canopies, mostly green with a few yellow/orange accent trees, bright flat-lit grass | https://www.gameres.com/874408.html (Genshin rendering breakdown, with in-game captures) |
| G2 | Genshin close-up: bush and grass, leaf clumps read as 2-3 flat tones, grass blades fade into the ground colour | same article |
| G3 | Genshin gameplay frame: short bright grass, small white flowers at character scale | same article |
| E1, E2 | Elden Ring, Limgrave: desaturated green fields, blue aerial haze, scattered conifers | https://www.robhainescreative.space/visual-art/in-game-photography/elden-ring-limgrave/ |
| E3 | Elden Ring, Altus Plateau: minor Erdtrees as luminous gold silhouettes in haze | https://www.robhainescreative.space/visual-art/in-game-photography/elden-ring-altus-plateau/ |
| E4 | Altus: gold/orange foliage, ochre grass, glowing golden sapling | same gallery |
| E5, E6 | Altus: carpet of small golden star-shaped flowers, glow against dark | same gallery |

What the references say, and what was built against it:

- Genshin trees are not modelled leaf by leaf. They are clusters of leaf cards with normals pointing out from the cluster centre, shaded in 2-3 flat bands. That is the "puffy canopy" recipe here.
- Genshin grass takes its root colour from the terrain and only the tips vary. The grass shader samples the ground colour function for the root.
- Elden Ring's Altus and Erdtree imagery is bright, gold and hazy, not dark. The `altus` and `dusk` palettes and the golden tree, sapling and star flower answer that.
- Elden Ring foliage itself is photoreal. The Poly Haven scans and ez-tree are the tries at that end.

## What was tried

| Exhibit id | What | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- | --- |
| `scene-meadow` | All in-house pieces composed, meadow palette (G1-G3) | in-house | project-owned | keep | Closest match to the Genshin field read; proves the pieces work together under one wind field |
| `scene-altus` | Same models, gold palette, star-flower carpet, saplings (E3-E5) | in-house | project-owned | keep | Palette swap alone gets most of the Altus read; no new assets needed |
| `scene-limgrave` | Same models, hazy desaturated palette (E1-E2) | in-house | project-owned | maybe | Haze works, but toon-banded canopies do not look like Limgrave; needs smoother shading or realistic trees |
| `ih-puffy` | Two broadleaf trees, script-grown skeleton + billboarded soft-normal leaf cards | Blender script `blender/build_vegetation.py` | project-owned | keep | Right silhouette and shading for G1; about 3-4k tris each |
| `ih-erd` | Tall gold tree with emissive leaf ramp | Blender script | project-owned | keep | Good in the Altus scene; alone at dusk the crown is thin and needs bloom |
| `ih-conifer` | Layered branch-card fir | Blender script | project-owned | maybe | Fine at distance, card-like up close and from above |
| `ih-sapling` | Leafless glowing sapling | Blender script | project-owned | maybe | Only emissive colour without bloom; more a prop than vegetation |
| `ih-bush` | Two card-cluster bushes | Blender script | project-owned | keep | Cheap, instance well, match G2 |
| `ih-flowers` | Windflower, star flower, poppy, lily, fern (vertex-colour geometry) | Blender script | project-owned | keep | Read well at gameplay distance, no textures; fern is angular up close |
| `ih-ivy` | Ivy strands crawling a proxy pillar | Blender script | project-owned | maybe | Looks right but 2.7 MB of leaf geometry; needs cards or instancing |
| `ih-wisteria` | Hanging blossom racemes on a proxy arch | Blender script | project-owned | keep | Swings well in wind; blossom texture is coarse up close |
| `tech-grass` | 350k single blades, one draw call, gust bend + sheen, ground-colour roots | in-house shader (`grass.ts`) | project-owned | keep | The main grass answer; blades are too long/streaky at default height when viewed low |
| `tech-tufts` | Same shader instancing the Blender 7-blade tuft | in-house | project-owned | drop | More triangles, patchier result than single blades |
| `tech-flowers` | 12k instanced flowers in noise-masked drifts (E5) | in-house | project-owned | keep | Drift masks give believable patches; edges of drifts are too sharp |
| `tech-impostor` | Runtime-baked 12-view billboard impostors, 3,000 trees as instanced quads | in-house (`impostor.ts`) | project-owned | keep | Fills the horizon for ~6k tris; breaks from above, lighting frozen at bake, no per-card depth |
| `tech-instanced-forest` | 400 full trees via InstancedMesh, no LOD | in-house | project-owned | maybe | Works, costs ~1.1M tris; needs impostor LOD switch to be a real answer |
| `gen-eztree` | ez-tree presets generated in the browser | `@dgreenheck/ez-tree` 1.1.0 | MIT | maybe | Good branching for free, but realistic PBR look and heavy; useful as a skeleton source |
| `gen-eztree-styled` | ez-tree with leaves tinted to palette | `@dgreenheck/ez-tree` | MIT | maybe | Still individual leaf quads, not rounded masses |
| `src-q-trees` | Quaternius Ultimate Stylized Nature trees | quaternius.com | CC0 | maybe | Nice silhouettes and textures; do not follow our palette/toon ramp yet |
| `src-q-plants` | Quaternius bushes, flower clumps, plants | quaternius.com | CC0 | maybe | Usable filler; textures are darker and more painterly than the in-house set |
| `src-polyhaven` | Poly Haven scanned fern, shrub, flower | polyhaven.com | CC0 | drop | Photoreal, clashes with the stylised set; lit without an environment map here so they look dull |

Also tried and not shipped:

- Blender Sapling add-on: not used. The custom skeleton grower in `build_vegetation.py` gave direct control over card placement and soft normals, which Sapling does not expose.
- Quaternius `Grass_Large`: the FBX converted to degenerate geometry without UVs; removed.

## How it works

- `blender/make_textures.py` paints the leaf, pine and bark textures (Pillow). `blender/build_vegetation.py` (Blender 4.2, `blender -b -P`) grows and exports all in-house GLBs with a custom `_CENTER` attribute (card centre) and vertex colours (random, sway weight).
- `materials.ts`: foliage shader. Cards rotate to the camera around `_CENTER`, are lit with the soft normal through a 3-tone ramp per palette, and move with a shared scrolling gust noise. `addWind` patches the same gust into stock three.js materials for sourced assets.
- `env.ts`: four palettes, shared uniforms, and a projected canopy shadow mask (silhouettes rendered from the sun into a texture that ground and grass sample). This replaces real shadow maps, which do not work with billboarded cards.
- `grass.ts`, `impostor.ts`: the instanced grass and the impostor bake.

## Known weak points

- No bloom or light shafts, so the gold trees and sapling do not glow the way E3/E4 do.
- The canopy shadow mask is baked on load; shadows do not move with the wind and trees do not shadow themselves or each other.
- Impostors pop in lighting versus real meshes and fail when the camera is above them.
- Performance was only measured on a software renderer (no GPU on the build machine, about 10 fps everywhere), so real frame rates are unknown.
- Nothing has collision, LOD switching or interaction with a character (grass does not bend around feet).
- Quaternius, Poly Haven and ez-tree assets are not run through the stylised shader, so they are judged as shipped.
