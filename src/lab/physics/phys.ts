import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Timer } from './common';

export { RAPIER };

let ready: Promise<void> | null = null;
export function initRapier(): Promise<void> {
  if (!ready) ready = RAPIER.init();
  return ready;
}

/** Collision groups: membership in the high 16 bits, filter in the low 16. */
export const G = {
  WORLD: 0x0001,
  PROP: 0x0002,
  DEBRIS: 0x0004,
  CHAR: 0x0008,
  RAGDOLL: 0x0010,
  SHOT: 0x0020,
};
export const groups = (member: number, filter: number): number => ((member & 0xffff) << 16) | (filter & 0xffff);
const ALL = 0xffff;

export interface BodyOpts {
  type?: 'dynamic' | 'fixed' | 'kinematic';
  density?: number;
  friction?: number;
  restitution?: number;
  ccd?: boolean;
  member?: number;
  filter?: number;
  linDamp?: number;
  angDamp?: number;
  events?: boolean;
  sleeping?: boolean;
}

export type HitFn = (other: RAPIER.Collider, self: RAPIER.Collider) => void;

/** Thin Rapier world wrapper: fixed 60 Hz step, mesh sync, contact callbacks, collider debug lines. */
export class Phys {
  world: RAPIER.World;
  events = new RAPIER.EventQueue(true);
  timer = new Timer();
  private pairs = new Map<number, { mesh: THREE.Object3D; body: RAPIER.RigidBody }>();
  private hitFns = new Map<number, HitFn>();
  private acc = 0;
  private debugLines: THREE.LineSegments;
  showDebug = false;
  /** False until the first step: scene queries (character controller, raycasts) see nothing before it. */
  ready = false;
  /** Called once per fixed step, before the world steps. */
  preStep: ((h: number) => void) | null = null;

