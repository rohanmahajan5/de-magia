import * as THREE from 'three';
import { DIRS, mirror, type Dir, type Fighter } from './fighter';

/**
 * The three lanes, drawn in the space between the fighters. A lane belongs to neither fighter: each is a faint
 * window at the meeting point (left, top, right as the player sees it) until an action enters it.
 * - An attack lights its window in the attacker's colour and sends a frame down the lane from the attacker
 *   that closes onto the window exactly at impact, so the moment to block is when the frame lands.
 * - A block raises a solid plate in its window for as long as its timed window is open.
 * - Impacts flash the window: white when blocked, gold when parried, pale gold on a clash.
 * The camera looks along the line between the fighters, so windows facing that line read better than
 * ribbons running along it, which collapse to a few pixels in perspective.
 */
export const LANE_SIZE: Record<Dir, [number, number]> = { left: [0.4, 0.52], right: [0.4, 0.52], top: [0.66, 0.3] };
const LANE_SIDE = 0.5;
export const laneHeight = (d: Dir) => (d === 'top' ? 1.78 : 1.26);

function rectTexture(fill: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.roundRect(8, 8, 112, 112, 22);
  if (fill) {
    const grad = g.createRadialGradient(64, 64, 10, 64, 64, 80);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(1, 'rgba(255,255,255,0.45)');
    g.fillStyle = grad;
    g.fill();
  }
  g.strokeStyle = '#fff';
  g.lineWidth = fill ? 10 : 7;
  g.stroke();
  return new THREE.CanvasTexture(c);
}

