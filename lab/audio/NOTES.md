# Audio lab notes

Page: `/lab/audio/index.html` (run `npm run dev`). Every row below is selectable there; the in-page badge is the same verdict.
All shipped files are re-encoded to OGG Vorbis (SFX mono, beds and music stereo, music trimmed to excerpts), 12 MB total.

## Reference material used

Listened to and measured with one script (librosa: tempo, mean spectral centroid, key estimate). Not shipped in the repo.

| Reference | Link | Measured | What it told us |
| --- | --- | --- | --- |
| Genshin Impact, A Day in Mondstadt | https://genshin-impact.fandom.com/wiki/A_Day_in_Mondstadt | 117 bpm, 1720 Hz, F major | Exploration music is bright, major, woodwind and strings led |
| Genshin Impact, Main Theme | https://genshin-impact.fandom.com/wiki/Genshin_Impact_Main_Theme | 123 bpm, 1246 Hz, G major | Same: major key, warm |
| Genshin Impact, Rite of Battle | https://genshin-impact.fandom.com/wiki/Rite_of_Battle | 117 bpm, 1164 Hz, A major | Even the battle theme is major and heroic, not grim |
| Elden Ring, Academy of Raya Lucaria | https://eldenring.wiki.fextralife.com/Elden+Ring+Soundtrack | 129 bpm, 1122 Hz, F# minor | The magic side is minor but airy: celesta, choir, sparse |
| Elden Ring, Rennala, Queen of the Full Moon | https://eldenring.wiki.fextralife.com/Rennala+Queen+of+the+Full+Moon | 123 bpm, 1091 Hz, C minor | Lullaby-like, soft, not percussive |
| Elden Ring, Glintstone Pebble sorcery | https://eldenring.wiki.fextralife.com/Glintstone+Pebble | by ear | Chime on cast, soft whoosh in flight, crystalline hit |

## Techniques

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Raw Web Audio graph: buses (sfx/amb/music), compressor, convolution reverb from generated impulse responses | https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API | n/a | keep | Needed for layering, sends and analysers; small amount of code |
| three.js `PositionalAudio` + `AudioListener` (PannerNode, HRTF) | https://threejs.org/docs/#api/en/audio/PositionalAudio | MIT | keep | Already in the stack, attaches to scene objects, shares the same AudioContext |
| Howler.js as playback backend | https://howlerjs.com/ | MIT | drop | Works, but it owns its own context and graph, so reverb sends, analysers and three.js positioning do not apply to it. Adds nothing over the two above |
| Tone.js synthesis for spells | https://tonejs.github.io/ | MIT | maybe | Good for bell/chime/drone spell layers with no assets; noise-based elements (lightning, earth, water) sound thin next to samples |
| Tone.js generative music | https://tonejs.github.io/ | MIT | maybe | Usable as a placeholder bed; plainly synthetic next to the orchestral references |
| Layered one-shots (whoosh + impact + tail with delays) | this repo | n/a | keep | Biggest quality gain per effort: three cheap CC0 samples read as one designed hit |
| Pitch + round-robin variant randomisation | this repo | n/a | keep | Removes machine-gun repetition on footsteps and swings |
| Footsteps fired from foot-bone touchdown in the animation | this repo | n/a | keep | Stays in sync at any gait speed; no per-clip timing tables |
| Sonniss GDC bundles | https://sonniss.com/gameaudiogdc | royalty-free, not CC | drop (not tried) | Site returned 403 to the VM and the licence is not CC0/CC-BY/MIT. Nothing downloaded |
| freesound.org CC0 | https://freesound.org/ | CC0 per sound | not tried | Downloads need an account; nothing downloaded |

## Samples

| Tried | Source | Licence | Verdict | Why |
| --- | --- | --- | --- | --- |
| Sword swing, unsheathe, magic (artisticdude RPG Sound Pack) | https://opengameart.org/content/rpg-sound-pack | CC0 | keep | Clean, short swings; best base layer for slashes |
| Blade clash, clang, hit, slam, fire cast, stone debris, burst, gong, arcane blip (rubberduck 80 CC0 RPG SFX / 100 CC0 SFX) | https://opengameart.org/content/80-cc0-rpg-sfx, https://opengameart.org/content/100-cc0-sfx | CC0 | keep (clash, fire, debris); maybe (rest); drop (arcane blip) | Clash and fire are usable; arcane blip is 8-bit and wrong for this game |
| Punches, body thuds, metal impacts, glass, bell, footsteps on 5 surfaces (Kenney Impact Sounds) | https://kenney.nl/assets/impact-sounds | CC0 | keep (punch, body, footsteps, bell); maybe (metal, glass) | Consistent set with 5 variants each; metal hits are dull compared with a real sword clash |
| Knife slice, draw, cloth (Kenney RPG Audio) | https://kenney.nl/assets/rpg-audio | CC0 | maybe (slice, draw); keep (cloth) | Foley-like and small; cloth is a good layer under punches |
| Fire impact, ice, wind, healing, arcane zap (ViRiX Magic SFX Sample) | https://opengameart.org/content/magic-sfx-sample | CC-BY 3.0 | keep | The only sourced spells that sound produced. Needs attribution: ViRiX Dreamcore (David Mckee) |
| Forest birds (TinyWorlds) | https://opengameart.org/content/forest-ambience | CC0 | keep | Bright daytime bed, loops cleanly |
| Park birds, river, breeze (Thimras) | https://opengameart.org/content/park-ambiences | CC0 | keep | Real recordings; stack well with each other |
| High wind (Some Weirdo) | https://opengameart.org/content/windy-ambient-noise | CC0 | maybe | Fine for cliffs; harsh on its own |
| Wind whoosh loop (SketchMan3) | https://opengameart.org/content/wind-whoosh-loop | CC0 | maybe | Used as the spell-aura emitter in the 3D demo |
| Cave drips (Independent.nu) | https://opengameart.org/content/dripping-water-loop | CC0 | maybe | Only for interiors |
| Dungeon drone (JaggedStone) | https://opengameart.org/content/loopable-dungeon-ambience | CC0 | drop | The dark, grim register the direction moved away from |
| Aria (Kistol) | https://opengameart.org/content/aria | CC0 | keep | 46 bpm, 1316 Hz, G major: inside the Genshin exploration range |
| Calming RPG Town Theme (Destin715) | https://opengameart.org/content/calming-rpg-town-theme | CC0 | maybe | Right mood, MIDI-sounding instruments |
| Twists, Great Mission (Alexander Ehlers, Free Music Pack) | https://opengameart.org/content/free-music-pack | CC0 | keep | Orchestral, major, closest to the Genshin references in production quality |
| Mystical Enigmatic (CleytonRX) | https://opengameart.org/content/mystical-enigmatic-background-music | CC0 | keep | Closest to the Raya Lucaria register: soft, minor, bell-like |
| Arcanum (vitalezzz) | https://opengameart.org/content/arcanum | CC0 | maybe | Magical but repetitive |
| Epic Boss Battle (Juhani Junkala) | https://opengameart.org/content/boss-battle-music | CC0 | maybe | Energetic, but chiptune-leaning; not orchestral like Rite of Battle |
