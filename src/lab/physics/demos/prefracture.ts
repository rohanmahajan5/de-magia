import * as THREE from 'three';
import { buildStage, glowMaterial, pbr, type DemoDef } from '../common';
import { Fx, glowSprite } from '../fx';
import { G, initRapier, Phys, RAPIER, v3 } from '../phys';
import { columnGeometry, mesh } from '../props';
import { destructible, shatter, type Piece } from '../shatter';

interface Chunk extends Piece {
  pillar: number;
  band: number;
  free: boolean;
}

const HEIGHT = 5;
const BANDS = 8;

export const prefracture: DemoDef = {
  id: 'prefracture',
  group: 'Destruction',
  title: 'Pre-fractured colonnade',
  tag: 'cut at load, chunks held fixed until hit, support rule',
  blurb:
    'Each pillar is cut into Voronoi chunks once at load (the same thing a Blender Cell Fracture bake would give) and the chunks sit as fixed bodies, so an intact pillar costs nothing per frame. A hit frees only the chunks near the impact; when a height band has lost most of its chunks everything above it is freed and the lintel comes down. No fracture cost at hit time.',
  keys: 'Click: throw a gravity boulder at that point · Space: shockwave at the base of pillar 2 · R: rebuild',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const marble = pbr('marble_01', 1);
    const inner = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.95 });
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    const opt = { chunks: 36, radius: 1.1, bandThreshold: 0.5, boulderSpeed: 30, debug: false };
    const g = ctx.gui;
    g.add(opt, 'chunks', 10, 80, 1).name('chunks / pillar').onFinishChange(() => build());
    g.add(opt, 'radius', 0.4, 3).name('break radius m');
    g.add(opt, 'bandThreshold', 0.1, 0.9).name('collapse when band below');
    g.add(opt, 'boulderSpeed', 8, 60);
    g.add(opt, 'debug').name('show colliders');

    let chunks: Chunk[] = [];
    const byBody = new Map<number, Chunk>();
    let extras: RAPIER.RigidBody[] = [];
    const bandTotals: number[][] = [];
    let bakeMs = 0;
    const X = [-6, -2, 2, 6];

    const build = (): void => {
      for (const c of chunks) {
        phys.remove(c.body);
        c.mesh.removeFromParent();
        c.mesh.geometry.dispose();
      }
      for (const b of extras) phys.remove(b);
      chunks = [];
      extras = [];
      byBody.clear();
      bakeMs = 0;
      X.forEach((x, pi) => {
        const src = destructible(columnGeometry(0.55, HEIGHT, 24), marble, inner, x, HEIGHT / 2, 0);
        const res = shatter(phys, scene, src, { count: opt.chunks, seed: 11 + pi, approx: false }, { type: 'fixed', member: G.PROP, density: 2.4 });
        bakeMs += res.ms;
        bandTotals[pi] = new Array<number>(BANDS).fill(0);
        for (const p of res.pieces) {
          const band = Math.min(BANDS - 1, Math.floor((p.mesh.position.y / HEIGHT) * BANDS));
          bandTotals[pi][band]++;
          const c: Chunk = { ...p, pillar: pi, band, free: false };
          chunks.push(c);
          byBody.set(p.body.handle, c);
        }
      });
      for (let i = 0; i < X.length - 1; i++) {
        const m = mesh(new THREE.BoxGeometry(4.9, 0.6, 1.3), sand, (X[i] + X[i + 1]) / 2 + (i - 1) * 0.02, HEIGHT + 0.32, 0);
        scene.add(m);
        extras.push(phys.box(m, { density: 1.6, friction: 0.9 }));
      }
    };

    const free = (c: Chunk, from: THREE.Vector3, speed: number): void => {
      if (c.free) return;
      c.free = true;
      c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      const col = c.body.collider(0);
      col.setCollisionGroups(((G.DEBRIS & 0xffff) << 16) | 0xffff);
      const d = c.mesh.position.clone().sub(from);
      const k = speed / (1 + d.length());
      d.normalize().multiplyScalar(k);
      c.body.setLinvel({ x: d.x, y: d.y + k * 0.2, z: d.z }, true);
      phys.track(c.mesh, c.body);
    };

    const damage = (point: THREE.Vector3, radius: number, speed: number): number => {
      let n = 0;
      const touched = new Set<number>();
      for (const c of chunks) {
        if (c.free || c.mesh.position.distanceTo(point) > radius) continue;
        free(c, point, speed);
        touched.add(c.pillar);
        n++;
      }
      // Support rule: a band that lost too many chunks cannot carry what is above it.
      for (const pi of touched) {
        const left = new Array<number>(BANDS).fill(0);
        for (const c of chunks) if (c.pillar === pi && !c.free) left[c.band]++;
        const broken = left.findIndex((v, b) => bandTotals[pi][b] > 0 && v / bandTotals[pi][b] < opt.bandThreshold);
        if (broken < 0) continue;
        for (const c of chunks) if (c.pillar === pi && !c.free && c.band >= broken) free(c, new THREE.Vector3(X[pi], c.mesh.position.y, 0), 0.4);
      }
      return n;
    };

    const shots: { body: RAPIER.RigidBody; mesh: THREE.Mesh; age: number }[] = [];
    ctx.onClick((ray) => {
      const hit = phys.world.castRay(new RAPIER.Ray(ray.origin, ray.direction), 200, true);
      const target = ray.at(hit ? hit.timeOfImpact : 20, new THREE.Vector3());
      const start = camera.position.clone().add(new THREE.Vector3(0, -0.6, 0)).addScaledVector(ray.direction, 1.5);
      const m = mesh(new THREE.IcosahedronGeometry(0.32, 1), glowMaterial(0x9b5cff, 1.6), start.x, start.y, start.z);
      m.add(glowSprite(0xb47bff, 2.2, 0.8));
      scene.add(m);
      const body = phys.ball(m, 0.32, { density: 9, ccd: true, member: G.SHOT, restitution: 0.1 });
      const dir = target.sub(start);
      const t = dir.length() / opt.boulderSpeed;
      dir.normalize().multiplyScalar(opt.boulderSpeed);
      dir.y += 0.5 * 9.81 * t;
      body.setLinvel(dir, true);
      const shot = { body, mesh: m, age: 0 };
      shots.push(shot);
      let spent = false;
      phys.onHit(body, (other) => {
        const c = other.parent() ? byBody.get(other.parent()!.handle) : undefined;
        if (!c || c.free || spent) return;
        spent = true;
        const p = v3(body.translation());
        const speed = v3(body.linvel()).length();
        damage(p, opt.radius, Math.max(3, speed * 0.35));
        fx.burst(p, 0xb47bff, 1.3);
      });
    });
    ctx.onKey((code) => {
      if (code === 'KeyR') build();
      if (code === 'Space') {
        const c = new THREE.Vector3(X[1], 0.6, 0);
        damage(c, 1.6, 6);
        phys.blast(c, 4, 4);
        fx.burst(c, 0xffc94d, 2.2);
      }
    });
    build();
    camera.position.set(1.5, 3.2, 13);
    controls.target.set(0, 2.6, 0);

    return {
      update(dt) {
        phys.showDebug = opt.debug;
        phys.step(dt);
        fx.update(dt);
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.age += dt;
          if (s.age < 1.2) fx.trail(s.mesh.position, 0xb47bff, 0.7, 0.3);
          if (s.age > 8) {
            phys.remove(s.body);
            shots.splice(i, 1);
          }
        }
        const freed = chunks.filter((c) => c.free).length;
        ctx.hud([...phys.hudLines(), `bake at load ${bakeMs.toFixed(0)} ms for ${chunks.length} chunks`, `freed        ${freed} / ${chunks.length}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
