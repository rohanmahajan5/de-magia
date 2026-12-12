import * as THREE from 'three';
import { Actor } from '../actor';
import { buildStage, pbr, type DemoDef } from '../common';
import { Fx } from '../fx';
import { G, groups, initRapier, Phys, RAPIER } from '../phys';
import { block, crate, stairs } from '../props';

export function pick(phys: Phys, ray: THREE.Ray, filter = 0xffff): { collider: RAPIER.Collider; point: THREE.Vector3 } | null {
  const hit = phys.world.castRay(new RAPIER.Ray(ray.origin, ray.direction), 200, true, undefined, groups(0xffff, filter));
  return hit ? { collider: hit.collider, point: ray.at(hit.timeOfImpact, new THREE.Vector3()) } : null;
}

const TINTS: [number, number][] = [
  [0xf5efe2, 0x3f8fe0],
  [0xf7d9a0, 0xd9482b],
  [0xcfe8d2, 0x2f9e6b],
  [0xe2d4f7, 0x7a4fd6],
];

export const ragdoll: DemoDef = {
  id: 'ragdoll',
  group: 'Rapier',
  title: 'Ragdoll on the mannequin',
  tag: '13 capsules, hinge + ball joints, UAL rig',
  blurb:
    'Each mannequin switches from animation to a 13-body Rapier ragdoll built from its current pose (hinges at elbows/knees/ankles, ball joints with a hand-rolled cone limit elsewhere). Bodies write back into the skinned skeleton. After coming to rest it blends back to idle.',
  keys: 'Click a mannequin: hit it along the view ray · Space: shockwave · T: tip the one on the stairs · R: reset',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    stairs(phys, scene, -5, 0, 10, 0.24, 0.5, 3.4);
    block(phys, scene, [3.4, 2.4, 3], [-5, 1.2, -6.25], sand);
    block(phys, scene, [0.4, 1, 5], [5.5, 0.5, 0], sand);
    for (let i = 0; i < 3; i++) crate(phys, scene, 3.2, 0.36 + i * 0.72, -2.5, 0.7, 0.2);

    const spots: [number, number, number, number][] = [
      [-5, 2.4, -5.6, 0],
      [-1, 0, 0, 0],
      [1.2, 0, -1.5, -0.4],
      [3.2, 0, 1, -0.8],
    ];
    const actors: Actor[] = [];
    for (let i = 0; i < spots.length; i++) {
      const [x, y, z, yaw] = spots[i];
      actors.push(await Actor.create(phys, scene, new THREE.Vector3(x, y, z), yaw, ...TINTS[i]));
    }
    const idles = ['Idle_Loop', 'Idle_Torch_Loop', 'Sword_Idle', 'Idle_Talking_Loop'];
    actors.forEach((a, i) => {
      a.idle = idles[i];
      a.man.play(a.idle, 0);
    });

    const opt = { force: 9, autoGetUp: true, selfCollide: false, debug: false, slowMo: false };
    const g = ctx.gui;
    g.add(opt, 'force', 2, 25).name('hit speed m/s');
    g.add(opt, 'autoGetUp').onChange((v: boolean) => actors.forEach((a) => (a.autoGetUp = v)));
    g.add(opt, 'selfCollide').name('limbs self-collide').onChange((v: boolean) => actors.forEach((a) => (a.ragdoll.selfCollide = v)));
    g.add(opt, 'slowMo').name('slow motion');
    g.add(opt, 'debug').name('show colliders');
    phys.preStep = () => actors.forEach((a) => a.ragdoll.preStep());

    ctx.onClick((ray) => {
      const hit = pick(phys, ray);
      if (!hit) return;
      const a = actors.find((x) => x.owns(hit.collider));
      if (!a) return;
      const dir = ray.direction.clone().setY(Math.max(ray.direction.y, 0) + 0.25).normalize();
      a.launch(dir.clone().multiplyScalar(opt.force * 0.45), hit.point, dir.multiplyScalar(opt.force * 9));
      fx.burst(hit.point, 0xffd35a, 0.7);
    });
    ctx.onKey((code) => {
      if (code === 'KeyR') actors.forEach((a) => a.reset());
      if (code === 'KeyT') actors[0].launch(new THREE.Vector3(0, 0.5, 2.6));
      if (code === 'Space') {
        const c = new THREE.Vector3(1, 0.2, 0);
        for (const a of actors) {
          const d = a.position.clone().sub(c);
          if (d.length() > 7) continue;
          a.launch(d.setY(0).normalize().multiplyScalar(3.2).setY(4.2));
        }
        phys.blast(c, 7, 6);
        fx.burst(c, 0xb47bff, 2.2);
      }
    });
    camera.position.set(4, 3.6, 9.5);
    controls.target.set(-0.5, 1.1, -1.5);

    return {
      update(dt) {
        if (opt.slowMo) dt *= 0.2;
        phys.showDebug = opt.debug;
        actors.forEach((a) => a.update(dt));
        phys.step(dt);
        actors.forEach((a) => a.post());
        fx.update(dt);
        ctx.hud([...phys.hudLines(), `states       ${actors.map((a) => a.state).join(' ')}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
