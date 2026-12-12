export type TraditionId = 'kabbalah' | 'vedic' | 'daoist';

export const TRADITION_IDS: TraditionId[] = ['kabbalah', 'vedic', 'daoist'];

export interface Vec2 {
  x: number;
  y: number;
}

export interface NodeDef {
  x: number;
  y: number;
  glyph: string;
  label: string;
}

export interface TraditionConfig {
  id: TraditionId;
  name: string;
  native: string;
  role: string;
  styleTag: string;
  primary: string;
  bright: string;
  accent: string;
  deep: string;
  glow: string;
  /** Optional talisman paper & cinnabar seal accents (Daoist). */
  paper?: string;
  seal?: string;
  /** Normalized [-1, 1] polyline for Glyph Trace. */
  traceName: string;
  traceGlyph: string;
  tracePath: Vec2[];
  /** 5 ordered nodes in [-1, 1] for Node Constellation. */
  nodeSetName: string;
  nodes: NodeDef[];
  /** 4 glyphs shown on Key Rhythm beats. */
  rhythmName: string;
  rhythmGlyphs: [string, string, string, string];
  /** Hold & Release flavor name. */
  holdName: string;
  /** Directional Flick flavor name & 4 cardinal glyphs (U, R, D, L). */
  flickName: string;
  flickGlyphs: { up: string; right: string; down: string; left: string };
  /** Ring Alignment flavor name & cardinal glyphs. */
  alignName: string;
  alignGlyphs: [string, string, string, string];
  /** Spell names & VFX ids from src/lab/vfx. */
  spellName: string;
  fxPrimary: string;
  fxEnhanced: string;
  fxSigil: string;
  fxStyle: 'glintstone' | 'radiant' | 'ink';
  fxPalette: [string, string];
  baseDamage: number;
}

/** Build a smooth closed-ish mandala lotus loop for Vedic trace. */
function buildVedicMandalaPath(): Vec2[] {
  const pts: Vec2[] = [];
  // Sweeping outer mandala ring with a top flame cusp
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = -Math.PI / 2 + t * Math.PI * 2;
    // 4-petal lotus modulation
    const petal = 0.68 + 0.16 * Math.cos(angle * 4);
    pts.push({
      x: Math.cos(angle) * petal,
      y: Math.sin(angle) * petal,
    });
  }
  return pts;
}

/** Build a sweeping calligraphic talisman S-coil for Daoist trace. */
function buildDaoistBrushPath(): Vec2[] {
  const pts: Vec2[] = [];
  // Top horizontal crown stroke -> sweeping S-body -> lower hook
  const anchors: Vec2[] = [
    { x: -0.58, y: -0.68 },
    { x: 0.58, y: -0.68 },
    { x: 0.0, y: -0.35 },
    { x: -0.45, y: -0.05 },
    { x: 0.45, y: 0.25 },
    { x: -0.25, y: 0.62 },
    { x: 0.38, y: 0.78 },
  ];
  // Catmull-Rom-like dense interpolation for smooth brush target
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const segs = 7;
    for (let s = 0; s < segs; s++) {
      const u = s / segs;
      pts.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
    }
  }
  pts.push(anchors[anchors.length - 1]);
  return pts;
}

/** Build an angular geometric Hebrew Shin (ש) / Pillar seal for Kabbalah trace. */
function buildKabbalahShinPath(): Vec2[] {
  // Continuous straight-line path: top-left -> bottom-left -> bottom-right -> top-right -> center-base -> top-center
  const verts: Vec2[] = [
    { x: -0.66, y: -0.56 },
    { x: -0.48, y: 0.56 },
    { x: 0.48, y: 0.56 },
    { x: 0.66, y: -0.56 },
    { x: 0.0, y: 0.34 },
    { x: 0.0, y: -0.62 },
  ];
  const pts: Vec2[] = [];
  for (let i = 0; i < verts.length - 1; i++) {
    const a = verts[i];
    const b = verts[i + 1];
    const segs = 8;
    for (let s = 0; s < segs; s++) {
      const u = s / segs;
      pts.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
    }
  }
  pts.push(verts[verts.length - 1]);
  return pts;
}

