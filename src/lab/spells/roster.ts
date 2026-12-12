/**
 * Spell roster and progression for De Magia.
 *
 * Pure data + a few pure functions: no three.js, no DOM. The /lab/spells/ page renders it, and the world's
 * scene can import the same module later (see `Cycles`: Tab cycles trees, E cycles abilities in a tree).
 *
 * Input rule every spell obeys:
 *   tap LMB   -> `quick` numbers
 *   hold LMB  -> charged cast, interpolated from `quick` to `charged` by hold time (see `resolveCast`)
 *   hold RMB  -> aim; `aim` says what the reticle picks
 */

export type TraditionId = 'kabbalah' | 'vedic' | 'daoist';
export type Tier = 1 | 2 | 3 | 4 | 5;
export type FxStyleId = 'radiant' | 'glintstone' | 'ink';

/** Hold thresholds shared with the world scene (src/lab/world/main.ts uses the same HOLD_MS). */
export const HOLD_MS = 190;

export interface CastNumbers {
  /** Damage to the main target. */
  damage: number;
  /** Resource spent (the tree's `resource`). */
  cost: number;
  /** Seconds from button release to the effect leaving the caster (animation wind-up). */
  castTime: number;
  /** Metres. */
  range: number;
  /** Metres of splash around the impact point; 0 = single target. */
  radius: number;
}

/**
 * Cast gesture. Each maps to a hold clip (played while charging / while a slow spell builds) and a release
 * clip, all from the two Universal Animation Library packs the game already ships (same rig, CC0).
 */
export type CastAnim =
  /** One-hand point: Spell_Simple_Idle_Loop -> Spell_Simple_Shoot. */
  | 'point'
  /** Overhand throw: Spell_Simple_Idle_Loop -> OverhandThrow. */
  | 'throw'
  /** Whip-like horizontal swing: Sword_Idle -> Sword_Regular_A. */
  | 'lash'
  /** Straight palm push: Punch_Enter -> Punch_Cross. */
  | 'palm'
  /** Arm raised, calling something down: Idle_Torch_Loop -> Spell_Simple_Shoot. */
  | 'raise'
  /** Reaching down to the ground: Spell_Simple_Idle_Loop -> Interact. */
  | 'summon'
  /** Long channel: Spell_Simple_Idle_Loop held for the whole build, Spell_Simple_Shoot on the hit. */
  | 'channel'
  /** Arms thrown apart: Idle_Torch_Loop -> Chest_Open. */
  | 'spread';

export const CAST_CLIPS: Record<CastAnim, { hold: string; release: string }> = {
  point: { hold: 'Spell_Simple_Idle_Loop', release: 'Spell_Simple_Shoot' },
  throw: { hold: 'Spell_Simple_Idle_Loop', release: 'OverhandThrow' },
  lash: { hold: 'Sword_Idle', release: 'Sword_Regular_A' },
  palm: { hold: 'Punch_Enter', release: 'Punch_Cross' },
  raise: { hold: 'Idle_Torch_Loop', release: 'Spell_Simple_Shoot' },
  summon: { hold: 'Spell_Simple_Idle_Loop', release: 'Interact' },
  channel: { hold: 'Spell_Simple_Idle_Loop', release: 'Spell_Simple_Shoot' },
  spread: { hold: 'Idle_Torch_Loop', release: 'Chest_Open' },
};

/** Finger pose layered over the cast clip while charging (see src/lab/animsets). */
export type Mudra = 'open' | 'sword' | 'jnana' | 'fist' | 'karana';

export interface SpellSource {
  /** What the spell borrows, in one or two sentences. */
  idea: string;
  /** Primary text or scholarly reference. */
  cite: string;
  url: string;
}

/**
 * What kind of action the spell is, in plain combat terms. Every tree starts with a basic projectile and
 * climbs to an ultimate; the middle tiers differ per tree so the trees play differently.
 */
export type ActionType =
  /** Travels from the hand to the target. */
  | 'projectile'
  /** Instant straight strike, no travel time. */
  | 'bolt'
  /** Thrown object that comes back. */
  | 'thrown'
  /** Close-range arc in front of the caster. */
  | 'sweep'
  /** Wave that runs along the ground away from the caster. */
  | 'wave'
  /** Ring around the caster. */
  | 'burst'
  /** Sustained straight ray. */
  | 'ray'
  /** Strike on a ground area at range. */
  | 'area'
  /** Tier-five finisher. */
  | 'ultimate';

