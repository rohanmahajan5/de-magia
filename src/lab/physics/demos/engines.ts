import * as THREE from 'three';
import { buildStage, pbr, Timer, type Ctx, type Demo, type DemoDef } from '../common';
import { Fx } from '../fx';

type V = [number, number, number];

/** The smallest surface the three engines share, so the same scene can be run on each. */
interface Engine {
  box(pos: V, half: V, mass: number): void;
  ball(pos: V, radius: number, mass: number, vel: V): void;
  step(h: number): void;
  /** Writes position (3) + quaternion (4) of body i into out. */
  read(i: number, out: Float32Array): void;
  awake(): number;
  dispose(): void;
}

async function rapierEngine(): Promise<Engine> {
  const { RAPIER, initRapier } = await import('../phys');
  await initRapier();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(0.8));
  const bodies: InstanceType<typeof RAPIER.RigidBody>[] = [];
  return {
    box(p, h, mass) {
      const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...p));
      world.createCollider(RAPIER.ColliderDesc.cuboid(...h).setMass(mass).setFriction(0.8).setRestitution(0.05), b);
      bodies.push(b);
    },
    ball(p, r, mass, v) {
      const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...p).setLinvel(...v).setCcdEnabled(true));
      world.createCollider(RAPIER.ColliderDesc.ball(r).setMass(mass).setFriction(0.8), b);
      bodies.push(b);
    },
    step(h) {
      world.timestep = h;
      world.step();
    },
    read(i, out) {
      const t = bodies[i].translation();
      const r = bodies[i].rotation();
      out.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w]);
    },
    awake() {
      let n = 0;
      world.forEachActiveRigidBody(() => n++);
      return n;
    },
    dispose: () => world.free(),
  };
}

async function cannonEngine(): Promise<Engine> {
  const CANNON = await import('cannon-es');
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  (world.solver as InstanceType<typeof CANNON.GSSolver>).iterations = 10;
  world.defaultContactMaterial.friction = 0.8;
  world.defaultContactMaterial.restitution = 0.05;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);
  const bodies: InstanceType<typeof CANNON.Body>[] = [];
  return {
    box(p, h, mass) {
      const b = new CANNON.Body({ mass, shape: new CANNON.Box(new CANNON.Vec3(...h)), position: new CANNON.Vec3(...p), sleepSpeedLimit: 0.15, sleepTimeLimit: 0.5 });
      world.addBody(b);
      bodies.push(b);
    },
    ball(p, r, mass, v) {
      const b = new CANNON.Body({ mass, shape: new CANNON.Sphere(r), position: new CANNON.Vec3(...p), velocity: new CANNON.Vec3(...v) });
      world.addBody(b);
      bodies.push(b);
    },
    step: (h) => world.step(h),
    read(i, out) {
      const { position: t, quaternion: r } = bodies[i];
      out.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w]);
    },
    awake: () => bodies.reduce((n, b) => n + (b.sleepState === CANNON.Body.SLEEPING ? 0 : 1), 0),
    dispose() {},
  };
}

