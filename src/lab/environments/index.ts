import { kabbalah } from './kabbalah';
import { vedic } from './vedic';
import { daoist } from './daoist';
import type { EnvironmentDef } from './types';

export * from './types';
export { loadEnvironment, environmentAssetUrl } from './loader';
export { kabbalah, vedic, daoist };

/** Every arena, in display order. `loadEnvironment(ENVIRONMENTS[i], renderer)` gives a ready-to-add instance. */
export const ENVIRONMENTS: EnvironmentDef[] = [kabbalah, vedic, daoist];