export interface SpellDef {
  id: string;
  action: ActionType;
  tradition: TraditionId;
  tier: Tier;
  name: string;
  /** Name in the source language. */
  native: string;
  /** One line: what it does in play. */
  summary: string;
  /** What tap does / what holding adds. */
  quickNote: string;
  chargedNote: string;
  quick: CastNumbers;
  /** Numbers at full charge. */
  charged: CastNumbers;
  /** Seconds of hold (after HOLD_MS) to reach full charge. */
  chargeTime: number;
  /** What RMB aim selects: a point on the ground, a target, or nothing (self-centred). */
  aim: 'target' | 'ground' | 'self';
  /** Effect id in src/lab/vfx (EFFECTS) and the time from release of the effect to the hit. */
  fx: {
    id: string;
    /** Seconds from effect start to damage: `delay + distance / speed` (speed 0 = instant at delay). */
    delay: number;
    speed: number;
    /** Seconds the effect stays alive after the hit. */
    tail: number;
    /** Per-style [colour, accent]; falls back to the tradition palette. */
    palettes?: Partial<Record<FxStyleId, [string, string]>>;
  };
  anim: { cast: CastAnim; mudra: Mudra };
  source: SpellSource;
  /** Reference-game spells this was checked against. */
  compare: { genshin: string; elden: string };
}

export interface TraditionDef {
  id: TraditionId;
  name: string;
  native: string;
  /** The ladder the five tiers follow in the source tradition. */
  path: string;
  pathSource: SpellSource;
  /** Tier rank names, index 0 = tier 1. */
  ranks: [string, string, string, string, string];
  resource: string;
  palettes: Record<FxStyleId, [string, string]>;
  /** UI accent. */
  accent: string;
}

export const TRADITIONS: Record<TraditionId, TraditionDef> = {
  kabbalah: {
    id: 'kabbalah', name: 'Kabbalah', native: 'קַבָּלָה',
    path: 'The Five Worlds: the caster climbs from the world of action to the primordial light.',
    pathSource: {
      idea: 'Lurianic Kabbalah orders creation as five descending worlds: Adam Kadmon, Atzilut (emanation), Beriah (creation), Yetzirah (formation) and Assiah (action). The tree runs them bottom-up.',
      cite: 'Chaim Vital, Etz Chaim (16th c.); four worlds from Isaiah 43:7',
      url: 'https://en.wikipedia.org/wiki/Four_Worlds',
    },
    ranks: ['Assiah', 'Yetzirah', 'Beriah', 'Atzilut', 'Adam Kadmon'],
    resource: 'Shefa',
    palettes: { radiant: ['#ffb62e', '#fff2b8'], glintstone: ['#5fb4ff', '#fff3cf'], ink: ['#14141a', '#c8321e'] },
    accent: '#f2c14e',
  },
  vedic: {
    id: 'vedic', name: 'Vedic', native: 'वेद',
    path: 'The Five Sheaths: power moves inward from the body to bliss.',
    pathSource: {
      idea: 'The Taittiriya Upanishad describes the self as wrapped in five sheaths (kosha): food, breath, mind, understanding and bliss. Each tier is cast from the next sheath in.',
      cite: 'Taittiriya Upanishad 2.1-2.5 (Brahmananda Valli)',
      url: 'https://en.wikipedia.org/wiki/Kosha',
    },
    ranks: ['Annamaya', 'Pranamaya', 'Manomaya', 'Vijnanamaya', 'Anandamaya'],
    resource: 'Prana',
    palettes: { radiant: ['#ff6a1f', '#ffd35a'], glintstone: ['#ff8a3a', '#fff0c8'], ink: ['#1a1410', '#e0a020'] },
    accent: '#ff8a3d',
  },
  daoist: {
    id: 'daoist', name: 'Daoist / Neidan', native: '內丹',
    path: 'The stages of inner alchemy: essence to breath, breath to spirit, spirit to emptiness.',
    pathSource: {
      idea: 'Neidan texts lay out the work as laying the foundation (zhuji), refining essence into breath (lianjing huaqi), breath into spirit (lianqi huashen), spirit into emptiness (lianshen huanxu) and joining the Dao (lianxu hedao).',
      cite: 'Fabrizio Pregadio, The Way of the Golden Elixir (2012); Zhang Boduan, Wuzhen pian (1075)',
      url: 'https://en.wikipedia.org/wiki/Neidan',
    },
    ranks: ['Zhuji 築基', 'Lianjing 煉精', 'Lianqi 煉氣', 'Lianshen 煉神', 'Hedao 合道'],
    resource: 'Qi',
    palettes: { radiant: ['#2fd8b0', '#eafff2'], glintstone: ['#7a6bff', '#d8f6ff'], ink: ['#101216', '#d8402a'] },
    accent: '#4fd6b4',
  },
};

