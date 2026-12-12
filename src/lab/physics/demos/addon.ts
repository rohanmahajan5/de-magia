import * as THREE from 'three';
import { buildStage, type DemoDef } from '../common';

/**
 * three/examples/jsm/physics/RapierPhysics.js as shipped: addScene / addMesh / setMeshPosition / setMeshVelocity only.
 * It downloads its own Rapier 0.12 from a CDN at runtime and runs its own setInterval loop.
 */
export const addon: DemoDef = {
  id: 'addon-three',
  group: 'Engine comparison',
  title: 'Three.js physics addon',
  tag: 'three/addons/physics/RapierPhysics.js (CDN Rapier 0.12)',
  blurb:
    'The helper that ships inside Three.js. It turns box and sphere meshes into bodies in three lines, and that is all it does: no character controller, joints, collision events, raycasts, hulls or body removal. It also fetches its own old copy of Rapier from a CDN, so this entry needs network access. The JoltPhysics.js and AmmoPhysics.js addons have the same four functions.',
  keys: 'Space: respawn the boxes above the floor',
  async create(ctx) {
    const { scene, camera, controls } = ctx;
    buildStage(ctx);
    let status = 'loading Rapier from CDN…';
    ctx.hud([status]);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(30, 1, 30), new THREE.MeshBasicMaterial({ visible: false }));
    floor.position.y = -0.5;
    scene.add(floor);
    const COUNT = 400;
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ roughness: 0.6 }), COUNT);
    const balls = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.25, 2), new THREE.MeshStandardMaterial({ roughness: 0.3 }), COUNT);
    const m = new THREE.Matrix4();
    const palette = [0x6fc3e8, 0xffc94d, 0xb47bff, 0xff8a6b, 0x8fd694];
    const c = new THREE.Color();
    for (const im of [boxes, balls]) {
      for (let i = 0; i < COUNT; i++) {
        m.setPosition((Math.random() - 0.5) * 6, 2 + Math.random() * 14, (Math.random() - 0.5) * 6);
        im.setMatrixAt(i, m);
        im.setColorAt(i, c.setHex(palette[i % palette.length]));
      }
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      scene.add(im);
    }
    camera.position.set(6, 5, 10);
    controls.target.set(0, 1, 0);
    let alive = true;
    // The addon starts a setInterval it never exposes; catch its id so the simulation stops with the demo.
    const timers: number[] = [];
    const realSetInterval = window.setInterval;
    try {
      const { RapierPhysics } = await import('three/examples/jsm/physics/RapierPhysics.js');
      window.setInterval = ((...a: Parameters<typeof realSetInterval>) => {
        const id = realSetInterval(...a);
        timers.push(id);
        return id;
      }) as typeof window.setInterval;
      const physics = await RapierPhysics();
      window.setInterval = realSetInterval;
      if (!alive) timers.forEach((id) => clearInterval(id));
      if (alive) {
        physics.addMesh(floor);
        physics.addMesh(boxes, 1);
        physics.addMesh(balls, 1);
        status = `addon running: ${COUNT * 2} bodies (no step timing: the addon owns the loop)`;
        const p = new THREE.Vector3();
        ctx.onKey((code) => {
          if (code !== 'Space') return;
          for (let i = 0; i < COUNT; i++) physics.setMeshPosition(boxes, p.set((Math.random() - 0.5) * 6, 4 + Math.random() * 10, (Math.random() - 0.5) * 6), i);
        });
      }
    } catch (err) {
      window.setInterval = realSetInterval;
      status = `addon failed to load its CDN copy of Rapier: ${(err as Error).message}`;
    }
    return {
      update() {
        ctx.hud([status]);
      },
      dispose() {
        alive = false;
        timers.forEach((id) => clearInterval(id));
      },
    };
  },
};
