import * as THREE from 'three';
import { TRADITIONS, type QualityTier, type TraditionId } from './incantations';

export type Lane = 'left' | 'top' | 'right';
export const LANES: Lane[] = ['left', 'top', 'right'];

/** Additive spark burst pool for clashes, parries, hits, and spell bursts. */
export class Sparks {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private tint: Float32Array;
  private next = 0;
  private readonly n = 900;

  constructor() {
    this.pos = new Float32Array(this.n * 3);
    this.col = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    this.tint = new Float32Array(this.n * 3);
    this.life = new Float32Array(this.n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const tex = sparkTexture();
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.15,
        map: tex,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.points.frustumCulled = false;
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count: number, speed: number, dir?: THREE.Vector3): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % this.n;
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random());
      this.pos.set([at.x, at.y, at.z], k * 3);
      this.vel.set(
        [
          r * Math.cos(a) * s + (dir?.x ?? 0) * speed,
          u * s + 1.2 + (dir?.y ?? 0) * speed,
          r * Math.sin(a) * s + (dir?.z ?? 0) * speed,
        ],
        k * 3,
      );
      this.tint.set([c.r, c.g, c.b], k * 3);
      this.life[k] = 0.35 + Math.random() * 0.4;
    }
  }

  update(dt: number): void {
    for (let k = 0; k < this.n; k++) {
      if (this.life[k] <= 0) {
        this.col[k * 3] = this.col[k * 3 + 1] = this.col[k * 3 + 2] = 0;
        continue;
      }
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= 8.5 * dt;
      for (let j = 0; j < 3; j++) {
        this.pos[k * 3 + j] += this.vel[k * 3 + j] * dt;
        this.col[k * 3 + j] = this.tint[k * 3 + j] * Math.min(1, Math.max(0, this.life[k]) * 3.8);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

function sparkTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Ribbon that follows a fist or blade while swinging. */
export class StrikeTrail {
  readonly mesh: THREE.Mesh;
  private readonly n = 16;
  private pos: Float32Array;
  private col: Float32Array;
  private age: number[] = [];
  private pts: [THREE.Vector3, THREE.Vector3][] = [];
  private color = new THREE.Color();

  constructor(color: THREE.ColorRepresentation) {
    this.color.set(color);
    this.pos = new Float32Array(this.n * 2 * 3);
    this.col = new Float32Array(this.n * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx: number[] = [];
    for (let i = 0; i < this.n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  setColor(c: THREE.ColorRepresentation): void {
    this.color.set(c);
  }

  update(dt: number, base: THREE.Object3D, tip: THREE.Object3D, active: boolean, strength: number): void {
    for (let i = 0; i < this.age.length; i++) this.age[i] += dt;
    if (active) {
      this.pts.unshift([base.getWorldPosition(new THREE.Vector3()), tip.getWorldPosition(new THREE.Vector3())]);
      this.age.unshift(0);
    }
    while (this.pts.length > this.n || (this.age.length && this.age[this.age.length - 1] > 0.2)) {
      this.pts.pop();
      this.age.pop();
    }
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      const live = i < this.pts.length;
      const a = live ? Math.max(0, 1 - this.age[i] / 0.2) * strength : 0;
      if (p) {
        this.pos.set([p[0].x, p[0].y, p[0].z, p[1].x, p[1].y, p[1].z], i * 6);
      }
      this.col.set(
        [
          this.color.r * a * 0.3,
          this.color.g * a * 0.3,
          this.color.b * a * 0.3,
          this.color.r * a,
          this.color.g * a,
          this.color.b * a,
        ],
        i * 6,
      );
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

// ---------- 3D Shared Three-Lane Space Between Fighters ----------

export interface LaneOccupancy {
  /** 0..1 progress of an attack travelling from player (-Z) toward foe (+Z), or null. */
  playerAtk: { progress: number; heavy: boolean; empowered: boolean; unblockable: boolean; color: number } | null;
  /** 0..1 progress of an attack travelling from foe (+Z) toward player (-Z), or null. */
  foeAtk: { progress: number; heavy: boolean; inParryWindow: boolean; unblockable: boolean } | null;
  /** Active player block in this lane (0..1 remaining; inParry = early parry window). */
  playerBlock: { remain: number; inParry: boolean } | null;
  /** Active foe block in this lane. */
  foeBlock: { remain: number; inParry: boolean } | null;
  /** Whether the player's current mouse flick aims at this lane (subtle cursor highlight only). */
  aimed: boolean;
}

interface LaneVisual {
  rail: THREE.Mesh;
  pAtk: THREE.Mesh;
  fAtk: THREE.Mesh;
  pBlk: THREE.Mesh;
  fBlk: THREE.Mesh;
  clashRing: THREE.Mesh;
  clashT: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Renders the three transient combat lanes (left / top / right) in the 3D space between
 * the two fighters. When empty, only whisper-faint guide rails are visible; attacks visibly
 * travel down their lane and timed blocks snap into the lane to meet them.
 */
export class LaneField {
  readonly group = new THREE.Group();
  private lanes: Record<Lane, LaneVisual>;
  private span = 2.0;

  constructor() {
    const coords: Record<Lane, [number, number]> = {
      left: [-0.66, 1.24],
      top: [0, 1.76],
      right: [0.66, 1.24],
    };
    this.lanes = {} as Record<Lane, LaneVisual>;

    for (const lane of LANES) {
      const [ox, oy] = coords[lane];
      // Subtle guide corridor along Z (length 1, scaled by span)
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.03, 1),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      rail.position.set(ox, oy, 0);

      // Player attack beam (grows from -Z toward +Z)
      const pAtk = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.09, 1),
        new THREE.MeshBasicMaterial({
          color: 0x9fe0ff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      pAtk.position.set(ox, oy, 0);

      // Foe attack beam (grows from +Z toward -Z)
      const fAtk = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.1, 1),
        new THREE.MeshBasicMaterial({
          color: 0xff3b28,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      fAtk.position.set(ox, oy, 0);

      // Player block barrier plane (on player's side of the lane)
      const pBlk = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.44, 0.06),
        new THREE.MeshBasicMaterial({
          color: 0x8ef0ff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      pBlk.position.set(ox, oy, -0.35);

      // Foe block barrier plane (on foe's side of the lane)
      const fBlk = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.44, 0.06),
        new THREE.MeshBasicMaterial({
          color: 0xffb36b,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      fBlk.position.set(ox, oy, 0.35);

      // Clash burst ring at lane midpoint
      const clashRing = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.34, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfff4b0,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      clashRing.position.set(ox, oy, 0);

      this.group.add(rail, pAtk, fAtk, pBlk, fBlk, clashRing);
      this.lanes[lane] = { rail, pAtk, fAtk, pBlk, fBlk, clashRing, clashT: 0, offsetX: ox, offsetY: oy };
    }
  }

  /** World-space midpoint of a given lane (for spawning sparks). */
  laneWorldPos(lane: Lane, zFrac = 0): THREE.Vector3 {
    const lv = this.lanes[lane];
    const v = new THREE.Vector3(lv.offsetX, lv.offsetY, zFrac * this.span * 0.5);
    return this.group.localToWorld(v);
  }

  triggerClash(lane: Lane): void {
    this.lanes[lane].clashT = 0.42;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    foePos: THREE.Vector3,
    state: Record<Lane, LaneOccupancy>,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    if (!visible) return;

    // Position at midpoint, orient +Z toward foe, +X to player's right
    const dx = foePos.x - playerPos.x;
    const dz = foePos.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    this.span = Math.max(0.9, Math.min(3.4, dist - 0.65));

    this.group.position.set((playerPos.x + foePos.x) * 0.5, 0, (playerPos.z + foePos.z) * 0.5);
    // In Three.js, local +Z rotated by yaw = (sin(yaw), 0, cos(yaw))
    // Note: local +X = (cos(yaw), 0, -sin(yaw)), which points LEFT when looking along +Z!
    // So to make local -X = player's left and +X = player's right, we flip X sign below when positioning.
    const yaw = Math.atan2(dx, dz);
    this.group.rotation.set(0, yaw, 0);

    const half = this.span * 0.5;
    for (const lane of LANES) {
      const lv = this.lanes[lane];
      const occ = state[lane];
      // Negate offsetX so local +X corresponds to screen-left -> player's left is -offsetX in world right
      const sx = -lv.offsetX;

      lv.rail.position.set(sx, lv.offsetY, 0);
      lv.rail.scale.set(occ.aimed ? 1.8 : 1.0, occ.aimed ? 1.8 : 1.0, this.span);
      const railMat = lv.rail.material as THREE.MeshBasicMaterial;
      railMat.opacity = occ.aimed ? 0.34 : 0.1;
      railMat.color.setHex(occ.aimed ? 0xb8ecff : 0xffffff);

      // Player attack: travels from -half toward +half
      const pMat = lv.pAtk.material as THREE.MeshBasicMaterial;
      if (occ.playerAtk) {
        const p = Math.max(0.08, occ.playerAtk.progress);
        const len = this.span * p;
        lv.pAtk.visible = true;
        lv.pAtk.position.set(sx, lv.offsetY, -half + len * 0.5);
        const thick = occ.playerAtk.heavy ? 1.55 : 1.0;
        lv.pAtk.scale.set(thick, thick, len);
        pMat.color.setHex(occ.playerAtk.unblockable ? 0xffe46b : occ.playerAtk.color);
        pMat.opacity = 0.5 + p * 0.45;
      } else {
        lv.pAtk.visible = false;
        pMat.opacity = 0;
      }

      // Foe attack: travels from +half toward -half
      const fMat = lv.fAtk.material as THREE.MeshBasicMaterial;
      if (occ.foeAtk) {
        const p = Math.max(0.08, occ.foeAtk.progress);
        const len = this.span * p;
        lv.fAtk.visible = true;
        lv.fAtk.position.set(sx, lv.offsetY, half - len * 0.5);
        const thick = occ.foeAtk.heavy ? 1.65 : 1.1;
        lv.fAtk.scale.set(thick, thick, len);
        fMat.color.setHex(occ.foeAtk.inParryWindow ? 0xffffff : occ.foeAtk.unblockable ? 0xffb326 : 0xff3024);
        fMat.opacity = occ.foeAtk.inParryWindow ? 0.98 : 0.55 + p * 0.42;
      } else {
        lv.fAtk.visible = false;
        fMat.opacity = 0;
      }

      // Player block barrier on player's side (-half * 0.55)
      const pbMat = lv.pBlk.material as THREE.MeshBasicMaterial;
      if (occ.playerBlock) {
        lv.pBlk.visible = true;
        lv.pBlk.position.set(sx, lv.offsetY, -half * 0.52);
        const s = occ.playerBlock.inParry ? 1.2 : 0.95;
        lv.pBlk.scale.set(s, s, 1);
        pbMat.color.setHex(occ.playerBlock.inParry ? 0xd8ffff : 0x62b8ff);
        pbMat.opacity = occ.playerBlock.inParry ? 0.85 : 0.45 * occ.playerBlock.remain;
      } else {
        lv.pBlk.visible = false;
        pbMat.opacity = 0;
      }

      // Foe block barrier on foe's side (+half * 0.52)
      const fbMat = lv.fBlk.material as THREE.MeshBasicMaterial;
      if (occ.foeBlock) {
        lv.fBlk.visible = true;
        lv.fBlk.position.set(sx, lv.offsetY, half * 0.52);
        const s = occ.foeBlock.inParry ? 1.18 : 0.95;
        lv.fBlk.scale.set(s, s, 1);
        fbMat.color.setHex(occ.foeBlock.inParry ? 0xfff0b8 : 0xff9248);
        fbMat.opacity = occ.foeBlock.inParry ? 0.82 : 0.45 * occ.foeBlock.remain;
      } else {
        lv.fBlk.visible = false;
        fbMat.opacity = 0;
      }

      // Clash burst ring
      if (lv.clashT > 0) {
        lv.clashT = Math.max(0, lv.clashT - dt);
        const k = 1 - lv.clashT / 0.42;
        lv.clashRing.visible = true;
        lv.clashRing.position.set(sx, lv.offsetY, 0);
        lv.clashRing.scale.setScalar(0.7 + k * 2.6);
        (lv.clashRing.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.92;
      } else {
        lv.clashRing.visible = false;
      }
    }
  }
}

// ---------- 3D Tradition Magic VFX ----------

function makeGlyphTexture(char: string, primary: string, accent: string, style: 'straight' | 'mandala' | 'brush'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = primary;
  g.lineWidth = style === 'brush' ? 6 : 3;
  if (style === 'straight') {
    // Kabbalah: crisp hex / diamond frame
    g.beginPath();
    g.moveTo(64, 10);
    g.lineTo(118, 64);
    g.lineTo(64, 118);
    g.lineTo(10, 64);
    g.closePath();
    g.stroke();
  } else if (style === 'mandala') {
    // Vedic: double mandala circle
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(64, 64, 42, 0, Math.PI * 2);
    g.stroke();
  } else {
    // Daoist: paper talisman rectangle with brush border
    g.fillStyle = 'rgba(24, 54, 44, 0.72)';
    g.fillRect(28, 8, 72, 112);
    g.strokeRect(28, 8, 72, 112);
  }
  g.fillStyle = accent;
  g.font = 'bold 54px serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(char, 64, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Per-fighter 3D magic visuals: casting halo, ward shield, root cage, sticky talisman, hand auras. */
export class FighterMagicVisuals {
  readonly root = new THREE.Group();
  private castGroup = new THREE.Group();
  private castRing: THREE.Mesh;
  private castSprites: THREE.Sprite[] = [];
  private wardMesh: THREE.Mesh;
  private rootCage = new THREE.Group();
  private talismanSprite: THREE.Sprite;
  private handOrbs: [THREE.Mesh, THREE.Mesh];
  private tradition: TraditionId;

  constructor(tradition: TraditionId) {
    this.tradition = tradition;
    const spec = TRADITIONS[tradition];

    // 1. Casting halo (visible while incanting — unmistakable interrupt tell!)
    const ringGeo =
      spec.style === 'straight'
        ? new THREE.RingGeometry(0.75, 0.88, 6)
        : spec.style === 'mandala'
          ? new THREE.RingGeometry(0.76, 0.92, 32)
          : new THREE.RingGeometry(0.74, 0.9, 8);
    this.castRing = new THREE.Mesh(
      ringGeo.rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: spec.primaryHex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.castRing.position.y = 0.08;
    this.castGroup.add(this.castRing);

    for (let i = 0; i < 4; i++) {
      const tex = makeGlyphTexture(spec.glyphs[i % spec.glyphs.length], spec.primary, spec.accent, spec.style);
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      sp.scale.setScalar(0.46);
      this.castGroup.add(sp);
      this.castSprites.push(sp);
    }
    this.castGroup.visible = false;
    this.root.add(this.castGroup);

    // 2. Auto-parry ward dome/ring
    const wardGeo =
      spec.style === 'straight'
        ? new THREE.CylinderGeometry(0.86, 0.86, 1.5, 6, 1, true)
        : spec.style === 'mandala'
          ? new THREE.TorusGeometry(0.88, 0.05, 10, 32)
          : new THREE.CylinderGeometry(0.85, 0.85, 1.4, 8, 1, true);
    this.wardMesh = new THREE.Mesh(
      wardGeo,
      new THREE.MeshBasicMaterial({
        color: spec.primaryHex,
        transparent: true,
        opacity: 0.42,
        wireframe: spec.style !== 'mandala',
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.wardMesh.position.y = 1.05;
    this.wardMesh.visible = false;
    this.root.add(this.wardMesh);

    // 3. Root cage (Kabbalah Gevurah Bind)
    const floorHex = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.82, 6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x78c6ff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    floorHex.position.y = 0.06;
    this.rootCage.add(floorHex);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 1.45, 0.04),
        new THREE.MeshBasicMaterial({
          color: 0xb8e6ff,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      bar.position.set(Math.cos(a) * 0.74, 0.74, Math.sin(a) * 0.74);
      this.rootCage.add(bar);
    }
    this.rootCage.visible = false;
    this.root.add(this.rootCage);

    // 4. Sticky Daoist paper talisman (visible on victim until detonation)
    const taliTex = makeGlyphTexture('雷', '#36dca0', '#ffe078', 'brush');
    this.talismanSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: taliTex, transparent: true, depthWrite: false }),
    );
    this.talismanSprite.scale.set(0.45, 0.62, 1);
    this.talismanSprite.position.set(0, 1.38, 0.42);
    this.talismanSprite.visible = false;
    this.root.add(this.talismanSprite);

    // 5. Hand empower orbs (attached to hands or positioned in world)
    const orbGeo = new THREE.SphereGeometry(0.14, 12, 12);
    const makeOrb = () =>
      new THREE.Mesh(
        orbGeo,
        new THREE.MeshBasicMaterial({
          color: spec.primaryHex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
    this.handOrbs = [makeOrb(), makeOrb()];
    this.handOrbs[0].visible = this.handOrbs[1].visible = false;
    this.root.add(this.handOrbs[0], this.handOrbs[1]);
  }

  setTradition(t: TraditionId): void {
    if (this.tradition === t) return;
    this.tradition = t;
    const spec = TRADITIONS[t];
    (this.castRing.material as THREE.MeshBasicMaterial).color.setHex(spec.primaryHex);
    (this.wardMesh.material as THREE.MeshBasicMaterial).color.setHex(spec.primaryHex);
    for (let i = 0; i < this.castSprites.length; i++) {
      const sp = this.castSprites[i];
      sp.material.map?.dispose();
      sp.material.map = makeGlyphTexture(spec.glyphs[i % spec.glyphs.length], spec.primary, spec.accent, spec.style);
      sp.material.needsUpdate = true;
    }
  }

  update(
    elapsed: number,
    pos: THREE.Vector3,
    leftHandWorld: THREE.Vector3,
    rightHandWorld: THREE.Vector3,
    opts: {
      incanting: boolean;
      incantProgress: number;
      wardActive: boolean;
      rooted: boolean;
      stickyTalisman: number; // remaining seconds, 0 if none
      handBuffColor: number | null;
    },
  ): void {
    this.root.position.copy(pos);

    this.castGroup.visible = opts.incanting;
    if (opts.incanting) {
      const pulse = 1 + Math.sin(elapsed * 14) * 0.08 + opts.incantProgress * 0.25;
      this.castRing.scale.setScalar(pulse);
      this.castRing.rotation.z = elapsed * 2.4;
      for (let i = 0; i < this.castSprites.length; i++) {
        const a = elapsed * 2.8 + (i / this.castSprites.length) * Math.PI * 2;
        this.castSprites[i].position.set(
          Math.cos(a) * 0.88,
          1.05 + Math.sin(elapsed * 4 + i) * 0.16 + opts.incantProgress * 0.35,
          Math.sin(a) * 0.88,
        );
      }
    }

    this.wardMesh.visible = opts.wardActive;
    if (opts.wardActive) {
      this.wardMesh.rotation.y = elapsed * 2.2;
      if (TRADITIONS[this.tradition].style === 'mandala') {
        this.wardMesh.rotation.x = Math.PI / 2 + Math.sin(elapsed * 3) * 0.25;
      }
    }

    this.rootCage.visible = opts.rooted;
    if (opts.rooted) {
      this.rootCage.rotation.y = -elapsed * 0.9;
    }

    this.talismanSprite.visible = opts.stickyTalisman > 0;
    if (opts.stickyTalisman > 0) {
      const urgency = Math.max(0, 1 - opts.stickyTalisman / 1.2);
      const s = 0.45 + Math.sin(elapsed * (12 + urgency * 28)) * 0.08;
      this.talismanSprite.scale.set(s, s * 1.35, 1);
      this.talismanSprite.position.set(0, 1.48 + Math.sin(elapsed * 8) * 0.05, 0);
    }

    const showOrbs = opts.handBuffColor !== null;
    this.handOrbs[0].visible = this.handOrbs[1].visible = showOrbs;
    if (showOrbs) {
      const c = opts.handBuffColor!;
      const s = 0.85 + Math.sin(elapsed * 16) * 0.2;
      this.handOrbs[0].position.copy(leftHandWorld).sub(pos);
      this.handOrbs[1].position.copy(rightHandWorld).sub(pos);
      for (const orb of this.handOrbs) {
        orb.scale.setScalar(s);
        (orb.material as THREE.MeshBasicMaterial).color.setHex(c);
      }
    }
  }
}

/** Spinning Vedic Chakra Astra projectile. */
export class ChakramProjectile {
  readonly mesh: THREE.Group;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  alive = false;
  damage = 22;
  owner: 'player' | 'foe' = 'player';
  private life = 0;

  constructor() {
    this.mesh = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.045, 8, 24).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffb326, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.95 }),
    );
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.28, 8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe990, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.75 }),
    );
    this.mesh.add(outer, inner);
    this.mesh.visible = false;
  }

  fire(from: THREE.Vector3, target: THREE.Vector3, owner: 'player' | 'foe', damage: number): void {
    this.pos.copy(from).setY(1.25);
    this.vel.subVectors(target, from).setY(0).normalize().multiplyScalar(11.5);
    this.owner = owner;
    this.damage = damage;
    this.life = 1.6;
    this.alive = true;
    this.mesh.position.copy(this.pos);
    this.mesh.visible = true;
  }

  kill(): void {
    this.alive = false;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.kill();
      return;
    }
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y += dt * 18;
  }
}

/** Synthesized WebAudio combat & incantation sounds (zero external audio files). */
export class Sfx {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;

  unlock(): void {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, len);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = undefined;
    }
  }

  private burst(freq: number, q: number, dur: number, gain: number, type: BiquadFilterType = 'bandpass', sweep = 1): void {
    const c = this.ctx;
    if (!c || !this.noise) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, c.currentTime);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), c.currentTime + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start();
    src.stop(c.currentTime + dur);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'triangle', sweepTo?: number): void {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime);
    if (sweepTo) o.frequency.exponentialRampToValueAtTime(sweepTo, c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  whoosh(heavy: boolean): void {
    this.burst(heavy ? 460 : 880, 1.2, heavy ? 0.26 : 0.16, heavy ? 0.22 : 0.14, 'bandpass', 2.3);
  }
  clang(heavy: boolean): void {
    for (const f of heavy ? [1420, 2240, 3100] : [2050, 3280]) this.tone(f * (0.97 + Math.random() * 0.06), heavy ? 0.42 : 0.25, 0.07, 'triangle');
    this.burst(4800, 0.8, 0.07, 0.26, 'highpass');
  }
  clash(): void {
    for (const f of [1180, 1770, 2655, 3980]) this.tone(f, 0.55, 0.08, 'triangle');
    this.burst(5400, 0.7, 0.11, 0.34, 'highpass');
  }
  parry(): void {
    for (const f of [1760, 2640, 3520, 5280]) this.tone(f, 0.85, 0.08, 'sine');
    this.burst(6500, 0.7, 0.1, 0.32, 'highpass');
  }
  hit(heavy: boolean): void {
    this.burst(heavy ? 150 : 250, 0.9, heavy ? 0.28 : 0.17, heavy ? 0.85 : 0.58, 'lowpass', 0.5);
    this.burst(2200, 1, 0.08, 0.18, 'bandpass', 0.6);
  }
  blockThrow(): void {
    this.burst(1200, 1.8, 0.1, 0.14, 'bandpass', 1.4);
  }
  chantStart(tradition: TraditionId): void {
    const base = tradition === 'kabbalah' ? 440 : tradition === 'vedic' ? 330 : 392;
    this.tone(base, 0.45, 0.07, 'sine', base * 1.25);
    this.tone(base * 1.5, 0.45, 0.04, 'triangle');
  }
  nodeChime(step: number, tradition: TraditionId): void {
    const scales: Record<TraditionId, number[]> = {
      kabbalah: [523, 659, 880],
      vedic: [440, 554, 740],
      daoist: [494, 659, 784],
    };
    const f = scales[tradition][Math.min(2, step)];
    this.tone(f, 0.32, 0.09, 'sine');
    this.tone(f * 2, 0.22, 0.04, 'triangle');
  }
  sealComplete(tier: QualityTier): void {
    const freqs = tier === 'perfect' ? [523, 659, 784, 1046] : tier === 'clean' ? [440, 554, 659] : [330, 392];
    for (const f of freqs) this.tone(f, tier === 'perfect' ? 0.75 : 0.45, 0.07, 'sine');
  }
  sealInterrupt(): void {
    this.tone(360, 0.25, 0.1, 'sawtooth', 120);
    this.burst(1800, 0.7, 0.18, 0.35, 'bandpass', 0.4);
  }
  talismanBoom(): void {
    this.burst(140, 0.8, 0.35, 0.9, 'lowpass', 0.4);
    this.tone(620, 0.3, 0.08, 'triangle', 180);
  }
  chakramThrow(): void {
    this.tone(920, 0.28, 0.07, 'sine', 1600);
    this.burst(2800, 1.5, 0.22, 0.18, 'bandpass', 1.8);
  }
}
