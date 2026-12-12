import * as THREE from 'three';
import { DIRS, mirror, type Dir, type Fighter } from './fighter';
import { TRADITIONS } from './traditions';

const SEGS = 18;

interface LaneMeshes {
  ribbon: THREE.Mesh;
  ribbonMat: THREE.MeshBasicMaterial;
  ribbonPos: Float32Array;
  foeHead: THREE.Mesh;
  foeHeadMat: THREE.MeshBasicMaterial;
  parryRing: THREE.Mesh;
  parryRingMat: THREE.MeshBasicMaterial;
  meHead: THREE.Mesh;
  meHeadMat: THREE.MeshBasicMaterial;
  meWard: THREE.Mesh;
  meWardMat: THREE.MeshBasicMaterial;
  foeWard: THREE.Mesh;
  foeWardMat: THREE.MeshBasicMaterial;
}

/**
 * Renders the three transient combat lanes (left, top, right) directly in the 3D space
 * between the two fighters. Lanes are faint when empty, light up with advancing attack
 * waves while swings are in flight, and show crisp 3D ward arcs where discrete blocks meet them.
 */
export class LaneVisualizer {
  readonly group = new THREE.Group();
  private lanes: Record<Dir, LaneMeshes>;
  private gbRing: THREE.Mesh;
  private gbRingMat: THREE.MeshBasicMaterial;

  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private mid = new THREE.Vector3();
  private pTmp = new THREE.Vector3();
  private pNext = new THREE.Vector3();
  private sideTmp = new THREE.Vector3();

