import * as THREE from 'three';
import { buildStage, glowMaterial, pbr, rng, type DemoDef } from '../common';
import { Fx, glowSprite } from '../fx';
import { G, groups, hullShape, initRapier, Phys, RAPIER, v3 } from '../phys';
import { mesh } from '../props';

/** Many bodies drawn with one InstancedMesh. */
class Swarm {
  bodies: RAPIER.RigidBody[] = [];
  scales: number[] = [];
  ages: number[] = [];
  im: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number) {
    this.im = new THREE.InstancedMesh(geo, mat, cap);
    this.im.count = 0;
    this.im.castShadow = true;
    this.im.receiveShadow = true;
    this.im.frustumCulled = false;
    scene.add(this.im);
  }

  add(body: RAPIER.RigidBody, scale = 1, color?: THREE.Color): boolean {
    if (this.bodies.length >= this.cap) return false;
    if (color) this.im.setColorAt(this.bodies.length, color);
    this.bodies.push(body);
    this.scales.push(scale);
    this.ages.push(0);
    return true;
  }

  removeAt(world: RAPIER.World, i: number): void {
    world.removeRigidBody(this.bodies[i]);
    const last = this.bodies.length - 1;
    if (this.im.instanceColor) {
      const c = new THREE.Color();
      this.im.getColorAt(last, c);
      this.im.setColorAt(i, c);
    }
    this.bodies[i] = this.bodies[last];
    this.scales[i] = this.scales[last];
    this.ages[i] = this.ages[last];
    this.bodies.pop();
    this.scales.pop();
    this.ages.pop();
  }

  clear(world: RAPIER.World): void {
    for (const b of this.bodies) world.removeRigidBody(b);
    this.bodies = [];
    this.scales = [];
    this.ages = [];
  }

  sync(): void {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      const t = b.translation();
      const r = b.rotation();
      this.m.compose(this.p.set(t.x, t.y, t.z), this.q.set(r.x, r.y, r.z, r.w), this.s.setScalar(this.scales[i]));
      this.im.setMatrixAt(i, this.m);
    }
    this.im.count = n;
    this.im.instanceMatrix.needsUpdate = true;
    if (this.im.instanceColor) this.im.instanceColor.needsUpdate = true;
  }
}

