import { elementalBurst } from './elementalBurst';
import { erdtreeGold } from './erdtreeGold';
import { glintstoneNight } from './glintstoneNight';
import { inkWash } from './inkWash';
import { teyvatCel } from './teyvatCel';
import type { RenderStyle } from './types';

export * from './types';
export { elementalBurst, erdtreeGold, glintstoneNight, inkWash, teyvatCel };

/** Every style in the gallery, in display order. */
export const STYLES: RenderStyle[] = [teyvatCel, elementalBurst, erdtreeGold, glintstoneNight, inkWash];
