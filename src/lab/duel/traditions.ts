import * as THREE from 'three';

export type TraditionId = 'kabbalah' | 'vedic' | 'daoist';
export const TRADITION_IDS: TraditionId[] = ['kabbalah', 'vedic', 'daoist'];

export interface TraditionSpec {
  id: TraditionId;
  name: string;
  role: string;
  glyph: string;
  iconSvg: string;
  color: string;
  color2: string;
  hex: number;
  hex2: number;
  imbueName: string;
  summary: string;
  manaCost: number;
  damageMul: number;
  extraReach: number;
}

export const TRADITIONS: Record<TraditionId, TraditionSpec> = {
  kabbalah: {
    id: 'kabbalah',
    name: 'Kabbalah',
    role: 'Control',
    glyph: 'א',
    iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="12,2 21,17 3,17"/><polygon points="12,22 21,7 3,7"/></svg>',
    color: '#9fd0ff',
    color2: '#e8f3ff',
    hex: 0x9fd0ff,
    hex2: 0xe8f3ff,
    imbueName: 'Seal of Binding',
    summary: 'Silver-blue geometric seal. Hit roots (0.9s) and slows guard & swings (2.5s).',
    manaCost: 35,
    damageMul: 1.2,
    extraReach: 0,
  },
  vedic: {
    id: 'vedic',
    name: 'Vedic',
    role: 'Ranged',
    glyph: '☀',
    iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="9" stroke-dasharray="3 2.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>',
    color: '#ffae45',
    color2: '#fff0c9',
    hex: 0xffae45,
    hex2: 0xfff0c9,
    imbueName: 'Agni Edge',
    summary: 'Saffron mandala flame. Extends reach (+1.2m) and ignites target (burn DoT).',
    manaCost: 35,
    damageMul: 1.15,
    extraReach: 1.2,
  },
  daoist: {
    id: 'daoist',
    name: 'Daoist',
    role: 'Close Range',
    glyph: '☯',
    iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="6" y="2" width="12" height="20" rx="1.5"/><path d="M9 7h6M12 7v10M9 12c2-1 4 1 6 0M9 17h6"/></svg>',
    color: '#74e3b2',
    color2: '#eafff5',
    hex: 0x74e3b2,
    hex2: 0xeafff5,
    imbueName: 'Jade Talisman Step',
    summary: 'Jade ink & talismans. Hit staggers target and chains into a swift jade dash.',
    manaCost: 35,
    damageMul: 1.12,
    extraReach: 0.2,
  },
};

export const IMBUE_HOLD_MS = 180;
export const IMBUE_ARM_SEC = 4.5;
export const MANA_REGEN = 7.5; // per second

