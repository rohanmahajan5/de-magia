import * as THREE from 'three';
import type { DestructibleMesh } from '@dgreenheck/three-pinata';
import { Actor } from '../actor';
import { buildStage, glowMaterial, loadMannequin, pbr, type DemoDef } from '../common';
import { Fx, glowSprite } from '../fx';
import { G, groups, hullShape, initRapier, Phys, RAPIER, v3 } from '../phys';
import { block, columnGeometry, crate, loadProp, mesh } from '../props';
import { DebrisPool, destructible, shatter } from '../shatter';

type Spell = 'glint bolt' | 'rock sling' | 'bouncing orb' | 'piercing wave' | 'meteor';
const SPELLS: Spell[] = ['glint bolt', 'rock sling', 'bouncing orb', 'piercing wave', 'meteor'];
const COLOR: Record<Spell, number> = { 'glint bolt': 0x7fd4ff, 'rock sling': 0xa66bff, 'bouncing orb': 0xffc94d, 'piercing wave': 0x5cf0c8, meteor: 0xc07bff };

interface Shot {
  spell: Spell;
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  age: number;
  life: number;
  bounces: number;
  dead: boolean;
  /** Velocity going into the current physics step. */
  pre: THREE.Vector3;
  /** Rock sling: hover phase before launch. */
  hold?: { until: number; target: THREE.Vector3 };
  hitOnce: Set<number>;
}

interface Breakable {
  mesh: DestructibleMesh;
  body: RAPIER.RigidBody;
  color: number;
  tough: boolean;
}

