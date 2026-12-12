import * as THREE from 'three';

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export function glowSprite(color: number, size: number, opacity = 1): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }),
  );
  s.scale.setScalar(size);
  return s;
}

interface Item {
  obj: THREE.Object3D;
  life: number;
  max: number;
  tick(k: number, dt: number): void;
}

/**
 * Minimal impact feedback (flash, ground ring, sparks, trail dots) so hits read on screen.
 * Deliberately small: real spell VFX belongs to the particles lab.
 */
export class Fx {
  private items: Item[] = [];
  constructor(private scene: THREE.Scene) {}

  private push(obj: THREE.Object3D, life: number, tick: Item['tick']): void {
    this.scene.add(obj);
    this.items.push({ obj, life, max: life, tick });
  }

  flash(pos: THREE.Vector3, color: number, size = 2, life = 0.28): void {
    const s = glowSprite(color, size);
    s.position.copy(pos);
    this.push(s, life, (k) => {
      s.scale.setScalar(size * (0.6 + k * 1.1));
      s.material.opacity = 1 - k;
    });
  }

  ring(pos: THREE.Vector3, color: number, radius = 3, life = 0.45, normal?: THREE.Vector3): void {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    m.position.copy(pos);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal ?? new THREE.Vector3(0, 1, 0));
    this.push(m, life, (k) => {
      m.scale.setScalar(0.2 + radius * (1 - (1 - k) ** 3));
      m.material.opacity = (1 - k) * 0.9;
    });
  }

  sparks(pos: THREE.Vector3, color: number, count = 14, speed = 6, life = 0.5): void {
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    const v: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      pos.toArray(p, i * 3);
      v.push(new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.6)).setY(Math.abs(Math.random() * speed * 0.8)));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: glowTexture(), color, size: 0.3, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    pts.frustumCulled = false;
    this.push(pts, life, (k, dt) => {
      for (let i = 0; i < count; i++) {
        v[i].y -= 12 * dt;
        p[i * 3] += v[i].x * dt;
        p[i * 3 + 1] += v[i].y * dt;
        p[i * 3 + 2] += v[i].z * dt;
      }
      geo.attributes.position.needsUpdate = true;
      pts.material.opacity = 1 - k * k;
    });
  }

  trail(pos: THREE.Vector3, color: number, size = 0.5, life = 0.35): void {
    const s = glowSprite(color, size, 0.7);
    s.position.copy(pos);
    this.push(s, life, (k) => {
      s.scale.setScalar(size * (1 - k));
      s.material.opacity = 0.7 * (1 - k);
    });
  }

  burst(pos: THREE.Vector3, color: number, scale = 1): void {
    this.flash(pos, color, 2.4 * scale);
    this.flash(pos, 0xffffff, 1.1 * scale, 0.14);
    this.sparks(pos, color, Math.round(16 * scale), 6 * scale);
    if (pos.y < 1.2) this.ring(new THREE.Vector3(pos.x, 0.04, pos.z), color, 2.6 * scale);
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        it.obj.removeFromParent();
        // Sprites share one geometry; meshes and points own theirs.
        const o = it.obj as THREE.Mesh;
        if (!(o as unknown as THREE.Sprite).isSprite) o.geometry?.dispose();
        (o.material as THREE.Material | undefined)?.dispose();
        this.items.splice(i, 1);
      } else it.tick(1 - it.life / it.max, dt);
    }
  }
}
