import * as THREE from 'three';
import { WiggleBone } from 'wiggle';
import { WiggleBone as WiggleSpringBone } from 'wiggle/spring';
import { buildChainGarment, ChainDebug, type ChainGarment } from '../chains';
import type { Ctx, Technique } from '../garments';

/**
 * "wiggle" (wiggle.three.tools): each bone lags behind its rest position. No gravity, no colliders, no wind.
 * `spring` picks the wiggle/spring variant (overshooting spring) instead of the basic lerp lag.
 */
export function createWiggle(spring: boolean) {
  return async (ctx: Ctx): Promise<Technique> => {
    const { rig, scene, env } = ctx;
    const garments: ChainGarment[] = ctx.sheets.map((s) => buildChainGarment(rig, scene, s));
    rig.root.updateMatrixWorld(true);
    const wiggles: { w: WiggleBone | WiggleSpringBone; limp: number }[] = [];
    for (const g of garments) for (const chain of g.chains) for (let j = 1; j < chain.length; j++) {
      const bone = chain[j];
      // WiggleBone wraps the bone in `bone.clone()`, which would deep-copy the whole sub-chain: make it shallow.
      (bone as any).clone = () => new THREE.Bone().copy(bone, false);
      const w = spring
        ? new WiggleSpringBone(bone, { stiffness: env.params.stiffness, damping: env.params.damping })
        : new WiggleBone(bone, { velocity: env.params.velocity });
      delete (bone as any).clone;
      wiggles.push({ w, limp: g.sheet.limp });
    }
    const debug = new ChainDebug(scene, garments);
    let acc = 0;
    return {
      update(dt) {
        // wiggle ignores steps under 6 ms, so bank small steps (slow motion) until they add up.
        acc += dt;
        if (acc < 0.0065) return;
        dt = acc; acc = 0;
        for (const { w, limp } of wiggles) {
          if (!spring) (w as WiggleBone).options.velocity = env.params.velocity * (1.6 - limp);
          w.update(dt);
        }
        debug.update();
      },
      tip(id, out) {
        const g = garments.find((x) => x.sheet.id === id);
        if (!g) return false;
        const ch = g.chains[g.chains.length >> 1];
        ch[ch.length - 1].getWorldPosition(out);
        return true;
      },
      setDebug(on) { debug.lines.visible = on; },
      info: () => `${wiggles.length} wiggle bones, no colliders`,
      dispose() { for (const g of garments) g.dispose(); debug.dispose(); },
    };
  };
}
export const wiggleParams = { velocity: 0.25 };
export const wiggleSpringParams = { stiffness: 320, damping: 14 };
