// Tradition definitions, incantation roster (3 per tradition), and 3-node mouse-trace quality scoring.

export type TraditionId = 'kabbalah' | 'vedic' | 'daoist';
export const TRADITION_IDS: TraditionId[] = ['kabbalah', 'vedic', 'daoist'];

export type IncantSlot = 0 | 1 | 2;
export type QualityTier = 'shaky' | 'clean' | 'perfect';

export type IncantKind =
  | 'empower_strike' // Kabbalah Q: next strike is unblockable + bonus damage + knockback
  | 'root_bind'      // Kabbalah E: roots opponent in geometric cage + slows their swings
  | 'ward_parry'     // Kabbalah R: geometric ward that auto-parries one incoming strike
  | 'flame_fists'    // Vedic Q: next 2 strikes deal bonus fire damage + Burn DoT
  | 'ranged_chakram' // Vedic E: throws a blazing mandala disc that interrupts from range
  | 'solar_ward'     // Vedic R: mandala ward that auto-parries + blasts solar counter-wave
  | 'palm_talisman'  // Daoist Q: next strike plants a paper talisman (even on block) that detonates after 1.2s
  | 'qi_step'        // Daoist E: invulnerable jade dash to close range + drains enemy stamina & slows
  | 'bagua_deflect'; // Daoist R: jade brush ward that auto-parries + refunds stamina & hastes next strike

export interface GlyphNode {
  /** Normalized [-1, 1] coordinates inside the sigil ring. */
  x: number;
  y: number;
  glyph: string;
}

export interface TraditionSpec {
  id: TraditionId;
  name: string;
  native: string;
  role: string;
  primary: string;
  accent: string;
  primaryHex: number;
  accentHex: number;
  style: 'straight' | 'mandala' | 'brush';
  glyphs: string[];
  blurb: string;
}

export interface IncantationDef {
  id: string;
  tradition: TraditionId;
  slot: IncantSlot;
  keyLabel: 'Q' | 'E' | 'R';
  name: string;
  native: string;
  shortTag: string;
  summary: string;
  kind: IncantKind;
  staminaCost: number;
  cooldown: number;
  /** How long the AI channels this spell (ms) before it fires — player's interrupt window. */
  aiCastMs: number;
  /** 3-node trace pattern in normalized [-1, 1] coordinates. */
  nodes: [GlyphNode, GlyphNode, GlyphNode];
}

export const TRADITIONS: Record<TraditionId, TraditionSpec> = {
  kabbalah: {
    id: 'kabbalah',
    name: 'Kabbalah',
    native: 'קבלה',
    role: 'Control · Precision Geometry',
    primary: '#78c6ff',
    accent: '#e2f4ff',
    primaryHex: 0x78c6ff,
    accentHex: 0xe2f4ff,
    style: 'straight',
    glyphs: ['א', 'מ', 'ש', 'י', 'ה', 'ו'],
    blurb: 'Silver-blue geometric seals and Hebrew letters. Lock the foe down, shatter blocks, and auto-parry with Magen wards.',
  },
  vedic: {
    id: 'vedic',
    name: 'Vedic',
    native: 'वेद',
    role: 'Ranged · Sacred Flame',
    primary: '#ff8e26',
    accent: '#ffe078',
    primaryHex: 0xff8e26,
    accentHex: 0xffe078,
    style: 'mandala',
    glyphs: ['ॐ', 'अ', 'च', 'क', 'र', 'व'],
    blurb: 'Saffron-gold mandalas and sacred fire. Scorch with Agni fists, snipe enemy chants with Chakra discs, and counter-blast.',
  },
  daoist: {
    id: 'daoist',
    name: 'Daoist',
    native: '道家',
    role: 'Close Range · Ink & Talismans',
    primary: '#36dca0',
    accent: '#d8fff0',
    primaryHex: 0x36dca0,
    accentHex: 0xd8fff0,
    style: 'brush',
    glyphs: ['符', '氣', '雷', '定', '卦', '步'],
    blurb: 'Jade ink strokes and paper talismans. Close distance in a flash, stick delayed blasts through blocks, and chain hastened counters.',
  },
};

