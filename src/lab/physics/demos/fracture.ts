import * as THREE from 'three';
import type { DestructibleMesh } from '@dgreenheck/three-pinata';
import { buildStage, pbr, type DemoDef } from '../common';
import { Fx } from '../fx';
import { G, hullShape, initRapier, Phys, RAPIER } from '../phys';
import { columnGeometry, loadProp } from '../props';
import { DebrisPool, destructible, shatter } from '../shatter';

interface Target {
  mesh: DestructibleMesh;
  body: RAPIER.RigidBody;
  color: number;
}

export const fracture: DemoDef = {
  id: 'fracture',
  group: 'Destruction',
  title: 'Runtime Voronoi fracture',
  tag: 'three-pinata + Rapier convex hulls',
  blurb:
    'Nothing here is pre-cut. Clicking a prop runs three-pinata\'s Voronoi fracture on its real mesh at that moment, biased toward the impact point, and every fragment becomes a Rapier convex-hull body. Works on Three.js primitives and on scanned Poly Haven props (bust, vase, barrel). Fragments can be clicked again to break further.',
  keys: 'Click a prop or a fragment to break it · Space: break everything · R: reset',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const pool = new DebrisPool(phys);
    pool.lifetime = 40;
    const opt = { fragments: 28, method: 'voronoi' as 'voronoi' | 'simple', mode: '3D' as '3D' | '2.5D', impactBias: true, force: 5, refracture: true, debug: false };
    const g = ctx.gui;
    g.add(opt, 'fragments', 4, 120, 1);
    g.add(opt, 'method', ['voronoi', 'simple']);
    g.add(opt, 'mode', ['3D', '2.5D']).name('voronoi mode');
    g.add(opt, 'impactBias').name('denser near impact');
    g.add(opt, 'force', 0, 15).name('burst speed');
    g.add(opt, 'refracture').name('re-break fragments');
    g.add(opt, 'debug').name('show colliders');

    const marble = pbr('marble_01', 1);
    const marbleIn = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.95 });
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    const sandIn = new THREE.MeshStandardMaterial({ color: 0xd9b98a, roughness: 1 });
    const crystal = new THREE.MeshPhysicalMaterial({ color: 0xffc94d, emissive: 0xff9a1f, emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 });
    const crystalIn = new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffb43a, emissiveIntensity: 0.9, roughness: 0.4 });
    const bust = await loadProp('marble_bust_01', 2.6);
    const vase = await loadProp('antique_ceramic_vase_01', 2.2);
    const barrel = await loadProp('wine_barrel_01', 1.1);
    const clay = new THREE.MeshStandardMaterial({ color: 0xc98f6a, roughness: 1 });
    const wood = new THREE.MeshStandardMaterial({ color: 0xb98652, roughness: 1 });

    let targets: Target[] = [];
    let last = 'none yet';
    const build = (): void => {
      for (const t of targets) {
        phys.remove(t.body);
        t.mesh.removeFromParent();
      }
      pool.clear();
      targets = [];
      const add = (geo: THREE.BufferGeometry, outer: THREE.Material, inner: THREE.Material, x: number, y: number, z: number, color: number): void => {
        const mesh = destructible(geo, outer, inner, x, y, z);
        scene.add(mesh);
        const body = phys.add(mesh, hullShape(geo)!, { type: 'fixed', member: G.PROP });
        targets.push({ mesh, body, color });
      };
      add(columnGeometry(0.5, 4.2, 24), marble, marbleIn, -5, 2.1, 0, 0xffffff);
      add(bust.geometry, bust.material, marbleIn, -2.5, bust.size.y / 2, 0, 0xffffff);
      add(vase.geometry, vase.material, clay, -0.3, vase.size.y / 2, 0, 0xffc38a);
      add(barrel.geometry, barrel.material, wood, 1.7, barrel.size.y / 2, 0, 0xffd9a0);
      add(new THREE.BoxGeometry(3, 2.4, 0.35), sand, sandIn, 4.6, 1.2, 0, 0xffe2b0);
      // Geo-construct style crystal: bright, gold, geometric.
      add(new THREE.CylinderGeometry(0, 0.75, 2.6, 6, 1, false), crystal, crystalIn, 0.8, 1.3, -3.2, 0xffc94d);
    };
    build();

    const breakIt = (mesh: DestructibleMesh, color: number, impact?: THREE.Vector3, dir?: THREE.Vector3, count = opt.fragments): void => {
      const centre = mesh.getWorldPosition(new THREE.Vector3());
      const res = shatter(phys, scene, mesh, { count, method: opt.method, mode: opt.mode, impact: opt.impactBias ? impact : undefined, impactRadius: 0.6 });
      if (!res.pieces.length) {
        last = 'fracture failed (mesh not watertight?)';
        return;
      }
      mesh.removeFromParent();
      const from = impact ?? centre;
      for (const p of res.pieces) {
        (p.mesh.userData as { color?: number }).color = color;
        const d = p.mesh.position.clone().sub(from);
        const k = opt.force / (1 + d.length() * 1.5);
        d.normalize().multiplyScalar(k);
        if (dir) d.addScaledVector(dir, k * 0.8);
        d.y += k * 0.35;
        p.body.setLinvel(d, true);
        p.body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
      }
      pool.add(res.pieces);
      last = `${res.pieces.length} fragments in ${res.ms.toFixed(1)} ms`;
      fx.burst(from, color, 1);
    };

    const ray = new THREE.Raycaster();
    ctx.onClick((r) => {
      ray.set(r.origin, r.direction);
      const meshes: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if ((o as DestructibleMesh).fracture && o.parent === scene) meshes.push(o);
      });
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return;
      const mesh = hit.object as DestructibleMesh;
      const i = targets.findIndex((t) => t.mesh === mesh);
      if (i >= 0) {
        const [t] = targets.splice(i, 1);
        phys.remove(t.body, false);
        breakIt(mesh, t.color, hit.point, r.direction);
      } else if (opt.refracture) {
        const body = [...pieceBodies()].find((b) => b.mesh === mesh);
        if (!body) return;
        const piece = pool.take(body.body);
        if (!piece) return;
        phys.remove(piece.body, false);
        breakIt(mesh, (mesh.userData as { color?: number }).color ?? 0xffffff, hit.point, r.direction, Math.max(4, Math.round(opt.fragments / 4)));
      }
    });
    function* pieceBodies(): Generator<{ mesh: THREE.Object3D; body: RAPIER.RigidBody }> {
      const list: { mesh: THREE.Object3D; body: RAPIER.RigidBody }[] = [];
      phys.forEachPair((mesh, body) => list.push({ mesh, body }));
      yield* list;
    }
    ctx.onKey((code) => {
      if (code === 'KeyR') build();
      if (code === 'Space') {
        const all = targets;
        targets = [];
        for (const t of all) {
          phys.remove(t.body, false);
          breakIt(t.mesh, t.color);
        }
      }
    });
    camera.position.set(0.5, 3.6, 10.5);
    controls.target.set(0, 1.3, -0.5);

    return {
      update(dt) {
        phys.showDebug = opt.debug;
        phys.step(dt);
        pool.update(dt);
        fx.update(dt);
        ctx.hud([...phys.hudLines(), `last break   ${last}`, `debris       ${pool.count}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
