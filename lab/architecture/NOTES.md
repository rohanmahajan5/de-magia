# Architecture and props lab

Page: `/lab/architecture/` (`npm run dev`, then open `http://localhost:5173/lab/architecture/`).
Every in-house piece, every sourced kit (as a contact sheet and item by item) and four assembled sets can be selected from the sidebar and viewed with a free camera (orbit + WASD/QE fly, `F` to re-frame). The info card shows size, triangle count, source, licence and verdict. `#<item id>` in the URL deep-links to an item.

## References used

Reference images are not committed (copyrighted). They were viewed directly and are attached to the Devin session; links:

Genshin Impact (bright sky, saturated teal/red/gold, layered roofs, glowing waypoint statues):

- Wangshu Inn: https://genshin-impact.fandom.com/wiki/File:Wangshu_Inn.png
- Yujing Terrace: https://genshin-impact.fandom.com/wiki/File:Yujing_Terrace.png
- Liyue Harbor: https://genshin-impact.fandom.com/wiki/File:Liyue_Harbor.png
- Jueyun Karst: https://genshin-impact.fandom.com/wiki/File:Jueyun_Karst.png
- Chenyu Vale: https://genshin-impact.fandom.com/wiki/File:Chenyu_Vale_Upper_Vale.png
- Statue of The Seven, Liyue: https://genshin-impact.fandom.com/wiki/File:Statue_of_The_Seven_Liyue.png
- Statue of The Seven, Sumeru: https://genshin-impact.fandom.com/wiki/File:Statue_of_The_Seven_Sumeru.png
- Sumeru Akademiya: https://genshin-impact.fandom.com/wiki/File:Sumeru_Akademiya.png
- Taishan Mansion monument: https://genshin-impact.fandom.com/wiki/File:Taishan_Mansion_Monument.png
- Teleport Waypoint: https://genshin-impact.fandom.com/wiki/File:Teleport_Waypoint_Unlocked.png

Elden Ring (pale monumental stone, gilt domes, round arches, ruins, scholarly magic apparatus):

- Leyndell, Royal Capital: https://eldenring.fandom.com/wiki/File:ER_Leyndell,_Royal_Capital.png
- Erdtree Sanctuary: https://eldenring.fandom.com/wiki/File:ER_Site_of_Grace_Erdtree_Sanctuary.png
- Avenue Balcony: https://eldenring.fandom.com/wiki/File:ER_Site_of_Grace_Avenue_Balcony.png
- Raya Lucaria: https://eldenring.fandom.com/wiki/File:Eldenringrayalucaria.jpg
- Academy Gate: https://eldenring.fandom.com/wiki/File:Eldenringacademygate.jpeg
- Carian Study Hall: https://eldenring.fandom.com/wiki/File:Eldenringcarianstudyhallentrance.jpeg
- Church of Elleh: https://eldenring.fandom.com/wiki/File:Elden_Ring_Church_of_Elleh_Front_Entrance_View.png
- Third Church of Marika: https://eldenring.fandom.com/wiki/File:Eldenringthirdchurch.jpeg
- First Church of Marika, interior: https://eldenring.fandom.com/wiki/File:Elden_Ring_First_Church_of_Marika_Interior.png

What was taken from them: Genshin's value range (light stone, saturated accent roofs, blue sky, coloured emissive on shrine objects) and Elden Ring's forms (domed rotunda, colonnades, arches, broken walls, armillary). Nothing here is dark or desaturated.

## What was tried

### In-house Blender kit (42 pieces, 202k triangles, one 10 MB GLB)

- Source: `blender/build_kit.py`, run headless in Blender 4.2 (`blender -b --python build_kit.py -- <textures> <out.glb>`). Geometry is real Blender mesh work (lathes, bevels, booleans, swept roofs), not Three.js primitives.
- Textures: `blender/make_textures.py` takes Poly Haven CC0 PBR scans (diffuse/normal/roughness), blurs and re-tints the diffuse toward a painted look, and draws original glyph bands, steles and floor seals (Hebrew letters, Devanagari varnamala, bagua trigrams; Tree of Life, yantra, bagua). Glyphs rasterised from Noto Serif Hebrew / Noto Sans Devanagari (OFL).
- Licence: original work; inputs CC0.
- Modularity: shared floor/wall/arch/column/stairs/bridge on a 4 m grid, plus per-tradition hero pieces and props. Each piece is one named root node with its origin on the ground.