// ---------- procedural 2D canvas textures for tradition-specific 3D VFX ----------
function makeGlyphTexture(char: string, color: string, bgGlow: string, talisman = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  if (talisman) {
    // Daoist jade paper talisman slip with vector brush-stroke seal (font-independent)
    g.fillStyle = 'rgba(225, 250, 232, 0.94)';
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.fillRect(34, 10, 60, 108);
    g.strokeRect(34, 10, 60, 108);
    g.strokeStyle = '#0e4a36';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(46, 30); g.lineTo(82, 30);
    g.moveTo(64, 24); g.lineTo(64, 102);
    g.moveTo(46, 56); g.quadraticCurveTo(64, 44, 82, 58);
    g.moveTo(48, 80); g.quadraticCurveTo(64, 92, 80, 76);
    g.stroke();
  } else {
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, bgGlow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = color;
    g.font = 'bold 76px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = 14;
    g.fillText(char, 64, 68);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeMandalaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.strokeStyle = '#ffbe55';
  g.shadowColor = '#ff7b1c';
  g.shadowBlur = 12;
  g.lineWidth = 4;
  for (const r of [112, 84, 48]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  // 8-petal lotus / mandala spokes
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * 48, Math.sin(a) * 48);
    g.lineTo(Math.cos(a) * 112, Math.sin(a) * 112);
    g.stroke();
    const a2 = a + Math.PI / 8;
    g.beginPath();
    g.moveTo(Math.cos(a) * 84, Math.sin(a) * 84);
    g.lineTo(Math.cos(a2) * 112, Math.sin(a2) * 112);
    g.lineTo(Math.cos(a + Math.PI / 4) * 84, Math.sin(a + Math.PI / 4) * 84);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

interface TransientFx {
  obj: THREE.Object3D;
  life: number;
  maxLife: number;
  update: (k: number, dt: number) => void;
}

/** Manages transient 3D tradition VFX: Kabbalah geometric lines & Hebrew glyphs, Vedic mandalas & flame arcs, Daoist talismans & jade rings. */
export class TraditionVfx {
  readonly group = new THREE.Group();
  private items: TransientFx[] = [];
  private hebrewTex: THREE.CanvasTexture[] = [];
  private mandalaTex: THREE.CanvasTexture;
  private talismanTex: THREE.CanvasTexture;

  constructor() {
    this.hebrewTex = ['א', 'מ', 'ש'].map((ch) => makeGlyphTexture(ch, '#e8f5ff', 'rgba(130,200,255,0.55)'));
    this.mandalaTex = makeMandalaTexture();
    this.talismanTex = makeGlyphTexture('符', '#74e3b2', 'rgba(116,227,178,0.4)', true);
  }

  /** Spawn tradition-specific hit / cast burst at world position `at`. */
  spawnImpact(tradition: TraditionId, at: THREE.Vector3, targetPos?: THREE.Vector3): void {
    if (tradition === 'kabbalah') {
      // Straight silver-blue geometric lines forming a crisp binding sigil + floating Hebrew letters
      const rootPos = targetPos ? targetPos.clone() : at.clone().setY(0.06);
      const pts: number[] = [];
      const r = 0.85;
      // Hexagram / straight-line geometric seal on the ground
      for (let tri = 0; tri < 2; tri++) {
        const off = tri * (Math.PI / 3);
        for (let i = 0; i < 3; i++) {
          const a0 = off + (i / 3) * Math.PI * 2;
          const a1 = off + ((i + 1) / 3) * Math.PI * 2;
          pts.push(Math.cos(a0) * r, 0.06, Math.sin(a0) * r, Math.cos(a1) * r, 0.06, Math.sin(a1) * r);
        }
      }
      // Vertical straight rays rising around target
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        pts.push(Math.cos(a) * r, 0.06, Math.sin(a) * r, Math.cos(a) * r, 1.85, Math.sin(a) * r);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xbfe2ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
      const lines = new THREE.LineSegments(geo, mat);
      lines.position.copy(rootPos).setY(0);
      this.add(lines, 1.0, (k) => {
        mat.opacity = (1 - k) * 0.95;
        lines.scale.set(1 + k * 0.12, 1, 1 + k * 0.12);
      });

      // 3 rising Hebrew letter sprites
      for (let i = 0; i < 3; i++) {
        const smat = new THREE.SpriteMaterial({ map: this.hebrewTex[i % this.hebrewTex.length], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        const sp = new THREE.Sprite(smat);
        const ang = (i / 3) * Math.PI * 2 + Math.random() * 0.4;
        sp.position.set(at.x + Math.cos(ang) * 0.45, at.y + 0.1 + i * 0.18, at.z + Math.sin(ang) * 0.45);
        sp.scale.setScalar(0.42);
        this.add(sp, 0.85, (k, dt) => {
          sp.position.y += dt * 0.9;
          smat.opacity = 1 - k;
        });
      }
    } else if (tradition === 'vedic') {
      // Spinning saffron-gold mandala disc + expanding flame ring
      const mat = new THREE.MeshBasicMaterial({
        map: this.mandalaTex,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), mat);
      disc.position.copy(at);
      disc.rotation.x = -Math.PI / 2;
      if (targetPos) disc.position.set(targetPos.x, 0.08, targetPos.z);
      this.add(disc, 0.9, (k, dt) => {
        disc.rotation.z += dt * 2.8;
        disc.scale.setScalar(0.5 + k * 1.15);
        mat.opacity = (1 - k) * 0.95;
      });

      // Upright mandala flash at impact point
      const mat2 = mat.clone();
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), mat2);
      ring.position.copy(at);
      this.add(ring, 0.5, (k, dt) => {
        ring.rotation.z -= dt * 4;
        ring.scale.setScalar(0.4 + k * 1.1);
        mat2.opacity = (1 - k) * 0.9;
      });
    } else {
      // Daoist: fluttering paper talisman slips + jade ink shock ring
      for (let i = 0; i < 4; i++) {
        const smat = new THREE.SpriteMaterial({ map: this.talismanTex, transparent: true, depthWrite: false });
        const sp = new THREE.Sprite(smat);
        const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
        const vx = Math.cos(ang) * (1.2 + Math.random() * 0.8);
        const vz = Math.sin(ang) * (1.2 + Math.random() * 0.8);
        sp.position.copy(at);
        sp.scale.set(0.32, 0.42, 1);
        this.add(sp, 0.8, (k, dt) => {
          sp.position.x += vx * dt * (1 - k * 0.5);
          sp.position.z += vz * dt * (1 - k * 0.5);
          sp.position.y += (0.5 - k * 0.9) * dt;
          smat.rotation += dt * 4.5 * (i % 2 === 0 ? 1 : -1);
          smat.opacity = 1 - k * k;
        });
      }
      const rmat = new THREE.MeshBasicMaterial({ color: 0x74e3b2, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 32).rotateX(-Math.PI / 2), rmat);
      ring.position.set(at.x, 0.08, at.z);
      this.add(ring, 0.45, (k) => {
        ring.scale.setScalar(0.6 + k * 2.1);
        rmat.opacity = (1 - k) * 0.85;
      });
    }
  }

  /** Spawn a clash shockwave burst at the midpoint of a lane. */
  spawnClash(at: THREE.Vector3): void {
    const rmat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.36, 32), rmat);
    ring.position.copy(at);
    this.add(ring, 0.35, (k) => {
      ring.scale.setScalar(0.5 + k * 2.4);
      rmat.opacity = 1 - k;
    });
  }

  private add(obj: THREE.Object3D, maxLife: number, update: (k: number, dt: number) => void): void {
    this.group.add(obj);
    this.items.push({ obj, life: 0, maxLife, update });
  }

  private disposeObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const meshLike = obj as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (meshLike.geometry) meshLike.geometry.dispose();
      if (Array.isArray(meshLike.material)) {
        for (const m of meshLike.material) m.dispose();
      } else if (meshLike.material) {
        meshLike.material.dispose();
      }
    });
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life += dt;
      if (it.life >= it.maxLife) {
        this.group.remove(it.obj);
        this.disposeObject(it.obj);
        this.items.splice(i, 1);
      } else {
        it.update(it.life / it.maxLife, dt);
      }
    }
  }
}
