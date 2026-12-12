import * as THREE from 'three';
import type { Rig } from './rig';
import { clothMaterial, sheetGeometry, type Sheet } from './garments';

/** A sheet turned into bone chains + a mesh skinned to them (the "authored rig" route). */
export interface ChainGarment {
  sheet: Sheet;
  /** chains[c][j], j = 0 is the pinned root joint. Every bone's local +Y points at its child. */
  chains: THREE.Bone[][];
  mesh: THREE.SkinnedMesh;
  /** Rest-pose world positions of every joint. */
  restPoints: THREE.Vector3[][];
  initLocalQ: THREE.Quaternion[][];
  dispose(): void;
}

export function buildChainGarment(rig: Rig, scene: THREE.Object3D, sheet: Sheet): ChainGarment {
  const { cu, cv } = sheet;
  const anchor = rig.bone(sheet.anchor);
  const anchorInv = rig.restInvOf(sheet.anchor);
  const chains: THREE.Bone[][] = [], restPoints: THREE.Vector3[][] = [], initLocalQ: THREE.Quaternion[][] = [];
  const allBones: THREE.Bone[] = [], inverses: THREE.Matrix4[] = [];
  const pa = new THREE.Vector3(), pb = new THREE.Vector3();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();

  for (let c = 0; c < cu; c++) {
    const u = cu > 1 ? c / (cu - 1) : 0.5;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j < cv; j++) pts.push(sheet.pos(u, j / (cv - 1), new THREE.Vector3()));
    const worlds: THREE.Matrix4[] = [];
    for (let j = 0; j < cv; j++) {
      const v = j / (cv - 1);
      if (j < cv - 1) Y.subVectors(pts[j + 1], pts[j]).normalize();
      sheet.pos(Math.min(u + 0.02, 1), v, pa); sheet.pos(Math.max(u - 0.02, 0), v, pb);
      X.subVectors(pa, pb);
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      Z.crossVectors(X, Y).normalize();
      worlds.push(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(pts[j]));
    }
    const bones: THREE.Bone[] = [], qs: THREE.Quaternion[] = [];
    for (let j = 0; j < cv; j++) {
      const bone = new THREE.Bone();
      bone.name = `${sheet.id}_${c}_${j}`;
      const parentInv = j === 0 ? anchorInv : worlds[j - 1].clone().invert();
      const local = parentInv.clone().multiply(worlds[j]);
      local.decompose(bone.position, bone.quaternion, bone.scale);
      bone.scale.set(1, 1, 1);
      if (j === 0) anchor.add(bone); else bones[j - 1].add(bone);
      bones.push(bone);
      qs.push(bone.quaternion.clone());
      allBones.push(bone);
      inverses.push(worlds[j].clone().invert());
    }
    chains.push(bones); restPoints.push(pts); initLocalQ.push(qs);
  }

  const geo = sheetGeometry(sheet);
  const n = sheet.nu * sheet.nv;
  const skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4);
  const segs = cv - 1; // bones 0..cv-2 carry geometry, the last is an end marker
  for (let j = 0; j < sheet.nv; j++) for (let i = 0; i < sheet.nu; i++) {
    const k = (j * sheet.nu + i) * 4;
    const u = sheet.nu > 1 ? i / (sheet.nu - 1) : 0.5, v = j / (sheet.nv - 1);
    const cf = cu > 1 ? u * (cu - 1) : 0;
    const c0 = Math.min(Math.floor(cf), Math.max(cu - 2, 0)), c1 = Math.min(c0 + 1, cu - 1), fc = cu > 1 ? cf - c0 : 0;
    const sf = Math.max(v * segs - 0.5, 0);
    const s0 = Math.min(Math.floor(sf), segs - 1), s1 = Math.min(s0 + 1, segs - 1), fs = Math.min(sf - s0, 1);
    skinIndex[k] = c0 * cv + s0; skinWeight[k] = (1 - fc) * (1 - fs);
    skinIndex[k + 1] = c0 * cv + s1; skinWeight[k + 1] = (1 - fc) * fs;
    skinIndex[k + 2] = c1 * cv + s0; skinWeight[k + 2] = fc * (1 - fs);
    skinIndex[k + 3] = c1 * cv + s1; skinWeight[k + 3] = fc * fs;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  const mesh = new THREE.SkinnedMesh(geo, clothMaterial());
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.bind(new THREE.Skeleton(allBones, inverses), new THREE.Matrix4());
  scene.add(mesh);

  return {
    sheet, chains, mesh, restPoints, initLocalQ,
    dispose() {
      for (const ch of chains) ch[0].removeFromParent();
      scene.remove(mesh);
      geo.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.skeleton.dispose();
    },
  };
}

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/**
 * Point each bone of a chain at the next simulated point (world space), keeping bone lengths.
 * Same maths three-vrm uses to turn a simulated tail position into a bone rotation.
 */
export function aimChain(g: ChainGarment, c: number, points: THREE.Vector3[]): void {
  const bones = g.chains[c], qs = g.initLocalQ[c];
  for (let j = 0; j < bones.length - 1; j++) {
    const b = bones[j];
    const parent = b.parent!;
    b.quaternion.copy(qs[j]);
    b.updateMatrix();
    _m.multiplyMatrices(parent.matrixWorld, b.matrix);
    _d.copy(points[j + 1]).applyMatrix4(_inv.copy(_m).invert()).normalize();
    b.quaternion.multiply(_q.setFromUnitVectors(UP, _d));
    b.updateMatrix();
    b.matrixWorld.multiplyMatrices(parent.matrixWorld, b.matrix);
  }
  const last = bones[bones.length - 1];
  last.matrixWorld.multiplyMatrices(last.parent!.matrixWorld, last.matrix);
}

/** Bone/joint debug lines for chain garments. */
export class ChainDebug {
  lines: THREE.LineSegments;
  private garments: ChainGarment[];
  constructor(scene: THREE.Object3D, garments: ChainGarment[]) {
    this.garments = garments;
    let n = 0;
    for (const g of garments) n += g.chains.length * (g.sheet.cv - 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xff3d7f, depthTest: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.lines.visible = false;
    scene.add(this.lines);
  }
  update(): void {
    if (!this.lines.visible) return;
    const a = this.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    let k = 0;
    const p = new THREE.Vector3();
    for (const g of this.garments) for (const ch of g.chains) for (let j = 0; j < ch.length - 1; j++) {
      p.setFromMatrixPosition(ch[j].matrixWorld); a.setXYZ(k++, p.x, p.y, p.z);
      p.setFromMatrixPosition(ch[j + 1].matrixWorld); a.setXYZ(k++, p.x, p.y, p.z);
    }
    a.needsUpdate = true;
  }
  dispose(): void { this.lines.removeFromParent(); this.lines.geometry.dispose(); }
}
