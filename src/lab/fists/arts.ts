import * as THREE from 'three';
import type { Bolt, Fighter, Tradition } from './fighter';

/** Visuals for the three tradition arts: Kabbalah binding lines, Vedic fire bolt, Daoist paper talismans. */

function glyphTexture(text: string, color: string, font: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 12;
  g.fillText(text, 64, 68);
  return new THREE.CanvasTexture(c);
}

function talismanTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3dd8a';
  g.fillRect(0, 0, 64, 160);
  g.strokeStyle = '#b3261e';
  g.lineWidth = 4;
  g.strokeRect(5, 5, 54, 150);
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(32, 22);
  g.bezierCurveTo(10, 50, 54, 70, 30, 96);
  g.moveTo(18, 112);
  g.lineTo(46, 112);
  g.moveTo(32, 100);
  g.lineTo(32, 140);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

function mandalaTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.strokeStyle = 'rgba(255,190,80,1)';
  g.lineWidth = 5;
  for (const r of [118, 92]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    g.rotate(Math.PI / 6);
    g.beginPath();
    g.ellipse(0, -64, 13, 28, 0, 0, Math.PI * 2);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

const additive = (map: THREE.Texture, color = 0xffffff) =>
  new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });

/** frees per-effect geometry and materials; shared textures are kept */
function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.geometry) return;
    m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
  });
}

export class Arts {
  readonly group = new THREE.Group();
  private bindings = new Map<Fighter, THREE.Group>();
  private papers = new Map<Fighter, THREE.Mesh[]>();
  private bolts = new Map<Bolt, THREE.Group>();
  private bursts: { obj: THREE.Object3D; t: number; dur: number; grow: number }[] = [];
  private readonly mandala = mandalaTexture();
  private readonly paperTex = talismanTexture();
  private readonly letterTex = glyphTexture('א', '#cfe0ff', 'bold 96px serif');
  private time = 0;

  constructor(fighters: Fighter[]) {
    for (const f of fighters) {
      // binding: a hexagram of straight silver lines on the ground plus a cage of verticals
      const g = new THREE.Group();
      const pts: number[] = [];
      for (const rot of [0, Math.PI]) {
        for (let i = 0; i < 3; i++) {
          const a0 = rot + (i / 3) * Math.PI * 2;
          const a1 = rot + ((i + 1) / 3) * Math.PI * 2;
          pts.push(Math.sin(a0) * 0.9, 0.03, Math.cos(a0) * 0.9, Math.sin(a1) * 0.9, 0.03, Math.cos(a1) * 0.9);
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        pts.push(Math.sin(a) * 0.62, 0.03, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 2.0, Math.cos(a) * 0.62);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xbcd4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      g.add(lines);
      g.visible = false;
      this.group.add(g);
      this.bindings.set(f, g);
      const papers: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.34), new THREE.MeshBasicMaterial({ map: this.paperTex, side: THREE.DoubleSide, transparent: true, fog: false }));
        m.visible = false;
        this.group.add(m);
        papers.push(m);
      }
      this.papers.set(f, papers);
    }
  }

  cast(who: Fighter, tradition: Tradition): void {
    const at = who.pos.clone().setY(1.25);
    if (tradition === 'kabbalah') {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), additive(this.letterTex));
      s.position.copy(at).setY(2.25);
      this.group.add(s);
      this.bursts.push({ obj: s, t: 0, dur: 0.9, grow: 1.4 });
    } else if (tradition === 'vedic') {
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), additive(this.mandala));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(who.pos).setY(0.05);
      this.group.add(ring);
      this.bursts.push({ obj: ring, t: 0, dur: 0.8, grow: 1.6 });
    } else {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 40), new THREE.MeshBasicMaterial({ color: 0x3fd99a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(who.pos).setY(0.05);
      this.group.add(ring);
      this.bursts.push({ obj: ring, t: 0, dur: 0.7, grow: 2.4 });
    }
  }

  update(dt: number, fighters: Fighter[], camera: THREE.Camera): void {
    this.time += dt;
    for (const f of fighters) {
      const g = this.bindings.get(f)!;
      g.visible = f.slowT > 0 && !f.dead;
      if (g.visible) {
        g.position.copy(f.pos);
        g.rotation.y = this.time * 0.8;
        ((g.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial).opacity = Math.min(1, f.slowT / 600) * 0.9;
      }
      this.papers.get(f)!.forEach((m, i) => {
        m.visible = i < f.talismans && !f.dead;
        if (!m.visible) return;
        const a = this.time * 2.2 + (i / 3) * Math.PI * 2;
        m.position.copy(f.pos).add(new THREE.Vector3(Math.sin(a) * 0.55, 1.2 + Math.sin(this.time * 3 + i) * 0.12, Math.cos(a) * 0.55));
        m.lookAt(camera.position);
        m.rotateZ(Math.sin(this.time * 4 + i) * 0.3);
      });
      for (const b of f.bolts) {
        let v = this.bolts.get(b);
        if (!v) {
          v = new THREE.Group();
          const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false }));
          const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), additive(this.mandala, 0xffa726));
          v.add(core, halo);
          this.group.add(v);
          this.bolts.set(b, v);
        }
        v.position.copy(b.pos);
        v.children[1].lookAt(camera.position);
        v.children[1].rotateZ(this.time * 6);
      }
    }
    const live = new Set(fighters.flatMap((f) => f.bolts));
    for (const [b, v] of this.bolts) {
      if (live.has(b)) continue;
      this.group.remove(v);
      disposeTree(v);
      this.bolts.delete(b);
    }
    for (const it of this.bursts) {
      it.t += dt;
      const k = Math.min(1, it.t / it.dur);
      it.obj.scale.setScalar(1 + (it.grow - 1) * k);
      ((it.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k * k;
      if (it.obj.position.y > 1) it.obj.lookAt(camera.position);
    }
    for (const it of this.bursts.filter((b) => b.t >= b.dur)) {
      this.group.remove(it.obj);
      disposeTree(it.obj);
    }
    this.bursts = this.bursts.filter((b) => b.t < b.dur);
  }
}
