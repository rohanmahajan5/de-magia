# Post-processing and lighting lab

Run `npm run dev` and open `/lab/postfx/index.html`. The page is dev-only: `vite.config.ts` was left alone, so `npm run build` does not emit it.

- **Combined preset / Solo effect** dropdowns at the top of the panel; every effect also has its own folder with an `enabled` box and parameters.
- Two composer families cannot share passes, so the **pipeline** selector switches between pmndrs `postprocessing` and the three.js addon `EffectComposer`. Enabling an effect switches to its pipeline.
- Drag to orbit, wheel to zoom, hold **B** to bypass all post-processing for an A/B.
- URL: `?preset=<name>` or `?solo=<id>`, plus `&env=day|sunset|night|none &shadows=off|basic|pcfsoft|vsm|csm &p.<id>.<param>=value &cam=x,y,z &tgt=x,y,z &ui=0`.

Everything below was judged on software WebGL (no GPU on the build machine, about 78 ms/frame for everything), so **no performance figure here is measured**; cost remarks come from the libraries' own documentation and pass counts.

## Visual references

Looked at before tuning, not committed (copyright):

- Genshin Impact: character galleries and skill previews for [Furina](https://genshin-impact.fandom.com/wiki/Furina/Gallery), [Ganyu](https://genshin-impact.fandom.com/wiki/Ganyu/Gallery), [Kazuha](https://genshin-impact.fandom.com/wiki/Kaedehara_Kazuha/Gallery), [Nahida](https://genshin-impact.fandom.com/wiki/Nahida/Gallery), [Raiden Shogun](https://genshin-impact.fandom.com/wiki/Raiden_Shogun/Gallery); and the [console rendering pipeline write-up](https://nugglet.github.io/posts/2022/12/console_graphics_rendering_pipeline_genshin_impact).
- Elden Ring: spell pages for [Comet Azur](https://eldenring.wiki.gg/wiki/Comet_Azur), [Rennala's Full Moon](https://eldenring.wiki.gg/wiki/Rennala%27s_Full_Moon), [Ranni's Dark Moon](https://eldenring.wiki.gg/wiki/Ranni%27s_Dark_Moon), [Carian Greatsword](https://eldenring.wiki.gg/wiki/Carian_Greatsword), [Glintblade Phalanx](https://eldenring.wiki.gg/wiki/Glintblade_Phalanx), [Stars of Ruin](https://eldenring.wiki.gg/wiki/Stars_of_Ruin), [Elden Stars](https://eldenring.wiki.gg/wiki/Elden_Stars), [Lightning Spear](https://eldenring.wiki.gg/wiki/Lightning_Spear), [Ancient Dragons' Lightning Strike](https://eldenring.wiki.gg/wiki/Ancient_Dragons%27_Lightning_Strike), [Flame of the Fell God](https://eldenring.wiki.gg/wiki/Flame_of_the_Fell_God), [Black Flame](https://eldenring.wiki.gg/wiki/Black_Flame); Steam store screenshots for [Elden Ring](https://store.steampowered.com/app/1245620/) and [Shadow of the Erdtree](https://store.steampowered.com/app/2778580/).

What the references show, and what it changed here:

| Observed in the references | Consequence in the lab |
| --- | --- |
| Genshin combat is high-key: blue sky, lifted shadows with a cool tint, saturated mid-tones, soft bloom only on skill effects, clean edges | `Genshin day` preset: day HDRI, strong hemisphere fill, `genshin-vivid` LUT (saturation up, blacks lifted), bloom threshold near 1 so only emissives glow, no vignette or grain |
| Elden Ring spells are saturated light sources against readable scenery: glintstone blue-white, gold incantations, red-orange flame. The world is misty and golden far more often than it is black | `Erdtree golden hour` (low warm sun, haze, gold LUT) and `Glintstone night` (blue fill kept bright, heavy bloom on emissives); magic point lights tint the floor |
| Neither game uses heavy film grain, desaturation or crushed blacks during combat | `Grim` preset kept only as a labelled counter-example |

## Techniques tried

Licences: three.js addons MIT; `postprocessing` Zlib; `n8ao` CC0 (LICENSE file; its package.json says ISC); `three-good-godrays` Zlib-style (LICENSE file); `realism-effects` MIT.

### pmndrs `postprocessing` pipeline

| Technique | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| N8AO ambient occlusion | https://github.com/N8python/n8ao | CC0 | keep | Clean contact shadows under feet, columns and props with no visible noise; one pass, has quality presets and half-res mode. Subtle at defaults, which is what a bright look wants. |
| SSAOEffect | https://github.com/pmndrs/postprocessing | Zlib | drop | Barely visible at usable settings and grainy when pushed; N8AO is better for the same slot. |
| SSGI (realism-effects) | https://github.com/0beqz/realism-effects | MIT | drop | Does not load: v1.1.2 imports `WebGLMultipleRenderTargets`, removed from three before r172. Unmaintained. The entry stays in the list and shows the failure. |
| Motion blur (realism-effects) | https://github.com/0beqz/realism-effects | MIT | drop | Same failure. No per-object motion blur was shown working; AfterimagePass is the only motion-trail effect in the lab. |
| Volumetric god rays (three-good-godrays) | https://github.com/Ameobea/three-good-godrays | Zlib-style | maybe | Raymarches the sun's shadow map, so it gives real light-coloured haze that objects cut into. In this scene it reads as warm haze, not distinct shafts, even with a slatted roof added for it. Needs a single shadow-casting light (not CSM). Pinned to 0.8.2. |
| Sun shafts (GodRaysEffect) | https://github.com/pmndrs/postprocessing | Zlib | maybe | **Not shown working here.** Screen-space radial blur from a sun disc mesh; in my captures no shafts are visible (the disc is off screen or behind the roof at the solo camera). Orbit to face the sun to check. Unverified either way.
| Height fog with sun in-scatter | custom `Effect`, after https://iquilezles.org/articles/fog/ | own code | keep | Ground mist that thins with height and warms towards the sun: the Erdtree-vista look in one cheap pass. Easy to overdo: above about 0.01 density it washes the whole frame. |
| OutlineEffect | https://github.com/pmndrs/postprocessing | Zlib | drop (unresolved) | **Draws nothing in this lab.** Tried ALPHA/SCREEN blending, blur on/off, MSAA 0/4 and `maskPass.ignoreBackground`; no outline appears on the mannequins. Likely an integration bug of mine (skinned meshes or the HDRI background in the mask), not proven. The three.js OutlinePass works.
| Bloom (mipmap blur) | https://github.com/pmndrs/postprocessing | Zlib | keep | Wide, soft, stable glow on emissives and sun; with threshold near 1 lit surfaces stay clean. The main "magic" effect. |
| DepthOfFieldEffect | https://github.com/pmndrs/postprocessing | Zlib | keep | Smooth background blur for close-ups, dialogue and ultimates. Not for normal combat. |
| ShockWaveEffect | https://github.com/pmndrs/postprocessing | Zlib | keep | Expanding refraction ring from a world position; direct fit for impacts and spell bursts. Default amplitude here is exaggerated. |
| ToneMappingEffect (AgX, ACES, Neutral, Reinhard) | https://github.com/pmndrs/postprocessing | Zlib | keep | Required for the HDR pipeline. Neutral/AgX keep saturated colours; ACES shifts and darkens them, which fights the Genshin look. |
| LUT3DEffect, procedural 32³ LUTs | https://github.com/pmndrs/postprocessing | Zlib | keep | One texture lookup sets the whole mood; four grades generated in code (`luts.ts`), no LUT files. An artist-authored .cube would replace these. |
| Hue/saturation + brightness/contrast | https://github.com/pmndrs/postprocessing | Zlib | maybe | Works, but a LUT does the same and more. Handy for quick tweaks and hit-flash desaturation. |
| TiltShiftEffect | https://github.com/pmndrs/postprocessing | Zlib | drop | Miniature look; wrong for a third-person action camera. |
| ChromaticAberrationEffect | https://github.com/pmndrs/postprocessing | Zlib | maybe | Good as a few frames of hit feedback with radial modulation; ugly if left on. |
| VignetteEffect | https://github.com/pmndrs/postprocessing | Zlib | maybe | Fine at low strength for the golden-hour and night looks; off for the bright look. |
| NoiseEffect (grain) | https://github.com/pmndrs/postprocessing | Zlib | drop | Neither reference uses visible grain; it dirties the saturated look. |
| PixelationEffect | https://github.com/pmndrs/postprocessing | Zlib | drop | Off-style. |
| SMAAEffect | https://github.com/pmndrs/postprocessing | Zlib | keep | Best edge quality of the post AA options and works after HDR effects, where MSAA does not help. |
| FXAAEffect | https://github.com/pmndrs/postprocessing | Zlib | maybe | Cheaper and blurrier than SMAA; low-end fallback. |

### three.js addon `EffectComposer` pipeline

| Technique | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| SSAARenderPass | https://threejs.org/examples/#webgl_postprocessing_ssaa | MIT | drop | Reference-quality AA by rendering the scene many times; too expensive for gameplay, fine for stills. |
| RenderPixelatedPass | https://threejs.org/examples/#webgl_postprocessing_pixel | MIT | drop | Off-style. |
| SSAOPass | https://threejs.org/examples/#webgl_postprocessing_ssao | MIT | drop | Dark smears and halos around the character at defaults; worst AO of the five. |
| GTAOPass | https://threejs.org/examples/#webgl_postprocessing_gtao | MIT | maybe | Best AO in the addons, close to N8AO; use it only if the project stays on the addon composer. |
| SAOPass | https://threejs.org/examples/#webgl_postprocessing_sao | MIT | drop | Heavy, blotchy darkening; superseded by GTAO. |
| SSRPass | https://threejs.org/examples/#webgl_postprocessing_ssr | MIT | maybe | The only working SSR found for r172. Shows reflections on the pool and plaza, but renders with its own tone/exposure handling, is noisy at grazing angles, and wants a per-mesh selection list. Only worth it for water or polished floors. |
| OutlinePass | https://threejs.org/examples/#webgl_postprocessing_outline | MIT | maybe | Clear glowing outline on the mannequin out of the box, better looking than the pmndrs one; renders the selection several extra times. |
| UnrealBloomPass | https://threejs.org/examples/#webgl_postprocessing_unreal_bloom | MIT | maybe | Works, but threshold is on LDR-ish luminance and blooms bright marble easily; pmndrs bloom is easier to keep clean. |
| BokehPass | https://threejs.org/examples/#webgl_postprocessing_dof | MIT | drop | Visible sampling pattern and hard to tune; pmndrs DoF is smoother. |
| AfterimagePass | https://threejs.org/examples/#webgl_postprocessing_afterimage | MIT | maybe | Whole-frame ghosting, not real motion blur. Could serve as a short dash/teleport smear. |
| LUTPass | https://threejs.org/examples/#webgl_postprocessing_3dlut | MIT | maybe | Same grades as the pmndrs LUT; fine if staying on the addon composer. |
| FilmPass | https://threejs.org/examples/#webgl_postprocessing | MIT | drop | Grain; see NoiseEffect. |
| HalftonePass | https://threejs.org/examples/#webgl_postprocessing_rgb_halftone | MIT | drop | Print-dot stylisation; off-style. |
| RGBShiftShader | https://threejs.org/examples/#webgl_postprocessing | MIT | drop | Uniform shift across the frame; the pmndrs radial version is the usable one. |
| SMAAPass | https://threejs.org/examples/#webgl_postprocessing_smaa | MIT | maybe | Same algorithm as the pmndrs effect. |
| FXAAShader | https://threejs.org/examples/#webgl_postprocessing_fxaa | MIT | maybe | As FXAAEffect. |

### Lighting (panel section "Lighting", no composer needed)

| Technique | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| HDRI image-based lighting + sky (`RGBELoader`, `scene.environment`) | https://polyhaven.com/hdris | CC0 | keep | Largest single quality jump over plain lights: correct sky colour in shadows and reflections on metal, water and marble. Sun direction is read from the brightest HDRI texel. Compare `env: none`. |
| Hemisphere fill | three core | MIT | keep | Lifts shadow side to the cool, bright Genshin shadow tone. |
| Coloured magic point lights | three core | MIT | keep | Coloured spill on floor and character is what makes spells read as light sources, as in the Elden Ring references. No shadows from them. |
| PCFSoftShadowMap | three core | MIT | keep | Soft, stable shadows for a single plaza-sized area. |
| BasicShadowMap | three core | MIT | drop | Hard aliased edges. |
| VSMShadowMap | three core | MIT | drop | Soft, but light leaks under thin casters. |
| Cascaded shadow maps (`CSM` addon, 4 cascades) | https://threejs.org/examples/#webgl_shadowmap_csm | MIT | maybe | Keeps near shadows sharp while covering the far trees and columns; needed for an open world. Patches every material, and three-good-godrays cannot use it. |
| `FogExp2` scene fog | three core | MIT | drop | Uniform fog; the height fog effect looks better and is sun-aware. |

Not tried: TRAA/TAA, WebGPU/TSL post-processing nodes, light probes, baked lightmaps, three-good-godrays on point lights.

## Combined presets

| Preset | Contents |
| --- | --- |
| Genshin day | day HDRI, N8AO, light height fog, bloom, Neutral tone map, vivid LUT, SMAA |
| Erdtree golden hour | sunset HDRI, N8AO, god rays, height fog, bloom, gold LUT, vignette, SMAA |
| Glintstone night | night HDRI, height fog, strong bloom, blue LUT |
| Combat hit | shock wave, chromatic aberration, bloom |
| Portrait close-up | depth of field, bloom, LUT |
| three addons stack | GTAO, SSR, UnrealBloom on the addon composer, for comparison |
| Grim | desaturated, grain, vignette: counter-example of the look to avoid |
| No post-processing | lighting only |

## What looks weak

- The scene is still a test stage: low-poly trees, an untextured mannequin, flat grass. It shows the effects, it does not look like either reference.
- God rays never produce distinct shafts; the golden-hour preset is hazy and low-contrast.
- pmndrs OutlineEffect and GodRaysEffect show nothing visible; both are unresolved.
- The night HDRI has a bright pink horizon, so `Glintstone night` reads as dusk on one side.
- AO differences are hard to see at this scale and brightness.
- SSR has no fallback where rays leave the screen.
- Motion blur and SSGI were not shown working.
- Nothing was measured on a GPU.
