import * as THREE from 'three';
import type { DestructibleMesh } from '@dgreenheck/three-pinata';
import { pbr, type Mannequin } from '../physics/common';
import { G, groups, hullShape, initRapier, Phys, RAPIER } from '../physics/phys';
import { barrelShape, columnGeometry, loadProp, mesh as makePropMesh, type PropAsset } from '../physics/props';
import { Ragdoll } from '../physics/ragdoll';
import { DebrisPool, destructible, shatter, type Piece } from '../physics/shatter';

export interface ImpulseOptions {
  /** Allow this impact to fracture pillars and breakable props (default: true). */
  breakable?: boolean;
  /** Upward lift added to radial impulses (default: 0.4). */
  up?: number;
  /** Optional directional bias (e.g. bolt flight or melee swing direction). */
  dir?: THREE.Vector3;
}

export interface PhysicsStats {
  stepMs: number;
  maxStepMs: number;
  bodies: number;
  awake: number;
  debris: number;
  debrisMax: number;
  bakeMs: number;
  pillarsIntact: number;
  propsIntact: number;
}

export interface TargetBinding {
  root: THREE.Group;
  skeletonRoot: THREE.Object3D;
}

interface PillarChunk extends Piece {
  pillar: number;
  band: number;
  free: boolean;
}

interface PillarSpec {
  x: number;
  z: number;
  height: number;
  radius: number;
  seed: number;
}

interface BreakableProp {
  kind: 'vase' | 'bust' | 'barrel';
  mesh: DestructibleMesh;
  body: RAPIER.RigidBody;
  innerMat: THREE.Material;
  breakThreshold: number;
  fragments: number;
  broken: boolean;
}

const PILLAR_BANDS = 6;
const PILLAR_CHUNKS = 18;
const PILLAR_BAND_THRESHOLD = 0.55;
const DEBRIS_BUDGET = 160;
const DEBRIS_LIFETIME = 14;
const DEBRIS_FILTER = G.WORLD | G.PROP | G.RAGDOLL;

const PILLAR_SPECS: PillarSpec[] = [
  { x: -7.4, z: 3.8, height: 3.9, radius: 0.44, seed: 11 },
  { x: 7.4, z: 3.8, height: 3.9, radius: 0.44, seed: 17 },
  { x: -6.6, z: 10.6, height: 3.5, radius: 0.42, seed: 23 },
  { x: 6.6, z: 10.6, height: 3.5, radius: 0.42, seed: 29 },
  { x: -7.0, z: -2.6, height: 3.2, radius: 0.42, seed: 37 },
  { x: 7.0, z: -2.6, height: 3.2, radius: 0.42, seed: 43 },
];

const VASE_SPOTS: [number, number][] = [
  [-5.6, 5.2],
  [5.7, 5.0],
  [-4.9, 9.6],
  [5.2, 9.4],
];

const BUST_SPOTS: [number, number][] = [
  [-5.4, -0.8],
  [5.4, -0.8],
];

const BARREL_SPOTS: [number, number][] = [
  [-6.1, 2.2],
  [6.0, 2.1],
  [4.8, 7.6],
];

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function collectBones(root: THREE.Object3D): Map<string, THREE.Bone> {
  const bones = new Map<string, THREE.Bone>();
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const bone = o as THREE.Bone;
    const orig = o.userData.name as string | undefined;
    if (orig) bones.set(orig, bone);
    bones.set(o.name, bone);
    const dotted = o.name.replace(/^(DEF-[a-z_]+)([LR]|\d{3})$/, '$1.$2');
    if (dotted !== o.name && !bones.has(dotted)) bones.set(dotted, bone);
  });
  return bones;
}

/**
 * Self-contained Rapier physics module for `/lab/world/`.
 * Owns terrain heightfield collider, pre-fractured destructible stone pillars,
 * Voronoi-breakable props with a bounded debris pool, knockback impulses, and
 * a 13-body ragdoll for the target dummy on death.
 */
export class WorldPhysics {
  private phys: Phys;
  private pool: DebrisPool;
  private ragdoll: Ragdoll;
  private hipsBone: THREE.Bone | null = null;
  private hipsRestPos = new THREE.Vector3();
  private hipsRestQuat = new THREE.Quaternion();

  private chunks: PillarChunk[] = [];
  private bandTotals: number[][] = [];
  private pillarBases: THREE.Mesh[] = [];
  private pillarBaseBodies: RAPIER.RigidBody[] = [];
  private props: BreakableProp[] = [];
  private propByBody = new Map<number, BreakableProp>();
  private chunkByBody = new Map<number, PillarChunk>();

