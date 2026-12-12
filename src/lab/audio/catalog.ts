export type Verdict = 'keep' | 'maybe' | 'drop';
export type Category = 'sword' | 'fist' | 'spell' | 'foot' | 'amb' | 'music' | 'spatial';

export interface Source {
  name: string;
  author: string;
  url: string;
  licence: string;
}

export const SOURCES = {
  kenneyImpact: { name: 'Impact Sounds', author: 'Kenney', url: 'https://kenney.nl/assets/impact-sounds', licence: 'CC0' },
  kenneyRpg: { name: 'RPG Audio', author: 'Kenney', url: 'https://kenney.nl/assets/rpg-audio', licence: 'CC0' },
  rubber80: { name: '80 CC0 RPG SFX', author: 'rubberduck', url: 'https://opengameart.org/content/80-cc0-rpg-sfx', licence: 'CC0' },
  rubber100: { name: '100 CC0 SFX', author: 'rubberduck', url: 'https://opengameart.org/content/100-cc0-sfx', licence: 'CC0' },
  artisticdude: { name: 'RPG Sound Pack', author: 'artisticdude', url: 'https://opengameart.org/content/rpg-sound-pack', licence: 'CC0' },
  virix: { name: 'Magic SFX Sample', author: 'ViRiX Dreamcore (David Mckee)', url: 'https://opengameart.org/content/magic-sfx-sample', licence: 'CC-BY 3.0' },
  forest: { name: 'Forest Ambience', author: 'TinyWorlds', url: 'https://opengameart.org/content/forest-ambience', licence: 'CC0' },
  park: { name: 'Park Ambiences', author: 'Thimras', url: 'https://opengameart.org/content/park-ambiences', licence: 'CC0' },
  windy: { name: 'Windy ambient noise', author: 'Some Weirdo', url: 'https://opengameart.org/content/windy-ambient-noise', licence: 'CC0' },
  drip: { name: 'Dripping Water Loop', author: 'Independent.nu', url: 'https://opengameart.org/content/dripping-water-loop', licence: 'CC0' },
  dungeon: { name: 'Loopable Dungeon Ambience', author: 'JaggedStone', url: 'https://opengameart.org/content/loopable-dungeon-ambience', licence: 'CC0' },
  whoosh: { name: 'Wind Whoosh Loop', author: 'SketchMan3', url: 'https://opengameart.org/content/wind-whoosh-loop', licence: 'CC0' },
  aria: { name: 'Aria', author: 'Kistol', url: 'https://opengameart.org/content/aria', licence: 'CC0' },
  calmTown: { name: 'Calming RPG Town Theme', author: 'Destin715', url: 'https://opengameart.org/content/calming-rpg-town-theme', licence: 'CC0' },
  ehlers: { name: 'Free Music Pack', author: 'Alexander Ehlers', url: 'https://opengameart.org/content/free-music-pack', licence: 'CC0' },
  mystical: { name: 'Mystical Enigmatic Background Music', author: 'CleytonRX', url: 'https://opengameart.org/content/mystical-enigmatic-background-music', licence: 'CC0' },
  arcanum: { name: 'Arcanum', author: 'vitalezzz', url: 'https://opengameart.org/content/arcanum', licence: 'CC0' },
  boss: { name: 'Boss Battle Music', author: 'Juhani Junkala (SubspaceAudio)', url: 'https://opengameart.org/content/boss-battle-music', licence: 'CC0' },
  tone: { name: 'Tone.js synthesis (no samples)', author: 'this repo', url: 'https://tonejs.github.io/', licence: 'MIT (library)' },
  webaudio: { name: 'Web Audio API layering (this repo)', author: 'this repo', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API', licence: 'n/a' },
} satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;

export interface Layer {
  files: string[];
  delay?: number;
  gain?: number;
  rate?: number;
}

export interface Item {
  id: string;
  cat: Category;
  label: string;
  kind: 'oneshot' | 'layered' | 'synth' | 'loop' | 'music' | 'genmusic' | 'scenario';
  motion?: 'circle' | 'flyby' | 'approach' | 'idle';
  /** paths under /audio without extension; several = round-robin variants */
  files?: string[];
  layers?: Layer[];
  synth?: string;
  sources: SourceKey[];
  verdict: Verdict;
  note: string;
  anim?: string;
  element?: string;
  surface?: string;
  mood?: string;
  /** measured on the shipped excerpt: tempo, spectral centroid, estimated key */
  stats?: string;
}

const seq = (base: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${base}_${i + 1}`);

export const ITEMS: Item[] = [
  // ---------- swords ----------
  { id: 'sw-swing-a', cat: 'sword', label: 'Swing (artisticdude ×3)', kind: 'oneshot', files: seq('sword/swing_artisticdude', 3), sources: ['artisticdude'], verdict: 'keep', anim: 'Sword_Attack', note: 'Short, clean air cuts (0.15–0.25 s). Good base layer for light attacks; pitch them down for heavy.' },
  { id: 'sw-slice-k', cat: 'sword', label: 'Slice (Kenney knife ×2)', kind: 'oneshot', files: seq('sword/slice_kenney', 2), sources: ['kenneyRpg'], verdict: 'maybe', anim: 'Sword_Attack', note: 'Reads as a kitchen knife, small and close-miked. Usable as a flesh-cut layer, not as a sword.' },
  { id: 'sw-draw-k', cat: 'sword', label: 'Draw (Kenney ×3)', kind: 'oneshot', files: seq('sword/draw_kenney', 3), sources: ['kenneyRpg'], verdict: 'maybe', anim: 'Sword_Idle', note: 'Light blade draw. Thin for a longsword.' },
  { id: 'sw-unsheathe-a', cat: 'sword', label: 'Unsheathe (artisticdude ×3)', kind: 'oneshot', files: seq('sword/unsheathe_artisticdude', 3), sources: ['artisticdude'], verdict: 'keep', anim: 'Sword_Idle', note: 'Metallic ring on the draw, closest to an anime sword-draw.' },
  { id: 'sw-clash-r', cat: 'sword', label: 'Blade clash (rubberduck ×3)', kind: 'oneshot', files: seq('sword/clash_rubberduck', 3), sources: ['rubber80'], verdict: 'keep', anim: 'Sword_Attack', note: 'Bright blade-on-blade with ring. Best clash source found.' },
  { id: 'sw-clang-r', cat: 'sword', label: 'Metal clang (rubberduck ×3)', kind: 'oneshot', files: seq('sword/clang_rubberduck', 3), sources: ['rubber80'], verdict: 'maybe', anim: 'Sword_Attack', note: 'Duller metal hits; work as a block / shield layer.' },
  { id: 'sw-clash-k', cat: 'sword', label: 'Heavy metal impact (Kenney ×5)', kind: 'oneshot', files: seq('sword/clash_kenney', 5), sources: ['kenneyImpact'], verdict: 'maybe', anim: 'Sword_Attack', note: 'Foley metal hit with no ring. Five variants are useful as the body of a parry.' },
  { id: 'sw-armor-k', cat: 'sword', label: 'Armour plate hit (Kenney ×3)', kind: 'oneshot', files: seq('sword/armor_kenney', 3), sources: ['kenneyImpact'], verdict: 'maybe', anim: 'Hit_Chest', note: 'Plate impact for hits on armoured targets.' },
  { id: 'sw-layer-light', cat: 'sword', label: 'Designed: light slash + hit', kind: 'layered', sources: ['artisticdude', 'kenneyRpg', 'kenneyImpact', 'webaudio'], verdict: 'keep', anim: 'Sword_Attack', note: 'Technique: swing, then 90 ms later a slice + soft body layer, each with random pitch. Layering cheap CC0 parts gets closer to a designed game hit than any single file.', layers: [
    { files: seq('sword/swing_artisticdude', 3), gain: 0.9 },
    { files: seq('sword/slice_kenney', 2), delay: 0.09, gain: 0.8 },
    { files: seq('fist/body_kenney', 5), delay: 0.1, gain: 0.6 },
  ] },
  { id: 'sw-layer-parry', cat: 'sword', label: 'Designed: parry (clash + bell tail)', kind: 'layered', sources: ['rubber80', 'kenneyImpact', 'artisticdude', 'webaudio'], verdict: 'keep', anim: 'Sword_Attack', note: 'Technique: swing → blade clash + metal body + a quiet pitched-up bell for the bright "ting" that Genshin and Elden Ring both put on a successful parry.', layers: [
    { files: seq('sword/swing_artisticdude', 3), gain: 0.7 },
    { files: seq('sword/clash_rubberduck', 3), delay: 0.08, gain: 1 },
    { files: seq('sword/clash_kenney', 5), delay: 0.08, gain: 0.7 },
    { files: seq('spell/bell_kenney', 3), delay: 0.085, gain: 0.25, rate: 2.2 },
  ] },
  { id: 'sw-layer-heavy', cat: 'sword', label: 'Designed: heavy cleave', kind: 'layered', sources: ['artisticdude', 'rubber80', 'rubber100', 'webaudio'], verdict: 'maybe', anim: 'Sword_Attack', note: 'Swing pitched down an octave + slam + stone debris. Has weight but the low end is thin; needs a real sub layer.', layers: [
    { files: seq('sword/swing_artisticdude', 3), gain: 1, rate: 0.55 },
    { files: seq('fist/slam_rubberduck', 3), delay: 0.16, gain: 1 },
    { files: seq('sword/clang_rubberduck', 3), delay: 0.16, gain: 0.6, rate: 0.7 },
    { files: seq('spell/earth_rubberduck', 4), delay: 0.2, gain: 0.5 },
  ] },

  // ---------- fists ----------
  { id: 'fi-punch-h', cat: 'fist', label: 'Punch heavy (Kenney ×5)', kind: 'oneshot', files: seq('fist/punch_heavy_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Punch_Cross', note: 'Solid, dry body punch with five variants. Best punch source found.' },
  { id: 'fi-punch-m', cat: 'fist', label: 'Punch medium (Kenney ×5)', kind: 'oneshot', files: seq('fist/punch_medium_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Punch_Jab', note: 'Lighter version for jabs.' },
  { id: 'fi-body', cat: 'fist', label: 'Body thud (Kenney soft ×5)', kind: 'oneshot', files: seq('fist/body_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Hit_Chest', note: 'Soft impact, good for hit reactions and body falls.' },
  { id: 'fi-hit-r', cat: 'fist', label: 'Hit (rubberduck ×4)', kind: 'oneshot', files: seq('fist/hit_rubberduck', 4), sources: ['rubber100'], verdict: 'maybe', anim: 'Punch_Jab', note: 'Sharper, more "arcade" slap. Could be the transient layer.' },
  { id: 'fi-slam-r', cat: 'fist', label: 'Slam (rubberduck ×3)', kind: 'oneshot', files: seq('fist/slam_rubberduck', 3), sources: ['rubber100'], verdict: 'maybe', anim: 'Punch_Cross', note: 'Door-slam type boom; usable for ground pounds.' },
  { id: 'fi-cloth', cat: 'fist', label: 'Cloth rustle (Kenney ×4)', kind: 'oneshot', files: seq('fist/cloth_kenney', 4), sources: ['kenneyRpg'], verdict: 'keep', anim: 'Punch_Enter', note: 'Sleeve / robe movement. Small sounds like this are what make martial-arts motion read.' },
  { id: 'fi-layer-jab', cat: 'fist', label: 'Designed: jab (cloth + punch)', kind: 'layered', sources: ['kenneyImpact', 'kenneyRpg', 'webaudio'], verdict: 'keep', anim: 'Punch_Jab', note: 'Cloth whip on the wind-up, punch on contact 110 ms later.', layers: [
    { files: seq('fist/cloth_kenney', 4), gain: 0.7, rate: 1.4 },
    { files: seq('fist/punch_medium_kenney', 5), delay: 0.11, gain: 1 },
  ] },
  { id: 'fi-layer-palm', cat: 'fist', label: 'Designed: qi palm strike', kind: 'layered', sources: ['kenneyImpact', 'kenneyRpg', 'rubber100', 'virix', 'webaudio'], verdict: 'maybe', anim: 'Punch_Cross', note: 'Heavy punch + gong pitched down + wind gust: an "internal force" strike. The gong is the right idea, the sample is too short.', layers: [
    { files: seq('fist/cloth_kenney', 4), gain: 0.7 },
    { files: seq('fist/punch_heavy_kenney', 5), delay: 0.14, gain: 1 },
    { files: seq('spell/gong_rubberduck', 2), delay: 0.14, gain: 0.5, rate: 0.6 },
    { files: ['spell/wind_virix'], delay: 0.12, gain: 0.45, rate: 1.3 },
  ] },

  // ---------- spells ----------
  { id: 'sp-fire-r', cat: 'spell', element: 'Fire', label: 'Fire cast (rubberduck ×5)', kind: 'oneshot', files: seq('spell/fire_rubberduck', 5), sources: ['rubber80'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Whooshing flame bursts, 1–2 s. Good fireball cast/travel.' },
  { id: 'sp-fire-v', cat: 'spell', element: 'Fire', label: 'Fire impact (ViRiX)', kind: 'oneshot', files: ['spell/fire_impact_virix'], sources: ['virix'], verdict: 'keep', anim: 'Hit_Chest', note: 'Long (6 s) explosion with a burning tail. Most "produced" sample in the set. CC-BY: needs credit.' },
  { id: 'sp-ice-v', cat: 'spell', element: 'Ice', label: 'Ice attack (ViRiX)', kind: 'oneshot', files: ['spell/ice_attack_virix'], sources: ['virix'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Crystalline, bright, anime-style: the tone to aim for on the Genshin side. CC-BY.' },
  { id: 'sp-ice-k', cat: 'spell', element: 'Ice', label: 'Ice shatter (Kenney glass ×3)', kind: 'oneshot', files: seq('spell/ice_shatter_kenney', 3), sources: ['kenneyImpact'], verdict: 'maybe', anim: 'Hit_Chest', note: 'Glass break used as an ice/crystal shatter. Works as an impact layer.' },
  { id: 'sp-wind-v', cat: 'spell', element: 'Wind', label: 'Wind gust (ViRiX)', kind: 'oneshot', files: ['spell/wind_virix'], sources: ['virix'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Clean gust; also good as a dash sound. CC-BY.' },
  { id: 'sp-heal-v', cat: 'spell', element: 'Light', label: 'Healing (ViRiX)', kind: 'oneshot', files: ['spell/heal_virix'], sources: ['virix'], verdict: 'keep', anim: 'Spell_Simple_Idle_Loop', note: 'Rising chime shimmer, 4 s. Bright and clearly "holy". CC-BY.' },
  { id: 'sp-arc-v', cat: 'spell', element: 'Arcane', label: 'Arcane zap (ViRiX)', kind: 'oneshot', files: ['spell/arcane_virix'], sources: ['virix'], verdict: 'maybe', anim: 'Spell_Simple_Shoot', note: 'Short synthetic cast. CC-BY.' },
  { id: 'sp-arc-r', cat: 'spell', element: 'Arcane', label: 'Arcane blip (rubberduck ×2)', kind: 'oneshot', files: seq('spell/arcane_rubberduck', 2), sources: ['rubber80'], verdict: 'drop', anim: 'Spell_Simple_Shoot', note: 'Half-second retro blips; too 8-bit for this game.' },
  { id: 'sp-arc-a', cat: 'spell', element: 'Arcane', label: 'Magic (artisticdude ×2)', kind: 'oneshot', files: seq('spell/arcane_artisticdude', 2), sources: ['artisticdude'], verdict: 'maybe', anim: 'Spell_Simple_Shoot', note: 'One short shimmer, one 3 s reversed swell that could be a charge-up.' },
  { id: 'sp-earth-r', cat: 'spell', element: 'Earth', label: 'Stone debris (rubberduck ×4)', kind: 'oneshot', files: seq('spell/earth_rubberduck', 4), sources: ['rubber80'], verdict: 'keep', anim: 'Hit_Chest', note: 'Rock scrapes and falls; a layer for earth spells and destructible cover.' },
  { id: 'sp-earth-b', cat: 'spell', element: 'Earth', label: 'Burst (rubberduck explosion)', kind: 'oneshot', files: ['spell/earth_burst_rubberduck'], sources: ['rubber100'], verdict: 'maybe', anim: 'Hit_Chest', note: 'Short, compressed explosion. Lacks low end.' },
  { id: 'sp-gong', cat: 'spell', element: 'Ritual', label: 'Gong (rubberduck ×2)', kind: 'oneshot', files: seq('spell/gong_rubberduck', 2), sources: ['rubber100'], verdict: 'maybe', anim: 'Spell_Simple_Enter', note: 'Small gong. Right instrument for Daoist arts, wrong size: about 1 s of decay.' },
  { id: 'sp-bell', cat: 'spell', element: 'Ritual', label: 'Temple bell (Kenney ×3)', kind: 'oneshot', files: seq('spell/bell_kenney', 3), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Spell_Simple_Enter', note: 'Heavy bell strike; pitched up it becomes the parry "ting", pitched down a ritual toll.' },
  { id: 'sp-layer-fireball', cat: 'spell', element: 'Fire', label: 'Designed: fireball cast → hit', kind: 'layered', sources: ['rubber80', 'virix', 'rubber100', 'webaudio'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Cast whoosh, 450 ms flight, then ViRiX impact + burst. Sequence shows cast and hit as separate events the game would trigger.', layers: [
    { files: seq('spell/fire_rubberduck', 5), gain: 0.9 },
    { files: ['spell/fire_impact_virix'], delay: 0.45, gain: 1 },
    { files: ['spell/earth_burst_rubberduck'], delay: 0.45, gain: 0.6, rate: 0.7 },
  ] },
  { id: 'sp-layer-ice', cat: 'spell', element: 'Ice', label: 'Designed: ice lance → shatter', kind: 'layered', sources: ['virix', 'kenneyImpact', 'webaudio'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'ViRiX ice cast, then glass shatter and a high bell on impact.', layers: [
    { files: ['spell/ice_attack_virix'], gain: 1 },
    { files: seq('spell/ice_shatter_kenney', 3), delay: 0.55, gain: 0.8, rate: 1.3 },
    { files: seq('spell/bell_kenney', 3), delay: 0.55, gain: 0.2, rate: 3 },
  ] },
  { id: 'sy-glint', cat: 'spell', element: 'Arcane', label: 'Synth: glintstone shard', kind: 'synth', synth: 'glintstone', sources: ['tone'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Tone.js FM bells in a rising arpeggio + filtered-noise travel + bright shard hit. Modelled on Elden Ring Glintstone Pebble: glassy chime on cast, soft whoosh, crystalline impact. No samples.' },
  { id: 'sy-lightning', cat: 'spell', element: 'Lightning', label: 'Synth: lightning strike', kind: 'synth', synth: 'lightning', sources: ['tone'], verdict: 'maybe', anim: 'Spell_Simple_Shoot', note: 'Noise crack through a falling band-pass plus an FM buzz and low rumble. Reads as electric, still sounds synthetic next to a recorded thunder crack.' },
  { id: 'sy-anemo', cat: 'spell', element: 'Wind', label: 'Synth: wind swirl', kind: 'synth', synth: 'anemo', sources: ['tone'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Auto-filtered pink noise with a breathy sine "flute" on top, after Genshin Anemo skills (airy whoosh with a pitched, musical tail).' },
  { id: 'sy-hydro', cat: 'spell', element: 'Water', label: 'Synth: water bubbles', kind: 'synth', synth: 'hydro', sources: ['tone'], verdict: 'maybe', anim: 'Spell_Simple_Shoot', note: 'Rising sine blips. Cute and readable, but more UI than spell; needs a recorded splash under it.' },
  { id: 'sy-geo', cat: 'spell', element: 'Earth', label: 'Synth: earth pillar', kind: 'synth', synth: 'geo', sources: ['tone'], verdict: 'maybe', anim: 'Spell_Simple_Shoot', note: 'Membrane-synth thump + brown-noise rumble. Gives the sub weight the sampled earth sounds lack.' },
  { id: 'sy-sefirot', cat: 'spell', element: 'Light', label: 'Synth: Sefirot ray (Kabbalah)', kind: 'synth', synth: 'sefirot', sources: ['tone'], verdict: 'keep', anim: 'Spell_Simple_Shoot', note: 'Stacked fifths swelling into a bright shimmer chord with chorus + long reverb. A "holy beam" signature that costs zero bytes.' },
  { id: 'sy-mantra', cat: 'spell', element: 'Ritual', label: 'Synth: mantra drone (Vedic)', kind: 'synth', synth: 'mantra', sources: ['tone'], verdict: 'maybe', anim: 'Spell_Simple_Idle_Loop', note: 'Sawtooth through vowel formant filters (a→u→m) over a tanpura-style fifth drone. Concept works; a real voice or tanpura sample would be far better.' },
  { id: 'sy-qi', cat: 'spell', element: 'Ritual', label: 'Synth: qi crescent (Daoist)', kind: 'synth', synth: 'qi', sources: ['tone'], verdict: 'keep', anim: 'Sword_Attack', note: 'Plucked pentatonic string (Karplus-Strong) into a fast noise slash. A guzheng-like pluck on the cast ties the spell to the tradition.' },

  // ---------- footsteps ----------
  { id: 'ft-grass', cat: 'foot', surface: 'grass', label: 'Grass (Kenney ×5)', kind: 'oneshot', files: seq('foot/grass_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Walk_Loop', note: 'Soft rustle, five variants. Fine as-is.' },
  { id: 'ft-stone', cat: 'foot', surface: 'stone', label: 'Stone / concrete (Kenney ×5)', kind: 'oneshot', files: seq('foot/concrete_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Walk_Loop', note: 'Hard-sole steps; with the temple reverb send this is the shrine floor.' },
  { id: 'ft-wood', cat: 'foot', surface: 'wood', label: 'Wood (Kenney ×5)', kind: 'oneshot', files: seq('foot/wood_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Walk_Loop', note: 'Hollow plank steps for bridges and dojo floors.' },
  { id: 'ft-snow', cat: 'foot', surface: 'snow', label: 'Snow (Kenney ×5)', kind: 'oneshot', files: seq('foot/snow_kenney', 5), sources: ['kenneyImpact'], verdict: 'keep', anim: 'Walk_Loop', note: 'Crunchy snow; doubles as sand or gravel when pitched up.' },
  { id: 'ft-carpet', cat: 'foot', surface: 'carpet', label: 'Carpet / cloth (Kenney ×5)', kind: 'oneshot', files: seq('foot/carpet_kenney', 5), sources: ['kenneyImpact'], verdict: 'maybe', anim: 'Walk_Loop', note: 'Very quiet muffled steps. Use for barefoot / tatami.' },

  // ---------- ambience ----------
  { id: 'am-forest', cat: 'amb', label: 'Forest birds (TinyWorlds)', kind: 'loop', files: ['amb/forest_tinyworlds'], sources: ['forest'], verdict: 'keep', mood: 'bright', note: 'Daytime birdsong, 45 s loop. The open-world daytime bed.' },
  { id: 'am-birds', cat: 'amb', label: 'Park birds (Thimras)', kind: 'loop', files: ['amb/birds_thimras'], sources: ['park'], verdict: 'keep', mood: 'bright', note: 'Sparser birds; layer over the breeze bed.' },
  { id: 'am-river', cat: 'amb', label: 'River (Thimras)', kind: 'loop', files: ['amb/river_thimras'], sources: ['park'], verdict: 'keep', mood: 'bright', note: 'Running water. Best used as a positioned emitter rather than a global bed.' },
  { id: 'am-breeze', cat: 'amb', label: 'Breeze in leaves (Thimras)', kind: 'loop', files: ['amb/breeze_thimras'], sources: ['park'], verdict: 'keep', mood: 'bright', note: 'Gentle wind through trees.' },
  { id: 'am-highwind', cat: 'amb', label: 'High wind (Some Weirdo)', kind: 'loop', files: ['amb/highwind_someweirdo'], sources: ['windy'], verdict: 'maybe', mood: 'neutral', note: 'Stronger wind for cliffs and peaks; 40 s excerpt of a 170 s file.' },
  { id: 'am-whoosh', cat: 'amb', label: 'Wind whoosh loop (SketchMan3)', kind: 'loop', files: ['amb/whoosh_sketchman3'], sources: ['whoosh'], verdict: 'maybe', mood: 'neutral', note: '6 s loop; audible repetition as a bed, but good as a spell-aura emitter (used in the 3D demo).' },
  { id: 'am-cave', cat: 'amb', label: 'Cave drips (Independent.nu)', kind: 'loop', files: ['amb/cave_drip_independentnu'], sources: ['drip'], verdict: 'maybe', mood: 'dark', note: 'Dripping water in a reverberant room. For caves and crystal tunnels.' },
  { id: 'am-dungeon', cat: 'amb', label: 'Dungeon drone (JaggedStone)', kind: 'loop', files: ['amb/dungeon_jaggedstone'], sources: ['dungeon'], verdict: 'drop', mood: 'dark', note: 'Low horror drone. This is the grim reading of Elden Ring the direction says to move away from; kept only for comparison.' },

  // ---------- music ----------
  { id: 'mu-aria', cat: 'music', mood: 'Genshin side · exploration', label: 'Aria (Kistol)', kind: 'music', files: ['music/aria_kistol'], sources: ['aria'], verdict: 'keep', stats: '46 bpm · 1316 Hz · G major', note: 'Slow major-key piece. Sits in the same range as the Genshin exploration references (major, ~1250–1700 Hz centroid).' },
  { id: 'mu-town', cat: 'music', mood: 'Genshin side · town', label: 'Calming RPG Town Theme (Destin715)', kind: 'music', files: ['music/calm_town_destin715'], sources: ['calmTown'], verdict: 'maybe', stats: '99 bpm · 1069 Hz · C major', note: 'Gentle major-key town loop. Sample-library sound is dated next to HOYO-MiX.' },
  { id: 'mu-twists', cat: 'music', mood: 'Genshin side · adventure', label: 'Twists (Alexander Ehlers)', kind: 'music', files: ['music/twists_ehlers'], sources: ['ehlers'], verdict: 'keep', stats: '108 bpm · 1794 Hz · G major', note: 'Bright orchestral adventure cue, best production quality of the CC0 music found.' },
  { id: 'mu-mission', cat: 'music', mood: 'Genshin side · battle', label: 'Great Mission (Alexander Ehlers)', kind: 'music', files: ['music/great_mission_ehlers'], sources: ['ehlers'], verdict: 'keep', stats: '161 bpm · 1642 Hz · D major', note: 'Fast major-key orchestral battle music. Closest CC0 match to "Rite of Battle" (A major, heroic rather than grim).' },
  { id: 'mu-mystical', cat: 'music', mood: 'Elden Ring magic side · academy', label: 'Mystical Enigmatic (CleytonRX)', kind: 'music', files: ['music/mystical_cleytonrx'], sources: ['mystical'], verdict: 'keep', stats: '108 bpm · 1494 Hz · C minor', note: 'Quiet, glassy and mysterious rather than oppressive: the "Academy of Raya Lucaria" register (minor, sparse, bell-like).' },
  { id: 'mu-arcanum', cat: 'music', mood: 'Elden Ring magic side · sorcery', label: 'Arcanum (vitalezzz)', kind: 'music', files: ['music/arcanum_vitalezzz'], sources: ['arcanum'], verdict: 'maybe', stats: '129 bpm · 1548 Hz · C# minor', note: 'Minor-key piano/strings piece with motion. Usable for a sorcerer duel; more melancholy than magical.' },
  { id: 'mu-boss', cat: 'music', mood: 'Elden Ring magic side · boss', label: 'Epic Boss Battle (Juhani Junkala)', kind: 'music', files: ['music/boss_junkala'], sources: ['boss'], verdict: 'maybe', stats: '172 bpm · 2040 Hz · C minor', note: 'Seamless boss loop in C minor (same key as "Rennala, Queen of the Full Moon") but synth-rock driven and heavily compressed, not choral.' },
  { id: 'gm-penta', cat: 'music', mood: 'Genshin side · procedural', label: 'Generative: pentatonic harp + flute', kind: 'genmusic', synth: 'penta', sources: ['tone'], verdict: 'maybe', stats: '84 bpm · major pentatonic', note: 'Tone.js: plucked-string arpeggios and a breathy lead on a major pentatonic scale over a soft pad. Never repeats, zero bytes; timbre is plainly synthetic.' },
  { id: 'gm-glint', cat: 'music', mood: 'Elden Ring magic side · procedural', label: 'Generative: glintstone academy', kind: 'genmusic', synth: 'academy', sources: ['tone'], verdict: 'maybe', stats: 'free time · F# minor', note: 'Tone.js: sparse FM celesta notes over a slow choir-like pad in F# minor (the key of the Raya Lucaria reference), long reverb.' },

  // ---------- 3D positional demos ----------
  { id: 'sx-circle', cat: 'spatial', label: 'Orbit: footsteps circle the listener', kind: 'scenario', motion: 'circle', sources: ['kenneyImpact', 'webaudio'], verdict: 'keep', note: 'three.js PositionalAudio (Web Audio PannerNode). Mannequin walks a circle; each foot-plant of the animation fires a step at its position. With HRTF panning on headphones the steps pass behind the head, with equal-power they only move left/right.' },
  { id: 'sx-flyby', cat: 'spatial', label: 'Fly-by: pass in front, left ↔ right', kind: 'scenario', motion: 'flyby', sources: ['kenneyImpact', 'webaudio'], verdict: 'keep', note: 'Straight pass 3 m in front of the listener. Shows panning sweep and distance fall-off together.' },
  { id: 'sx-approach', cat: 'spatial', label: 'Approach / retreat: 18 m → 1 m', kind: 'scenario', motion: 'approach', sources: ['kenneyImpact', 'webaudio'], verdict: 'keep', note: 'Isolates distance attenuation. Switch distance model and roll-off to hear how quickly a far enemy goes silent.' },
  { id: 'sx-duel', cat: 'spatial', label: 'Stationary duel 6 m ahead (orbit the camera)', kind: 'scenario', motion: 'idle', sources: ['artisticdude', 'rubber80', 'kenneyImpact', 'webaudio'], verdict: 'keep', note: 'Mannequin stands 6 m away throwing sword attacks with positioned swing + clash. Listener is the camera: orbit to move the fight around your head.' },
];

export const CATEGORIES: { id: Category; label: string; hint: string }[] = [
  { id: 'sword', label: 'Swords', hint: 'swings · clashes · designed hits' },
  { id: 'fist', label: 'Fists', hint: 'punches · body impacts' },
  { id: 'spell', label: 'Spells', hint: 'sampled + synthesised, by element' },
  { id: 'foot', label: 'Footsteps', hint: '5 surfaces, synced to the walk cycle' },
  { id: 'amb', label: 'Ambience', hint: 'layerable looping beds' },
  { id: 'music', label: 'Music', hint: 'moods, crossfade, generative' },
  { id: 'spatial', label: '3D sound', hint: 'mannequin moving around the listener' },
];

/** Reference material listened against / measured (not shipped). Same analysis script as the `stats` above. */
export const REFERENCES = [
  { game: 'Genshin Impact', title: 'A Day in Mondstadt', stats: '117 bpm · 1720 Hz · F major', url: 'https://genshin-impact.fandom.com/wiki/A_Day_in_Mondstadt' },
  { game: 'Genshin Impact', title: 'Genshin Impact Main Theme', stats: '123 bpm · 1246 Hz · G major', url: 'https://genshin-impact.fandom.com/wiki/Genshin_Impact_Main_Theme' },
  { game: 'Genshin Impact', title: 'Rite of Battle', stats: '117 bpm · 1164 Hz · A major', url: 'https://genshin-impact.fandom.com/wiki/Rite_of_Battle' },
  { game: 'Elden Ring', title: 'Academy of Raya Lucaria', stats: '129 bpm · 1122 Hz · F# minor', url: 'https://eldenring.wiki.fextralife.com/Elden+Ring+Soundtrack' },
  { game: 'Elden Ring', title: 'Rennala, Queen of the Full Moon', stats: '123 bpm · 1091 Hz · C minor', url: 'https://eldenring.wiki.fextralife.com/Rennala+Queen+of+the+Full+Moon' },
  { game: 'Elden Ring', title: 'Glintstone Pebble (sorcery SFX)', stats: 'chime cast · soft whoosh · crystal hit', url: 'https://eldenring.wiki.fextralife.com/Glintstone+Pebble' },
];
