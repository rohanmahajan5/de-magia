import * as THREE from 'three';

/**
 * A garment is a parametric sheet in the mannequin's rest (T) pose, character facing +Z.
 * u runs across the sheet, v runs from the pinned edge (v = 0) to the free edge (v = 1).
 * Particle techniques sample it at nu x nv; bone techniques sample it at cu chains x cv joints.
 */
export interface Sheet {
  id: string;
  group: string; // toggle group in the UI
  anchor: string; // mannequin bone the pinned edge follows
  nu: number; nv: number;
  cu: number; cv: number;
  pos: (u: number, v: number, out: THREE.Vector3) => THREE.Vector3;
  color: (u: number, v: number, out: THREE.Color) => THREE.Color;
  /** 0..1, how limp the cloth is (1 = silk ribbon, 0 = stiff hair). Techniques map it to their own units. */
  limp: number;
  ornament?: boolean;
}

const C = (hex: number) => new THREE.Color(hex);
const TEAL = C(0x1fb8b0), TEAL_DARK = C(0x0e7f8c), CREAM = C(0xfff6e6), GOLD = C(0xf6c244), RED = C(0xe8503a), INDIGO = C(0x2c3f9e), HAIR = C(0xe9f2ff), HAIR_TIP = C(0x7fd6e8);

function hem(base: THREE.Color, band: THREE.Color, start = 0.86) {
  return (u: number, v: number, out: THREE.Color) => {
    if (v > 0.965) return out.copy(GOLD);
    if (v > start) return out.copy(band);
    if (v > start - 0.03) return out.copy(GOLD);
    return out.copy(base);
  };
}

const lerp = THREE.MathUtils.lerp;

export function makeSheets(): Sheet[] {
  const sheets: Sheet[] = [];

  sheets.push({
    id: 'cape', group: 'cape', anchor: 'DEF-spine.003', nu: 15, nv: 22, cu: 7, cv: 9, limp: 0.8,
    pos: (u, v, o) => {
      const s = 2 * u - 1;
      return o.set(s * (0.2 + 0.27 * v), 1.475 - 1.15 * v, -0.135 - 0.13 * v + 0.07 * s * s * (1 - v));
    },
    color: (u, v, o) => {
      if (v > 0.965 || Math.abs(2 * u - 1) > 0.94) return o.copy(GOLD);
      if (v > 0.88) return o.copy(CREAM);
      if (v > 0.855) return o.copy(GOLD);
      return o.copy(TEAL_DARK).lerp(TEAL, v);
    },
  });

  // Long open-front robe skirt: 300 degrees around the hips, gap at the front for the legs.
  sheets.push({
    id: 'skirt', group: 'skirt', anchor: 'DEF-hips', nu: 25, nv: 14, cu: 11, cv: 7, limp: 0.7,
    pos: (u, v, o) => {
      const th = (u - 0.5) * THREE.MathUtils.degToRad(300);
      const rx = lerp(0.215, 0.4, v), rz = lerp(0.2, 0.4, v);
      return o.set(Math.sin(th) * rx, 1.03 - 0.8 * v, -0.03 - Math.cos(th) * rz);
    },
    color: hem(INDIGO, CREAM),
  });

  for (const side of [1, -1]) {
    const S = side > 0 ? 'L' : 'R';
    // Hanging sleeve drape, pinned along the forearm.
    sheets.push({
      id: `sleeve${S}`, group: 'sleeves', anchor: `DEF-forearm.${S}`, nu: 7, nv: 9, cu: 4, cv: 5, limp: 0.75,
      pos: (u, v, o) => o.set(side * (0.42 + 0.3 * u), 1.4 - v * (0.2 + 0.26 * u), -0.065),
      color: hem(CREAM, TEAL, 0.8),
    });
    // Front sash tails hanging from the belt.
    sheets.push({
      id: `sash${S}`, group: 'sashes', anchor: 'DEF-hips', nu: 3, nv: 14, cu: 1, cv: 8, limp: 1,
      pos: (u, v, o) => o.set(side * (0.055 + 0.02 * v) + (u - 0.5) * 0.085, 1.02 - 0.72 * v, 0.19 + 0.03 * v),
      color: (u, v, o) => (v > 0.9 ? o.copy(GOLD) : o.copy(RED)),
    });
    // Side hair locks.
    sheets.push({
      id: `lock${S}`, group: 'hair', anchor: 'DEF-head', nu: 2, nv: 8, cu: 1, cv: 5, limp: 0.25,
      pos: (u, v, o) => o.set(side * (0.1 + 0.015 * v) , 1.7 - 0.36 * v, 0.06 + (u - 0.5) * 0.05 * (1 - 0.6 * v)),
      color: (u, v, o) => o.copy(HAIR).lerp(HAIR_TIP, v * v),
    });
  }

  // Ponytail: a tapering half-tube of hair cards.
  sheets.push({
    id: 'ponytail', group: 'hair', anchor: 'DEF-head', nu: 5, nv: 13, cu: 1, cv: 8, limp: 0.35,
    pos: (u, v, o) => {
      const ph = (u - 0.5) * Math.PI * 0.95;
      const r = 0.065 * (1 - 0.75 * v) + 0.008;
      return o.set(Math.sin(ph) * r, 1.74 - 0.72 * v - 0.25 * v * (1 - v), -0.115 - 0.16 * Math.sin(v * 1.6) - Math.cos(ph) * r * 0.6);
    },
    color: (u, v, o) => o.copy(HAIR).lerp(HAIR_TIP, v * v),
  });

  // Tassel ornament on the left hip: a thin cord with a gem at its end.
  sheets.push({
    id: 'tassel', group: 'ornaments', anchor: 'DEF-hips', nu: 2, nv: 7, cu: 1, cv: 5, limp: 1, ornament: true,
    pos: (u, v, o) => o.set(0.245 + (u - 0.5) * 0.014, 1.0 - 0.3 * v, 0.03),
    color: (u, v, o) => o.copy(RED),
  });
  sheets.push({
    id: 'earringL', group: 'ornaments', anchor: 'DEF-head', nu: 2, nv: 4, cu: 1, cv: 3, limp: 1, ornament: true,
    pos: (u, v, o) => o.set(0.112 + (u - 0.5) * 0.008, 1.64 - 0.09 * v, 0.0),
    color: (u, v, o) => o.copy(GOLD),
  });
  return sheets;
}

