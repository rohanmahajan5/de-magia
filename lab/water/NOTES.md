# Water lab notes

Page: `lab/water/index.html` (dev: `npm run dev`, then `/lab/water/index.html`). Pick a demo on the left; each has its own
parameter panel. Drag to orbit, right-drag to pan, wheel to zoom, WASD + Q/E to fly (Shift = fast). `#id` in the URL selects a
demo, `?shot=1` hides the UI.

This is an exploration, not a finished water system. The scenery (terrain, rocks, ruin, sky) is deliberately simple and only
there to give the water something to meet; those areas belong to other sessions.

## References looked at

Reference images are not in the repo (copyright). What I took from each is a visual observation, not a claim about how the
games implement it.

Genshin Impact
- Teyvat photography, coast and shallows: https://www.hoyolab.com/article/22903452
- Liyue water and stone: https://www.hoyolab.com/article/19049235
- Qingce terraces / river: https://www.hoyolab.com/article/5927896
- Waterfall: https://www.hoyolab.com/article/46470088 and Fontaine waterfall https://www.wallcoo.net/game/genshin-impact-fontaine-waterfall/
- Underwater / clear shallows: https://www.hoyolab.com/article/28516135, https://www.hoyolab.com/article/21529893
- Observed: saturated cyan-to-azure water that is pale and clear at the shore, a soft white foam band where water meets land
  with thin lines lapping in, small hard white sun glints rather than a broad highlight, bright sky and green land. Waterfalls
  are near-white streaked sheets with a mist cloud at the base.

Elden Ring
- Liurnia of the Lakes photography: https://www.robhainescreative.space/visual-art/in-game-photography/elden-ring-liurnia/
- Screenshot guide: https://steamcommunity.com/sharedfiles/filedetails/?id=3246757361
- Siofra River: https://www.deviantart.com/kinosei10/art/Siofra-River-Elden-Ring-977473972, https://www.picashot.co/shot/292023a5-e29c-4d36-8fb2-e5d39ee52040
- Observed: Liurnia is a very shallow, nearly still lake acting as a mirror for ruins and a pale blue-violet hazy sky, with
  mist banks and warm gold light; it is luminous, not dark. Siofra is shallow reflective water under a false starry sky in
  saturated blue-violet.

Technique references
- Genshin-like sea shader write-up (depth colour, Fresnel, normal scroll, foam): https://qiita.com/uynet/items/f8b087d47f5cf316eb7e
  and its source https://github.com/Uynet/Gensin-Sea/blob/master/Assets/Scenes/sea.shader (read for the approach; no code copied)
- Evan Wallace, WebGL Water (heightfield simulation and caustics by area ratio), MIT: https://github.com/evanw/webgl-water (approach only; code written here)
- Flow maps: Valve, "Water Flow in Portal 2" (SIGGRAPH 2010 course); Gerstner waves: GPU Gems ch. 1

## What was tried

| # | Demo (id) | What it is | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Stylised shore (`shore`) | One custom shader: scene colour + depth prepass, depth-based shallow/deep colour, refraction, sky reflection by Fresnel, shore foam with lapping lines, hard glints | In-house (`water.ts`, `rig.ts`) | Own | keep | Closest to the Genshin coast references: the turquoise-to-azure gradient and foam band read immediately. Base for everything else. |
| 2 | Toon water (`toon`) | Same shader with banded depth colour, hard foam, Voronoi cell foam | In-house | Own | maybe | Reads as a different, more cartoon game (Wind Waker) than Genshin, which is smoother. Cell foam is noisy at mid distance. Worth keeping as a dial, not as the default. |
| 3 | Caustics (`caustics`) | Warped-Voronoi caustic web injected into scenery materials below the water line | In-house (`env.ts` `addCaustics`) | Own | keep | Cheap, sells clear shallows. Pattern is not physically tied to the surface ripples. |
| 4 | Mirror lake (`lake`) | Planar reflection pass (mirrored camera, clip plane) + mist sprites, Liurnia palette | In-house | Own | keep | Reflected ruins and haze are what make the Liurnia references; analytic sky reflection alone cannot do this. Costs a second scene render. |
| 5 | Flow-mapped river (`river`) | Ribbon mesh along a curve, per-vertex flow, two-phase advected normals and foam streaks | In-house | Own | keep | Water visibly runs downhill and faster mid-stream. Flow is authored from the curve, it does not divert around rocks. |
| 6 | Starlit river (`river-night`) | Same river, Siofra palette, high reflectivity, procedural stars | In-house | Own | maybe | Colour direction matches Siofra; star reflection is too subtle and the scene lacks the glowing props that carry the references. |
| 7 | Waterfall (`waterfall`) | Two scrolling streak sheets on a ballistic curve, sprite spray, foam emitter and rings in the pool | In-house | Own | maybe | Reads as a waterfall and the pool churn works, but the sheet is flat and uniform; needs break-up geometry and real particles (particles are another session's area). |
| 8 | Interactive ripples (`ripples`) | 256² GPU wave-equation heightfield driving normals, displacement and area-ratio caustics; mouse, rain and a moving capsule disturb it | In-house (`ripples.ts`), approach after WebGL Water | Own (approach MIT) | keep | The interaction itself works and is the piece combat would use (footsteps, spell impacts). Covers a fixed 44 m square; would need to follow the player. |
| 9 | Gerstner swell (`ocean`) | Four Gerstner waves on a 300×300 grid with crest foam | In-house | Own | maybe | Gives real silhouette motion, but nothing in the references needs open-sea swell; waves clip through the beach rather than breaking. |
| 10 | three.js `Water` (`three-water`) | Stock addon: planar mirror + normal map + sun | `three/addons/objects/Water.js`, texture from three.js examples | MIT | drop | Opaque: no depth colour, refraction or shore, so it looks like a realistic-ish open ocean and ignores the beach. Wrong look for both references. |
| 11 | three.js `Water2` (`three-water2`) | Stock addon: reflection + refraction passes, flow-advected normals | `three/addons/objects/Water2.js`, textures from three.js examples | MIT | drop | Clear water with good refraction, but a single tint, no depth gradient, no foam, hard edge at the shore, and two extra full scene renders. Its flow-map idea is reused in (5). |

Textures: `inhouse_normal_soft.png`, `inhouse_normal_choppy.png`, `inhouse_foam_noise.png` are generated by
`src/lab/water/tools/gen_textures.py` (seamless spectral noise). `three_*.jpg` are the three.js example normal maps, used
only by the two addon demos.

## What looks weak

- All scenery is placeholder: smooth vertex-coloured terrain, blob rocks, primitive columns. Water is judged against it, and it
  flatters nothing.
- Open water still shows normal-map tiling/speckle at mid distance in `shore`, `toon` and `ocean`.
- The waterfall is a flat textured sheet; the cliff behind it is a plain grey wall.
- Caustics driven by the ripple simulation are faint; the procedural ones look better but ignore the actual surface.
- Liurnia lake: the ruin is backlit to a dark silhouette and the mist is a few sprites; the reference has far more atmospheric depth.
- Siofra river: lacks glow sources and visible star reflections.
- Gerstner waves pass through the shore with no breaking or run-up.
- No underwater view (camera below the surface is not handled).
- Performance is unmeasured: this machine has no GPU (software WebGL), so frame rates here mean nothing. Planar reflection and
  the prepass each add a scene render.
