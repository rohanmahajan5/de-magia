import type { DemoDef } from '../common';
import { addon } from './addon';
import { character } from './character';
import { debris } from './debris';
import { engines } from './engines';
import { fracture } from './fracture';
import { jiggle } from './jiggle';
import { knockback } from './knockback';
import { prefracture } from './prefracture';
import { projectiles } from './projectiles';
import { ragdoll } from './ragdoll';

export const DEMOS: DemoDef[] = [character, ragdoll, knockback, projectiles, fracture, prefracture, debris, jiggle, ...engines, addon];