const n = (damage: number, cost: number, castTime: number, range: number, radius = 0): CastNumbers => ({ damage, cost, castTime, range, radius });

export const SPELLS: SpellDef[] = [
  // ───────────────────────── Kabbalah ─────────────────────────
  {
    id: 'otiyot', action: 'projectile', tradition: 'kabbalah', tier: 1, name: 'Mother Letters', native: 'אותיות · Otiyot',
    summary: 'Throws a carved Hebrew letter that flies straight and bursts on the target.',
    quickNote: 'One letter (Aleph).', chargedNote: 'Up to three letters, Aleph, Mem and Shin, fired in a spread that converges.',
    quick: n(14, 5, 0.22, 22), charged: n(44, 14, 0.3, 28, 1.2), chargeTime: 0.9, aim: 'target',
    fx: { id: 'spell-letters', delay: 0, speed: 30, tail: 0.8 },
    anim: { cast: 'point', mudra: 'jnana' },
    source: {
      idea: 'Creation is done with letters: God "engraved, carved, weighed, permuted and combined" the 22 letters, and the three "mothers" Aleph, Mem, Shin stand for air, water and fire.',
      cite: 'Sefer Yetzirah 2:2, 3:1-4', url: 'https://www.sefaria.org/Sefer_Yetzirah.2.2',
    },
    compare: { genshin: 'Catalyst normal attacks (Ningguang gems, Lisa)', elden: 'Glintstone Pebble / Glintstone Stars' },
  },
  {
    id: 'pulsa', action: 'sweep', tradition: 'kabbalah', tier: 2, name: 'Lashes of Fire', native: 'פולסא דנורא · Pulsa diNura',
    summary: 'A whip of fire swept across everything in front of the caster.',
    quickNote: 'One horizontal lash.', chargedNote: 'A longer, wider lash that leaves a burning arc; damage rises with hold.',
    quick: n(26, 9, 0.28, 9, 2.5), charged: n(70, 22, 0.4, 13, 4), chargeTime: 1.0, aim: 'target',
    fx: { id: 'spell-lash', delay: 0.16, speed: 0, tail: 0.9, palettes: { radiant: ['#ff7a1f', '#fff0a8'], glintstone: ['#ffb14a', '#fff6dc'] } },
    anim: { cast: 'lash', mudra: 'fist' },
    source: {
      idea: 'In the Talmud the angel Metatron is taken out and struck with "sixty lashes of fire" (pulsei denura) as a rebuke. The phrase is the origin of the later curse-rite name.',
      cite: 'Babylonian Talmud, Chagigah 15a', url: 'https://www.sefaria.org/Chagigah.15a',
    },
    compare: { genshin: 'Diluc Searing Onslaught, Lisa hold skill', elden: "Giantsflame Take Thee / Lansseax's Glaive sweep" },
  },
  {
    id: 'kav', action: 'ray', tradition: 'kabbalah', tier: 3, name: 'Line of Light', native: 'קו · Kav',
    summary: 'A straight, sustained ray of light from the hand to the target.',
    quickNote: 'A half-second ray.', chargedNote: 'The ray thickens and holds for up to two seconds, ticking damage the whole time.',
    quick: n(40, 16, 0.3, 24, 0), charged: n(125, 38, 0.35, 28, 0.6), chargeTime: 1.2, aim: 'target',
    fx: { id: 'spell-kav', delay: 0.12, speed: 0, tail: 2.0, palettes: { radiant: ['#ffd76a', '#ffffff'], glintstone: ['#5fb4ff', '#fff3cf'] } },
    anim: { cast: 'point', mudra: 'sword' },
    source: {
      idea: 'Isaac Luria taught that the Infinite first withdrew from a central point (tzimtzum), leaving an empty space, and that a single straight line of light (kav) then entered it; everything made hangs on that line.',
      cite: 'Chaim Vital, Etz Chaim, Heichal 1, Sha\'ar 1, Anaf 2', url: 'https://www.sefaria.org/Etz_Chaim',
    },
    compare: { genshin: 'Ningguang charged attack / Lisa hold: a short straight channel', elden: 'Comet Azur / Glintstone Cometshard: a held straight ray' },
  },
  {
    id: 'shevirah', action: 'area', tradition: 'kabbalah', tier: 4, name: 'Breaking of the Vessels', native: 'שבירת הכלים · Shevirat ha-Kelim',
    summary: 'A vessel of light forms over the target, overfills and shatters; the shards rain down.',
    quickNote: 'One vessel, shards fall in a small ring.', chargedNote: 'A larger vessel; more shards over a wider ring.',
    quick: n(64, 26, 0.55, 26, 4), charged: n(170, 55, 0.7, 30, 7), chargeTime: 1.4, aim: 'ground',
    fx: { id: 'spell-vessel', delay: 1.0, speed: 0, tail: 1.6 },
    anim: { cast: 'raise', mudra: 'open' },
    source: {
      idea: 'The lower vessels could not hold the light poured into them and shattered; 288 sparks fell with the shards into the lower worlds, and gathering them back is the work of repair (tikkun).',
      cite: 'Chaim Vital, Etz Chaim, Sha\'ar ha-Melakhim (Sha\'ar 9); Sha\'ar 18 on the 288 sparks', url: 'https://en.wikipedia.org/wiki/Shevirat_ha-Kelim',
    },
    compare: { genshin: 'Ganyu Celestial Shower, Ningguang Starshatter', elden: 'Founding Rain of Stars / Crystal Torrent / Elden Stars' },
  },
  {
    id: 'shem', action: 'ultimate', tradition: 'kabbalah', tier: 5, name: 'The Explicit Name', native: 'שם המפורש · Shem ha-Mephorash',
    summary: 'Writes the seal of the 72 names under the target and calls a pillar of light down through it.',
    quickNote: 'Seal and a single pillar.', chargedNote: 'The letter rings multiply and the pillar widens and lasts longer.',
    quick: n(105, 45, 0.9, 30, 5), charged: n(290, 90, 1.1, 34, 8), chargeTime: 1.8, aim: 'ground',
    fx: { id: 'spell-name', delay: 1.5, speed: 0, tail: 2.2 },
    anim: { cast: 'channel', mudra: 'open' },
    source: {
      idea: 'Three consecutive verses of the splitting of the sea each have 72 letters; reading them forward, backward, forward gives 72 three-letter names, treated as the great Name by which the sea was split.',
      cite: 'Exodus 14:19-21; Sefer ha-Bahir §110; Rashi on Sukkah 45a', url: 'https://www.sefaria.org/Exodus.14.19-21',
    },
    compare: { genshin: 'Zhongli Planet Befall, Albedo Rite of Progeniture', elden: "Elden Stars / Law of Regression circle / Ancient Dragons' Lightning Strike" },
  },

  // ───────────────────────── Vedic ─────────────────────────
  {
    id: 'agneya', action: 'projectile', tradition: 'vedic', tier: 1, name: 'Fire Arrow', native: 'आग्नेयास्त्र · Agneyastra',
    summary: 'A dart of flame loosed from the hand.',
    quickNote: 'One fast arrow.', chargedNote: 'A heavier arrow that explodes on impact.',
    quick: n(15, 5, 0.2, 24), charged: n(48, 15, 0.3, 32, 2), chargeTime: 0.9, aim: 'target',
    fx: { id: 'spell-agni', delay: 0, speed: 34, tail: 0.9 },
    anim: { cast: 'point', mudra: 'karana' },
    source: {
      idea: 'An astra is a missile empowered by a mantra and presided over by a deity; the Agneyastra is Agni\'s, a shaft that carries inextinguishable fire. Drona gives it to Arjuna.',
      cite: 'Mahabharata, Adi Parva 1.139 (Ganguli tr.); Ramayana, Bala Kanda 27', url: 'https://en.wikipedia.org/wiki/Astra_(weapon)',
    },
    compare: { genshin: 'Yanfei / Klee normal attacks, Amber charged shot', elden: 'Flame Sling / Catch Flame' },
  },
  {
    id: 'vajra', action: 'bolt', tradition: 'vedic', tier: 2, name: 'Thunderbolt', native: 'वज्र · Vajra',
    summary: 'A straight bolt of lightning thrown like a spear.',
    quickNote: 'One bolt.', chargedNote: 'A thicker bolt that forks to ground around the target.',
    quick: n(28, 10, 0.3, 26), charged: n(78, 24, 0.42, 34, 3), chargeTime: 1.0, aim: 'target',
    fx: { id: 'spell-vajra', delay: 0.08, speed: 0, tail: 0.9, palettes: { radiant: ['#ffc21f', '#fffbe0'], glintstone: ['#ffb02e', '#ff5a2a'] } },
    anim: { cast: 'throw', mudra: 'fist' },
    source: {
      idea: 'Indra kills the serpent Vritra with the vajra that Tvashtar fashioned for him and frees the waters. Later texts say it was made from the bones of the sage Dadhichi.',
      cite: 'Rigveda 1.32.1-2; Bhagavata Purana 6.10', url: 'https://www.sacred-texts.com/hin/rigveda/rv01032.htm',
    },
    compare: { genshin: 'Raiden Shogun Transcendence, Keqing Stellar Restoration', elden: "Lightning Spear / Fortissax's Lightning Spear" },
  },
  {
    id: 'sudarshana', action: 'thrown', tradition: 'vedic', tier: 3, name: 'Discus of Good Sight', native: 'सुदर्शन चक्र · Sudarshana Chakra',
    summary: 'A serrated wheel of fire that flies out, cuts through and comes back.',
    quickNote: 'Out and back along a line.', chargedNote: 'A larger wheel that circles the target before returning; hits more times.',
    quick: n(42, 16, 0.35, 22, 1.5), charged: n(118, 38, 0.45, 28, 3), chargeTime: 1.2, aim: 'target',
    fx: { id: 'spell-chakra', delay: 0.1, speed: 26, tail: 1.6 },
    anim: { cast: 'throw', mudra: 'sword' },
    source: {
      idea: 'Vishnu\'s discus, spinning on his raised forefinger, which returns to his hand after it strikes. Agni gives it to Krishna before the burning of the Khandava forest.',
      cite: 'Mahabharata, Adi Parva 1.227 (Khandava-daha Parva)', url: 'https://en.wikipedia.org/wiki/Sudarshana_Chakra',
    },
    compare: { genshin: 'Xiangling Pyronado, Kirara / Heizou spinning discs', elden: 'Discus of Light / Triple Rings of Light' },
  },
  {
    id: 'kundalini', action: 'burst', tradition: 'vedic', tier: 4, name: 'Serpent Fire', native: 'कुण्डलिनी · Kundalini',
    summary: 'A serpent of fire uncoils up the caster\'s spine and bursts from the crown as a ring of flame.',
    quickNote: 'Fast rise, ring around the caster.', chargedNote: 'The serpent climbs through all seven centres; the ring is wider and stronger.',
    quick: n(66, 26, 0.6, 7, 7), charged: n(175, 56, 0.8, 11, 11), chargeTime: 1.5, aim: 'self',
    fx: { id: 'spell-kundalini', delay: 1.0, speed: 0, tail: 1.4 },
    anim: { cast: 'summon', mudra: 'jnana' },
    source: {
      idea: 'The "serpent power" sleeps coiled at the base of the spine; the yogi wakes it and it rises through the central channel (sushumna), piercing the lotuses on the way to the crown.',
      cite: 'Hatha Yoga Pradipika 3.104-3.123; Sat-chakra-nirupana (1577)', url: 'https://en.wikipedia.org/wiki/Kundalini',
    },
    compare: { genshin: 'Bennett Fantastic Voyage, Dehya / Xiangling bursts', elden: 'Burn, O Flame! / Flame of the Fell God' },
  },
  {
    id: 'brahmastra', action: 'ultimate', tradition: 'vedic', tier: 5, name: 'Brahma\'s Missile', native: 'ब्रह्मास्त्र · Brahmastra',
    summary: 'Calls down a second sun onto a yantra drawn at the target.',
    quickNote: 'Yantra, then one falling sun.', chargedNote: 'A larger sun and a wider blast.',
    quick: n(110, 46, 0.95, 32, 6), charged: n(300, 92, 1.15, 36, 10), chargeTime: 1.8, aim: 'ground',
    fx: { id: 'spell-brahmastra', delay: 1.6, speed: 0, tail: 2.2 },
    anim: { cast: 'raise', mudra: 'open' },
    source: {
      idea: 'The supreme astra, invoked by mantra alone: Ashvatthama charges a blade of grass with it, and when it meets Arjuna\'s the sages step between them because two such weapons would burn the world.',
      cite: 'Mahabharata, Sauptika Parva 10.13-15 (Aishika Parva)', url: 'https://en.wikipedia.org/wiki/Brahmastra',
    },
    compare: { genshin: 'Zhongli Planet Befall, Klee Sparks \'n\' Splash', elden: "Flame of the Fell God / Placidusax's Ruin / Meteorite of Astel" },
  },

  // ───────────────────────── Daoist / Neidan ─────────────────────────
  {
    id: 'fu', action: 'projectile', tradition: 'daoist', tier: 1, name: 'Paper Talisman', native: '符 · Fu',
    summary: 'A written paper talisman flicked at the target; it sticks, then goes off.',
    quickNote: 'One talisman.', chargedNote: 'A fan of up to five talismans.',
    quick: n(13, 5, 0.2, 20), charged: n(46, 14, 0.3, 26, 1.5), chargeTime: 0.9, aim: 'target',
    fx: { id: 'spell-fu', delay: 0.3, speed: 26, tail: 0.8, palettes: { radiant: ['#ffd24a', '#e8402a'], glintstone: ['#ffe9a8', '#ff5a3a'] } },
    anim: { cast: 'point', mudra: 'sword' },
    source: {
      idea: 'Written talismans (fu) are orders to spirits in a script of their own. Ge Hong lists the ones a Daoist should carry to enter mountains safely.',
      cite: 'Ge Hong, Baopuzi neipian, ch. 17 "Climbing Mountains" (c. 320)', url: 'https://en.wikipedia.org/wiki/Fulu',
    },
    compare: { genshin: 'Shenhe / Chongyun / Hu Tao talisman effects, Yanfei seals', elden: 'Glintstone Pebble (no talisman equivalent)' },
  },
  {
    id: 'qi-palm', action: 'wave', tradition: 'daoist', tier: 2, name: 'Breath Palm', native: '煉精化氣 · Lianjing Huaqi',
    summary: 'A pushed wave of breath that travels along the ground in a crescent.',
    quickNote: 'One crescent.', chargedNote: 'A taller, wider crescent that carries further.',
    quick: n(27, 9, 0.28, 14, 2), charged: n(74, 22, 0.4, 20, 3.5), chargeTime: 1.0, aim: 'target',
    fx: { id: 'spell-palm', delay: 0.05, speed: 22, tail: 0.8 },
    anim: { cast: 'palm', mudra: 'open' },
    source: {
      idea: 'The first stage of inner alchemy: essence (jing) is circulated up the back and down the front (the "lesser celestial circuit") until it is refined into breath (qi).',
      cite: 'Fabrizio Pregadio, The Way of the Golden Elixir, §"Stages"; Wu Shouyang, Tianxian zhengli zhilun (1622)', url: 'https://www.goldenelixir.com/jindan/jindan_intro_4.html',
    },
    compare: { genshin: 'Xiao Lemniscatic Wind Cycling, Jean Gale Blade', elden: 'Carian Slicer / Glintstone Arc' },
  },
  {
    id: 'bugang', action: 'area', tradition: 'daoist', tier: 3, name: 'Pacing the Dipper', native: '步罡 · Bugang',
    summary: 'The seven stars of the Dipper light on the ground under the target and fall on it in order.',
    quickNote: 'Seven small stars.', chargedNote: 'A larger Dipper; each star hits harder.',
    quick: n(41, 16, 0.45, 22, 3.5), charged: n(115, 38, 0.6, 26, 6), chargeTime: 1.2, aim: 'ground',
    fx: { id: 'spell-dipper', delay: 0.9, speed: 0, tail: 1.4, palettes: { radiant: ['#49b8ff', '#f4fbff'], glintstone: ['#7a6bff', '#d8f6ff'] } },
    anim: { cast: 'summon', mudra: 'sword' },
    source: {
      idea: 'The "Pace of Yu" (Yubu), a limping three-step walk, grew into bugang, "walking the guideline": the priest treads the seven stars of the Northern Dipper on the altar floor to borrow its power.',
      cite: 'Ge Hong, Baopuzi neipian, ch. 11 and 17; Poul Andersen, "The Practice of Bugang" (1989)', url: 'https://en.wikipedia.org/wiki/Yubu',
    },
    compare: { genshin: 'Mona Stellaris Phantasm, Keqing Starward Sword', elden: 'Star Shower / Founding Rain of Stars' },
  },
  {
    id: 'wulei', action: 'area', tradition: 'daoist', tier: 4, name: 'Five Thunders', native: '五雷法 · Wulei Fa',
    summary: 'Five bolts, one for each phase, strike a ring around the target and then the centre.',
    quickNote: 'Five bolts then one centre strike.', chargedNote: 'A wider ring and a much heavier centre strike.',
    quick: n(65, 26, 0.6, 26, 4.5), charged: n(172, 55, 0.75, 30, 7.5), chargeTime: 1.5, aim: 'ground',
    fx: { id: 'spell-wulei', delay: 1.05, speed: 0, tail: 1.2, palettes: { radiant: ['#a04bff', '#f0d8ff'], glintstone: ['#7a6bff', '#d8f6ff'] } },
    anim: { cast: 'raise', mudra: 'sword' },
    source: {
      idea: 'Song-dynasty Thunder Rites: the adept refines the breaths of his five viscera, matched to the five phases, and uses talismans and seals to command the thunder gods to strike demons.',
      cite: 'Shenxiao and Qingwei thunder rites in Daofa huiyuan (Daozang 1220); Florian Reiter, Basic Conditions of Taoist Thunder Magic (2007)', url: 'https://en.wikipedia.org/wiki/Leifa',
    },
    compare: { genshin: 'Raiden Shogun Secret Art, Keqing / Beidou bursts', elden: "Ancient Dragons' Lightning Strike / Lightning Strike" },
  },
  {
    id: 'jindan', action: 'ultimate', tradition: 'daoist', tier: 5, name: 'Golden Elixir', native: '金丹 · Jindan',
    summary: 'The elixir rises from the lower field, a taiji opens across the ground and the field is returned to emptiness.',
    quickNote: 'Taiji opens once and collapses.', chargedNote: 'A wider taiji that turns longer before it collapses.',
    quick: n(108, 45, 0.95, 9, 9), charged: n(295, 90, 1.15, 14, 14), chargeTime: 1.8, aim: 'self',
    fx: { id: 'spell-jindan', delay: 1.7, speed: 0, tail: 2.0, palettes: { radiant: ['#ffcf4a', '#f6fff4'], glintstone: ['#ffd76a', '#d8f6ff'] } },
    anim: { cast: 'channel', mudra: 'jnana' },
    source: {
      idea: 'The Golden Elixir is the adept\'s own original nature, compounded in the lower cinnabar field from yin and yang and finally "returned to emptiness" in the last stage of the work.',
      cite: 'Zhang Boduan, Wuzhen pian (Awakening to Reality, 1075); Cantong qi', url: 'https://www.goldenelixir.com/jindan.html',
    },
    compare: { genshin: 'Zhongli jade shield / Shenhe Divine Maiden\'s Deliverance field', elden: 'Terra Magica / Ranni\'s Dark Moon' },
  },
];

