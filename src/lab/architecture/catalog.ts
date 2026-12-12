export type Verdict = 'keep' | 'maybe' | 'drop';

export interface Kit {
  id: string;
  label: string;
  file: string;
  source: string;
  licence: string;
  verdict: Verdict;
  why: string;
}

export const INHOUSE: Kit = {
  id: 'inhouse',
  label: 'In-house Blender kit',
  file: 'inhouse_kit.glb',
  source: 'lab/architecture/blender/build_kit.py (Blender 4.2, Poly Haven CC0 scans repainted)',
  licence: 'original / CC0 inputs',
  verdict: 'keep',
  why: '',
};

export const SOURCED: Kit[] = [
  { id: 'quaternius_village', label: 'Quaternius Medieval Village MegaKit', file: 'sourced/quaternius_village.glb', source: 'https://quaternius.com/packs/medievalvillagemegakit.html', licence: 'CC0-1.0', verdict: 'maybe',
    why: 'Best sourced modular walls/roofs: hand-painted trim sheets, right saturation. European village vocabulary, so only useful as filler housing or re-skinned.' },
  { id: 'quaternius_props', label: 'Quaternius Fantasy Props MegaKit', file: 'sourced/quaternius_props.glb', source: 'https://quaternius.com/packs/fantasypropsmegakit.html', licence: 'CC0-1.0', verdict: 'keep',
    why: 'Candles, chalices, scrolls, vases, banners: tradition-neutral clutter in a painterly style that sits next to the in-house kit.' },
  { id: 'kaykit_dungeon', label: 'KayKit Dungeon Remastered', file: 'sourced/kaykit_dungeon.glb', source: 'https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0', licence: 'CC0-1.0', verdict: 'drop',
    why: 'Clean and consistent, but chunky toy proportions and a dark dungeon palette: the opposite of the bright monumental target.' },
  { id: 'kenney_town', label: 'Kenney Fantasy Town Kit 2.0', file: 'sourced/kenney_town.glb', source: 'https://kenney.nl/assets/fantasy-town-kit', licence: 'CC0-1.0', verdict: 'drop',
    why: 'Flat-colour 1 m blocks. Fine for greyboxing layouts, too low-detail to ship.' },
  { id: 'kenney_graveyard', label: 'Kenney Graveyard Kit 5.0', file: 'sourced/kenney_graveyard.glb', source: 'https://kenney.nl/assets/graveyard-kit', licence: 'CC0-1.0', verdict: 'drop',
    why: 'Has altars, obelisks, urns and crypts, but same flat low-poly look and Halloween framing.' },
  { id: 'polyhaven_props', label: 'Poly Haven scanned props', file: 'sourced/polyhaven_props.glb', source: 'https://polyhaven.com/models', licence: 'CC0-1.0', verdict: 'maybe',
    why: 'Diya lantern, Chinese chandelier, brass pots and candleholders fit the traditions directly. Photoreal scans clash with painterly surfaces unless re-textured.' },
  { id: 'polyhaven_fort', label: 'Poly Haven Modular Fort 01', file: 'sourced/polyhaven_fort.glb', source: 'https://polyhaven.com/a/modular_fort_01', licence: 'CC0-1.0', verdict: 'maybe',
    why: 'Scanned modular fort walls, bastions, a round tower and arches. Closest sourced match for the Vedic set, but photogrammetry-grey and heavy.' },
];

export const INHOUSE_GROUPS: [string, string][] = [
  ['shared', 'Shared modular (4 m grid)'],
  ['kab', 'Kabbalistic'],
  ['ved', 'Vedic / Yogic'],
  ['dao', 'Daoist'],
];