export const INCANTATIONS: Record<TraditionId, [IncantationDef, IncantationDef, IncantationDef]> = {
  kabbalah: [
    {
      id: 'kab_aleph_shin',
      tradition: 'kabbalah',
      slot: 0,
      keyLabel: 'Q',
      name: 'Aleph-Shin Seal',
      native: 'אש',
      shortTag: 'Unblockable',
      summary: 'Next strike is unblockable, deals +65% damage, and shatters guard.',
      kind: 'empower_strike',
      staminaCost: 14,
      cooldown: 6.5,
      aiCastMs: 1650,
      nodes: [
        { x: -0.62, y: 0.42, glyph: 'א' },
        { x: 0.0, y: -0.68, glyph: 'מ' },
        { x: 0.62, y: 0.42, glyph: 'ש' },
      ],
    },
    {
      id: 'kab_gevurah',
      tradition: 'kabbalah',
      slot: 1,
      keyLabel: 'E',
      name: 'Gevurah Bind',
      native: 'גבורה',
      shortTag: 'Root 2.6s',
      summary: 'Snaps a geometric hex-cage around the foe, rooting them and slowing their attacks.',
      kind: 'root_bind',
      staminaCost: 16,
      cooldown: 9.0,
      aiCastMs: 1850,
      nodes: [
        { x: 0.0, y: -0.68, glyph: 'י' },
        { x: -0.65, y: 0.0, glyph: 'ה' },
        { x: 0.65, y: 0.0, glyph: 'ו' },
      ],
    },
    {
      id: 'kab_magen',
      tradition: 'kabbalah',
      slot: 2,
      keyLabel: 'R',
      name: 'Magen Ward',
      native: 'מגן',
      shortTag: 'Auto-Parry',
      summary: 'Raises a rotating hex-shield (5.5s) that automatically parries one incoming hit.',
      kind: 'ward_parry',
      staminaCost: 14,
      cooldown: 8.5,
      aiCastMs: 1600,
      nodes: [
        { x: -0.58, y: -0.45, glyph: 'מ' },
        { x: 0.58, y: -0.45, glyph: 'ג' },
        { x: 0.0, y: 0.68, glyph: 'ן' },
      ],
    },
  ],
  vedic: [
    {
      id: 'ved_agni',
      tradition: 'vedic',
      slot: 0,
      keyLabel: 'Q',
      name: 'Agni Mudra',
      native: 'अग्नि',
      shortTag: 'Flame + Burn',
      summary: 'Next 2 strikes deal +45% fire damage and ignite the foe for Burn DoT.',
      kind: 'flame_fists',
      staminaCost: 14,
      cooldown: 6.5,
      aiCastMs: 1600,
      nodes: [
        { x: -0.64, y: 0.36, glyph: 'अ' },
        { x: 0.0, y: -0.66, glyph: 'ग' },
        { x: 0.64, y: 0.36, glyph: 'ॐ' },
      ],
    },
    {
      id: 'ved_chakra',
      tradition: 'vedic',
      slot: 1,
      keyLabel: 'E',
      name: 'Chakra Astra',
      native: 'चक्र',
      shortTag: 'Ranged Disc',
      summary: 'Hurls a blazing golden mandala disc that damages and interrupts enemy chants at range.',
      kind: 'ranged_chakram',
      staminaCost: 16,
      cooldown: 7.5,
      aiCastMs: 1750,
      nodes: [
        { x: 0.0, y: -0.66, glyph: 'च' },
        { x: 0.64, y: 0.25, glyph: 'क' },
        { x: -0.64, y: 0.25, glyph: 'र' },
      ],
    },
    {
      id: 'ved_kavacha',
      tradition: 'vedic',
      slot: 2,
      keyLabel: 'R',
      name: 'Kavacha Ring',
      native: 'कवच',
      shortTag: 'Parry + Blast',
      summary: 'Solar mandala ward (5.0s) that auto-parries one hit and blasts the attacker back.',
      kind: 'solar_ward',
      staminaCost: 15,
      cooldown: 9.0,
      aiCastMs: 1650,
      nodes: [
        { x: -0.64, y: -0.25, glyph: 'क' },
        { x: 0.0, y: 0.66, glyph: 'व' },
        { x: 0.64, y: -0.25, glyph: 'च' },
      ],
    },
  ],
  daoist: [
    {
      id: 'dao_talisman',
      tradition: 'daoist',
      slot: 0,
      keyLabel: 'Q',
      name: 'Palm Talisman',
      native: '掌符',
      shortTag: 'Sticky Blast',
      summary: 'Next strike sticks a jade paper talisman (even on block) that detonates after 1.2s.',
      kind: 'palm_talisman',
      staminaCost: 13,
      cooldown: 6.0,
      aiCastMs: 1550,
      nodes: [
        { x: 0.0, y: -0.68, glyph: '掌' },
        { x: 0.0, y: 0.05, glyph: '符' },
        { x: 0.0, y: 0.70, glyph: '雷' },
      ],
    },
    {
      id: 'dao_qistep',
      tradition: 'daoist',
      slot: 1,
      keyLabel: 'E',
      name: 'Qi Step',
      native: '步氣',
      shortTag: 'Dash + Drain',
      summary: 'Invulnerable jade ink dash to the foe, draining 35 stamina and slowing them.',
      kind: 'qi_step',
      staminaCost: 14,
      cooldown: 7.5,
      aiCastMs: 1500,
      nodes: [
        { x: -0.66, y: 0.35, glyph: '步' },
        { x: 0.0, y: -0.22, glyph: '氣' },
        { x: 0.66, y: -0.52, glyph: '定' },
      ],
    },
    {
      id: 'dao_bagua',
      tradition: 'daoist',
      slot: 2,
      keyLabel: 'R',
      name: 'Bagua Deflect',
      native: '八卦',
      shortTag: 'Parry + Haste',
      summary: 'Octagonal ink ward (4.5s) that auto-parries, refunds 35 stamina, and speeds next strike.',
      kind: 'bagua_deflect',
      staminaCost: 13,
      cooldown: 8.0,
      aiCastMs: 1550,
      nodes: [
        { x: -0.56, y: -0.45, glyph: '八' },
        { x: 0.56, y: 0.0, glyph: '卦' },
        { x: -0.56, y: 0.45, glyph: '道' },
      ],
    },
  ],
};