export const debris: DemoDef = {
  id: 'debris',
  group: 'Destruction',
  title: 'Debris budget',
  tag: 'instanced bricks + rubble, sleeping, collision filters, despawn',
  blurb:
    'How much loose debris Rapier carries in a browser tab. Brick walls and convex rubble are drawn with InstancedMesh; the options that decide the frame budget are exposed: rubble-vs-rubble contacts on or off, sleeping, and a lifetime after which rubble is removed. Watch the step time in the bottom-left.',
  keys: 'Click: throw a boulder · Space: rubble burst at the centre · B: shockwave · R: rebuild',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const opt = { walls: 3, rows: 14, cols: 16, burst: 250, rubbleSelfCollide: true, lifetime: 20, boulderSpeed: 35, debug: false };
    const g = ctx.gui;
    g.add(opt, 'walls', 1, 6, 1).onFinishChange(() => build());
    g.add(opt, 'rows', 4, 24, 1).onFinishChange(() => build());
    g.add(opt, 'cols', 4, 30, 1).onFinishChange(() => build());
    g.add(opt, 'burst', 50, 800, 10).name('rubble per burst');
    g.add(opt, 'rubbleSelfCollide').name('rubble hits rubble');
    g.add(opt, 'lifetime', 3, 60).name('rubble lifetime s');
    g.add(opt, 'boulderSpeed', 8, 70);
    g.add(opt, 'debug').name('show colliders');

    const BW = 0.6;
    const BH = 0.3;
    const BD = 0.3;
    const brickMat = pbr('large_sandstone_blocks_01', 0.25);
    const bricks = new Swarm(scene, new THREE.BoxGeometry(BW, BH, BD), brickMat, 6 * 24 * 30);
    const rockGeo = new THREE.DodecahedronGeometry(0.16, 0);
    {
      const r = rng(5);
      const pos = rockGeo.attributes.position;
      const seen = new Map<string, number>();
      for (let i = 0; i < pos.count; i++) {
        const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
        let k = seen.get(key);
        if (k === undefined) seen.set(key, (k = 0.65 + r() * 0.7));
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k);
      }
      rockGeo.computeVertexNormals();
    }
    const rocks = new Swarm(scene, rockGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), 3000);
    const rockScales = [0.7, 1, 1.5];
    const palette = [0xf2e6cf, 0xe3c79a, 0xcdb38a, 0xffffff].map((c) => new THREE.Color(c));

    const build = (): void => {
      bricks.clear(phys.world);
      rocks.clear(phys.world);
      for (let w = 0; w < opt.walls; w++) {
        const z = -w * 2.2;
        for (let r = 0; r < opt.rows; r++)
          for (let c = 0; c < opt.cols; c++) {
            const x = (c - opt.cols / 2 + (r % 2) * 0.5) * BW;
            const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, BH / 2 + r * BH, z).setSleeping(true));
            phys.world.createCollider(RAPIER.ColliderDesc.cuboid(BW / 2, BH / 2, BD / 2).setDensity(1.8).setFriction(0.8).setCollisionGroups(groups(G.PROP, 0xffff)), body);
            bricks.add(body);
          }
      }
    };
    build();

    const rnd = rng(99);
    const burst = (at: THREE.Vector3): void => {
      const filter = opt.rubbleSelfCollide ? 0xffff : 0xffff & ~G.DEBRIS;
      for (let i = 0; i < opt.burst; i++) {
        const s = rockScales[Math.floor(rnd() * 3)];
        const d = new THREE.Vector3(rnd() - 0.5, rnd() * 0.5, rnd() - 0.5).normalize();
        const body = phys.world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(at.x + d.x * 0.8 * rnd(), at.y + 0.3 + rnd() * 1.2, at.z + d.z * 0.8 * rnd())
            .setLinvel(d.x * 9 * rnd(), 4 + rnd() * 9, d.z * 9 * rnd())
            .setAngvel({ x: rnd() * 10 - 5, y: rnd() * 10 - 5, z: rnd() * 10 - 5 }),
        );
        const shape = hullShape(rockGeo, new THREE.Vector3(s, s, s))!;
        phys.world.createCollider(shape.setDensity(2.2).setFriction(0.8).setRestitution(0.15).setCollisionGroups(groups(G.DEBRIS, filter)), body);
        if (!rocks.add(body, s, palette[Math.floor(rnd() * palette.length)])) {
          phys.world.removeRigidBody(body);
          break;
        }
      }
      fx.burst(at, 0xffc94d, 2);
    };

    const shots: { body: RAPIER.RigidBody; mesh: THREE.Mesh; age: number }[] = [];
    ctx.onClick((ray) => {
      const start = camera.position.clone().addScaledVector(ray.direction, 1.5);
      const m = mesh(new THREE.IcosahedronGeometry(0.4, 1), glowMaterial(0x9b5cff, 1.6), start.x, start.y, start.z);
      m.add(glowSprite(0xb47bff, 2.6, 0.8));
      scene.add(m);
      const body = phys.ball(m, 0.4, { density: 8, ccd: true, member: G.SHOT });
      body.setLinvel(ray.direction.clone().multiplyScalar(opt.boulderSpeed), true);
      let hit = false;
      phys.onHit(body, () => {
        if (hit) return;
        hit = true;
        fx.burst(v3(body.translation()), 0xb47bff, 1.2);
      });
      shots.push({ body, mesh: m, age: 0 });
    });
    ctx.onKey((code) => {
      if (code === 'KeyR') build();
      if (code === 'Space') burst(new THREE.Vector3(0, 0, 3));
      if (code === 'KeyB') {
        const c = new THREE.Vector3(0, 0.3, -((opt.walls - 1) * 2.2) / 2);
        phys.blast(c, 8, 9);
        fx.burst(c, 0x6fd6ff, 3);
      }
    });
    camera.position.set(7, 5, 12);
    controls.target.set(0, 1.6, -1.5);

    return {
      update(dt) {
        phys.showDebug = opt.debug;
        phys.step(dt);
        for (let i = rocks.bodies.length - 1; i >= 0; i--) {
          rocks.ages[i] += dt;
          const left = opt.lifetime - rocks.ages[i];
          if (left <= 0) rocks.removeAt(phys.world, i);
          else if (left < 0.5) rocks.scales[i] *= Math.max(0, 1 - dt / left);
        }
        bricks.sync();
        rocks.sync();
        fx.update(dt);
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.age += dt;
          if (s.age < 1) fx.trail(s.mesh.position, 0xb47bff, 0.8, 0.3);
          if (s.age > 6) {
            phys.remove(s.body);
            shots.splice(i, 1);
          }
        }
        ctx.hud([...phys.hudLines(), `bricks       ${bricks.bodies.length}`, `rubble       ${rocks.bodies.length}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