/** Per-piece verdict for the in-house kit; anything missing defaults to maybe. */
export const PIECE_NOTES: Record<string, [Verdict, string]> = {
  shared_floor_4x4: ['keep', 'Paving tile; tiles cleanly.'],
  shared_stairs: ['keep', 'Six-step flight with cheek walls.'],
  shared_wall_4x4: ['keep', 'Limestone wall with marble plinth and cornice.'],
  shared_wall_arch: ['keep', 'Round-arched opening, boolean cut.'],
  shared_wall_ruin: ['maybe', 'Broken wall with rubble; break line is too regular.'],
  shared_column: ['keep', 'Fluted marble column, gilt capital.'],
  shared_column_broken: ['maybe', 'Stump plus fallen drum.'],
  shared_bridge_span: ['maybe', 'Stone arch span with balustrade; UVs stretch under the arch.'],
  kab_pedestal: ['keep', 'Glowing waypoint plinth (Statue of The Seven / Teleport Waypoint idea).'],
  kab_statue: ['maybe', 'Seated figure is a primitive mannequin; needs a real sculpt.'],
  kab_medallion: ['keep', 'Tree of Life floor seal with emissive inlay.'],
  kab_stele: ['keep', 'Basalt stele, glowing Hebrew letter grid.'],
  kab_rotunda: ['keep', 'Domed rotunda, round arches, gilt dome (Leyndell / Erdtree Sanctuary).'],
  kab_tree_of_life: ['keep', 'Standing ten-sefirot frame; strongest tradition-specific silhouette.'],
  kab_pillars: ['keep', 'Jachin and Boaz pair, white and black.'],
  kab_menorah: ['keep', 'Seven-branch lamp.'],
  kab_altar: ['maybe', 'Horned altar; reads as a box from distance.'],
  kab_armillary: ['keep', 'Armillary sphere (Carian Study Hall / Raya Lucaria).'],
  ved_pedestal: ['keep', 'Red sandstone glowing plinth.'],
  ved_statue: ['maybe', 'Same mannequin issue; halo helps silhouette.'],
  ved_medallion: ['keep', 'Yantra floor seal.'],
  ved_stele: ['keep', 'Devanagari varnamala stele.'],
  ved_shikhara: ['keep', 'Nagara tower with amalaka and kalasha; good skyline piece.'],
  ved_mandapa_pillar: ['keep', 'Bracketed hall pillar.'],
  ved_torana: ['keep', 'Cusped-arch gateway.'],
  ved_deepastambha: ['keep', 'Lamp tower with lit tiers.'],
  ved_yajna_kunda: ['keep', 'Stepped fire altar.'],
  ved_lotus_lingam: ['maybe', 'Lotus base petals are flat planes up close.'],
  ved_bell_frame: ['keep', 'Temple bell on frame.'],
  ved_trishula: ['keep', 'Standing trident with damaru.'],
  dao_pedestal: ['keep', 'Jade-lit plinth.'],
  dao_statue: ['maybe', 'Mannequin issue again.'],
  dao_medallion: ['keep', 'Bagua floor seal.'],
  dao_stele: ['keep', 'Trigram stele.'],
  dao_paifang: ['keep', 'Three-bay gate, flying eaves (Liyue Harbor / Yujing Terrace).'],
  dao_pavilion: ['keep', 'Hexagonal double-roof pavilion (Wangshu Inn / Jueyun Karst).'],
  dao_moon_gate: ['keep', 'Circular moon gate in plaster wall.'],
  dao_stone_lantern: ['keep', 'Stone lantern.'],
  dao_paper_lantern: ['keep', 'Hanging lantern; origin at ground, hangs at 2.6 m.'],
  dao_incense_ding: ['keep', 'Tripod censer.'],
  dao_bagua_altar: ['keep', 'Octagonal altar with bagua top.'],
  dao_footbridge: ['keep', 'Arched lacquer footbridge.'],
};

/** [piece, x, z, rotationY in quarter turns, y] */
export type Placement = [string, number, number, number?, number?];

export interface SetDef {
  id: string;
  label: string;
  note: string;
  floor: [number, number, number, number]; // tile index range x0, x1, z0, z1
  parts: Placement[];
}

const ring = (name: string, r: number, n: number, phase = 0): Placement[] =>
  Array.from({ length: n }, (_, i) => {
    const a = phase + (i / n) * Math.PI * 2;
    return [name, Math.sin(a) * r, Math.cos(a) * r, (a / (Math.PI / 2))] as Placement;
  });