async function joltEngine(): Promise<Engine> {
  const Jolt = await (await import('jolt-physics/wasm-compat')).default();
  const STATIC = 0;
  const MOVING = 1;
  const settings = new Jolt.JoltSettings();
  const pairs = new Jolt.ObjectLayerPairFilterTable(2);
  pairs.EnableCollision(STATIC, MOVING);
  pairs.EnableCollision(MOVING, MOVING);
  const bp = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
  bp.MapObjectToBroadPhaseLayer(STATIC, new Jolt.BroadPhaseLayer(0));
  bp.MapObjectToBroadPhaseLayer(MOVING, new Jolt.BroadPhaseLayer(1));
  settings.mObjectLayerPairFilter = pairs;
  settings.mBroadPhaseLayerInterface = bp;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pairs, 2);
  const jolt = new Jolt.JoltInterface(settings);
  Jolt.destroy(settings);
  const system = jolt.GetPhysicsSystem();
  const iface = system.GetBodyInterface();
  type JBody = ReturnType<typeof iface.CreateBody>;
  const bodies: JBody[] = [];
  const make = (shape: InstanceType<typeof Jolt.Shape>, p: V, mass: number, vel?: V): void => {
    const pos = new Jolt.RVec3(...p);
    const rot = new Jolt.Quat(0, 0, 0, 1);
    const cs = new Jolt.BodyCreationSettings(shape, pos, rot, mass > 0 ? Jolt.EMotionType_Dynamic : Jolt.EMotionType_Static, mass > 0 ? MOVING : STATIC);
    cs.mFriction = 0.8;
    cs.mRestitution = 0.05;
    if (mass > 0) {
      cs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
      cs.mMassPropertiesOverride.mMass = mass;
    }
    if (vel) {
      cs.mMotionQuality = Jolt.EMotionQuality_LinearCast;
      const v = new Jolt.Vec3(...vel);
      cs.mLinearVelocity = v;
      Jolt.destroy(v);
    }
    const body = iface.CreateBody(cs);
    iface.AddBody(body.GetID(), Jolt.EActivation_Activate);
    Jolt.destroy(cs);
    Jolt.destroy(pos);
    Jolt.destroy(rot);
    if (mass > 0) bodies.push(body);
  };
  const half = (h: V): InstanceType<typeof Jolt.BoxShape> => {
    const v = new Jolt.Vec3(...h);
    const s = new Jolt.BoxShape(v, 0.02);
    Jolt.destroy(v);
    return s;
  };
  make(half([40, 0.5, 40]), [0, -0.5, 0], 0);
  return {
    box: (p, h, mass) => make(half(h), p, mass),
    ball: (p, r, mass, v) => make(new Jolt.SphereShape(r), p, mass, v),
    step: (h) => jolt.Step(h, 1),
    read(i, out) {
      const t = bodies[i].GetPosition();
      const r = bodies[i].GetRotation();
      out.set([t.GetX(), t.GetY(), t.GetZ(), r.GetX(), r.GetY(), r.GetZ(), r.GetW()]);
    },
    awake: () => bodies.reduce((n, b) => n + (b.IsActive() ? 1 : 0), 0),
    dispose: () => Jolt.destroy(jolt),
  };
}