function circleTexture(fill: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  if (fill) {
    g.fillStyle = '#fff';
    g.fill();
  } else {
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

/** the drag marker: x -1..1 (right positive), y 0..1 (up), 0,0 = centre (no lane yet) */
export interface Marker {
  x: number;
  y: number;
  block: boolean;
  /** 0..1 charge of a held strike */
  charge: number;
  heavy: boolean;
}

interface LaneVis {
  gate: THREE.Mesh;
  fillMe: THREE.Mesh;
  fillFoe: THREE.Mesh;
  frameMe: THREE.Mesh;
  frameFoe: THREE.Mesh;
  plateMe: THREE.Mesh;
  plateFoe: THREE.Mesh;
  flash: number;
  flashColor: THREE.Color;
  preview: number;
}

const ME = new THREE.Color(0x3fb8ff);
const FOE = new THREE.Color(0xff3b22);

export class Lanes {
  readonly group = new THREE.Group();
  /** lane the player's next press will go into, or null to hide the preview */
  preview: Dir | null = null;
  /** where the held button's drag is, while picking a lane */
  marker: Marker | null = null;
  private lanes = {} as Record<Dir, LaneVis>;
  private hub: THREE.Mesh;
  private dot: THREE.Mesh;
  private ring: THREE.Mesh;

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    const outline = rectTexture(false);
    const solid = rectTexture(true);
    const mat = (map: THREE.Texture, color: THREE.ColorRepresentation) =>
      new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    let order = 10;
    const mesh = (m: THREE.Material) => {
      const x = new THREE.Mesh(quad, m);
      x.renderOrder = order++;
      x.frustumCulled = false;
      this.group.add(x);
      return x;
    };
    for (const d of DIRS) {
      this.lanes[d] = {
        gate: mesh(mat(outline, 0xffffff)),
        fillMe: mesh(mat(solid, ME)),
        fillFoe: mesh(mat(solid, FOE)),
        frameMe: mesh(mat(outline, ME)),
        frameFoe: mesh(mat(outline, FOE)),
        plateMe: mesh(mat(solid, new THREE.Color(0xdff4ff))),
        plateFoe: mesh(mat(solid, new THREE.Color(0xffe2da))),
        flash: 0,
        flashColor: new THREE.Color(1, 1, 1),
        preview: 0,
      };
    }
    const ring = circleTexture(false);
    this.hub = mesh(mat(ring, 0xffffff));
    this.ring = mesh(mat(ring, ME));
    this.dot = mesh(mat(circleTexture(true), ME));
  }

  /** flash a lane (player frame): white for blocks, gold for parries, the striker's colour for hits */
  flash(lane: Dir, color: THREE.ColorRepresentation, strength = 1): void {
    const l = this.lanes[lane];
    l.flash = Math.max(l.flash, strength);
    l.flashColor.set(color);
  }

  /** the lane of an action, in the player's frame */
  static physical(who: Fighter, player: Fighter, lane: Dir): Dir {
    return who === player ? lane : mirror(lane);
  }

  update(dt: number, me: Fighter, foe: Fighter, camera: THREE.Camera, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const fwd = new THREE.Vector3().subVectors(foe.pos, me.pos).setY(0);
    const dist = fwd.length();
    fwd.normalize();
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const mid = me.pos.clone().lerp(foe.pos, 0.5);
    const idle = THREE.MathUtils.clamp((4.8 - dist) / 1.6, 0.35, 1);
    const travel = Math.max(0.5, dist / 2 - 0.25);

    const attackIn = (f: Fighter, lane: Dir) => {
      const a = f.attack;
      if (f.state === 'attack' && a && a.phase !== 'recover' && Lanes.physical(f, me, a.lane) === lane) return { p: f.windupProgress(), heavy: a.heavy };
      let p = -1;
      for (const b of f.bolts) if (Lanes.physical(f, me, b.lane) === lane) p = Math.max(p, b.travelled / Math.max(0.01, b.dist));
      return p >= 0 ? { p, heavy: true } : null;
    };
    const blockIn = (f: Fighter, lane: Dir) => {
      const b = f.blk;
      if (f.state !== 'block' || !b || Lanes.physical(f, me, b.lane) !== lane) return 0;
      const T = f.T;
      if (b.t < T.blockStartup) return 0.5 * (b.t / T.blockStartup);
      if (b.t < b.activeEnd) return 1;
      return Math.max(0, 1 - (b.t - b.activeEnd) / Math.max(1, b.end - b.activeEnd)) * 0.3;
    };
    const place = (m: THREE.Mesh, at: THREE.Vector3, w: number, h: number, scale: number, opacity: number) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      m.visible = opacity > 0.01;
      if (!m.visible) return;
      m.position.copy(at);
      m.lookAt(camera.position);
      m.scale.set(w * scale, h * scale, 1);
      mat.opacity = Math.min(1, opacity);
    };

    for (const d of DIRS) {
      const l = this.lanes[d];
      const [w, h] = LANE_SIZE[d];
      const side = d === 'left' ? LANE_SIDE : d === 'right' ? -LANE_SIDE : 0;
      const at = mid.clone().addScaledVector(left, side).setY(laneHeight(d));
      l.flash = Math.max(0, l.flash - dt * 3);
      l.preview += ((this.preview === d ? 1 : 0) - l.preview) * (1 - Math.exp(-16 * dt));

      const am = attackIn(me, d);
      const af = attackIn(foe, d);
      const bm = blockIn(me, d);
      const bf = blockIn(foe, d);
      const busy = !!am || !!af || bm > 0 || bf > 0;

      const gateMat = l.gate.material as THREE.MeshBasicMaterial;
      gateMat.color.setRGB(1, 1, 1).lerp(ME, l.preview * 0.8).lerp(l.flashColor, Math.min(1, l.flash));
      place(l.gate, at, w, h, 1 + l.flash * 0.25, (busy ? 0.75 : 0.32 * idle) + l.preview * 0.45 + l.flash);

      for (const [a, fill, frame, sign] of [[am, l.fillMe, l.frameMe, -1], [af, l.fillFoe, l.frameFoe, 1]] as const) {
        if (!a) {
          fill.visible = frame.visible = false;
          continue;
        }
        const k = a.p * a.p;
        place(fill, at, w, h, 0.9 + (a.heavy ? 0.12 : 0), 0.18 + 0.5 * k + (a.heavy ? 0.12 : 0));
        // a frame that starts at the attacker and closes onto the window at impact
        const pos = at.clone().addScaledVector(fwd, sign * travel * (1 - a.p));
        place(frame, pos, w, h, 1 + 1.4 * (1 - a.p) + (a.heavy ? 0.15 : 0), 0.35 + 0.65 * a.p);
      }
      place(l.plateMe, at.clone().addScaledVector(fwd, -0.06), w, h, 0.75 + 0.25 * bm + l.flash * 0.2, bm * 0.85);
      place(l.plateFoe, at.clone().addScaledVector(fwd, 0.06), w, h, 0.75 + 0.25 * bf + l.flash * 0.2, bf * 0.85);
    }

    const m = this.marker;
    const centre = mid.clone().setY((laneHeight('left') + laneHeight('top')) / 2);
    const col = m?.block ? new THREE.Color(0xeaf6ff) : m?.heavy ? new THREE.Color(0xffc640) : ME;
    place(this.hub, centre, 0.13, 0.13, 1, m ? 0.45 : 0);
    const at = centre.clone().addScaledVector(left, -(m?.x ?? 0) * LANE_SIDE).setY(centre.y + (m?.y ?? 0) * (laneHeight('top') - centre.y));
    (this.dot.material as THREE.MeshBasicMaterial).color.copy(col);
    (this.ring.material as THREE.MeshBasicMaterial).color.copy(col);
    place(this.dot, at, 0.075, 0.075, 1, m ? 0.95 : 0);
    place(this.ring, at, 0.12, 0.12, 1 + 1.3 * (m?.charge ?? 0), m && !m.block && m.charge > 0 ? 0.9 : 0);
  }
}