export const SETS: SetDef[] = [
  {
    id: 'set_kab',
    label: 'Sefirot sanctuary (Kabbalistic)',
    note: 'Rotunda behind the Tree of Life seal, Jachin/Boaz gate, colonnade and ruined back wall. Answers Leyndell / Erdtree Sanctuary / Carian Study Hall.',
    floor: [-3, 3, -3, 4],
    parts: [
      ['kab_medallion', 0, 10.5], ['kab_rotunda', 0, 0], ['kab_statue', 0, 0],
      ['kab_pillars', 0, 16], ['shared_stairs', 0, 19.2, 0, -1.2],
      ['kab_tree_of_life', 0, -8], ['kab_altar', 0, 5.6],
      ['kab_menorah', -2.2, 5.8], ['kab_menorah', 2.2, 5.8],
      ['kab_stele', -6.5, 10.5, 1], ['kab_stele', 6.5, 10.5, -1],
      ['kab_armillary', -8, -6], ['kab_pedestal', 8, -6],
      ...[-12, -8, 8, 12].map((x) => ['shared_wall_arch', x, -13.6] as Placement),
      ['shared_wall_arch', -4, -13.6], ['shared_wall_ruin', 4, -13.6], ['shared_wall_4x4', 0, -13.6],
      ...[-10, -2, 6, 14].flatMap((z) => [['shared_column', -12, z], ['shared_column', 12, z]] as Placement[]),
      ['shared_column_broken', 12, 10],
    ],
  },
  {
    id: 'set_ved',
    label: 'Mandala court (Vedic / Yogic)',
    note: 'Torana, pillared approach, fire altar on the yantra seal, shikhara sanctum. Answers Sumeru Akademiya / Sumeru Statue of The Seven.',
    floor: [-3, 3, -4, 4],
    parts: [
      ['ved_shikhara', 0, -12], ['ved_statue', 0, -6.5],
      ['ved_medallion', 0, 2], ['ved_yajna_kunda', 0, 2],
      ['ved_torana', 0, 16], ['shared_stairs', 0, 19.2, 0, -1.2],
      ...[-4, 0, 4, 8, 12].flatMap((z) => [['ved_mandapa_pillar', -6, z], ['ved_mandapa_pillar', 6, z]] as Placement[]),
      ['ved_deepastambha', -10, 14], ['ved_deepastambha', 10, 14],
      ['ved_lotus_lingam', -10, -4], ['ved_bell_frame', 10, -4, 1],
      ['ved_trishula', -3.2, -6.5], ['ved_trishula', 3.2, -6.5],
      ['ved_stele', -10, 5, 1], ['ved_stele', 10, 5, -1], ['ved_pedestal', 10, -12],
      ['ved_pedestal', -10, -12],
    ],
  },
  {
    id: 'set_dao',
    label: 'Bagua terrace (Daoist)',
    note: 'Paifang, footbridge, lantern walk, pavilion over the bagua altar, moon-gate wall. Answers Wangshu Inn / Yujing Terrace / Chenyu Vale.',
    floor: [-3, 3, -4, 3],
    parts: [
      ['dao_paifang', 0, 12], ['dao_footbridge', 0, 18.1, 1, -0.5],
      ['dao_medallion', 0, 3], ['dao_incense_ding', 0, 3],
      ['dao_pavilion', 0, -8], ['dao_bagua_altar', 0, -8],
      ...[-1, 3, 7].flatMap((z) => [['dao_stone_lantern', -5.5, z, 1], ['dao_stone_lantern', 5.5, z, -1]] as Placement[]),
      ['dao_moon_gate', -11, -15.6], ['dao_moon_gate', 11, -15.6], ['dao_moon_gate', -13.6, -4, 1],
      ['dao_statue', 10, -6, -1], ['dao_stele', -9, 6, 1], ['dao_stele', 9, 6, -1], ['dao_pedestal', -10, -10],
      ...[-3.4, 3.4].map((x) => ['dao_paper_lantern', x, 12, 0, 1.6] as Placement),
      ...ring('dao_paper_lantern', 3.4, 6).map(([n, x, z]) => [n, x, z - 8, 0, 1.1] as Placement),
    ],
  },
];
