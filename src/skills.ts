import { SkillNode, TraditionId } from './types';

export const TRADITION_META: Record<
  TraditionId,
  { name: string; subtitle: string; colorHex: string; colorNum: number }
> = {
  kabbalah: {
    name: 'Kabbalah',
    subtitle: 'Sefirot geometry · Piercing judgment, wards & spatial binding',
    colorHex: '#f2c96b',
    colorNum: 0xf2c96b,
  },
  vedic: {
    name: 'Vedic / Yogic',
    subtitle: 'Prana & Mudras · Breath-timed parries, Agni strikes & poise',
    colorHex: '#f06e44',
    colorNum: 0xf06e44,
  },
  daoist: {
    name: 'Daoist / Neidan',
    subtitle: 'Qi & Five Elements · Redirection, crescent waves & shadow-step',
    colorHex: '#57d6b3',
    colorNum: 0x57d6b3,
  },
};

export const SKILL_NODES: SkillNode[] = [
  // KABBALAH
  {
    id: 'kab_gevurah',
    tradition: 'kabbalah',
    tier: 1,
    name: 'Gevurah Judgment Ray',
    effectShort: 'Unlocked Base Art [1]',
    description: 'Channels a high-velocity Sefirot light spear that deals heavy damage and cracks stone cover.',
  },
  {
    id: 'kab_chesed',
    tradition: 'kabbalah',
    tier: 2,
    name: 'Chesed Reflective Ward',
    effectShort: '+Ward on Art [1]',
    description: 'Casting Gevurah grants a 3s sacred ward that halves incoming damage and reflects 30% back.',
    requires: 'kab_gevurah',
  },
  {
    id: 'kab_yesod',
    tradition: 'kabbalah',
    tier: 2,
    name: 'Yesod Spatial Tether',
    effectShort: 'Root & Crown Disrupt',
    description: 'Gevurah hits briefly tether the target’s movement (1.6s) and disrupt their Crown pathway.',
    requires: 'kab_gevurah',
  },
  {
    id: 'kab_keter',
    tradition: 'kabbalah',
    tier: 3,
    name: 'Keter Crown Resonance',
    effectShort: 'Pierces Cover & +25% Dmg',
    description: 'Gevurah Ray pierces weakened pillars cleanly and deals +25% lethality against staggered foes.',
    requires: 'kab_yesod',
  },

  // VEDIC / YOGIC
  {
    id: 'ved_agni',
    tradition: 'vedic',
    tier: 1,
    name: 'Agni Mudra Palm',
    effectShort: 'Unlocked Base Art [2]',
    description: 'Close-to-mid burst of solar Prana that lunges forward, breaks posture, and ignites impact.',
  },
  {
    id: 'ved_pranayama',
    tradition: 'vedic',
    tier: 2,
    name: 'Pranayama Breath Counter',
    effectShort: 'Parry heals +16 HP & +40 Prana',
    description: 'Perfect parries and projectile deflects restore Vitality and Prana while extending parry window.',
    requires: 'ved_agni',
  },
  {
    id: 'ved_manipura',
    tradition: 'vedic',
    tier: 2,
    name: 'Manipura Iron Poise',
    effectShort: '-30% Posture Taken',
    description: 'Anchors the solar plexus: reduces posture buildup by 30% and boosts melee strike lethality +15%.',
    requires: 'ved_agni',
  },
  {
    id: 'ved_kundalini',
    tradition: 'vedic',
    tier: 3,
    name: 'Kundalini Awakening',
    effectShort: 'Agni Shocks Pathways',
    description: 'Agni Palm releases a twin-ring shockwave that disrupts the target’s Arms pathway for 4.5s.',
    requires: 'ved_pranayama',
  },

  // DAOIST / NEIDAN
  {
    id: 'dao_crescent',
    tradition: 'daoist',
    tier: 1,
    name: 'Qi Crescent Wave',
    effectShort: 'Unlocked Base Art [3]',
    description: 'Sweeps a wide jade arc of condensed Qi that travels across the arena and curves around pressure.',
  },
  {
    id: 'dao_shadowstep',
    tradition: 'daoist',
    tier: 2,
    name: 'Wu Wei Shadow-Step',
    effectShort: 'Longer Dash & -30% Cost',
    description: 'Turns Space dash into a mist-step with extended invulnerability frames and lower Prana cost.',
    requires: 'dao_crescent',
  },
  {
    id: 'dao_redirect',
    tradition: 'daoist',
    tier: 2,
    name: 'Taiji Force Reflection',
    effectShort: 'Deflects Reflect Projectiles',
    description: 'Timing Shift/Parry against incoming ranged spells rebounds them back at the caster at 1.4x speed.',
    requires: 'dao_crescent',
  },
  {
    id: 'dao_wuxing',
    tradition: 'daoist',
    tier: 3,
    name: 'Five-Element Convergence',
    effectShort: 'Triple Crescent Fan',
    description: 'Qi Crescent unleashes a 3-wave fan that shreds cover and disrupts the Root pathway on hit.',
    requires: 'dao_redirect',
  },
];

export class SkillState {
  public unlocked = new Set<string>(['kab_gevurah', 'ved_agni', 'dao_crescent']);
  public points = 4;

  public has(id: string): boolean {
    return this.unlocked.has(id);
  }

  public canUnlock(node: SkillNode): boolean {
    if (this.unlocked.has(node.id)) return false;
    if (this.points <= 0) return false;
    if (node.requires && !this.unlocked.has(node.requires)) return false;
    return true;
  }

  public unlock(node: SkillNode): boolean {
    if (!this.canUnlock(node)) return false;
    this.unlocked.add(node.id);
    this.points -= 1;
    return true;
  }

  public reset(): void {
    this.unlocked = new Set<string>(['kab_gevurah', 'ved_agni', 'dao_crescent']);
    this.points = 4;
  }
}
