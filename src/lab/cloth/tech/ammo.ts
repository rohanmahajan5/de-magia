import * as THREE from 'three';
import ammoJsUrl from 'three/examples/jsm/libs/ammo.wasm.js?url';
import ammoWasmUrl from 'three/examples/jsm/libs/ammo.wasm.wasm?url';
import { ParticleLayout } from '../particles';
import type { Ctx, Technique } from '../garments';

let ammoPromise: Promise<any> | null = null;
function loadAmmo(): Promise<any> {
  ammoPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = ammoJsUrl;
    s.onload = () => (window as any).Ammo({ locateFile: () => ammoWasmUrl }).then(resolve, reject);
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return ammoPromise;
}

/**
 * Bullet soft bodies through ammo.js (the build that ships inside three/examples/jsm/libs), set up like
 * three.js' physics_ammo_cloth example. Body colliders are kinematic spheres sampled along the capsules.
 */
export async function createAmmo(ctx: Ctx): Promise<Technique> {
  const A = await loadAmmo();
  const { rig, env } = ctx;
  const L = new ParticleLayout(ctx);
  const cfg = new A.btSoftBodyRigidBodyCollisionConfiguration();
  const dispatcher = new A.btCollisionDispatcher(cfg);
  const broadphase = new A.btDbvtBroadphase();
  const solver = new A.btSequentialImpulseConstraintSolver();
  const softSolver = new A.btDefaultSoftBodySolver();
  const world = new A.btSoftRigidDynamicsWorld(dispatcher, broadphase, solver, cfg, softSolver);
  const g = new A.btVector3(0, -9.8, 0);
  world.setGravity(g);
  world.getWorldInfo().set_m_gravity(g);
  const helpers = new A.btSoftBodyHelpers();
  const p = env.params;

  const bodies: { body: any; nodes: any; si: number; nodeMass: number }[] = [];
  L.sheets.forEach((s, si) => {
    const o = L.offsets[si], count = s.nu * s.nv;
    const verts = Array.from(L.pos.subarray(o * 3, (o + count) * 3));
    const index = L.meshes[si].geometry.getIndex()!;
    const body = helpers.CreateFromTriMesh(world.getWorldInfo(), verts, Array.from(index.array), index.count / 3, true);
    const c = body.get_m_cfg();
    c.set_viterations(8);
    c.set_piterations(Math.round(p.iterations));
    c.set_collisions(0x01);
    c.set_kDF(0.2);
    c.set_kDP(p.damping);
    c.set_kDG(p.drag);
    c.set_kLF(p.lift);
    c.set_kCHR(1); c.set_kKHR(1);
    const mat = body.get_m_materials().at(0);
    mat.set_m_kLST(p.stretch);
    mat.set_m_kAST(p.stretch);
    body.generateBendingConstraints(2, mat);
    const mass = 0.0012 * count;
    body.setTotalMass(mass, false);
    A.castObject(body, A.btCollisionObject).getCollisionShape().setMargin(0.018);
    for (let i = 0; i < s.nu; i++) body.setMass(i, 0);
    body.setActivationState(4);
    world.addSoftBody(body, 1, -1);
    bodies.push({ body, nodes: body.get_m_nodes(), si, nodeMass: mass / count });
  });

  const tr = new A.btTransform();
  tr.setIdentity();
  const zero = new A.btVector3(0, 0, 0), tmp = new A.btVector3(0, 0, 0);
  const spheres = rig.spheres.map((s) => {
    const shape = new A.btSphereShape(s.radius);
    tr.setOrigin(new A.btVector3(s.world.x, s.world.y, s.world.z));
    const ms = new A.btDefaultMotionState(tr);
    const body = new A.btRigidBody(new A.btRigidBodyConstructionInfo(0, ms, shape, zero));
    body.setCollisionFlags(body.getCollisionFlags() | 2);
    body.setActivationState(4);
    world.addRigidBody(body);
    return { body, sample: s, prev: s.world.clone() };
  });

  const pinPrev = new Float32Array(L.count * 3), pinNow = new Float32Array(L.count * 3);
  const t = new THREE.Vector3();
  for (let k = 0; k < L.count; k++) if (L.pinned[k]) L.pinTarget(k, t).toArray(pinNow, k * 3);

  return {
    update(dt) {
      if (dt <= 0) return;
      dt = Math.min(dt, 1 / 30);
      pinPrev.set(pinNow);
      for (let k = 0; k < L.count; k++) if (L.pinned[k]) L.pinTarget(k, t).toArray(pinNow, k * 3);
      const steps = Math.max(1, Math.round(p.substeps));
      for (let s = 1; s <= steps; s++) {
        const a = s / steps;
        for (const sp of spheres) {
          t.lerpVectors(sp.prev, sp.sample.world, a);
          tmp.setValue(t.x, t.y, t.z);
          tr.setOrigin(tmp);
          sp.body.setWorldTransform(tr);
          sp.body.getMotionState().setWorldTransform(tr);
        }
        for (const b of bodies) {
          const sh = L.sheets[b.si], o = L.offsets[b.si];
          for (let i = 0; i < sh.nu; i++) {
            const q = (o + i) * 3;
            b.nodes.at(i).get_m_x().setValue(
              pinPrev[q] + (pinNow[q] - pinPrev[q]) * a,
              pinPrev[q + 1] + (pinNow[q + 1] - pinPrev[q + 1]) * a,
              pinPrev[q + 2] + (pinNow[q + 2] - pinPrev[q + 2]) * a,
            );
          }
          const k = p.windGain * b.nodeMass;
          tmp.setValue(env.wind.x * k, env.wind.y * k, env.wind.z * k);
          b.body.addForce(tmp);
        }
        world.stepSimulation(dt / steps, 0);
      }
      for (const sp of spheres) sp.prev.copy(sp.sample.world);
      for (const b of bodies) {
        const sh = L.sheets[b.si], o = L.offsets[b.si], count = sh.nu * sh.nv;
        for (let i = 0; i < count; i++) {
          const x = b.nodes.at(i).get_m_x(), q = (o + i) * 3;
          L.pos[q] = x.x(); L.pos[q + 1] = x.y(); L.pos[q + 2] = x.z();
        }
      }
      L.sync();
    },
    tip: (id, out) => L.tip(id, out),
    setDebug: (on) => L.setDebug(on),
    info: () => `${L.count} soft-body nodes, ${spheres.length} kinematic spheres`,
    dispose() {
      for (const b of bodies) { world.removeSoftBody(b.body); A.destroy(b.body); }
      for (const s of spheres) { world.removeRigidBody(s.body); A.destroy(s.body); }
      A.destroy(world); A.destroy(softSolver); A.destroy(solver); A.destroy(broadphase); A.destroy(dispatcher); A.destroy(cfg);
      L.dispose();
    },
  };
}
export const ammoParams = { stretch: 0.9, damping: 0.01, drag: 0.02, lift: 0.04, iterations: 12, substeps: 3, windGain: 1.5 };
