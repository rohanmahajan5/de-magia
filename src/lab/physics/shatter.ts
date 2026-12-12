import * as THREE from 'three';
import { DestructibleMesh, FractureOptions } from '@dgreenheck/three-pinata';
import { G, hullShape, Phys, RAPIER, type BodyOpts } from './phys';

export interface ShatterOpts {
  count: number;
  method?: 'voronoi' | 'simple';
  mode?: '3D' | '2.5D';
  /** World-space impact point: more, smaller fragments near it. */
  impact?: THREE.Vector3;
  impactRadius?: number;
  seed?: number;
  approx?: boolean;
}

export interface Piece {
  mesh: DestructibleMesh;
  body: RAPIER.RigidBody;
  volume: number;
}

/** A top-level destructible (identity scale) with separate outer and cut-face materials. */
export function destructible(geometry: THREE.BufferGeometry, outer: THREE.Material, inner: THREE.Material, x = 0, y = 0, z = 0): DestructibleMesh {
  const m = new DestructibleMesh(geometry, outer, inner);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * three-pinata fracture + Rapier convex hull per fragment.
 * Returns the wall-clock cost so the lab can show what a runtime fracture costs on the main thread.
 */
export function shatter(phys: Phys, scene: THREE.Scene, target: DestructibleMesh, o: ShatterOpts, body: BodyOpts = {}): { pieces: Piece[]; ms: number } {
  target.updateMatrixWorld(true);
  const t0 = performance.now();
  const options = new FractureOptions({
    fractureMethod: o.method ?? 'voronoi',
    fragmentCount: o.count,
    seed: o.seed,
    voronoiOptions: {
      mode: o.mode ?? '3D',
      impactPoint: o.impact ? target.worldToLocal(o.impact.clone()) : undefined,
      impactRadius: o.impactRadius,
      useApproximation: o.approx ?? o.count > 40,
    },
  });
  let frags: DestructibleMesh[] = [];
  try {
    frags = target.fracture(options);
  } catch {
    return { pieces: [], ms: performance.now() - t0 };
  }
  const pieces: Piece[] = [];
  for (const f of frags) {
    const pos = f.geometry.attributes.position;
    if (!pos || pos.count < 4) continue;
    f.castShadow = true;
    f.receiveShadow = true;
    f.geometry.computeBoundingBox();
    const s = f.geometry.boundingBox!.getSize(new THREE.Vector3());
    const shape = hullShape(f.geometry) ?? RAPIER.ColliderDesc.ball(Math.max(s.x, s.y, s.z) / 2);
    scene.add(f);
    const b = phys.add(f, shape, { member: G.DEBRIS, density: 2.2, friction: 0.8, ...body });
    pieces.push({ mesh: f, body: b, volume: s.x * s.y * s.z });
  }
  return { pieces, ms: performance.now() - t0 };
}

/** Shrink-and-remove for old debris so body counts stay bounded. */
export class DebrisPool {
  private live: { piece: Piece; age: number }[] = [];
  lifetime = 12;
  max = 600;
  constructor(private phys: Phys) {}

  add(pieces: Piece[]): void {
    for (const piece of pieces) this.live.push({ piece, age: 0 });
    while (this.live.length > this.max) this.drop(0);
  }

  private drop(i: number): void {
    const { piece } = this.live[i];
    this.phys.remove(piece.body);
    piece.mesh.geometry.dispose();
    this.live.splice(i, 1);
  }

  get count(): number {
    return this.live.length;
  }

  take(body: RAPIER.RigidBody): Piece | null {
    const i = this.live.findIndex((l) => l.piece.body.handle === body.handle);
    if (i < 0) return null;
    const [l] = this.live.splice(i, 1);
    return l.piece;
  }

  clear(): void {
    while (this.live.length) this.drop(0);
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      l.age += dt;
      const left = this.lifetime - l.age;
      if (left <= 0) this.drop(i);
      else if (left < 0.6) l.piece.mesh.scale.setScalar(left / 0.6);
    }
  }
}