export const SPELL_BY_ID: Record<string, SpellDef> = Object.fromEntries(SPELLS.map((s) => [s.id, s]));
export const TRADITION_IDS: TraditionId[] = ['kabbalah', 'vedic', 'daoist'];
export const treeOf = (t: TraditionId): SpellDef[] => SPELLS.filter((s) => s.tradition === t).sort((a, b) => a.tier - b.tier);

// ───────────────────────── Progression ─────────────────────────

/** Highest unlocked tier per tradition (0 = tree closed). Tiers unlock in order. */
export type Progress = Record<TraditionId, number>;
export const START_PROGRESS: Progress = { kabbalah: 1, vedic: 1, daoist: 1 };
export const MAX_TIER = 5;

/** Insight needed to open tier N (index = tier). Tier 1 is free. */
export const UNLOCK_COST = [0, 0, 1, 2, 3, 5];

/** Insight earned per tier of an enemy target taken down (the AC-Odyssey-style ladder feeds this later). */
export const insightForKill = (targetRank: number): number => Math.max(1, targetRank);

export const isUnlocked = (p: Progress, s: SpellDef): boolean => p[s.tradition] >= s.tier;

/** Tiers open in order: you may unlock exactly the next tier of a tree. */
export const canUnlock = (p: Progress, t: TraditionId, tier: number, insight: number): boolean =>
  tier === p[t] + 1 && tier <= MAX_TIER && insight >= UNLOCK_COST[tier];