export const TRADITION_CONFIGS: Record<TraditionId, TraditionConfig> = {
  kabbalah: {
    id: 'kabbalah',
    name: 'Kabbalah',
    native: 'קַבָּלָה',
    role: 'Control · Geometry & Letters',
    styleTag: 'Silver-blue · Hebrew letters · Straight lines',
    primary: '#72c4ff',
    bright: '#e8f6ff',
    accent: '#a8dcff',
    deep: '#102136',
    glow: 'rgba(114, 196, 255, 0.55)',
    traceName: 'Shin Crown (ש)',
    traceGlyph: 'ש',
    tracePath: buildKabbalahShinPath(),
    nodeSetName: 'Sephirot Pillar',
    nodes: [
      { x: 0.0, y: -0.74, glyph: 'כ', label: 'Keter' },
      { x: -0.58, y: -0.24, glyph: 'ב', label: 'Binah' },
      { x: 0.58, y: -0.24, glyph: 'ח', label: 'Chokmah' },
      { x: 0.0, y: 0.2, glyph: 'ת', label: 'Tiferet' },
      { x: 0.0, y: 0.74, glyph: 'י', label: 'Yesod' },
    ],
    rhythmName: 'Gematria Chimes',
    rhythmGlyphs: ['א', 'מ', 'ש', 'ת'],
    holdName: 'Kav Beam Focus',
    flickName: 'Three Pillars Vector',
    flickGlyphs: { up: 'כ', right: 'ח', down: 'י', left: 'ב' },
    alignName: 'Sefirotic Astrolabe',
    alignGlyphs: ['א', 'מ', 'ש', 'ת'],
    spellName: 'Otiyot Volley',
    fxPrimary: 'spell-letters',
    fxEnhanced: 'spell-kav',
    fxSigil: 'sigil-kabbalah',
    fxStyle: 'glintstone',
    fxPalette: ['#5fb4ff', '#e8f6ff'],
    baseDamage: 120,
  },
  vedic: {
    id: 'vedic',
    name: 'Vedic',
    native: 'Veda · Agni',
    role: 'Ranged · Mandalas & Flame',
    styleTag: 'Saffron/gold · Mandala rings · Flame',
    primary: '#ff9d2e',
    bright: '#fff2c2',
    accent: '#ffd15c',
    deep: '#331708',
    glow: 'rgba(255, 157, 46, 0.58)',
    traceName: 'Agni Mandala',
    traceGlyph: 'OM',
    tracePath: buildVedicMandalaPath(),
    nodeSetName: 'Mandala Star',
    nodes: [
      { x: 0.0, y: -0.74, glyph: 'OM', label: 'Om' },
      { x: 0.7, y: -0.22, glyph: 'AG', label: 'Agni' },
      { x: -0.44, y: 0.62, glyph: 'VA', label: 'Vayu' },
      { x: 0.44, y: 0.62, glyph: 'SU', label: 'Surya' },
      { x: -0.7, y: -0.22, glyph: 'SV', label: 'Svaha' },
    ],
    rhythmName: 'Mantra Tala',
    rhythmGlyphs: ['OM', 'AG', 'NI', 'SVA'],
    holdName: 'Kumbhaka Solar Breath',
    flickName: 'Mudra Lotus Wheel',
    flickGlyphs: { up: 'OM', right: 'AG', down: 'SU', left: 'VA' },
    alignName: 'Yantra Mandala Lock',
    alignGlyphs: ['OM', 'AG', 'SU', 'SV'],
    spellName: 'Agni Astra',
    fxPrimary: 'spell-agni',
    fxEnhanced: 'spell-chakra',
    fxSigil: 'sigil-vedic',
    fxStyle: 'radiant',
    fxPalette: ['#ff7a1f', '#ffd35a'],
    baseDamage: 135,
  },
  daoist: {
    id: 'daoist',
    name: 'Daoist',
    native: 'Neidan · Fu',
    role: 'Close Range · Brush & Talismans',
    styleTag: 'Jade green · Brush strokes · Paper talismans',
    primary: '#35d98e',
    bright: '#d8ffec',
    accent: '#7bf0b8',
    deep: '#0b261c',
    glow: 'rgba(53, 217, 142, 0.55)',
    paper: '#ede0bc',
    seal: '#d9483b',
    traceName: 'Fu Talisman',
    traceGlyph: 'FU',
    tracePath: buildDaoistBrushPath(),
    nodeSetName: 'Big Dipper Seal',
    nodes: [
      { x: -0.68, y: -0.52, glyph: 'I', label: 'Dubhe' },
      { x: -0.28, y: -0.28, glyph: 'II', label: 'Merak' },
      { x: 0.14, y: -0.16, glyph: 'III', label: 'Phecda' },
      { x: 0.56, y: 0.12, glyph: 'IV', label: 'Megrez' },
      { x: 0.24, y: 0.66, glyph: 'V', label: 'Alkaid' },
    ],
    rhythmName: 'Neidan Qi Cadence',
    rhythmGlyphs: ['JING', 'QI', 'SHEN', 'XU'],
    holdName: 'Dan-Tian Condense',
    flickName: 'Bagua Brush Slashes',
    flickGlyphs: { up: '☰', right: '☲', down: '☷', left: '☵' },
    alignName: 'Luopan Compass Seal',
    alignGlyphs: ['N', 'E', 'S', 'W'],
    spellName: 'Fu Talisman Strike',
    fxPrimary: 'spell-fu',
    fxEnhanced: 'spell-palm',
    fxSigil: 'sigil-daoist',
    fxStyle: 'radiant',
    fxPalette: ['#35d98e', '#d8ffec'],
    baseDamage: 130,
  },
};