  constructor() {
    const lanes = {} as Record<Dir, LaneMeshes>;
    for (const d of DIRS) {
      // Dynamic curved ribbon spanning player -> foe along this lane
      const ribbonPos = new Float32Array((SEGS + 1) * 2 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(ribbonPos, 3));
      const idx: number[] = [];
      for (let i = 0; i < SEGS; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      geo.setIndex(idx);
      const ribbonMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const ribbon = new THREE.Mesh(geo, ribbonMat);
      ribbon.frustumCulled = false;
      ribbon.renderOrder = 3;

      // Advancing attack head spheres / diamonds
      const headGeo = new THREE.OctahedronGeometry(0.11, 0);
      const foeHeadMat = new THREE.MeshBasicMaterial({ color: 0xff2b1c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const foeHead = new THREE.Mesh(headGeo, foeHeadMat);
      foeHead.renderOrder = 5;

      const meHeadMat = new THREE.MeshBasicMaterial({ color: 0xffd35a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const meHead = new THREE.Mesh(headGeo, meHeadMat);
      meHead.renderOrder = 5;

      // Parry window flash ring around the foe's advancing strike
      const parryRingMat = new THREE.MeshBasicMaterial({ color: 0xfff8d0, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const parryRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.27, 24), parryRingMat);
      parryRing.renderOrder = 6;

      // Discrete timed block ward arcs (appear in the lane to meet an incoming attack)
      const wardGeo = new THREE.TorusGeometry(0.24, 0.036, 8, 20, Math.PI * 1.15);
      const meWardMat = new THREE.MeshBasicMaterial({ color: 0x66e8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const meWard = new THREE.Mesh(wardGeo, meWardMat);
      meWard.renderOrder = 6;

      const foeWardMat = new THREE.MeshBasicMaterial({ color: 0xdce8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const foeWard = new THREE.Mesh(wardGeo, foeWardMat);
      foeWard.renderOrder = 6;

      this.group.add(ribbon, foeHead, meHead, parryRing, meWard, foeWard);
      lanes[d] = { ribbon, ribbonMat, ribbonPos, foeHead, foeHeadMat, parryRing, parryRingMat, meHead, meHeadMat, meWard, meWardMat, foeWard, foeWardMat };
    }

    // Center Guard Break warning ring between fighters
    this.gbRingMat = new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.gbRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.38, 6), this.gbRingMat);
    this.gbRing.renderOrder = 6;
    this.group.add(this.gbRing);

    this.lanes = lanes;
  }

  /** Sample a point along shared lane `dir` at `u` in [0, 1] (0 = player side, 1 = foe side). */
  private sampleLane(dir: Dir, u: number, pPos: THREE.Vector3, fPos: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.lerpVectors(pPos, fPos, u);
    const arch = Math.sin(u * Math.PI); // 0 at ends, 1 at midpoint
    if (dir === 'left') {
      out.addScaledVector(this.right, -0.74 * arch);
      out.y = 1.24 + 0.08 * arch;
    } else if (dir === 'right') {
      out.addScaledVector(this.right, 0.74 * arch);
      out.y = 1.24 + 0.08 * arch;
    } else {
      out.y = 1.45 + 0.78 * arch;
    }
    return out;
  }

  /** World-space midpoint of a shared lane (useful for HUD projection or clash VFX). */
  getLanePoint(dir: Dir, u: number, player: Fighter, foe: Fighter, out = new THREE.Vector3()): THREE.Vector3 {
    this.fwd.subVectors(foe.pos, player.pos).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, 1);
    else this.fwd.normalize();
    this.right.set(-this.fwd.z, 0, this.fwd.x);
    return this.sampleLane(dir, u, player.pos, foe.pos, out);
  }

  update(
    player: Fighter,
    foe: Fighter,
    previewLane: Dir | null,
    camera: THREE.Camera,
    elapsed: number,
    previewKind: 'attack' | 'block' | null = null,
  ): void {
    const visible = !player.dead && !foe.dead;
    this.group.visible = visible;
    if (!visible) return;

    this.fwd.subVectors(foe.pos, player.pos).setY(0);
    const dist = this.fwd.length();
    if (dist < 1e-4) this.fwd.set(0, 0, 1);
    else this.fwd.divideScalar(dist);
    this.right.set(-this.fwd.z, 0, this.fwd.x);
    this.mid.lerpVectors(player.pos, foe.pos, 0.5);

    const meAtkLane = player.activeAttackLane();
    const foeAtkLocal = foe.activeAttackLane();
    const foeAtkLane = foeAtkLocal ? mirror(foeAtkLocal) : null;

    const meBlkLane = player.activeBlockLane();
    const foeBlkLocal = foe.activeBlockLane();
    const foeBlkLane = foeBlkLocal ? mirror(foeBlkLocal) : null;

    const foeImpact = foe.impactIn();
    const foeInParry = foeAtkLane !== null && foeImpact <= player.T.parryWindow;

    for (const d of DIRS) {
      const lm = this.lanes[d];
      const hasFoeAtk = foeAtkLane === d;
      const hasMeAtk = meAtkLane === d;
      const hasMeBlk = meBlkLane === d;
      const hasFoeBlk = foeBlkLane === d;
      const isAimed = previewLane === d;

      // Determine ribbon width, color, and opacity
      let width = isAimed ? 0.044 : 0.026;
      let opacity = isAimed ? 0.42 : 0.1;
      let color = isAimed ? (previewKind === 'block' ? 0x66e8ff : 0xffd76a) : 0xffffff;

      if (hasFoeAtk && hasMeAtk) {
        // Contested clash lane!
        width = 0.085;
        opacity = 0.85;
        color = 0xfff0a0;
      } else if (hasFoeAtk) {
        const heavy = !!foe.attack?.heavy;
        width = heavy ? 0.085 : 0.058;
        opacity = foeInParry ? 0.96 : heavy ? 0.82 : 0.68;
        if (foeInParry) color = 0xfff8d0;
        else if (foe.attack?.imbued) color = TRADITIONS[foe.attack.imbued].hex;
        else color = heavy ? 0xff4c24 : 0xff2b1c;
      } else if (hasMeAtk) {
        const heavy = !!player.attack?.heavy;
        width = heavy ? 0.08 : 0.055;
        opacity = heavy ? 0.82 : 0.66;
        if (player.attack?.imbued) color = TRADITIONS[player.attack.imbued].hex;
        else color = 0xffd35a;
      } else if (hasMeBlk) {
        width = 0.055;
        opacity = 0.62;
        color = 0x66e8ff;
      } else if (hasFoeBlk) {
        width = 0.05;
        opacity = 0.5;
        color = 0xdce8ff;
      }

      lm.ribbonMat.color.setHex(color);
      lm.ribbonMat.opacity = opacity;

      // Build ribbon vertices along u in [0.12, 0.88]
      const upVec = d === 'top' ? this.right : new THREE.Vector3(0, 1, 0);
      for (let i = 0; i <= SEGS; i++) {
        const u = 0.12 + (i / SEGS) * 0.76;
        this.sampleLane(d, u, player.pos, foe.pos, this.pTmp);
        const w = width * (0.55 + 0.75 * Math.sin((i / SEGS) * Math.PI));
        this.sideTmp.copy(upVec).multiplyScalar(w);
        const baseIdx = i * 6;
        lm.ribbonPos[baseIdx] = this.pTmp.x - this.sideTmp.x;
        lm.ribbonPos[baseIdx + 1] = this.pTmp.y - this.sideTmp.y;
        lm.ribbonPos[baseIdx + 2] = this.pTmp.z - this.sideTmp.z;
        lm.ribbonPos[baseIdx + 3] = this.pTmp.x + this.sideTmp.x;
        lm.ribbonPos[baseIdx + 4] = this.pTmp.y + this.sideTmp.y;
        lm.ribbonPos[baseIdx + 5] = this.pTmp.z + this.sideTmp.z;
      }
      lm.ribbon.geometry.attributes.position.needsUpdate = true;

      // Foe advancing strike head (travels u: 0.88 -> 0.14)
      if (hasFoeAtk) {
        const p = foe.windupProgress();
        const u = THREE.MathUtils.lerp(0.86, 0.16, p);
        this.sampleLane(d, u, player.pos, foe.pos, lm.foeHead.position);
        const heavy = !!foe.attack?.heavy;
        const s = (heavy ? 1.5 : 1.05) * (foeInParry ? 1.35 : 1);
        lm.foeHead.scale.setScalar(s);
        lm.foeHead.rotation.y = elapsed * 6;
        lm.foeHeadMat.color.setHex(foeInParry ? 0xffffff : foe.attack?.imbued ? TRADITIONS[foe.attack.imbued].hex : 0xff2b1c);
        lm.foeHeadMat.opacity = 0.95;

        if (foeInParry) {
          lm.parryRing.position.copy(lm.foeHead.position);
          lm.parryRing.quaternion.copy(camera.quaternion);
          const pulse = 1.0 + 0.35 * Math.sin(elapsed * 32);
          lm.parryRing.scale.setScalar(pulse);
          lm.parryRingMat.opacity = 0.95;
        } else {
          lm.parryRingMat.opacity = 0;
        }
      } else {
        lm.foeHeadMat.opacity = 0;
        lm.parryRingMat.opacity = 0;
      }

      // Player advancing strike head (travels u: 0.14 -> 0.86)
      if (hasMeAtk) {
        const p = player.windupProgress();
        const u = THREE.MathUtils.lerp(0.14, 0.84, p);
        this.sampleLane(d, u, player.pos, foe.pos, lm.meHead.position);
        const heavy = !!player.attack?.heavy;
        lm.meHead.scale.setScalar(heavy ? 1.45 : 1.0);
        lm.meHead.rotation.y = -elapsed * 6;
        lm.meHeadMat.color.setHex(player.attack?.imbued ? TRADITIONS[player.attack.imbued].hex : 0xffd35a);
        lm.meHeadMat.opacity = 0.95;
      } else {
        lm.meHeadMat.opacity = 0;
      }

      // Player discrete block ward in the lane (u = 0.30, facing the incoming foe wave)
      if (hasMeBlk) {
        this.sampleLane(d, 0.3, player.pos, foe.pos, lm.meWard.position);
        this.sampleLane(d, 0.35, player.pos, foe.pos, this.pNext);
        lm.meWard.lookAt(this.pNext);
        lm.meWardMat.opacity = 0.92;
        lm.meWard.scale.setScalar(hasFoeAtk ? 1.25 : 1.0);
      } else {
        lm.meWardMat.opacity = 0;
      }

      // Foe discrete block ward in the lane (u = 0.70, facing player's wave)
      if (hasFoeBlk) {
        this.sampleLane(d, 0.7, player.pos, foe.pos, lm.foeWard.position);
        this.sampleLane(d, 0.65, player.pos, foe.pos, this.pNext);
        lm.foeWard.lookAt(this.pNext);
        lm.foeWardMat.opacity = 0.85;
        lm.foeWard.scale.setScalar(hasMeAtk ? 1.25 : 1.0);
      } else {
        lm.foeWardMat.opacity = 0;
      }
    }

    // Guard Break warning ring in the center between fighters
    const gbActive =
      (foe.state === 'gb' && foe.stateT < foe.T.gbStartup) ||
      (player.state === 'gb' && player.stateT < player.T.gbStartup);
    if (gbActive) {
      this.gbRing.position.copy(this.mid).setY(1.25);
      this.gbRing.quaternion.copy(camera.quaternion);
      this.gbRing.rotation.z = elapsed * 4;
      this.gbRing.scale.setScalar(1.0 + 0.25 * Math.sin(elapsed * 24));
      this.gbRingMat.opacity = 0.92;
    } else {
      this.gbRingMat.opacity = 0;
    }
  }
}
