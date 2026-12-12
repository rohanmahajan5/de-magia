import * as THREE from 'three';
import { clothMaterial, sheetGeometry, type Ctx, type Sheet } from './garments';

/** Shared layout for particle-based techniques: one particle per grid vertex, all sheets in one array. */
export class ParticleLayout {
  sheets: Sheet[];
  offsets: number[] = [];
  count = 0;
  /** Rest-pose world positions (xyz per particle). */
  rest: Float32Array;
  /** Current world positions the meshes are drawn from. */
  pos: Float32Array;
  sheetOf: Uint16Array;
  pinned: Uint8Array;
  meshes: THREE.Mesh[] = [];
  private ctx: Ctx;
  private wire: THREE.LineSegments[] = [];

  constructor(ctx: Ctx) {
    this.ctx = ctx;
    this.sheets = ctx.sheets;
    for (const s of this.sheets) { this.offsets.push(this.count); this.count += s.nu * s.nv; }
    this.rest = new Float32Array(this.count * 3);
    this.pos = new Float32Array(this.count * 3);
    this.sheetOf = new Uint16Array(this.count);
    this.pinned = new Uint8Array(this.count);
    const p = new THREE.Vector3();
    ctx.rig.root.updateMatrixWorld(true);
    this.sheets.forEach((s, si) => {
      const geo = sheetGeometry(s);
      const src = geo.getAttribute('position') as THREE.BufferAttribute;
      const o = this.offsets[si];
      for (let k = 0; k < s.nu * s.nv; k++) {
        p.fromBufferAttribute(src, k).toArray(this.rest, (o + k) * 3);
        ctx.rig.restToWorld(s.anchor, p, p).toArray(this.pos, (o + k) * 3);
        this.sheetOf[o + k] = si;
        this.pinned[o + k] = k < s.nu ? 1 : 0;
      }
      src.setUsage(THREE.DynamicDrawUsage);
      const mesh = new THREE.Mesh(geo, clothMaterial());
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      ctx.scene.add(mesh);
      this.meshes.push(mesh);
      const w = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: 0xff3d7f, depthTest: false }));
      w.visible = false; w.frustumCulled = false; w.renderOrder = 10;
      ctx.scene.add(w);
      this.wire.push(w);
    });
  }

  index(si: number, i: number, j: number): number { return this.offsets[si] + j * this.sheets[si].nu + i; }

  /** Where pinned particle k must be right now. */
  pinTarget(k: number, out: THREE.Vector3): THREE.Vector3 {
    out.fromArray(this.rest, k * 3);
    return this.ctx.rig.restToWorld(this.sheets[this.sheetOf[k]].anchor, out, out);
  }

  sync(): void {
    this.sheets.forEach((s, si) => {
      const geo = this.meshes[si].geometry;
      const a = geo.getAttribute('position') as THREE.BufferAttribute;
      const o = this.offsets[si] * 3;
      (a.array as Float32Array).set(this.pos.subarray(o, o + s.nu * s.nv * 3));
      a.needsUpdate = true;
      geo.computeVertexNormals();
      if (this.wire[si].visible) {
        this.wire[si].geometry.dispose();
        this.wire[si].geometry = new THREE.WireframeGeometry(geo);
      }
    });
  }

  normal(k: number, out: THREE.Vector3): THREE.Vector3 {
    const si = this.sheetOf[k];
    return out.fromBufferAttribute(this.meshes[si].geometry.getAttribute('normal') as THREE.BufferAttribute, k - this.offsets[si]);
  }

  tip(id: string, out: THREE.Vector3): boolean {
    const si = this.sheets.findIndex((s) => s.id === id);
    if (si < 0) return false;
    const s = this.sheets[si];
    const a = this.index(si, 0, s.nv - 1), b = this.index(si, s.nu - 1, s.nv - 1);
    out.set((this.pos[a * 3] + this.pos[b * 3]) / 2, (this.pos[a * 3 + 1] + this.pos[b * 3 + 1]) / 2, (this.pos[a * 3 + 2] + this.pos[b * 3 + 2]) / 2);
    return true;
  }

  setDebug(on: boolean): void { for (const w of this.wire) w.visible = on; }

  dispose(): void {
    for (const m of [...this.meshes, ...this.wire]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
