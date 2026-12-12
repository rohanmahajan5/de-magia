import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { aimChain, buildChainGarment, ChainDebug, type ChainGarment } from '../chains';
import type { Ctx, Technique } from '../garments';

let ready: Promise<void> | null = null;

/**
 * Rapier rigid-body chains: one small ball per joint, spherical joints down each chain, rope joints
 * across neighbouring chains, kinematic capsules for the body. The bones are aimed at the balls.
 * Rapier has no cloth/soft-body solver, so this is the "use the gameplay physics engine" route.
 */
export async function createRapier(ctx: Ctx): Promise<Technique> {
  await (ready ??= RAPIER.init());
  const { rig, scene, env } = ctx;
  const p = env.params;
  const world = new RAPIER.World({ x: 0, y: -9.81 * p.gravityScale, z: 0 });
  world.integrationParameters.numSolverIterations = Math.round(p.iterations);
  const garments: ChainGarment[] = ctx.sheets.map((s) => buildChainGarment(rig, scene, s));
  rig.root.updateMatrixWorld(true);

  const BODY = (0x0001 << 16) | 0x0002, CLOTH = (0x0002 << 16) | 0x0001;
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), q = new THREE.Quaternion(), mid = new THREE.Vector3();
  const caps = rig.capsules.map((c) => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(RAPIER.ColliderDesc.capsule(c.a.distanceTo(c.b) / 2, c.radius).setCollisionGroups(BODY).setFriction(0.1), body);
    return { body, c };
  });
  const placeCaps = (teleport: boolean) => {
    for (const { body, c } of caps) {
      d.subVectors(c.wb, c.wa);
      if (d.lengthSq() < 1e-8) d.set(0, 1, 0);
      q.setFromUnitVectors(up, d.normalize());
      mid.addVectors(c.wa, c.wb).multiplyScalar(0.5);
      if (teleport) { body.setTranslation(mid, true); body.setRotation(q, true); }
      else { body.setNextKinematicTranslation(mid); body.setNextKinematicRotation(q); }
    }
  };
  placeCaps(true);

  interface Chain { g: ChainGarment; c: number; bodies: RAPIER.RigidBody[]; points: THREE.Vector3[] }
  const chains: Chain[] = [];
  const t = new THREE.Vector3();
  let nBodies = 0, nJoints = 0;
  for (const g of garments) {
    const first = chains.length;
    g.chains.forEach((_, c) => {
      const pts = g.restPoints[c].map((r) => rig.restToWorld(g.sheet.anchor, r, new THREE.Vector3()));
      const bodies = pts.map((pt, j) => {
        const desc = j === 0 ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic().setLinearDamping(p.damping).setAngularDamping(2).setCcdEnabled(true);
        const body = world.createRigidBody(desc.setTranslation(pt.x, pt.y, pt.z));
        if (j > 0) world.createCollider(RAPIER.ColliderDesc.ball(0.022).setMass(0.02).setCollisionGroups(CLOTH).setFriction(0.1), body);
        nBodies++;
        return body;
      });
      for (let j = 1; j < bodies.length; j++) {
        t.subVectors(pts[j - 1], pts[j]);
        world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: t.x, y: t.y, z: t.z }), bodies[j - 1], bodies[j], true);
        nJoints++;
      }
      chains.push({ g, c, bodies, points: pts });
    });
    for (let c = first; c + 1 < chains.length; c++) {
      const a = chains[c], b = chains[c + 1];
      for (let j = 1; j < a.bodies.length; j++) {
        const len = a.points[j].distanceTo(b.points[j]) * 1.03;
        world.createImpulseJoint(RAPIER.JointData.rope(len, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), a.bodies[j], b.bodies[j], true);
        nJoints++;
      }
    }
  }
  const debug = new ChainDebug(scene, garments);

  return {
    update(dt) {
      if (dt <= 0) return;
      dt = Math.min(dt, 1 / 30);
      placeCaps(false);
      for (const ch of chains) {
        rig.restToWorld(ch.g.sheet.anchor, ch.g.restPoints[ch.c][0], t);
        ch.bodies[0].setNextKinematicTranslation(t);
        for (let j = 1; j < ch.bodies.length; j++) {
          const b = ch.bodies[j], v = b.linvel(), k = p.drag * b.mass() * ch.g.sheet.limp;
          b.resetForces(true);
          b.addForce({ x: (env.wind.x - v.x) * k, y: (env.wind.y - v.y) * k, z: (env.wind.z - v.z) * k }, true);
        }
      }
      const steps = Math.max(1, Math.round(p.substeps));
      world.timestep = dt / steps;
      // Kinematic targets are consumed by the first step; later substeps just let the solver settle.
      for (let s = 0; s < steps; s++) world.step();
      for (const ch of chains) {
        ch.bodies.forEach((b, j) => { const x = b.translation(); ch.points[j].set(x.x, x.y, x.z); });
        aimChain(ch.g, ch.c, ch.points);
      }
      debug.update();
    },
    tip(id, out) {
      const ch = chains.find((x) => x.g.sheet.id === id);
      if (!ch) return false;
      out.copy(ch.points[ch.points.length - 1]);
      return true;
    },
    setDebug(on) { debug.lines.visible = on; },
    info: () => `${nBodies} rigid bodies, ${nJoints} joints, ${caps.length} capsules`,
    dispose() { world.free(); for (const g of garments) g.dispose(); debug.dispose(); },
  };
}
export const rapierParams = { gravityScale: 1, damping: 0.4, drag: 2.5, iterations: 8, substeps: 2 };