/** Quality tier thresholds and effect multiplier. */
export function classifyQuality(score: number): { tier: QualityTier; mult: number; label: string } {
  if (score >= 0.8) return { tier: 'perfect', mult: 1.35, label: 'PERFECT SEAL' };
  if (score >= 0.48) return { tier: 'clean', mult: 1.0, label: 'SEAL COMPLETE' };
  return { tier: 'shaky', mult: 0.7, label: 'WEAK SEAL' };
}

export interface TraceState {
  def: IncantationDef;
  /** Cursor in normalized [-1, 1] coordinates. */
  cx: number;
  cy: number;
  /** Trail points in normalized [-1, 1] coordinates. */
  trail: Array<{ x: number; y: number }>;
  /** Index of next node to touch (0, 1, 2; 3 = complete). */
  nextNode: number;
  /** Real-time elapsed ms since trace began. */
  elapsedMs: number;
  /** Max real-time ms before fizzle. */
  maxMs: number;
  /** Accumulated deviation samples while tracing segments 0->1 and 1->2. */
  devSum: number;
  devCount: number;
  /** Set when node hits occur for chime feedback. */
  lastHitNode: number;
}

export const TRACE_MAX_MS = 2300;
const NODE_HIT_RADIUS = 0.27;

export function createTraceState(def: IncantationDef): TraceState {
  // Place cursor near the first node's approach side so the player immediately sees where to sweep
  const n0 = def.nodes[0];
  return {
    def,
    cx: n0.x * 0.2,
    cy: n0.y * 0.2,
    trail: [],
    nextNode: 0,
    elapsedMs: 0,
    maxMs: TRACE_MAX_MS,
    devSum: 0,
    devCount: 0,
    lastHitNode: -1,
  };
}

/** Point-to-segment distance in 2D. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Advances the mouse trace by a delta in normalized units.
 * Returns `'node'` if a node was just touched, `'complete'` if all 3 nodes are hit, or `null`.
 */
export function stepTrace(state: TraceState, dxNorm: number, dyNorm: number): 'node' | 'complete' | null {
  state.cx = Math.max(-1.05, Math.min(1.05, state.cx + dxNorm));
  state.cy = Math.max(-1.05, Math.min(1.05, state.cy + dyNorm));
  const last = state.trail[state.trail.length - 1];
  if (!last || Math.hypot(state.cx - last.x, state.cy - last.y) > 0.025) {
    state.trail.push({ x: state.cx, y: state.cy });
    if (state.trail.length > 90) state.trail.shift();
  }

  // Measure path accuracy once the player has touched node 0 and is tracing toward node 1 or 2
  if (state.nextNode > 0 && state.nextNode < 3) {
    const prev = state.def.nodes[state.nextNode - 1];
    const target = state.def.nodes[state.nextNode];
    const d = distToSegment(state.cx, state.cy, prev.x, prev.y, target.x, target.y);
    state.devSum += d;
    state.devCount += 1;
  }

  if (state.nextNode < 3) {
    const target = state.def.nodes[state.nextNode];
    if (Math.hypot(state.cx - target.x, state.cy - target.y) <= NODE_HIT_RADIUS) {
      state.lastHitNode = state.nextNode;
      state.nextNode += 1;
      return state.nextNode >= 3 ? 'complete' : 'node';
    }
  }
  return null;
}

/** Computes final 0..1 quality score from trace accuracy + tempo. */
export function scoreTrace(state: TraceState): { score: number; tier: QualityTier; mult: number; label: string } {
  const avgDev = state.devCount > 0 ? state.devSum / state.devCount : 0.08;
  // avgDev ~0.04 -> 1.0 accuracy; avgDev ~0.38 -> 0.2 accuracy
  const acc = Math.max(0, Math.min(1, 1 - Math.max(0, avgDev - 0.04) / 0.38));
  // Tempo: <= 900ms is full speed score; up to maxMs tapers down
  const tempo = Math.max(0, Math.min(1, 1 - Math.max(0, state.elapsedMs - 900) / (state.maxMs - 700)));
  const score = Math.max(0, Math.min(1, acc * 0.65 + tempo * 0.35));
  return { score, ...classifyQuality(score) };
}