export const projectiles: DemoDef = {
  id: 'projectiles',
  group: 'Rapier',
  title: 'Spell projectiles with collisions',
  tag: 'CCD bullets, ballistic rocks, bounces, sensors, area blasts',
  blurb:
    'Five projectile behaviours, all real Rapier bodies: a fast straight bolt (continuous collision detection so it cannot tunnel), three gravity-lifted rocks on ballistic arcs, a bouncing orb that detonates on its fourth contact, a sensor wave that passes through and pushes everything it overlaps, and a meteor with an area blast. Hits stagger or ragdoll the mannequins, shove crates and shatter vases and pillars.',
  keys: 'Click: cast at that point · 1-5 pick spell · R: reset',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const fx = new Fx(scene);
    const pool = new DebrisPool(phys);
    pool.lifetime = 25;
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    const marble = pbr('marble_01', 1);
    const marbleIn = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.95 });
    const clay = new THREE.MeshStandardMaterial({ color: 0xc98f6a, roughness: 1 });
    block(phys, scene, [16, 3, 0.6], [0, 1.5, -9], sand);
    block(phys, scene, [0.6, 1.2, 6], [-8, 0.6, -5], sand);
    const vase = await loadProp('antique_ceramic_vase_01', 2);

    const caster = await loadMannequin(0xf5efe2, 0x7a4fd6);
    caster.root.position.set(0, 0, 6);
    caster.root.rotation.y = Math.PI;
    scene.add(caster.root);
    caster.play('Spell_Simple_Idle_Loop', 0);

    const opt = { spell: SPELLS[0] as Spell, debug: false, slowMo: false };
    const g = ctx.gui;
    const spellCtl = g.add(opt, 'spell', SPELLS);
    g.add(opt, 'slowMo').name('slow motion');
    g.add(opt, 'debug').name('show colliders');

    const actors: Actor[] = [];
    const tints: [number, number][] = [[0xf7d9a0, 0xd9482b], [0xcfe8d2, 0x2f9e6b], [0xfbe3ea, 0xd6457a]];
    const spots = [[-3.2, -3], [0.4, -5.5], [3.6, -2.5]];
    for (let i = 0; i < 3; i++) actors.push(await Actor.create(phys, scene, new THREE.Vector3(spots[i][0], 0, spots[i][1]), 0, ...tints[i]));
    phys.preStep = () => actors.forEach((a) => a.ragdoll.preStep());

    let breakables: Breakable[] = [];
    let loose: RAPIER.RigidBody[] = [];
    const build = (): void => {
      for (const b of breakables) {
        phys.remove(b.body);
        b.mesh.removeFromParent();
      }
      for (const b of loose) phys.remove(b);
      pool.clear();
      breakables = [];
      loose = [];
      const add = (geo: THREE.BufferGeometry, outer: THREE.Material, inner: THREE.Material, x: number, y: number, z: number, color: number, tough: boolean): void => {
        const m = destructible(geo, outer, inner, x, y, z);
        scene.add(m);
        breakables.push({ mesh: m, body: phys.add(m, hullShape(geo)!, { type: 'fixed', member: G.PROP }), color, tough });
      };
      for (const x of [-5.5, 5.5]) add(columnGeometry(0.45, 4, 20), marble, marbleIn, x, 2, -6, 0xffffff, true);
      for (let i = 0; i < 5; i++) add(vase.geometry, vase.material, clay, -2 + i * 1, 1.2 + vase.size.y / 2, -7.6, 0xffc38a, false);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) loose.push(crate(phys, scene, 1.2 + j * 0.74 + i * 0.37, 0.36 + i * 0.72, -3.4, 0.7, 0.2));
      const shelf = mesh(new THREE.BoxGeometry(6, 1.2, 0.9), sand, 0, 0.6, -7.6);
      scene.add(shelf);
      loose.push(phys.box(shelf, { type: 'fixed', member: G.WORLD }));
    };
    build();

    const shots: Shot[] = [];
    const smash = (b: Breakable, at: THREE.Vector3, dir: THREE.Vector3, speed: number): void => {
      const i = breakables.indexOf(b);
      if (i < 0) return;
      breakables.splice(i, 1);
      phys.remove(b.body, false);
      const res = shatter(phys, scene, b.mesh, { count: b.tough ? 30 : 14, impact: at, impactRadius: 0.6 });
      if (!res.pieces.length) return;
      b.mesh.removeFromParent();
      for (const p of res.pieces) {
        const d = p.mesh.position.clone().sub(at);
        const k = speed / (1 + d.length() * 1.5);
        d.normalize().multiplyScalar(k).addScaledVector(dir, k * 0.7);
        p.body.setLinvel({ x: d.x, y: d.y + k * 0.3, z: d.z }, true);
      }
      pool.add(res.pieces);
    };

    const areaHit = (c: THREE.Vector3, radius: number, power: number, color: number): void => {
      for (const a of actors) {
        const d = a.position.clone().sub(c);
        const dist = d.length();
        if (dist > radius + 0.5) continue;
        const k = 1 - dist / (radius + 0.5);
        d.setY(0).normalize();
        if (k * power < 2.5) a.stagger(d, 6 * k + 2);
        else a.launch(d.multiplyScalar(power * k).setY(power * k * 0.8));
      }
      for (const b of [...breakables]) {
        if (b.mesh.position.distanceTo(c) < radius + 1) smash(b, c, new THREE.Vector3(0, 0.3, 0), power);
      }
      phys.blast(c, radius, power * 0.8);
      fx.burst(c, color, radius * 0.6);
      fx.ring(new THREE.Vector3(c.x, 0.05, c.z), color, radius);
    };

    const drop = (s: Shot): void => {
      phys.remove(s.body);
      const m = s.mesh as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    };

    const kill = (s: Shot): void => {
      if (s.dead) return;
      s.dead = true;
    };

    const onHit = (s: Shot, other: RAPIER.Collider): void => {
      if (s.dead || s.hold) return;
      const ob = other.parent();
      const p = v3(s.body.translation());
      // Read before any smash() below removes the other body; velocity is the one before the contact was resolved.
      const otherPos = v3(other.translation());
      const vel = s.pre.clone();
      const dir = vel.clone().normalize();
      const color = COLOR[s.spell];
      const actor = actors.find((a) => a.owns(other));
      const brk = ob ? breakables.find((b) => b.body.handle === ob.handle) : undefined;
      if (s.spell === 'piercing wave') {
        const key = actor ? -1 - actors.indexOf(actor) : (ob?.handle ?? -99);
        if (s.hitOnce.has(key)) return;
        s.hitOnce.add(key);
        if (actor) actor.launch(dir.clone().multiplyScalar(7).setY(3.5));
        else if (brk && !brk.tough) smash(brk, p, dir, 6);
        else if (ob?.isDynamic()) ob.applyImpulse(dir.clone().multiplyScalar(ob.mass() * 9).setY(ob.mass() * 3), true);
        else return;
        fx.flash(otherPos, color, 1.6);
        return;
      }
      if (s.spell === 'glint bolt') {
        if (actor) actor.stagger(dir, 6, p.y > 1.4 ? 'Hit_Head' : 'Hit_Chest');
        if (brk && !brk.tough) smash(brk, p, dir, 5);
        fx.burst(p, color, 0.7);
        kill(s);
      } else if (s.spell === 'rock sling') {
        if (s.bounces++ > 0) return;
        if (actor) actor.launch(dir.clone().multiplyScalar(6).setY(3), p, dir.clone().multiplyScalar(90));
        if (brk) smash(brk, p, dir, 7);
        fx.burst(p, color, 1);
        // The rock stays in the world as debris; only the glow goes.
        s.mesh.children.forEach((c) => (c.visible = false));
        s.life = s.age + 6;
      } else if (s.spell === 'bouncing orb') {
        s.bounces++;
        fx.ring(p, color, 1.2, 0.3, dir);
        fx.flash(p, color, 1.2);
        if (actor) actor.stagger(dir, 5);
        if (brk && !brk.tough) smash(brk, p, dir, 5);
        if (s.bounces >= 4) {
          areaHit(p, 3, 7, color);
          kill(s);
        }
      } else if (s.spell === 'meteor') {
        areaHit(p, 4.5, 11, color);
        kill(s);
      }
    };

    const spawn = (spell: Spell, pos: THREE.Vector3, radius: number, o: { density: number; gravity: number; restitution?: number; sensor?: boolean }): Shot => {
      const color = COLOR[spell];
      const geo = spell === 'rock sling' || spell === 'meteor' ? new THREE.DodecahedronGeometry(radius, 0) : new THREE.IcosahedronGeometry(radius, 2);
      const mat = spell === 'rock sling' || spell === 'meteor' ? new THREE.MeshStandardMaterial({ color: 0x8a7fa8, emissive: color, emissiveIntensity: 0.9, roughness: 0.8, flatShading: true }) : glowMaterial(color, 2.5);
      const m = mesh(geo, mat, pos.x, pos.y, pos.z);
      m.add(glowSprite(color, radius * 7, 0.85));
      scene.add(m);
      const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true).setGravityScale(o.gravity).setCanSleep(false));
      const col = RAPIER.ColliderDesc.ball(radius)
        .setDensity(o.density)
        .setRestitution(o.restitution ?? 0.1)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setSensor(!!o.sensor)
        .setCollisionGroups(groups(G.SHOT, 0xffff & ~G.SHOT));
      phys.world.createCollider(col, body);
      phys.track(m, body);
      const s: Shot = { spell, body, mesh: m, age: 0, life: 6, bounces: 0, dead: false, pre: new THREE.Vector3(), hitOnce: new Set() };
      phys.onHit(body, (other) => onHit(s, other));
      shots.push(s);
      return s;
    };

    const aim = (from: THREE.Vector3, to: THREE.Vector3, speed: number, gravity: number): THREE.Vector3 => {
      const d = to.clone().sub(from);
      const t = d.length() / speed;
      d.normalize().multiplyScalar(speed);
      d.y += 0.5 * 9.81 * gravity * t;
      return d;
    };

    const cast = (target: THREE.Vector3): void => {
      const hand = caster.bones.get('DEF-hand.R')!.getWorldPosition(new THREE.Vector3());
      const origin = hand.clone().add(new THREE.Vector3(0, 0.15, -0.5));
      const yaw = Math.atan2(target.x - caster.root.position.x, target.z - caster.root.position.z);
      caster.root.rotation.y = yaw;
      const a = caster.play('Spell_Simple_Shoot', 0.05, true);
      const back = (): void => {
        caster.mixer.removeEventListener('finished', back);
        if (caster.current === a) caster.play('Spell_Simple_Idle_Loop', 0.2);
      };
      caster.mixer.addEventListener('finished', back);
      const spell = opt.spell;
      fx.flash(origin, COLOR[spell], 1.4);
      if (spell === 'glint bolt') {
        spawn(spell, origin, 0.13, { density: 30, gravity: 0 }).body.setLinvel(aim(origin, target, 40, 0), true);
      } else if (spell === 'rock sling') {
        for (let i = 0; i < 3; i++) {
          const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar((i - 1) * 0.9);
          const start = caster.root.position.clone().add(side).setY(0.3);
          const s = spawn(spell, start, 0.24, { density: 14, gravity: 0 });
          const hover = start.clone().setY(2.3 + (i === 1 ? 0.4 : 0));
          s.body.setLinvel({ x: 0, y: (hover.y - start.y) / 0.45, z: 0 }, true);
          s.hold = { until: 0.45 + i * 0.12, target: target.clone().add(side.multiplyScalar(0.4)) };
          fx.ring(start.clone().setY(0.05), COLOR[spell], 0.8, 0.5);
        }
      } else if (spell === 'bouncing orb') {
        spawn(spell, origin, 0.22, { density: 6, gravity: 1, restitution: 0.88 }).body.setLinvel(aim(origin, target, 15, 1), true);
      } else if (spell === 'piercing wave') {
        const s = spawn(spell, origin.clone().setY(1), 0.7, { density: 1, gravity: 0, sensor: true });
        s.body.setLinvel(aim(origin.clone().setY(1), target.clone().setY(1), 22, 0), true);
        s.life = 1.3;
      } else {
        const start = target.clone().add(new THREE.Vector3(3, 16, 8));
        spawn(spell, start, 0.6, { density: 12, gravity: 0 }).body.setLinvel(aim(start, target, 26, 0), true);
        fx.ring(new THREE.Vector3(target.x, 0.05, target.z), COLOR[spell], 4.5, 0.8);
      }
    };

    ctx.onClick((ray) => {
      const hit = phys.world.castRay(new RAPIER.Ray(ray.origin, ray.direction), 200, true, undefined, groups(0xffff, 0xffff & ~G.SHOT));
      if (hit) cast(ray.at(hit.timeOfImpact, new THREE.Vector3()));
    });
    ctx.onKey((code) => {
      const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
      if (n >= 0) {
        opt.spell = SPELLS[n];
        spellCtl.updateDisplay();
      }
      if (code === 'KeyR') {
        shots.forEach(drop);
        shots.length = 0;
        actors.forEach((a) => a.reset());
        build();
      }
    });
    camera.position.set(3.5, 3.6, 11.5);
    controls.target.set(0, 1.3, -2.5);

    return {
      update(dt) {
        if (opt.slowMo) dt *= 0.2;
        phys.showDebug = opt.debug;
        caster.mixer.update(dt);
        actors.forEach((a) => a.update(dt));
        for (const s of shots) {
          s.age += dt;
          if (s.hold && s.age >= s.hold.until) {
            s.body.setGravityScale(1, true);
            s.body.setLinvel(aim(v3(s.body.translation()), s.hold.target, 24, 1), true);
            s.hold = undefined;
          } else if (s.hold) {
            const v = s.body.linvel();
            s.body.setLinvel({ x: v.x * 0.9, y: v.y * 0.93, z: v.z * 0.9 }, true);
          }
        }
        for (const s of shots) s.pre.copy(v3(s.body.linvel()));
        phys.step(dt);
        actors.forEach((a) => a.post());
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          if (!s.dead && s.mesh.children[0]?.visible) fx.trail(s.mesh.position, COLOR[s.spell], s.spell === 'meteor' ? 1.6 : 0.5, 0.3);
          if (s.dead || s.age > s.life || s.mesh.position.y < -5) {
            drop(s);
            shots.splice(i, 1);
          }
        }
        pool.update(dt);
        fx.update(dt);
        ctx.hud([...phys.hudLines(), `spell        ${opt.spell}`, `live shots   ${shots.length}`, `debris       ${pool.count}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