  private marbleMat: THREE.MeshStandardMaterial;
  private marbleInnerMat: THREE.MeshStandardMaterial;
  private sandMat: THREE.MeshStandardMaterial;
  private clayMat: THREE.MeshStandardMaterial;
  private woodMat: THREE.MeshStandardMaterial;

  private vaseAsset: PropAsset;
  private bustAsset: PropAsset;
  private barrelAsset: PropAsset;

  private targetKbVel = new THREE.Vector3();
  private bakeMs = 0;

  private constructor(
    private scene: THREE.Scene,
    private heightAt: (x: number, z: number) => number,
    private target: TargetBinding,
    private originX: number,
    private originZ: number,
    vaseAsset: PropAsset,
    bustAsset: PropAsset,
    barrelAsset: PropAsset,
  ) {
    this.phys = new Phys(scene, -14.5);
    this.pool = new DebrisPool(this.phys);
    this.pool.max = DEBRIS_BUDGET;
    this.pool.lifetime = DEBRIS_LIFETIME;

    this.vaseAsset = vaseAsset;
    this.bustAsset = bustAsset;
    this.barrelAsset = barrelAsset;

    // Warm, sunlit stone/clay/wood materials matching Teyvat Day & Erdtree Gold.
    this.marbleMat = pbr('marble_01', 1, 0xfff6e8);
    this.marbleInnerMat = new THREE.MeshStandardMaterial({ color: 0xf4eee2, roughness: 0.92 });
    this.sandMat = pbr('large_sandstone_blocks_01', 1, 0xffe9bf);
    this.clayMat = new THREE.MeshStandardMaterial({ color: 0xd4966e, roughness: 0.9 });
    this.woodMat = new THREE.MeshStandardMaterial({ color: 0xc28f5a, roughness: 0.9 });

    this.buildTerrainCollider();

    // Build Mannequin adapter around the target dummy's cloned UAL skeleton.
    const bones = collectBones(target.skeletonRoot);
    this.hipsBone = bones.get('DEF-hips') ?? bones.get('DEF-hips') ?? null;
    if (this.hipsBone) {
      this.hipsRestPos.copy(this.hipsBone.position);
      this.hipsRestQuat.copy(this.hipsBone.quaternion);
    }
    const manAdapter: Mannequin = {
      root: target.skeletonRoot,
      bones,
      mixer: new THREE.AnimationMixer(target.skeletonRoot),
      clips: new Map(),
      current: null,
      play: () => {
        throw new Error('unused');
      },
    };
    this.ragdoll = new Ragdoll(this.phys, manAdapter);
    this.phys.preStep = () => this.ragdoll.preStep();

    this.buildArena();
  }

  static async create(
    scene: THREE.Scene,
    heightAt: (x: number, z: number) => number,
    target: TargetBinding,
    origin: { x: number; z: number } = { x: 0, z: 0 },
  ): Promise<WorldPhysics> {
    const [, vaseAsset, bustAsset, barrelAsset] = await Promise.all([
      initRapier(),
      loadProp('antique_ceramic_vase_01', 1.85),
      loadProp('marble_bust_01', 2.0),
      loadProp('wine_barrel_01', 1.0),
    ]);
    return new WorldPhysics(scene, heightAt, target, origin.x, origin.z, vaseAsset, bustAsset, barrelAsset);
  }

