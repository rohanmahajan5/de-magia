import * as THREE from 'three';
import { buildStage, loadMannequin, pbr, type DemoDef } from '../common';
import { G, groups, initRapier, Phys, RAPIER } from '../phys';
import { barrelShape, block, columnGeometry, crate, loadProp, mesh, stairs } from '../props';

const H = 1.75;
const R = 0.3;

export const character: DemoDef = {
  id: 'character',
  group: 'Rapier',
  title: 'Character vs world',
  tag: 'Rapier KinematicCharacterController',
  blurb:
    'The mannequin is a kinematic capsule moved by Rapier\'s built-in character controller: it slides along walls, auto-steps stairs, respects a max slope, snaps to ground going downhill, rides a moving platform and shoves crates and barrels.',
  keys: 'WASD move (camera-relative) · Shift sprint · Space jump · drag to orbit',
  async create(ctx) {
    await initRapier();
    const { scene, camera, controls, keys } = ctx;
    buildStage(ctx);
    const phys = new Phys(scene);
    phys.ground();
    const sand = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    const marble = pbr('marble_01', 1);

    // Course: stairs up to a terrace, a walkable ramp down, a too-steep ramp, colonnade, low wall, pushables.
    stairs(phys, scene, -6, -1, 8);
    block(phys, scene, [7, 1.76, 4], [-4, 0.88, -6.4], sand);
    block(phys, scene, [3, 0.2, 6.2], [-1.5, 0.82, -1.6], sand, [-0.3, 0, 0]);
    block(phys, scene, [3, 0.2, 4], [3.5, 1.3, -3], sand, [-0.95, 0, 0]);
    block(phys, scene, [8, 1.1, 0.5], [6, 0.55, 3], sand);
    block(phys, scene, [0.5, 2.4, 6], [10, 1.2, 0], sand);
    for (let i = 0; i < 4; i++) {
      const col = mesh(columnGeometry(0.4, 4), marble, 2 + i * 2.2, 2, -7);
      scene.add(col);
      phys.add(col, RAPIER.ColliderDesc.cylinder(2, 0.42), { type: 'fixed', member: G.WORLD });
    }
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) crate(phys, scene, 4 + j * 0.75 + i * 0.37, 0.36 + i * 0.72, 6, 0.7, 0.25);
    const barrel = await loadProp('wine_barrel_01');
    for (let i = 0; i < 4; i++) {
      const b = mesh(barrel.geometry, barrel.material, -3 + i * 1.1, barrel.size.y / 2, 5 + (i % 2) * 0.8);
      scene.add(b);
      phys.add(b, barrelShape(barrel), { density: 0.35 });
    }
    // Moving platform (kinematic body).
    const plat = mesh(new THREE.BoxGeometry(2.4, 0.25, 2.4), new THREE.MeshStandardMaterial({ color: 0x6fc3e8, roughness: 0.4 }), -9.5, 0.6, 2);
    scene.add(plat);
    const platBody = phys.box(plat, { type: 'kinematic', member: G.WORLD });

    const man = await loadMannequin();
    scene.add(man.root);
    const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, H / 2 + 0.05, 3));
    const collider = phys.world.createCollider(RAPIER.ColliderDesc.capsule(H / 2 - R, R).setCollisionGroups(groups(G.CHAR, 0xffff)), body);
    const ctrl = phys.world.createCharacterController(0.02);
    const opt = { autostep: true, stepHeight: 0.35, snapToGround: true, maxSlope: 45, pushBodies: true, mass: 70, speed: 3.6, debug: false };
    const apply = (): void => {
      if (opt.autostep) ctrl.enableAutostep(opt.stepHeight, 0.15, true);
      else ctrl.disableAutostep();
      if (opt.snapToGround) ctrl.enableSnapToGround(0.35);
      else ctrl.disableSnapToGround();
      ctrl.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(opt.maxSlope));
      ctrl.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(opt.maxSlope + 5));
      ctrl.setApplyImpulsesToDynamicBodies(opt.pushBodies);
      ctrl.setCharacterMass(opt.mass);
      ctrl.setSlideEnabled(true);
      phys.showDebug = opt.debug;
    };
    apply();
    const g = ctx.gui;
    g.add(opt, 'autostep').onChange(apply);
    g.add(opt, 'stepHeight', 0.05, 0.8).onChange(apply);
    g.add(opt, 'snapToGround').onChange(apply);
    g.add(opt, 'maxSlope', 10, 70).onChange(apply);
    g.add(opt, 'pushBodies').onChange(apply);
    g.add(opt, 'mass', 5, 300).onChange(apply);
    g.add(opt, 'speed', 1, 8);
    g.add(opt, 'debug').name('show colliders').onChange(apply);

    let vy = 0;
    let grounded = false;
    let yaw = Math.PI;
    let time = 0;
    let airTime = 0;
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const wish = new THREE.Vector3();
    const prev = new THREE.Vector3(0, H / 2, 3);
    camera.position.set(0, 4, 10);
    controls.target.set(0, 1, 3);
    ctx.onKey((code) => {
      if (code === 'Space' && grounded) {
        vy = 5.2;
        grounded = false;
        man.play('Jump_Start', 0.08, true);
      }
    });

    phys.preStep = (h) => {
      time += h;
      const px = -9.5 + Math.sin(time * 0.6) * 0;
      const py = 0.6 + (Math.sin(time * 0.7) * 0.5 + 0.5) * 1.3;
      platBody.setNextKinematicTranslation({ x: px, y: py, z: 2 + Math.sin(time * 0.5) * 2.5 });

      camera.getWorldDirection(fwd).setY(0).normalize();
      right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP);
      wish.set(0, 0, 0);
      if (keys.has('KeyW')) wish.add(fwd);
      if (keys.has('KeyS')) wish.sub(fwd);
      if (keys.has('KeyD')) wish.add(right);
      if (keys.has('KeyA')) wish.sub(right);
      const moving = wish.lengthSq() > 0;
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const speed = opt.speed * (sprint ? 1.8 : 1);
      if (moving) {
        wish.normalize();
        const target = Math.atan2(wish.x, wish.z);
        let d = target - yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw += d * Math.min(1, h * 14);
      }
      vy -= 14 * h;
      const move = { x: wish.x * speed * h, y: vy * h, z: wish.z * speed * h };
      ctrl.computeColliderMovement(collider, move, undefined, groups(G.CHAR, G.WORLD | G.PROP | G.DEBRIS));
      const m = ctrl.computedMovement();
      grounded = ctrl.computedGrounded();
      if (grounded && vy < 0) vy = -1;
      airTime = grounded ? 0 : airTime + h;
      const t = body.translation();
      body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
      if (t.y < -10) body.setNextKinematicTranslation({ x: 0, y: 2, z: 3 });

      if (airTime > 0.15) man.play('Jump_Loop', 0.15);
      else if (moving) man.play(sprint ? 'Sprint_Loop' : 'Jog_Fwd_Loop', 0.15);
      else man.play('Idle_Loop', 0.2);
    };

    return {
      update(dt) {
        man.mixer.update(dt);
        phys.step(dt);
        const t = body.translation();
        man.root.position.set(t.x, t.y - H / 2, t.z);
        man.root.rotation.y = yaw;
        // Camera follows by the character's displacement so orbiting still works.
        const d = new THREE.Vector3(t.x, t.y, t.z).sub(prev);
        prev.set(t.x, t.y, t.z);
        camera.position.add(d);
        controls.target.add(d);
        ctx.hud([...phys.hudLines(), `grounded     ${grounded}`, `collisions   ${ctrl.numComputedCollisions()}`]);
      },
      dispose() {
        phys.dispose();
      },
    };
  },
};
