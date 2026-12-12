import * as THREE from 'three';
import {
  VRMSpringBoneManager, VRMSpringBoneJoint, VRMSpringBoneCollider, VRMSpringBoneColliderShapeCapsule,
  type VRMSpringBoneColliderGroup,
} from '@pixiv/three-vrm';
import { buildChainGarment, ChainDebug, type ChainGarment } from '../chains';
import type { Ctx, Technique } from '../garments';

/** three-vrm spring bones (VRMC_springBone solver) on procedurally built bone chains. */
export async function createSpringBone(ctx: Ctx): Promise<Technique> {
  const { rig, scene, env } = ctx;
  const manager = new VRMSpringBoneManager();
  const colliders: VRMSpringBoneCollider[] = [];
  for (const c of rig.capsules) {
    const col = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeCapsule({ offset: c.a.clone(), tail: c.b.clone(), radius: c.radius }));
    c.bone.add(col);
    colliders.push(col);
  }
  const group: VRMSpringBoneColliderGroup = { colliders, name: 'body' };
  const garments: ChainGarment[] = ctx.sheets.map((s) => buildChainGarment(rig, scene, s));
  const joints: { joint: VRMSpringBoneJoint; limp: number }[] = [];
  for (const g of garments) {
    for (const chain of g.chains) {
      for (let j = 0; j < chain.length - 1; j++) {
        const joint = new VRMSpringBoneJoint(chain[j], chain[j + 1], { hitRadius: 0.025, gravityDir: new THREE.Vector3(0, -1, 0) }, [group]);
        manager.addJoint(joint);
        joints.push({ joint, limp: g.sheet.limp });
      }
    }
  }
  rig.root.updateMatrixWorld(true);
  manager.setInitState();
  manager.reset();
  const debug = new ChainDebug(scene, garments);
  const f = new THREE.Vector3();

  return {
    update(dt) {
      const p = env.params;
      for (const { joint, limp } of joints) {
        const s = joint.settings;
        s.stiffness = p.stiffness * (1.15 - limp) * 2;
        s.dragForce = p.drag;
        // VRM spring bones have no wind input: fold wind into the per-joint "gravity" vector.
        f.set(0, -p.gravity, 0).addScaledVector(env.wind, p.windGain * limp);
        s.gravityPower = f.length();
        s.gravityDir.copy(f).normalize();
      }
      manager.update(dt);
      debug.update();
    },
    tip(id, out) {
      const g = garments.find((x) => x.sheet.id === id);
      if (!g) return false;
      const ch = g.chains[g.chains.length >> 1];
      out.setFromMatrixPosition(ch[ch.length - 1].matrixWorld);
      return true;
    },
    setDebug(on) { debug.lines.visible = on; },
    info: () => `${joints.length} spring joints, ${colliders.length} capsule colliders`,
    dispose() {
      for (const c of colliders) c.removeFromParent();
      for (const g of garments) g.dispose();
      debug.dispose();
    },
  };
}
export const springBoneParams = { stiffness: 0.35, drag: 0.35, gravity: 0.55, windGain: 0.08 };