| Piece group | Verdict | Why |
| --- | --- | --- |
| Shared floor, stairs, wall, arch, column | keep | Snap on the grid, read as pale Leyndell-style stone, cheap. |
| Shared ruin wall, broken column, bridge span | maybe | Break lines too regular; bridge underside UVs stretch. |
| Kabbalistic: rotunda, Tree of Life frame, Jachin/Boaz pillars, menorah, armillary, stele, seal, pedestal | keep | Distinct silhouettes; rotunda + gilt dome answers Erdtree Sanctuary; Tree of Life is the strongest tradition marker. |
| Kabbalistic: altar | maybe | Reads as a box at distance. |
| Vedic: shikhara, torana, mandapa pillar, deepastambha, yajna kunda, bell frame, trishula, stele, seal, pedestal | keep | Shikhara and lamp towers give a skyline; red sandstone separates the set by colour. |
| Vedic: lotus lingam | maybe | Petals are flat planes up close. |
| Daoist: paifang, pavilion, moon gate, footbridge, stone/paper lanterns, ding, bagua altar, stele, seal, pedestal | keep | Closest match to its reference (Liyue): teal tile, red lacquer, gold finials, upturned eaves. |
| All three statues | maybe | The seated figure is a primitive mannequin. Needs a proper sculpt; only the plinth and halo are usable. |

Per-piece verdicts are in `src/lab/architecture/catalog.ts` and shown in the page.

### Assembled sets (in-house kit only)

Sefirot sanctuary, Mandala court, Bagua terrace, and all three around a plaza. Verdict: keep as layout sketches. They prove the pieces compose; they are sparse and sit on a flat green plane (terrain, vegetation, sky are other labs).

### Sourced kits

Curated subsets were packed into one GLB per kit with `blender/pack_sourced.py`.

| Kit | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Quaternius Fantasy Props MegaKit (32 of the free set) | https://quaternius.com/packs/fantasypropsmegakit.html | CC0-1.0 | keep | Candles, chalices, scrolls, vases, banners: neutral clutter, painterly trim-sheet textures that sit next to the in-house kit. |
| Quaternius Medieval Village MegaKit (24 pieces) | https://quaternius.com/packs/medievalvillagemegakit.html | CC0-1.0 | maybe | Best sourced modular walls and roofs, right saturation, but a European village vocabulary. Filler housing only. |
| Poly Haven Modular Fort 01 | https://polyhaven.com/a/modular_fort_01 | CC0-1.0 | maybe | Scanned modular fort walls, bastions, tower and arches; closest sourced fit for the Vedic set. Photogrammetry-grey and dark next to everything else; would need re-texturing. |
| Poly Haven props (diya lantern, Chinese chandelier, brass candleholders, wooden lantern, fire pit, ceramic vase, brass pot, gothic statue) | https://polyhaven.com/models | CC0-1.0 | maybe | Diya and chandelier fit the traditions directly and are far more detailed than anything else here. Photoreal surfaces clash with the painted look; 8.5 MB for eight props. |
| KayKit Dungeon Remastered (32 pieces) | https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 | CC0-1.0 | drop | Consistent, but toy proportions and a dark dungeon palette. |
| Kenney Fantasy Town Kit 2.0 (32 pieces) | https://kenney.nl/assets/fantasy-town-kit | CC0-1.0 | drop | Flat-colour 1 m blocks; greyboxing only. |
| Kenney Graveyard Kit 5.0 (32 pieces) | https://kenney.nl/assets/graveyard-kit | CC0-1.0 | drop | Has altars, obelisks, urns, but same flat look. |

Not tried: Sketchfab CC0 (download needs a login), Poly Haven `marble_bust_01` (its packed ARM texture failed Blender's GLB export).

## Weak points

- Statues are mannequins, not sculpture. This is the biggest gap against the Statue of The Seven references.
- No sculpted or baked detail: surfaces are tiling scans on bevelled forms. Up close they lack the carved ornament, trim and wear seen in both games. Roof tiles are a texture, not geometry.
- Stone hue is one flat beige per material; no vertex-colour grime, moss gradients or edge highlights.
- Emissive tint for glyph textures is re-applied in the viewer because Blender's exporter dropped it; fix in the Blender material before using the GLB elsewhere.
- Kit GLB is unoptimised (no LODs, no instancing, JPEG 1k textures, 10 MB).
- Assembled sets are sparse and unlit by their own lamps (no point lights).
- No sourced kit matches any of the three traditions; all tradition-specific content has to be in-house.