  constructor(private scene: THREE.Scene, gravity = -9.81) {
    this.world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.debugLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }),
    );
    this.debugLines.frustumCulled = false;
    this.debugLines.renderOrder = 10;
    this.debugLines.visible = false;
    scene.add(this.debugLines);
  }

  private bodyDesc(o: BodyOpts): RAPIER.RigidBodyDesc {
    const d =
      o.type === 'fixed'
        ? RAPIER.RigidBodyDesc.fixed()
        : o.type === 'kinematic'
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.dynamic();
    if (o.ccd) d.setCcdEnabled(true);
    if (o.linDamp !== undefined) d.setLinearDamping(o.linDamp);
    if (o.angDamp !== undefined) d.setAngularDamping(o.angDamp);
    if (o.sleeping) d.setSleeping(true);
    return d;
  }

  private finish(desc: RAPIER.ColliderDesc, o: BodyOpts): RAPIER.ColliderDesc {
    desc
      .setDensity(o.density ?? 1)
      .setFriction(o.friction ?? 0.7)
      .setRestitution(o.restitution ?? 0.05)
      .setCollisionGroups(groups(o.member ?? G.PROP, o.filter ?? ALL));
    if (o.events) desc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    return desc;
  }

  /** Create a body at the mesh's current world transform and keep the mesh in sync with it. */
  add(mesh: THREE.Object3D, shape: RAPIER.ColliderDesc, o: BodyOpts = {}): RAPIER.RigidBody {
    const p = mesh.position;
    const q = mesh.quaternion;
    const body = this.world.createRigidBody(this.bodyDesc(o).setTranslation(p.x, p.y, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
    this.world.createCollider(this.finish(shape, o), body);
    if (o.type !== 'fixed') this.pairs.set(body.handle, { mesh, body });
    return body;
  }

  box(mesh: THREE.Mesh, o: BodyOpts = {}): RAPIER.RigidBody {
    mesh.geometry.computeBoundingBox();
    const s = mesh.geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(mesh.scale).multiplyScalar(0.5);
    return this.add(mesh, RAPIER.ColliderDesc.cuboid(s.x, s.y, s.z), o);
  }

  ball(mesh: THREE.Mesh, radius: number, o: BodyOpts = {}): RAPIER.RigidBody {
    return this.add(mesh, RAPIER.ColliderDesc.ball(radius), o);
  }

  /** Convex hull of the mesh's vertices (scaled by mesh.scale). Returns null for degenerate input. */
  hull(mesh: THREE.Mesh, o: BodyOpts = {}): RAPIER.RigidBody | null {
    const shape = hullShape(mesh.geometry, mesh.scale);
    return shape ? this.add(mesh, shape, o) : null;
  }

  /** Static triangle mesh collider from any object (world transform baked in). */
  trimesh(obj: THREE.Object3D, o: BodyOpts = {}): RAPIER.RigidBody {
    obj.updateWorldMatrix(true, true);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    obj.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      const pos = g.attributes.position;
      const verts = new Float32Array(pos.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        verts.set([v.x, v.y, v.z], i * 3);
      }
      const idx = g.index ? new Uint32Array(g.index.array) : new Uint32Array(Array.from({ length: pos.count }, (_, i) => i));
      this.world.createCollider(this.finish(RAPIER.ColliderDesc.trimesh(verts, idx), { member: G.WORLD, ...o }), body);
    });
    return body;
  }

  ground(size = 60): RAPIER.RigidBody {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size / 2, 0.5, size / 2).setFriction(0.9).setCollisionGroups(groups(G.WORLD, ALL)),
      body,
    );
    return body;
  }

  track(mesh: THREE.Object3D, body: RAPIER.RigidBody): void {
    this.pairs.set(body.handle, { mesh, body });
  }

  forEachPair(fn: (mesh: THREE.Object3D, body: RAPIER.RigidBody) => void): void {
    for (const { mesh, body } of this.pairs.values()) fn(mesh, body);
  }

  onHit(body: RAPIER.RigidBody, fn: HitFn): void {
    for (let i = 0; i < body.numColliders(); i++) {
      const c = body.collider(i);
      c.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      this.hitFns.set(c.handle, fn);
    }
  }

  remove(body: RAPIER.RigidBody, removeMesh = true): void {
    if (!this.world.bodies.contains(body.handle)) return;
    for (let i = 0; i < body.numColliders(); i++) this.hitFns.delete(body.collider(i).handle);
    const pair = this.pairs.get(body.handle);
    if (pair && removeMesh) pair.mesh.removeFromParent();
    this.pairs.delete(body.handle);
    this.world.removeRigidBody(body);
  }

  /** Radial impulse on every dynamic body within radius; falls off linearly. */
  blast(center: THREE.Vector3, radius: number, strength: number, up = 0.35): number {
    let n = 0;
    const d = new THREE.Vector3();
    this.world.forEachRigidBody((b) => {
      if (!b.isDynamic()) return;
      const t = b.translation();
      d.set(t.x - center.x, t.y - center.y, t.z - center.z);
      const dist = d.length();
      if (dist > radius) return;
      const k = (1 - dist / radius) * strength * b.mass();
      d.normalize();
      d.y += up;
      b.applyImpulse({ x: d.x * k, y: d.y * k, z: d.z * k }, true);
      b.applyTorqueImpulse({ x: (Math.random() - 0.5) * k * 0.2, y: (Math.random() - 0.5) * k * 0.2, z: (Math.random() - 0.5) * k * 0.2 }, true);
      n++;
    });
    return n;
  }

  get bodyCount(): number {
    return this.world.bodies.len();
  }

  get awakeCount(): number {
    let n = 0;
    this.world.forEachActiveRigidBody(() => n++);
    return n;
  }

  step(dt: number): void {
    const h = 1 / 60;
    this.acc = Math.min(this.acc + dt, h * 6);
    let ms = 0;
    let stepped = false;
    while (this.acc >= h) {
      this.acc -= h;
      this.preStep?.(h);
      const t0 = performance.now();
      this.world.timestep = h;
      this.world.step(this.events);
      ms += performance.now() - t0;
      stepped = true;
      this.ready = true;
      this.events.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const f1 = this.hitFns.get(h1);
        const f2 = this.hitFns.get(h2);
        if (!f1 && !f2) return;
        const c1 = this.world.getCollider(h1);
        const c2 = this.world.getCollider(h2);
        if (!c1 || !c2) return;
        f1?.(c2, c1);
        f2?.(c1, c2);
      });
    }
    if (stepped) this.timer.push(ms);
    for (const { mesh, body } of this.pairs.values()) {
      if (body.isSleeping() && !body.isKinematic()) continue;
      const t = body.translation();
      const r = body.rotation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
    this.debugLines.visible = this.showDebug;
    if (this.showDebug) {
      const { vertices, colors } = this.world.debugRender();
      const g = this.debugLines.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    }
  }

  hudLines(): string[] {
    return [
      `rapier step  ${this.timer.avg.toFixed(2)} ms avg, ${this.timer.max.toFixed(1)} max`,
      `bodies       ${this.bodyCount} (${this.awakeCount} awake)`,
    ];
  }

  dispose(): void {
    this.world.free();
    this.events.free();
  }
}

export function hullShape(geometry: THREE.BufferGeometry, scale?: THREE.Vector3): RAPIER.ColliderDesc | null {
  const pos = geometry.attributes.position;
  if (!pos || pos.count < 4) return null;
  const pts = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    pts[i * 3] = pos.getX(i) * (scale?.x ?? 1);
    pts[i * 3 + 1] = pos.getY(i) * (scale?.y ?? 1);
    pts[i * 3 + 2] = pos.getZ(i) * (scale?.z ?? 1);
  }
  return RAPIER.ColliderDesc.convexHull(pts);
}

export const v3 = (v: { x: number; y: number; z: number }): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);