export function unlock(p: Progress, t: TraditionId): Progress {
  return { ...p, [t]: Math.min(MAX_TIER, p[t] + 1) };
}
/** Locking a tier closes everything above it too. */
export function lockFrom(p: Progress, t: TraditionId, tier: number): Progress {
  return { ...p, [t]: Math.max(0, Math.min(p[t], tier - 1)) };
}

/**
 * Power scaling. Two sources:
 *  - mastery: every tier opened in a tree adds 8% damage to all spells of that tree, so tier-1 spells stay useful;
 *  - breadth: every tier opened anywhere adds 4 to the resource pool and 0.25/s regeneration.
 */
export const MASTERY_PER_TIER = 0.08;
export const masteryMult = (p: Progress, t: TraditionId): number => 1 + MASTERY_PER_TIER * Math.max(0, p[t] - 1);
export const totalTiers = (p: Progress): number => p.kabbalah + p.vedic + p.daoist;
export const poolMax = (p: Progress): number => 60 + 4 * totalTiers(p);
export const poolRegen = (p: Progress): number => 4 + 0.25 * totalTiers(p);

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Charge curve: slow start, so a barely-held cast is not much better than a tap. */
export const chargeCurve = (k: number): number => k * k * (3 - 2 * k);

/** 0..1 charge from how long LMB was held (ms). Below HOLD_MS it is a tap (returns -1). */
export function chargeFromHold(s: SpellDef, heldMs: number): number {
  if (heldMs < HOLD_MS) return -1;
  return Math.min(1, (heldMs - HOLD_MS) / (s.chargeTime * 1000));
}

