import * as THREE from 'three';
import { TraditionId } from './types';
import { TRADITION_META } from './skills';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  spin: THREE.Vector3;
}

interface SigilRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  expandRate: number;
}

export class VFXManager {
  private scene: THREE.Scene;
  private particles: Particle[] = [];
  private rings: SigilRing[] = [];
  private shardGeo = new THREE.OctahedronGeometry(0.14, 0);
  private rockGeo = new THREE.DodecahedronGeometry(0.32, 0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public spawnHitSparks(pos: THREE.Vector3, colorHex: number, count = 16, speed = 7): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.shardGeo, mat);
      m.position.copy(pos);
      m.scale.setScalar(0.5 + Math.random() * 0.9);
      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4 + 0.2,
        (Math.random() - 0.5) * 2
      ).normalize();
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: dir.multiplyScalar(speed * (0.45 + Math.random() * 0.85)),
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        gravity: 11,
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
      });
    }
  }

  public spawnSigilBurst(pos: THREE.Vector3, tradition: TraditionId, scale = 1.6, vertical = false): void {
    const color = TRADITION_META[tradition].colorNum;
    const segments = tradition === 'kabbalah' ? 6 : tradition === 'vedic' ? 8 : 24;
    const geo = new THREE.RingGeometry(0.45, 0.62, segments);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(pos);
    if (!vertical) {
      ring.rotation.x = -Math.PI / 2;
    }
    ring.scale.setScalar(0.4);
    this.scene.add(ring);
    this.rings.push({
      mesh: ring,
      life: 0.42,
      maxLife: 0.42,
      expandRate: scale * 4.5,
    });
  }

  public spawnParryFlash(pos: THREE.Vector3): void {
    this.spawnHitSparks(pos, 0xfff3b0, 26, 10);
    const geo = new THREE.RingGeometry(0.3, 0.52, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(pos);
    ring.lookAt(pos.x, pos.y + 0.1, pos.z + 5);
    this.scene.add(ring);
    this.rings.push({
      mesh: ring,
      life: 0.32,
      maxLife: 0.32,
      expandRate: 9.5,
    });
  }

  public spawnPillarShatter(pos: THREE.Vector3): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x5c5349,
      roughness: 0.9,
    });
    for (let i = 0; i < 22; i++) {
      const chunk = new THREE.Mesh(this.rockGeo, stoneMat);
      chunk.position.set(
        pos.x + (Math.random() - 0.5) * 1.4,
        0.5 + Math.random() * 3.8,
        pos.z + (Math.random() - 0.5) * 1.4
      );
      chunk.scale.set(
        0.5 + Math.random() * 1.1,
        0.5 + Math.random() * 1.1,
        0.5 + Math.random() * 1.1
      );
      this.scene.add(chunk);
      this.particles.push({
        mesh: chunk,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          3 + Math.random() * 6,
          (Math.random() - 0.5) * 9
        ),
        life: 1.1 + Math.random() * 0.5,
        maxLife: 1.6,
        gravity: 17,
        spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      });
    }
    this.spawnHitSparks(new THREE.Vector3(pos.x, 2.0, pos.z), 0xf2c96b, 20, 8);
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vel.y *= -0.35;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
      }
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      const ratio = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.multiplyScalar(0.985 + 0.015 * ratio);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const s = r.mesh.scale.x + r.expandRate * dt;
      r.mesh.scale.setScalar(s);
      r.mesh.rotation.z += dt * 1.8;
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, (r.life / r.maxLife) * 0.9);
    }
  }
}
