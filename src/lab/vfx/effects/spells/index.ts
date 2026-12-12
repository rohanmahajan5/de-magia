import type { EffectDef } from '../../core/types';
import { spellLash, spellLetters, spellName, spellVessel, spellKav } from './kabbalah';
import { spellAgni, spellBrahmastra, spellChakra, spellKundalini, spellVajra } from './vedic';
import { spellDipper, spellFu, spellJindan, spellPalm, spellWulei } from './daoist';

export * from './kit';
/** The fifteen castable spell effects used by the roster in src/lab/spells/roster.ts. */
export const SPELL_EFFECTS: EffectDef[] = [
  spellLetters, spellLash, spellKav, spellVessel, spellName,
  spellAgni, spellVajra, spellChakra, spellKundalini, spellBrahmastra,
  spellFu, spellPalm, spellDipper, spellWulei, spellJindan,
];