  private buildTerrainCollider(): void {
    // 64x64 local heightfield covering 96m x 96m centered on the combat clearing.
    // Rapier 3D heightfield uses column-major storage: col -> X, row -> Z, index = col * (nrows + 1) + row.
    const nrows = 64;
    const ncols = 64;
    const span = 96;
    const heights = new Float32Array((nrows + 1) * (ncols + 1));
    for (let col = 0; col <= ncols; col++) {
      const wx = this.originX + (col / ncols - 0.5) * span;
      for (let row = 0; row <= nrows; row++) {
        const wz = this.originZ + (row / nrows - 0.5) * span;
        heights[col * (nrows + 1) + row] = this.heightAt(wx, wz);
      }
    }
    const body = this.phys.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(this.originX, 0, this.originZ),
    );
    const colDesc = RAPIER.ColliderDesc.heightfield(nrows, ncols, heights, { x: span, y: 1, z: span })
      .setFriction(0.9)
      .setRestitution(0.05)
      .setCollisionGroups(groups(G.WORLD, 0xffff));
    this.phys.world.createCollider(colDesc, body);
  }

  private clearArena(): void {
    this.pool.clear();
    for (const c of this.chunks) {
      if (!c.free) {
        this.phys.remove(c.body);
        c.mesh.removeFromParent();
        c.mesh.geometry.dispose();
      }
    }
    for (const m of this.pillarBases) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    for (const b of this.pillarBaseBodies) this.phys.remove(b, false);
    for (const p of this.props) {
      if (!p.broken) {
        this.phys.remove(p.body);
        p.mesh.removeFromParent();
      }
    }
    this.chunks = [];
    this.bandTotals = [];
    this.pillarBases = [];
    this.pillarBaseBodies = [];
    this.props = [];
    this.propByBody.clear();
    this.chunkByBody.clear();
  }

  private buildArena(): void {
    this.clearArena();
    this.bakeMs = 0;

    // 1. Pre-fractured stone pillars framing the combat clearing.
    PILLAR_SPECS.forEach((spec, pi) => {
      const wx = this.originX + spec.x;
      const wz = this.originZ + spec.z;
      const gy = this.heightAt(wx, wz);

      // Fixed sandstone plinth base (stays behind as a ruin stump after collapse).
      const plinthH = 0.42;
      const plinthW = spec.radius * 2.55;
      const plinth = makePropMesh(new THREE.BoxGeometry(plinthW, plinthH, plinthW), this.sandMat, wx, gy + plinthH * 0.5 - 0.08, wz);
      this.scene.add(plinth);
      const plinthBody = this.phys.box(plinth, { type: 'fixed', member: G.WORLD });
      this.pillarBases.push(plinth);
      this.pillarBaseBodies.push(plinthBody);

      const baseTopY = gy + plinthH - 0.08;
      const src = destructible(columnGeometry(spec.radius, spec.height, 18), this.marbleMat, this.marbleInnerMat, wx, baseTopY + spec.height * 0.5, wz);
      const res = shatter(
        this.phys,
        this.scene,
        src,
        { count: PILLAR_CHUNKS, seed: spec.seed, approx: false },
        { type: 'fixed', member: G.PROP, density: 2.3, friction: 0.85 },
      );
      src.geometry.dispose();
      this.bakeMs += res.ms;
      this.bandTotals[pi] = new Array<number>(PILLAR_BANDS).fill(0);
      for (const p of res.pieces) {
        const relY = THREE.MathUtils.clamp((p.mesh.position.y - baseTopY) / spec.height, 0, 0.999);
        const band = Math.floor(relY * PILLAR_BANDS);
        this.bandTotals[pi][band]++;
        const chunk: PillarChunk = { ...p, pillar: pi, band, free: false };
        this.chunks.push(chunk);
        this.chunkByBody.set(p.body.handle, chunk);
      }
    });

    // 2. Breakable ceramic vases (runtime Voronoi shatter on any solid hit).
    for (const [rx, rz] of VASE_SPOTS) {
      const wx = this.originX + rx;
      const wz = this.originZ + rz;
      const gy = this.heightAt(wx, wz);
      const m = destructible(this.vaseAsset.geometry, this.vaseAsset.material, this.clayMat, wx, gy + this.vaseAsset.size.y * 0.5 - 0.03, wz);
      this.scene.add(m);
      const shape = hullShape(this.vaseAsset.geometry) ?? RAPIER.ColliderDesc.cylinder(this.vaseAsset.size.y * 0.5, this.vaseAsset.size.x * 0.45);
      const body = this.phys.add(m, shape, { type: 'fixed', member: G.PROP, density: 1.6 });
      const prop: BreakableProp = { kind: 'vase', mesh: m, body, innerMat: this.clayMat, breakThreshold: 1.4, fragments: 14, broken: false };
      this.props.push(prop);
      this.propByBody.set(body.handle, prop);
    }

    // 3. Breakable marble busts on low sandstone pedestals.
    for (const [rx, rz] of BUST_SPOTS) {
      const wx = this.originX + rx;
      const wz = this.originZ + rz;
      const gy = this.heightAt(wx, wz);
      const pedH = 0.72;
      const ped = makePropMesh(new THREE.BoxGeometry(0.75, pedH, 0.75), this.sandMat, wx, gy + pedH * 0.5 - 0.06, wz);
      this.scene.add(ped);
      const pedBody = this.phys.box(ped, { type: 'fixed', member: G.WORLD });
      this.pillarBases.push(ped);
      this.pillarBaseBodies.push(pedBody);

      const m = destructible(this.bustAsset.geometry, this.bustAsset.material, this.marbleInnerMat, wx, gy + pedH - 0.06 + this.bustAsset.size.y * 0.5, wz);
      m.rotation.y = rx < 0 ? 0.65 : -0.65;
      this.scene.add(m);
      const shape = hullShape(this.bustAsset.geometry) ?? RAPIER.ColliderDesc.cuboid(this.bustAsset.size.x * 0.45, this.bustAsset.size.y * 0.5, this.bustAsset.size.z * 0.45);
      const body = this.phys.add(m, shape, { type: 'fixed', member: G.PROP, density: 2.2 });
      const prop: BreakableProp = { kind: 'bust', mesh: m, body, innerMat: this.marbleInnerMat, breakThreshold: 2.2, fragments: 16, broken: false };
      this.props.push(prop);
      this.propByBody.set(body.handle, prop);
    }

    // 4. Dynamic wine barrels (pushable / knocked around by blasts, shatter on heavy hits).
    for (const [rx, rz] of BARREL_SPOTS) {
      const wx = this.originX + rx;
      const wz = this.originZ + rz;
      const gy = this.heightAt(wx, wz);
      const m = destructible(this.barrelAsset.geometry, this.barrelAsset.material, this.woodMat, wx, gy + this.barrelAsset.size.y * 0.5 + 0.02, wz);
      this.scene.add(m);
      const body = this.phys.add(m, barrelShape(this.barrelAsset), {
        type: 'dynamic',
        member: G.PROP,
        density: 0.45,
        friction: 0.75,
        linDamp: 0.25,
        angDamp: 0.4,
        sleeping: true,
      });
      const prop: BreakableProp = { kind: 'barrel', mesh: m, body, innerMat: this.woodMat, breakThreshold: 4.4, fragments: 14, broken: false };
      this.props.push(prop);
      this.propByBody.set(body.handle, prop);
    }
  }

  private freeChunk(c: PillarChunk, from: THREE.Vector3, speed: number, dir?: THREE.Vector3, up = 0.35): void {
    if (c.free) return;
    c.free = true;
    this.chunkByBody.delete(c.body.handle);
    c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    c.body.setLinearDamping(0.15);
    c.body.setAngularDamping(0.35);
    const col = c.body.collider(0);
    col.setCollisionGroups(groups(G.DEBRIS, DEBRIS_FILTER));

    const d = c.mesh.position.clone().sub(from);
    const dist = d.length();
    const k = speed / (1 + dist * 0.55);
    if (dist > 1e-4) d.divideScalar(dist).multiplyScalar(k);
    else d.set((Math.random() - 0.5) * k, k * 0.3, (Math.random() - 0.5) * k);
    if (dir) d.addScaledVector(dir, k * 0.6);
    d.y += Math.max(0.6, k * up);

    c.body.setLinvel(d, true);
    c.body.setAngvel(
      { x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 },
      true,
    );
    this.phys.track(c.mesh, c.body);
    this.pool.add([c]);
  }

  private shatterProp(p: BreakableProp, impact: THREE.Vector3, strength: number, dir?: THREE.Vector3, up = 0.4): number {
    if (p.broken) return 0;
    p.broken = true;
    this.propByBody.delete(p.body.handle);
    this.phys.remove(p.body, false);

    const res = shatter(
      this.phys,
      this.scene,
      p.mesh,
      { count: p.fragments, method: 'voronoi', mode: '3D', impact, impactRadius: 0.55 },
      { member: G.DEBRIS, filter: DEBRIS_FILTER, density: p.kind === 'barrel' ? 0.9 : 2.0, friction: 0.8, linDamp: 0.15, angDamp: 0.35 },
    );
    p.mesh.removeFromParent();
    if (!res.pieces.length) return 0;

    // Multi-island meshes (like hooped barrels) can yield many tiny splinters; keep only the largest chunks.
    let kept = res.pieces;
    if (kept.length > p.fragments) {
      kept.sort((a, b) => b.volume - a.volume);
      for (let i = p.fragments; i < kept.length; i++) {
        this.phys.remove(kept[i].body);
        kept[i].mesh.geometry.dispose();
      }
      kept = kept.slice(0, p.fragments);
    }

    for (const piece of kept) {
      const d = piece.mesh.position.clone().sub(impact);
      const dist = d.length();
      const k = Math.min(11, strength * 1.15) / (1 + dist * 1.1);
      if (dist > 1e-4) d.divideScalar(dist).multiplyScalar(k);
      else d.set(0, k * 0.5, 0);
      if (dir) d.addScaledVector(dir, k * 0.7);
      d.y += k * up + 0.8;
      piece.body.setLinvel(d, true);
      piece.body.setAngvel(
        { x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 },
        true,
      );
    }
    this.pool.add(kept);
    return kept.length;
  }

  /**
   * Apply a radial shockwave / impact impulse at `point`.
   * Fractures nearby pillars & breakable props when `strength` exceeds their threshold
   * and pushes all dynamic props, debris, and active ragdoll bodies.
   */
  impulseAt(point: THREE.Vector3, radius: number, strength: number, opts: ImpulseOptions = {}): number {
    const breakable = opts.breakable ?? true;
    const up = opts.up ?? 0.4;
    const dir = opts.dir;
    let affected = 0;

    if (breakable && strength >= 1.8) {
      const touchedPillars = new Set<number>();
      const speed = Math.min(12, 2.2 + strength * 0.95);
      for (const c of this.chunks) {
        if (c.free) continue;
        if (c.mesh.position.distanceTo(point) > radius + 0.6) continue;
        this.freeChunk(c, point, speed, dir, up);
        touchedPillars.add(c.pillar);
        affected++;
      }

      // Support rule: when a horizontal band loses enough chunks, everything above it collapses.
      for (const pi of touchedPillars) {
        const left = new Array<number>(PILLAR_BANDS).fill(0);
        for (const c of this.chunks) if (c.pillar === pi && !c.free) left[c.band]++;
        const brokenBand = left.findIndex(
          (rem, b) => this.bandTotals[pi][b] > 0 && rem / this.bandTotals[pi][b] < PILLAR_BAND_THRESHOLD,
        );
        if (brokenBand < 0) continue;
        const spec = PILLAR_SPECS[pi];
        const center = new THREE.Vector3(this.originX + spec.x, 0, this.originZ + spec.z);
        for (const c of this.chunks) {
          if (c.pillar === pi && !c.free && c.band >= brokenBand) {
            center.y = c.mesh.position.y;
            this.freeChunk(c, center, 1.4, dir, 0.15);
            affected++;
          }
        }
      }
    }

    if (breakable) {
      for (const p of this.props) {
        if (p.broken) continue;
        const dist = p.mesh.position.distanceTo(point);
        if (dist > radius + 0.55) continue;
        const effective = strength * (1 - Math.min(dist, radius) / (radius + 1.2));
        if (effective >= p.breakThreshold) {
          affected += this.shatterProp(p, point, strength, dir, up);
        }
      }
    }

    // Radial knockback on all dynamic bodies (barrels, debris, active ragdoll limbs).
    affected += this.phys.blast(point, radius * 1.25, Math.min(12, strength * 1.1), up);
    return affected;
  }

  /** Raycast against intact destructible pillars and breakable props; returns hit distance or null. */
  raycastProp(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    if (!this.phys.ready) return null;
    const hit = this.phys.world.castRay(
      new RAPIER.Ray(origin, dir),
      maxDist,
      true,
      undefined,
      groups(0xffff, G.PROP),
    );
    return hit && hit.timeOfImpact > 1.2 ? hit.timeOfImpact : null;
  }

  /**
   * Test a projectile segment against intact pillars and breakable props.
   * On hit, triggers `impulseAt` at the impact point and returns that world point.
   */
  hitSegment(from: THREE.Vector3, to: THREE.Vector3, strength: number, radius = 1.6): THREE.Vector3 | null {
    if (!this.phys.ready) return null;
    _v.subVectors(to, from);
    const len = _v.length();
    if (len < 1e-4) return null;
    _v.divideScalar(len);

    const hit = this.phys.world.castRay(
      new RAPIER.Ray(from, _v),
      len,
      true,
      undefined,
      groups(0xffff, G.PROP),
    );
    if (!hit) return null;

    const point = from.clone().addScaledVector(_v, hit.timeOfImpact);
    this.impulseAt(point, radius, strength, { dir: _v.clone(), up: 0.35 });
    return point;
  }

  /** Apply a horizontal knockback slide to the living target dummy. */
  knockbackTarget(dir: THREE.Vector3, strength: number): void {
    if (this.ragdoll.active) {
      _v.copy(dir).setY(Math.max(dir.y, 0.25)).normalize().multiplyScalar(strength * 14);
      this.ragdoll.impulse(_v);
      return;
    }
    _v.set(dir.x, 0, dir.z);
    if (_v.lengthSq() < 1e-5) return;
    _v.normalize().multiplyScalar(strength);
    this.targetKbVel.add(_v);
    if (this.targetKbVel.length() > 14) this.targetKbVel.setLength(14);
  }

  /** Hand the target dummy over to a 13-body Rapier ragdoll from its current pose. */
  activateTargetRagdoll(dir?: THREE.Vector3, point?: THREE.Vector3, strength = 6): void {
    if (this.ragdoll.active) return;
    this.targetKbVel.set(0, 0, 0);
    const launch = new THREE.Vector3(0, 1.8, 0);
    if (dir && dir.lengthSq() > 1e-5) {
      _v.copy(dir).setY(0).normalize();
      launch.addScaledVector(_v, Math.min(9, strength * 0.95));
      launch.y = Math.min(5.5, 1.6 + strength * 0.32);
    }
    this.ragdoll.activate(launch);
    if (dir && dir.lengthSq() > 1e-5) {
      const imp = dir.clone().setY(0.35).normalize().multiplyScalar(Math.min(180, strength * 18));
      this.ragdoll.impulse(imp, point);
    }
  }

  /** Restore the target dummy from ragdoll back to animated state at `homePos`. */
  resetTargetRagdoll(homePos: THREE.Vector3, homeYaw: number): void {
    this.ragdoll.deactivate();
    this.targetKbVel.set(0, 0, 0);
    if (this.hipsBone) {
      this.hipsBone.position.copy(this.hipsRestPos);
      this.hipsBone.quaternion.copy(this.hipsRestQuat);
    }
    this.target.root.position.copy(homePos);
    this.target.root.rotation.set(0, homeYaw, 0);
    this.target.root.updateMatrixWorld(true);
  }

  isTargetRagdoll(): boolean {
    return this.ragdoll.active;
  }

  /** Push a character position out of intact pillar plinths so the player doesn't clip through stone. */
  resolvePlayerCollision(pos: THREE.Vector3, radius = 0.42): void {
    for (const spec of PILLAR_SPECS) {
      const wx = this.originX + spec.x;
      const wz = this.originZ + spec.z;
      const minR = spec.radius * 1.35 + radius;
      const dx = pos.x - wx;
      const dz = pos.z - wz;
      const d = Math.hypot(dx, dz);
      if (d < minR && d > 1e-4) {
        pos.x = wx + (dx / d) * minR;
        pos.z = wz + (dz / d) * minR;
      }
    }
  }

  step(dt: number): void {
    // Advance target dummy knockback slide while alive.
    if (!this.ragdoll.active && this.targetKbVel.lengthSq() > 1e-4) {
      this.target.root.position.addScaledVector(this.targetKbVel, dt);
      this.resolvePlayerCollision(this.target.root.position, 0.48);
      this.target.root.position.y = this.heightAt(this.target.root.position.x, this.target.root.position.z);
      const decay = Math.exp(-8.5 * dt);
      this.targetKbVel.multiplyScalar(decay);
      if (this.targetKbVel.lengthSq() < 0.002) this.targetKbVel.set(0, 0, 0);
    }

    this.phys.step(dt);
    if (this.ragdoll.active) this.ragdoll.sync();
    this.pool.update(dt);
  }

  /** Rebuild all pillars and breakable props back to their intact state. */
  reset(): void {
    this.buildArena();
  }

  stats(): PhysicsStats {
    let intactPillars = 0;
    for (let pi = 0; pi < PILLAR_SPECS.length; pi++) {
      let hasFixed = false;
      for (const c of this.chunks) {
        if (c.pillar === pi && !c.free) {
          hasFixed = true;
          break;
        }
      }
      if (hasFixed) intactPillars++;
    }
    let intactProps = 0;
    for (const p of this.props) if (!p.broken) intactProps++;
    return {
      stepMs: this.phys.timer.avg,
      maxStepMs: this.phys.timer.max,
      bodies: this.phys.bodyCount,
      awake: this.phys.awakeCount,
      debris: this.pool.count,
      debrisMax: this.pool.max,
      bakeMs: this.bakeMs,
      pillarsIntact: intactPillars,
      propsIntact: intactProps,
    };
  }

  dispose(): void {
    this.ragdoll.deactivate();
    this.clearArena();
    this.phys.dispose();
  }
}

export function flatDir(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
  return _v2.subVectors(to, from).setY(0).normalize().clone();
}
