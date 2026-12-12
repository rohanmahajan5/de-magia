import * as THREE from 'three';
import { Actor } from '../actor';
import { buildStage, pbr, type DemoDef } from '../common';
import { Fx } from '../fx';
import { G, initRapier, Phys, RAPIER } from '../phys';
import { barrelShape, block, columnGeometry, crate, loadProp, mesh } from '../props';
import { pick } from './ragdoll';

type Kind = 'stagger (light)' | 'knockback (heavy)' | 'launcher (uppercut)' | 'slam (downward)';

export const knockback: DemoDef = {
  id: 'knockback',
  group: 'Rapier',
  title: 'Knockback from hits',
  tag: 'stagger slide · launch to ragdoll · radial shockwave',
  blurb:
    'Four hit responses on the same targets. Light hits keep the target animated: flinch clip plus a decaying slide resolved by the character controller, so a wall or pillar stops it. Heavy hits hand over to the ragdoll with a launch velocity, then it gets back up. The shockwave pushes characters, crates and barrels with one radial impulse.',
  keys: 'Click a target to hit it away from the camera · 1-4 pick hit type · Space: shockwave at centre · R: reset',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    const marble = pbr('marble_01', 1);
    block(phys, scene, [12, 2.2, 0.6], [0, 1.1, -5], sand);
    for (const x of [-4, 4]) {
      const col = mesh(columnGeometry(0.4, 4), marble, x, 2, -2.2);
      scene.add(col);
      phys.add(col, RAPIER.ColliderDesc.cylinder(2, 0.42), { type: 'fixed', member: G.WORLD });
    }
    const barrel = await loadProp('wine_barrel_01');
    const props: { body: RAPIER.RigidBody; p: THREE.Vector3 }[] = [];
    for (const [x, z] of [[-2, -3.6], [-1.1, -3.9], [2.4, -3.5]] as const) {
      const b = mesh(barrel.geometry, barrel.material, x, barrel.size.y / 2, z);
      scene.add(b);
      props.push({ body: phys.add(b, barrelShape(barrel), { density: 0.3 }), p: b.position.clone() });
    }
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        const p = new THREE.Vector3(5.2 + j * 0.74, 0.36 + i * 0.72, 0.5);
        props.push({ body: crate(phys, scene, p.x, p.y, p.z, 0.7, 0.2), p });
      }

    const actors: Actor[] = [];
    const tints: [number, number][] = [[0xf5efe2, 0x3f8fe0], [0xf7d9a0, 0xd9482b], [0xcfe8d2, 0x2f9e6b], [0xe2d4f7, 0x7a4fd6]];
    for (let i = 0; i < 4; i++) actors.push(await Actor.create(phys, scene, new THREE.Vector3(-3 + i * 2, 0, 0), 0, ...tints[i]));

    const kinds: Kind[] = ['stagger (light)', 'knockback (heavy)', 'launcher (uppercut)', 'slam (downward)'];
    const opt = { kind: kinds[0] as Kind, power: 1, slowMo: false, debug: false };
    const g = ctx.gui;
    const kindCtl = g.add(opt, 'kind', kinds).name('hit type');
    g.add(opt, 'power', 0.3, 3);
    g.add(opt, 'slowMo').name('slow motion');
    g.add(opt, 'debug').name('show colliders');
    phys.preStep = () => actors.forEach((a) => a.ragdoll.preStep());

    const colors: Record<Kind, number> = { 'stagger (light)': 0xffe07a, 'knockback (heavy)': 0xff8a3d, 'launcher (uppercut)': 0x6fd6ff, 'slam (downward)': 0xb47bff };
    const hit = (a: Actor, dir: THREE.Vector3, point: THREE.Vector3): void => {
      const flat = dir.clone().setY(0).normalize();
      const p = opt.power;
      if (opt.kind === 'stagger (light)') a.stagger(flat, 7 * p, point.y > 1.4 ? 'Hit_Head' : 'Hit_Chest');
      else if (opt.kind === 'knockback (heavy)') a.launch(flat.clone().multiplyScalar(8 * p).setY(3.2 * p), point, flat.multiplyScalar(160 * p));
      else if (opt.kind === 'launcher (uppercut)') a.launch(flat.clone().multiplyScalar(1.2 * p).setY(9 * p));
      else {
        a.launch(new THREE.Vector3(0, -6 * p, 0), point, new THREE.Vector3(0, -200 * p, 0));
        fx.ring(new THREE.Vector3(point.x, 0.04, point.z), colors[opt.kind], 3);
        phys.blast(new THREE.Vector3(point.x, 0, point.z), 3, 3 * p);
      }
      fx.burst(point, colors[opt.kind], 0.8);
    };
    ctx.onClick((ray) => {
      const h = pick(phys, ray);
      if (!h) return;
      const a = actors.find((x) => x.owns(h.collider));
      if (a) hit(a, ray.direction, h.point);
    });
    ctx.onKey((code) => {
      const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (n >= 0) {
        opt.kind = kinds[n];
        kindCtl.updateDisplay();
      }
      if (code === 'KeyR') {
        actors.forEach((a) => a.reset());
        for (const { body, p } of props) {
          body.setTranslation(p, true);
          body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
      if (code === 'Space') {
        const c = new THREE.Vector3(0, 0.1, 1.6);
        for (const a of actors) {
          const d = a.position.clone().sub(c).setY(0);
          const dist = d.length();
          if (dist > 6) continue;
          const k = (1 - dist / 6) * opt.power;
          if (k < 0.45) a.stagger(d, 9 * k);
          else a.launch(d.normalize().multiplyScalar(9 * k).setY(6 * k));
        }
        phys.blast(c, 6, 7 * opt.power);
        fx.burst(c, 0xb47bff, 2.4);
        fx.ring(c, 0xffe07a, 6, 0.6);
      }
    });
    camera.position.set(0, 3.4, 10);
    controls.target.set(0, 1.1, -1);

    return {
      update(dt) {
        if (opt.slowMo) dt *= 0.2;
        phys.showDebug = opt.debug;
        actors.forEach((a) => a.update(dt));
        phys.step(dt);
        actors.forEach((a) => a.post());
        fx.update(dt);
        ctx.hud([...phys.hudLines(), `hit type     ${opt.kind}`, `states       ${actors.map((a) => a.state).join(' ')}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