export interface ResolvedCast extends CastNumbers {
  spell: SpellDef;
  /** -1 for a tap, else 0..1. */
  charge: number;
  /** 0..1 strength passed to the effect (`power` param). */
  power: number;
  /** damage / (castTime + time to hit at max range): a rough sustained figure for balance tables. */
  dps: number;
}

/** The numbers actually used for a cast: quick on a tap, quick→charged by hold, times tree mastery. */
export function resolveCast(s: SpellDef, charge: number, p: Progress = START_PROGRESS): ResolvedCast {
  const k = charge < 0 ? 0 : chargeCurve(charge);
  const m = masteryMult(p, s.tradition);
  const q = s.quick, c = s.charged;
  const out: CastNumbers = {
    damage: Math.round(lerp(q.damage, c.damage, k) * m),
    cost: Math.round(lerp(q.cost, c.cost, k)),
    castTime: lerp(q.castTime, c.castTime, k),
    range: lerp(q.range, c.range, k),
    radius: lerp(q.radius, c.radius, k),
  };
  const hold = charge < 0 ? 0 : HOLD_MS / 1000 + charge * s.chargeTime;
  return { ...out, spell: s, charge, power: k, dps: out.damage / (hold + out.castTime + hitDelay(s, out.range * 0.5)) };
}