export const GROUPS = ['cape', 'skirt', 'sleeves', 'sashes', 'hair', 'ornaments'];

let gradientMap: THREE.DataTexture | null = null;
export function clothMaterial(): THREE.MeshToonMaterial {
  if (!gradientMap) {
    gradientMap = new THREE.DataTexture(new Uint8Array([150, 215, 255]), 3, 1, THREE.RedFormat);
    gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ vertexColors: true, side: THREE.DoubleSide, gradientMap });
}

/** Grid geometry of a sheet in rest-pose world space (positions are overwritten by particle techniques). */
export function sheetGeometry(s: Sheet): THREE.BufferGeometry {
  const { nu, nv } = s;
  const pos = new Float32Array(nu * nv * 3), col = new Float32Array(nu * nv * 3), uv = new Float32Array(nu * nv * 2);
  const p = new THREE.Vector3(), c = new THREE.Color();
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = nu > 1 ? i / (nu - 1) : 0.5, v = j / (nv - 1), k = j * nu + i;
    s.pos(u, v, p).toArray(pos, k * 3);
    s.color(u, v, c).toArray(col, k * 3);
    uv[k * 2] = u; uv[k * 2 + 1] = v;
  }
  const idx: number[] = [];
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const a = j * nu + i, b = a + 1, d = a + nu, e = d + 1;
    if ((i + j) % 2) idx.push(a, d, b, b, d, e); else idx.push(a, d, e, a, e, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function ornamentMesh(s: Sheet): THREE.Mesh {
  const big = s.id === 'tassel';
  const g = new THREE.OctahedronGeometry(big ? 0.035 : 0.014, 0);
  g.scale(0.7, 1.3, 0.7);
  g.translate(0, big ? -0.04 : -0.016, 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: big ? 0x58e6d9 : 0xf6c244, emissive: big ? 0x1fa89c : 0x7a5a10, roughness: 0.2, metalness: 0.3, flatShading: true }));
  m.castShadow = true;
  return m;
}

/** What every technique implements. */
export interface Technique {
  update(dt: number): void;
  dispose(): void;
  /** World position of the free end of a sheet (for the ornament gems). */
  tip(sheetId: string, out: THREE.Vector3): boolean;
  setDebug?(on: boolean): void;
  info?(): string;
}
export interface Env {
  /** Wind velocity in world space, m/s, already including gusts. */
  wind: THREE.Vector3;
  time: number;
  params: Record<string, number>;
}

export interface Ctx {
  scene: THREE.Scene;
  rig: import('./rig').Rig;
  sheets: Sheet[];
  env: Env;
}
