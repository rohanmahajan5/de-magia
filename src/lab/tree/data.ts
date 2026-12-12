export type Kind = 'active' | 'form' | 'passive' | 'utility';

export interface Node {
  id: string;
  name: string;
  icon: string;
  kind: Kind;
  /** One short line per rank; the node is bought rank by rank. */
  ranks: [string, string, string];
}

/** A branch grows upward from its root; each node needs the one below it. */
export interface Branch {
  name: string;
  nodes: Node[];
}

export interface Tradition {
  id: 'kabbalah' | 'vedic' | 'daoist';
  name: string;
  role: string;
  item: string;
  color: string;
  color2: string;
  glyph: string;
  branches: [Branch, Branch, Branch];
}

const n = (id: string, name: string, icon: string, kind: Kind, ...ranks: [string, string, string]): Node => ({ id, name, icon, kind, ranks });

export const TRADITIONS: Tradition[] = [
  {
    id: 'kabbalah', name: 'Kabbalah', role: 'Control', item: 'Signet seal & scroll', color: '#9fd0ff', color2: '#e8f3ff', glyph: 'א',
    branches: [
      {
        name: 'Letters',
        nodes: [
          n('k-letter', 'Mother Letters', 'letter', 'active', 'Thrown letter marks a target and slows it', 'Slow is stronger', 'Mark spreads to one nearby enemy'),
          n('k-double', 'Double Letters', 'letters2', 'form', 'The letter splits to 2 targets', 'Splits to 3', 'Each split letter also slows'),
          n('k-gematria', 'Gematria', 'sum', 'passive', 'Marked enemies take +10% damage', '+20%', '+30%, and marks last longer'),
          n('k-names', 'Seventy-Two Names', 'orbit', 'form', 'Letters orbit you and mark whoever hits you', 'More letters', 'Orbiting letters also stagger'),
          n('k-name', 'The Explicit Name', 'freeze', 'active', 'Freeze everything nearby for 3 s', '4 s, wider', '5 s; frozen enemies are marked'),
        ],
      },
      {
        name: 'Seals',
        nodes: [
          n('k-seal', 'Binding Seal', 'seal', 'active', 'Ground seal roots the first enemy to step in', 'Roots longer', 'Rooted enemy cannot attack'),
          n('k-solomon', 'Seal of Solomon', 'hexagram', 'form', 'Larger seal that holds 2 enemies', 'Holds 3', 'Holds everyone inside'),
          n('k-scribe', 'Scribe', 'quill', 'passive', 'Keep 2 seals out at once', '3 seals, placed faster', '4 seals, placed instantly'),
          n('k-vessels', 'Breaking of the Vessels', 'shatter', 'active', 'Detonate every mark and seal you have out', 'Bigger blasts', 'Blasts leave new marks'),
          n('k-golem', 'Golem', 'golem', 'active', 'Raise a clay guardian that grabs one enemy', 'Tougher, grabs longer', 'Guards a spot until dismissed'),
        ],
      },
      {
        name: 'Sight',
        nodes: [
          n('k-unveil', 'Unveiling', 'eye', 'utility', 'Pulse that shows enemies and loot through walls', 'Wider, shows hidden doors', 'Shows enemy weak points'),
          n('k-wall', 'Line of Light', 'wall', 'active', 'Draw a wall that blocks shots', 'Longer; pushes enemies it crosses', 'Shots you fire through it are stronger'),
          n('k-dream', 'Dream Question', 'moon', 'utility', 'Rest to receive a clue about a named target', 'Clue shows the region', 'Clue shows the exact place'),
          n('k-kavanah', 'Kavanah', 'focus', 'passive', 'Slows, roots and freezes last 15% longer', '30% longer', '50% longer'),
          n('k-tzimtzum', 'Tzimtzum', 'vanish', 'utility', 'Withdraw from sight for 4 s while still', 'Can walk', '8 s; first hit from hiding is stronger'),
        ],
      },
    ],
  },
  {
    id: 'vedic', name: 'Vedic', role: 'Ranged', item: 'Bow & discus', color: '#ffae45', color2: '#fff0c9', glyph: 'ॐ',
    branches: [
      {
        name: 'Arrow',
        nodes: [
          n('v-arrow', 'Fire Arrow', 'arrow', 'active', 'Tap to loose, hold to draw harder', 'Burns the target', 'Full draw explodes'),
          n('v-vajra', 'Thunderbolt', 'bolt', 'form', 'The arrow pierces everything in a line', 'Stuns the first target', 'Chains to one more enemy'),
          n('v-breath', "Archer's Breath", 'steady', 'passive', 'Less spread while moving', 'No spread while moving', 'Time slows when aiming in mid-air'),
          n('v-split', 'Splitting Arrow', 'rain', 'form', 'One arrow rains on an area', 'Wider area', 'Burning ground stays for 4 s'),
          n('v-brahma', "Brahma's Missile", 'sun', 'active', 'Long charge, one enormous shot', 'Charges faster', 'Pierces walls'),
        ],
      },
      {
        name: 'Discus',
        nodes: [
          n('v-discus', 'Discus of Good Sight', 'discus', 'active', 'Thrown disc curves through a target and returns', 'Hits on the way back', 'Catch it to throw again at once'),
          n('v-bounce', 'Seeking Discus', 'bounce', 'form', 'The disc bounces to 2 more enemies', '4 more', 'Each bounce hits harder'),
          n('v-mantra', 'Mantra', 'chant', 'passive', 'Charged shots charge 15% faster', '30% faster', '45% faster, and keep charge while rolling'),
          n('v-noose', 'Serpent Noose', 'noose', 'active', 'An arrow that binds one target in place', 'Binds longer', 'Bound target pulls in nearby enemies'),
          n('v-sleep', 'Arrow of Sleep', 'sleep', 'utility', 'Puts an unaware target to sleep, unharmed', 'Works in combat on weak enemies', 'Sleeping targets can be questioned'),
        ],
      },
      {
        name: 'Yoga',
        nodes: [
          n('v-farsight', 'Far Sight', 'bird', 'utility', 'Leave your body to scout and tag enemies', 'Tags show through walls', 'Can mark one target for bonus damage'),
          n('v-prana', 'Breath Control', 'lotus', 'utility', 'Restore 25% health, long cooldown', '35%', '50%, and clears burning and poison'),
          n('v-tapas', 'Tapas', 'flame', 'passive', '+10% ranged damage', '+20%, resist fire', '+30%; headshots refund energy'),
          n('v-light', 'Light Body', 'feather', 'utility', 'Higher jump, softer landings', 'No fall damage', 'Glide by holding jump'),
          n('v-thirdeye', 'Third Eye', 'eye3', 'passive', 'Time slows for 3 s when you are spotted', '5 s', '5 s; aimed shots lock to the head'),
        ],
      },
    ],
  },
  {
    id: 'daoist', name: 'Daoist', role: 'Close range', item: 'Straight sword & talismans', color: '#74e3b2', color2: '#eafff5', glyph: '道',
    branches: [
      {
        name: 'Sword',
        nodes: [
          n('d-cut', 'Talisman Cut', 'sword', 'active', 'Sword strike whose edge reaches a little further', 'Reaches further', 'Third hit of a combo sends a wave'),
          n('d-finger', 'Sword Finger', 'thrust', 'form', 'A thrust of energy from two fingers', 'Breaks a raised guard', 'Passes through to a second enemy'),
          n('d-heart', 'Sword Heart', 'heart', 'passive', '+10% melee damage', '+20%, stronger combo finishers', '+30%; perfect parries refund energy'),
          n('d-thunder', 'Five Thunders', 'thunder', 'active', 'Charge the blade; next 3 hits arc lightning', 'Next 5 hits', 'Arcs stun'),
          n('d-flying', 'Flying Sword', 'flysword', 'form', 'The blade leaves your hand and strikes around you', 'Lasts longer', 'You can fight bare-handed meanwhile'),
        ],
      },
      {
        name: 'Body',
        nodes: [
          n('d-palm', 'Breath Palm', 'palm', 'active', 'Palm strike that staggers and shoves', 'Shoves further', 'Shoved enemies knock others down'),
          n('d-push', 'Pushing Hands', 'yinyang', 'form', 'Turn a blocked attack into a throw', 'Wider timing', 'Thrown enemy is stunned'),
          n('d-iron', 'Iron Shirt', 'armor', 'passive', '+15% armour', '+30%, harder to stagger', '+45%; attackers sometimes stagger'),
          n('d-dipper', 'Pacing the Dipper', 'steps', 'active', 'Chain of 3 dashes, cutting each enemy passed', '5 dashes', '7 dashes; untouchable while dashing'),
          n('d-elixir', 'Golden Elixir', 'elixir', 'active', 'Short empowered state: faster and stronger', 'Lasts longer', 'Hits heal you'),
        ],
      },
      {
        name: 'Lightness',
        nodes: [
          n('d-light', 'Lightness Step', 'wind', 'utility', 'Rolls go further', 'Run a few steps up walls', 'Run across water'),
          n('d-servant', 'Paper Servant', 'paper', 'utility', 'A paper figure distracts guards', 'Lasts longer', 'It can carry a talisman that bursts'),
          n('d-embryo', 'Embryonic Breathing', 'breath', 'passive', 'Energy returns faster while standing still', 'Also while walking', 'Health returns slowly out of combat'),
          n('d-fate', 'Fate Reading', 'trigram', 'utility', "Read a named target: shows its strength", 'Shows its weakness', 'Shows its routine and guards'),
          n('d-ride', 'Riding the Wind', 'cloud', 'utility', 'Short glide from any height', 'Long glide', 'Attack from a glide for a heavy strike'),
        ],
      },
    ],
  },
];

/** Always available, outside the trees (Odyssey keeps its baseline abilities in a separate row too). */
export const BASELINE: { name: string; icon: string }[] = [
  { name: 'Dodge & Parry', icon: 'parry' },
  { name: 'Lock On', icon: 'focus' },
  { name: 'Meditate (pass time)', icon: 'lotus' },
  { name: 'Takedown', icon: 'dagger' },
  { name: 'Switch Tradition', icon: 'cycle' },
];

/** Skill points per rank, as in Odyssey: first rank is cheap, later ranks cost more. */
export const RANK_COST = [1, 2, 3];