/** Seconds from the effect starting to the hit landing on a target `dist` metres away. */
export const hitDelay = (s: SpellDef, dist: number): number => s.fx.delay + (s.fx.speed > 0 ? dist / s.fx.speed : 0);

/** [colour, accent] for a spell in a given render style. */
export const paletteOf = (s: SpellDef, style: FxStyleId): [string, string] =>
  s.fx.palettes?.[style] ?? TRADITIONS[s.tradition].palettes[style];

// ───────────────────────── Loadout export ─────────────────────────

/* ---- loadout: the shape the world scene uses (Tab cycles trees, E cycles abilities inside a tree) ---- */

/** Which unlocked spells are in each tree's E cycle; configured in the inventory. */
export type Cycles = Record<TraditionId, string[]>;
export const MAX_CYCLE = 4;

/** Default cycle: the highest `MAX_CYCLE` unlocked tiers of each tree, weakest first. */
export function defaultCycles(p: Progress = START_PROGRESS): Cycles {
  return Object.fromEntries(TRADITION_IDS.map((t) => [t, treeOf(t).filter((s) => isUnlocked(p, s)).slice(-MAX_CYCLE).map((s) => s.id)])) as Cycles;
}

/** Drop spells that are no longer unlocked; a tree with unlocked spells never ends up with an empty cycle. */
export function pruneCycles(c: Cycles, p: Progress): Cycles {
  return Object.fromEntries(TRADITION_IDS.map((t) => {
    const open = treeOf(t).filter((s) => isUnlocked(p, s));
    const kept = c[t].filter((id) => open.some((s) => s.id === id));
    return [t, kept.length || !open.length ? kept : [open[0].id]];
  })) as Cycles;
}