async function harness(ctx: Ctx, name: string, make: () => Promise<Engine>, color: number): Promise<Demo> {
  const { scene, camera, controls } = ctx;
  buildStage(ctx);
  const fx = new Fx(scene);
  const opt = { rows: 12, cols: 14, walls: 2, pile: 300, ballSpeed: 35 };
  const g = ctx.gui;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const brickMat = pbr('large_sandstone_blocks_01', 0.3);
  const pileMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const ballMat = new THREE.MeshStandardMaterial({ color: 0x9b5cff, emissive: 0x9b5cff, emissiveIntensity: 1.5 });
  const CAP = 4000;
  const bricks = new THREE.InstancedMesh(boxGeo, brickMat, CAP);
  const pile = new THREE.InstancedMesh(boxGeo, pileMat, CAP);
  const balls = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), ballMat, 64);
  for (const im of [bricks, pile, balls]) {
    im.castShadow = im.receiveShadow = true;
    im.frustumCulled = false;
    im.count = 0;
    scene.add(im);
  }
  // kind 0 brick, 1 pile cube, 2 ball; one entry per engine body, in creation order.
  let kinds: { kind: number; scale: THREE.Vector3 }[] = [];
  let engine: Engine | null = null;
  const timer = new Timer();
  let building = false;
  const BW = 0.6;
  const BH = 0.3;

  const build = async (): Promise<void> => {
    if (building) return;
    building = true;
    engine?.dispose();
    engine = null;
    const e = await make();
    kinds = [];
    for (let w = 0; w < opt.walls; w++)
      for (let r = 0; r < opt.rows; r++)
        for (let c = 0; c < opt.cols; c++) {
          e.box([(c - opt.cols / 2 + (r % 2) * 0.5) * BW, BH / 2 + r * BH, -w * 2.5], [BW / 2, BH / 2, 0.15], 0.1);
          kinds.push({ kind: 0, scale: new THREE.Vector3(BW, BH, 0.3) });
        }
    for (let i = 0; i < opt.pile; i++) {
      const s = 0.35;
      e.box([-7 + (i % 5) * 0.45 + ((i * 7) % 3) * 0.02, 0.4 + Math.floor(i / 25) * 0.5, 2 + (Math.floor(i / 5) % 5) * 0.45], [s / 2, s / 2, s / 2], 0.05);
      kinds.push({ kind: 1, scale: new THREE.Vector3(s, s, s) });
    }
    engine = e;
    building = false;
  };
  g.add(opt, 'rows', 4, 24, 1).onFinishChange(() => void build());
  g.add(opt, 'cols', 4, 30, 1).onFinishChange(() => void build());
  g.add(opt, 'walls', 1, 5, 1).onFinishChange(() => void build());
  g.add(opt, 'pile', 0, 1500, 50).name('loose cubes').onFinishChange(() => void build());
  g.add(opt, 'ballSpeed', 8, 80);
  await build();

  ctx.onClick((ray) => {
    if (!engine || kinds.filter((k) => k.kind === 2).length >= 64) return;
    const p = camera.position.clone().addScaledVector(ray.direction, 1.5);
    const v = ray.direction.clone().multiplyScalar(opt.ballSpeed);
    engine.ball([p.x, p.y, p.z], 0.4, 3, [v.x, v.y, v.z]);
    kinds.push({ kind: 2, scale: new THREE.Vector3(0.4, 0.4, 0.4) });
    fx.flash(p, 0xb47bff, 1.5);
  });
  ctx.onKey((code) => {
    if (code === 'KeyR') void build();
  });
  camera.position.set(6, 5, 13);
  controls.target.set(-1, 1.6, 0);

  const buf = new Float32Array(7);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  let acc = 0;
  return {
    update(dt) {
      if (!engine) return;
      acc = Math.min(acc + dt, 3 / 60);
      let ms = 0;
      let stepped = false;
      while (acc >= 1 / 60) {
        acc -= 1 / 60;
        const t0 = performance.now();
        engine.step(1 / 60);
        ms += performance.now() - t0;
        stepped = true;
        // A slow engine gets one step per frame (it runs in slow motion) rather than freezing the page.
        if (ms > 16) acc = 0;
      }
      if (stepped) timer.push(ms);
      const n = [0, 0, 0];
      const ims = [bricks, pile, balls];
      for (let i = 0; i < kinds.length; i++) {
        engine.read(i, buf);
        m.compose(p.set(buf[0], buf[1], buf[2]), q.set(buf[3], buf[4], buf[5], buf[6]), kinds[i].scale);
        ims[kinds[i].kind].setMatrixAt(n[kinds[i].kind]++, m);
      }
      ims.forEach((im, i) => {
        im.count = n[i];
        im.instanceMatrix.needsUpdate = true;
      });
      fx.update(dt);
      ctx.hud([`${name} step  ${timer.avg.toFixed(2)} ms avg, ${timer.max.toFixed(1)} max`, `bodies       ${kinds.length} (${engine.awake()} awake)`]);
    },
    dispose() {
      engine?.dispose();
    },
  };
}

const KEYS = 'Click: throw a ball · R: rebuild · sliders change the body count';
const SAME = 'Same scene on every engine entry: brick walls, a pile of loose cubes, thrown balls. Compare the step time and how stable the stacks are.';

export const engines: DemoDef[] = [
  {
    id: 'engine-rapier',
    group: 'Engine comparison',
    title: 'Rapier',
    tag: '@dimforge/rapier3d-compat 0.21 · Rust/WASM · Apache-2.0',
    blurb: `${SAME} Rapier is what every other demo in this lab runs on.`,
    keys: KEYS,
    create: (ctx) => harness(ctx, 'rapier', rapierEngine, 0x6fc3e8),
  },
  {
    id: 'engine-jolt',
    group: 'Engine comparison',
    title: 'Jolt',
    tag: 'jolt-physics 1.1 · C++/WASM · MIT',
    blurb: `${SAME} Jolt is the engine behind Horizon Forbidden West; its JS API is a raw C++ binding, so every vector has to be created and destroyed by hand.`,
    keys: KEYS,
    create: (ctx) => harness(ctx, 'jolt', joltEngine, 0xf2a65a),
  },
  {
    id: 'engine-cannon',
    group: 'Engine comparison',
    title: 'cannon-es',
    tag: 'cannon-es 0.20 · pure JavaScript · MIT',
    blurb: `${SAME} cannon-es is plain JavaScript with no WASM; simplest to read, slowest to run, last released in 2022.`,
    keys: KEYS,
    create: (ctx) => harness(ctx, 'cannon', cannonEngine, 0x8fd694),
  },
];
