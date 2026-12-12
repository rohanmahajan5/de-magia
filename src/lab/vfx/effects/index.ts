import type { EffectDef } from '../core/types';
import { projectile } from './projectile';
import { charge } from './charge';
import { impact } from './impact';
import { slash } from './slash';
import { shockwave } from './shockwave';
import { beam } from './beam';
import { lightning } from './lightning';
import { sigilDaoist, sigilKabbalah, sigilVedic } from './sigil';
import { shield } from './shield';
import { aura } from './aura';
import { dissolve } from './dissolve';
import { phalanx } from './phalanx';
import { distortion } from './distortion';
import { ambient, fog, godrays } from './atmosphere';
import { SPELL_EFFECTS } from './spells';

export const EFFECTS: EffectDef[] = [
  projectile, charge, impact, slash, shockwave, beam, lightning,
  sigilKabbalah, sigilVedic, sigilDaoist,
  shield, aura,
  phalanx, dissolve,
  distortion,
  fog, ambient, godrays,
  ...SPELL_EFFECTS,
];

export { createProjectile } from './projectile';
export { createCharge } from './charge';
export { createImpact } from './impact';
export { createSlash } from './slash';
export { createShockwave } from './shockwave';
export { createBeam } from './beam';
export { createLightning } from './lightning';
export { createSigil } from './sigil';
export { createShield } from './shield';
export { createAura } from './aura';
export { createDissolve, patchDissolve } from './dissolve';
export { createPhalanx } from './phalanx';
export { createDistortion } from './distortion';
export { createFog, createAmbient, createGodRays } from './atmosphere';