/** Add or remove a spell from its tree's cycle (kept in tier order; the last one cannot be removed). */
export function toggleInCycle(c: Cycles, s: SpellDef, p: Progress): Cycles {
  if (!isUnlocked(p, s)) return c;
  const cur = c[s.tradition];
  const next = cur.includes(s.id) ? (cur.length > 1 ? cur.filter((id) => id !== s.id) : cur)
    : cur.length < MAX_CYCLE ? [...cur, s.id].sort((a, b) => SPELL_BY_ID[a].tier - SPELL_BY_ID[b].tier) : cur;
  return { ...c, [s.tradition]: next };
}

/** E: the next ability in the tree's cycle. */
export function nextInCycle(c: Cycles, t: TraditionId, current: string | null): string | null {
  const list = c[t]; if (!list.length) return null;
  return list[(list.indexOf(current ?? '') + 1) % list.length];
}

/** Tab: the next tree that has at least one ability in its cycle. */
export function nextTree(c: Cycles, t: TraditionId): TraditionId {
  const i = TRADITION_IDS.indexOf(t);
  for (let k = 1; k <= TRADITION_IDS.length; k++) { const n = TRADITION_IDS[(i + k) % TRADITION_IDS.length]; if (c[n].length) return n; }
  return t;
}

/** Same shape as `TREES` in the world scene: abilities basic to advanced, `cycle` = default E cycle. */
export interface RosterTree { id: TraditionId; label: string; color: number; abilities: string[]; cycle: string[] }
export function rosterTrees(p: Progress = START_PROGRESS): RosterTree[] {
  const cycles = defaultCycles(p);
  return TRADITION_IDS.map((id) => ({
    id,
    label: TRADITIONS[id].name,
    color: parseInt(paletteOf(treeOf(id)[0], 'radiant')[0].slice(1), 16),
    abilities: treeOf(id).filter((s) => isUnlocked(p, s)).map((s) => s.id),
    cycle: cycles[id],
  }));
}
