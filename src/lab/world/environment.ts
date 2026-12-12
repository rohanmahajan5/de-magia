// Sanctuary for /lab/world/: turns the meadow clearing into a small shrine precinct worth fighting in.
//
//   south  approach path -> paifang -> lamp-towers -> stairs
//   centre ring-paved duelling dais with a bagua seal (clear arena floor), column ring
//   west   ruined Kabbalistic chapel wall around a Tree-of-Life stele
//   north  stairs to the Moon Gate (main.ts) and a stone planter around the gold tree
//   east   flagstone walk to a pond with an island pavilion, footbridge, lotus and glintstone
//
// Sources: in-house Blender kit (public/architecture/inhouse_kit.glb), in-house plane-cut rocks
// (public/terrain/models), new in-house pieces (public/world/sanctuary.glb, built by
// lab/world/blender/build_sanctuary.py) and the in-house water shader marked "keep" in lab/water.
//
// The module edits the heightfield in place (flattened terraces, carved pond, painted paths), so the
// terrain mesh, the grass and the player/camera grounding all keep reading one height function.
import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Heightfield } from '../terrain/heightfield';
import { addCaustics, softSprite, uTime as waterTime, type Env as WaterEnv } from '../water/env';
import { WaterRig } from '../water/rig';
import { makeWater } from '../water/water';

export interface Sanctuary {
  /** Walkable height: edited terrain plus stone floors, stairs and the bridge deck. */
  heightAt(x: number, z: number): number;
  /** Grass density 0..1 (0 on stone, paths, water). */
  grassMask(x: number, z: number): number;
  /** Pushes a position out of solid props (columns, lanterns, walls, rocks). */
  collide(pos: THREE.Vector3, radius?: number): void;
  update(dt: number): void;
  /** Call once per frame before the final render: draws the scene without water for the pond's refraction and depth. */
  prepass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
}

const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---- layout (metres, world space; the player spawns at 0,0 and the Moon Gate stands at 0,17) ----
const ARENA = { x: 0, z: 3, r: 10, y: 12.5 };
const WEST = { x: -17, z: 3 };
const POND = { x: 35, z: -17, r: 11.5, y: 9.0 };
const ISLAND_R = 5.6;
const ISLAND_Y = POND.y + 0.45;
const GATE_Y = 14.0;
const TREE = { x: 0, z: 29 };
const BRIDGE = { x0: 20.6, x1: 29.0, z: POND.z, halfW: 1.05 };

const pondShape = (x: number, z: number) => {
  const dx = x - POND.x, dz = z - POND.z;
  const a = Math.atan2(dz, dx);
  return Math.hypot(dx, dz) / (POND.r * (1 + 0.14 * Math.sin(3 * a + 1.0) + 0.08 * Math.sin(5 * a + 0.4)));
};

interface Ramp { x: number; z: number; dx: number; dz: number; len: number; halfW: number; y0: number; y1: number }
// Stairs: `x,z` is the foot, (dx,dz) the unit direction of climb.
const RAMPS: Ramp[] = [
  { x: 0, z: ARENA.z - ARENA.r - 0.6 - 2.4, dx: 0, dz: 1, len: 2.4, halfW: 2.4, y0: ARENA.y - 1.5, y1: ARENA.y },
  { x: 0, z: ARENA.z + ARENA.r + 0.6, dx: 0, dz: 1, len: 2.4, halfW: 2.4, y0: ARENA.y, y1: GATE_Y },
];
const SOUTH_PATH: [number, number][] = [[0, -13], [0.5, -22], [-1.5, -32], [-5, -42], [-10, -52]];
const EAST_PATH: [number, number][] = [[10.6, 3], [14.5, 0.5], [17, -9], [18.5, -15], [BRIDGE.x0, POND.z]];
const WEST_PATH: [number, number][] = [[-10.6, 3], [-15, 3]];

function distToPath(x: number, z: number, pts: [number, number][]) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const ex = bx - ax, ez = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}

/** Sculpts the heightfield in place and repaints the splat map (G = trail layer) for paths and shore. */
function editTerrain(hf: Heightfield) {
  const { res, size } = hf.meta;
  const d = hf.data;
  const cell = size / (res - 1);
  const each = (x0: number, z0: number, x1: number, z1: number, fn: (x: number, z: number, h: number) => number) => {
    const i0 = Math.max(0, Math.floor((x0 / size + 0.5) * (res - 1))), i1 = Math.min(res - 1, Math.ceil((x1 / size + 0.5) * (res - 1)));
    const j0 = Math.max(0, Math.floor((z0 / size + 0.5) * (res - 1))), j1 = Math.min(res - 1, Math.ceil((z1 / size + 0.5) * (res - 1)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * res + i;
      d[k] = fn(i * cell - size / 2, j * cell - size / 2, d[k]);
    }
  };
  const disc = (cx: number, cz: number, rIn: number, rOut: number, y: number) =>
    each(cx - rOut, cz - rOut, cx + rOut, cz + rOut, (x, z, h) => THREE.MathUtils.lerp(y, h, smooth(rIn, rOut, Math.hypot(x - cx, z - cz))));

  disc(ARENA.x, ARENA.z, ARENA.r + 1.4, ARENA.r + 6.5, ARENA.y - 0.1);          // dais footing
  disc(WEST.x, WEST.z, 5.5, 10, ARENA.y - 0.05);                                 // chapel terrace
  disc(0, -16.5, 3.2, 7.5, ARENA.y - 1.5);                                       // south landing
  disc(0, 18.6, 4.2, 7, GATE_Y);                                                 // gate terrace
  disc(TREE.x, TREE.z, 5.2, 9, hf.heightAt(TREE.x, TREE.z));                     // tree planter footing
  for (const r of RAMPS) {                                                       // ground under the stairs
    const m = r.halfW + 1.2;
    each(r.x - m - 3, r.z - 4, r.x + m + 3, r.z + r.len + 4, (x, z, h) => {
      const along = (x - r.x) * r.dx + (z - r.z) * r.dz, across = Math.abs((x - r.x) * r.dz - (z - r.z) * r.dx);
      if (along < -0.8 || along > r.len + 0.8) return h;
      const y = THREE.MathUtils.lerp(r.y0, r.y1, THREE.MathUtils.clamp(along / r.len, 0, 1)) - 0.3;
      return THREE.MathUtils.lerp(y, h, smooth(r.halfW + 0.2, m + 2, across));
    });
  }
  // pond: level shore, carved basin, island for the pavilion
  const pr = POND.r * 2;
  each(POND.x - pr, POND.z - pr, POND.x + pr, POND.z + pr, (x, z, h) => {
    const s = pondShape(x, z);
    const shore = THREE.MathUtils.lerp(POND.y + 0.28, h, smooth(1.08, 1.75, s));
    const basin = POND.y + 0.28 - 1.75 * smooth(1.06, 0.72, s);
    let y = Math.min(shore, basin + (shore - (POND.y + 0.28)));
    const ri = Math.hypot(x - POND.x, z - POND.z);
    y = THREE.MathUtils.lerp(ISLAND_Y, y, smooth(ISLAND_R - 0.4, ISLAND_R + 1.6, ri));
    return y;
  });

  const pos = hf.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, d[i]);
  pos.needsUpdate = true;
  hf.geometry.computeVertexNormals();
  hf.geometry.computeBoundingSphere();

  // splat: G channel is the pale trail layer in main.ts
  const img = hf.splat.image as HTMLImageElement;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const px = id.data, sw = c.width, sc = size / sw;
  const i0 = Math.floor(((-40) / size + 0.5) * sw), i1 = Math.ceil((60 / size + 0.5) * sw);
  const j0 = Math.floor(((-60) / size + 0.5) * sw), j1 = Math.ceil((45 / size + 0.5) * sw);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = (i + 0.5) * sc - size / 2, z = (j + 0.5) * sc - size / 2;
    const wob = 0.5 * Math.sin(x * 0.9) * Math.sin(z * 1.1);
    let w = 0;
    w = Math.max(w, 1 - smooth(2.0, 3.4, distToPath(x, z, SOUTH_PATH) + wob));
    w = Math.max(w, 1 - smooth(1.6, 2.8, distToPath(x, z, EAST_PATH) + wob));
    w = Math.max(w, 1 - smooth(1.6, 2.8, distToPath(x, z, WEST_PATH) + wob));
    w = Math.max(w, 1 - smooth(ARENA.r + 1.6, ARENA.r + 3.2, Math.hypot(x - ARENA.x, z - ARENA.z) + wob));
    w = Math.max(w, 1 - smooth(4.5, 7, Math.hypot(x - WEST.x, z - WEST.z) + wob));
    w = Math.max(w, 1 - smooth(3.5, 5.5, Math.hypot(x, z - 18.6) + wob));
    w = Math.max(w, (1 - smooth(1.12, 1.32, pondShape(x, z) + wob * 0.05)) * 0.95);
    if (w <= 0) continue;
    const k = (j * sw + i) * 4;
    px[k] = px[k] * (1 - w); px[k + 1] = px[k + 1] * (1 - w) + 255 * w; px[k + 2] = px[k + 2] * (1 - w);
  }
  ctx.putImageData(id, 0, 0);
  hf.splat.image = c;
  hf.splat.needsUpdate = true;
}

export async function createSanctuary(o: { scene: THREE.Scene; hf: Heightfield; loader: GLTFLoader }): Promise<Sanctuary> {
  const { scene, hf, loader } = o;
  editTerrain(hf);
  const ground = (x: number, z: number) => hf.heightAt(x, z);

  const [kitG, ownG, ...rockG] = await Promise.all([
    loader.loadAsync('/architecture/inhouse_kit.glb'),
    loader.loadAsync('/world/sanctuary.glb'),
    ...['boulder_a', 'boulder_b', 'boulder_c', 'pillar_a', 'pillar_b', 'pillar_c', 'shards_a'].map((n) => loader.loadAsync(`/terrain/models/${n}.glb`)),
  ]);

  // ---- materials -------------------------------------------------------------------------------
  // Same fix as lab/architecture: Blender's exporter drops the emissive tint when a texture is linked.
  const GLOW: Record<string, number> = { kab: 0x73b8ff, ved: 0xff8c1f, dao: 0x40ffb8 };
  const kitMats = new Map<string, THREE.MeshStandardMaterial>();
  const glowMats: { m: THREE.MeshStandardMaterial; base: number }[] = [];
  kitG.scene.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (kitMats.has(m.name)) return;
    kitMats.set(m.name, m);
    const k = m.name.split('_').pop()!;
    if (m.emissiveMap && GLOW[k]) { m.emissive.setHex(GLOW[k]); m.emissiveIntensity = m.name.startsWith('medallion') ? 3.2 : 2.6; glowMats.push({ m, base: m.emissiveIntensity }); }
    else if (m.name.startsWith('glow_')) { m.color.multiplyScalar(0.35); m.emissiveIntensity = 1.0; glowMats.push({ m, base: 1 }); }
    else if (m.emissiveIntensity > 0 && (m.emissive.r + m.emissive.g + m.emissive.b > 0 || m.emissiveMap)) glowMats.push({ m, base: m.emissiveIntensity });
  });
  const kit = new Map<string, THREE.Object3D>();
  for (const c of [...kitG.scene.children]) { c.position.set(0, 0, 0); kit.set(c.name, c); }

  const sealGlow = new THREE.MeshStandardMaterial({ color: 0x0c3a36, emissive: 0x46ffd0, emissiveIntensity: 2.4, roughness: 0.4 });
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0x9fd0ff, emissive: 0x4f8cff, emissiveIntensity: 1.6, roughness: 0.18, metalness: 0.1, vertexColors: true, flatShading: true });
  const crystalGold = crystalMat.clone(); crystalGold.color.set(0xffe6a0); crystalGold.emissive.set(0xffb030);
  const crystalJade = crystalMat.clone(); crystalJade.color.set(0xa8ffe0); crystalJade.emissive.set(0x20e0a0);
  const own = new Map<string, THREE.Object3D>();
  const swapped = new Map<string, THREE.Material>();
  ownG.scene.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    const m = mesh.material as THREE.MeshStandardMaterial;
    let r = swapped.get(m.name);
    if (!r) {
      const km = kitMats.get(m.name);
      if (m.name === 'glow_arena') r = sealGlow;
      else if (m.name === 'crystal') r = crystalMat;
      else if (km) { r = km.clone(); (r as THREE.MeshStandardMaterial).vertexColors = !!mesh.geometry.getAttribute('color'); if (km.emissiveIntensity > 0 && km.emissiveMap == null && m.name === 'paper') glowMats.push({ m: r as THREE.MeshStandardMaterial, base: km.emissiveIntensity }); }
      else { r = m; if (m.name === 'lotus_petal') { m.side = THREE.DoubleSide; m.emissiveIntensity = 0.6; } if (m.name === 'lilypad') m.side = THREE.DoubleSide; }
      swapped.set(m.name, r);
    }
    mesh.material = r;
    if (m.name === 'lilypad' || m.name === 'lotus_petal') mesh.castShadow = false;
  });
  for (const c of [...ownG.scene.children]) { c.position.set(0, 0, 0); own.set(c.name, c); }

  // ---- water env: follows whatever lights/fog main.ts sets per mood ------------------------------
  let sun: THREE.DirectionalLight | undefined, hemi: THREE.HemisphereLight | undefined;
  scene.traverse((c) => { if ((c as THREE.DirectionalLight).isDirectionalLight) sun = c as THREE.DirectionalLight; if ((c as THREE.HemisphereLight).isHemisphereLight) hemi = c as THREE.HemisphereLight; });
  const fog = scene.fog as THREE.FogExp2 | null;
  const wenv: WaterEnv = {
    palette: { zenith: 0x1f6ff0, horizon: 0xa9e2ff, ground: 0x8fd0f2, sun: 0xfff3d6, sunDir: [0.45, 0.62, -0.64], sunIntensity: 2.6, cloud: 1, stars: 0,
      fog: fog?.color.getHex() ?? 0xa9e2ff, fogDensity: fog?.density ?? 0.004, hemiSky: 0xcfeaff, hemiGround: 0x9ad07a, hemiIntensity: 1.5, grass: 0x7fd044, sand: 0xf3e2ae, rock: 0x9aa3bd },
    skyUniforms: {
      uSkyZenith: { value: new THREE.Color(0x1f6ff0) }, uSkyHorizon: { value: new THREE.Color(0xa9e2ff) }, uSkyGround: { value: new THREE.Color(0x8fd0f2) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.62, -0.64).normalize() }, uSunColor: { value: new THREE.Color(0xfff3d6) },
      uCloud: { value: 0.6 }, uStars: { value: 0 }, uTime: waterTime,
    },
    sunDir: new THREE.Vector3(0.45, 0.62, -0.64).normalize(),
    sun: sun ?? new THREE.DirectionalLight(),
  };
  const rig = new WaterRig();

  // ---- placement helpers -------------------------------------------------------------------------
  const root = new THREE.Group();
  root.name = 'sanctuary';
  scene.add(root);
  const solids: [number, number, number][] = [];
  const put = (src: Map<string, THREE.Object3D>, name: string, x: number, z: number, rotY = 0, opt: { y?: number; dy?: number; s?: number; solid?: number } = {}) => {
    const p = src.get(name);
    if (!p) throw new Error('sanctuary: missing piece ' + name);
    const c = p.clone();
    c.position.set(x, (opt.y ?? ground(x, z)) + (opt.dy ?? 0), z);
    c.rotation.y = rotY;
    if (opt.s) c.scale.setScalar(opt.s);
    root.add(c);
    if (opt.solid) solids.push([x, z, opt.solid]);
    return c;
  };
  const H = Math.PI / 2;

  // ---- arena -------------------------------------------------------------------------------------
  put(own, 'arena_dais', ARENA.x, ARENA.z, 0, { y: ARENA.y });
  put(kit, 'dao_medallion', ARENA.x, ARENA.z, 0, { y: ARENA.y - 0.26 });   // seal face just above the dais core
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {       // lamps on the entrance plinths
    const a = k * H + s * 0.33;
    put(own, 'spirit_lamp', ARENA.x + Math.cos(a) * (ARENA.r + 0.32), ARENA.z + Math.sin(a) * (ARENA.r + 0.32), a, { y: ARENA.y + 0.5, s: 1.25, solid: 0.6 });
  }
  // broken colonnade around the floor, clear of the four entrances and the meadow shrubs in main.ts
  const cols: [number, string, number][] = [[33, 'shared_column', 0], [57, 'shared_column', 0], [118, 'shared_column', 0], [138, 'shared_column_broken', 2.4],
    [213, 'shared_column', 0], [237, 'shared_column_broken', 0.6], [303, 'shared_column', 0], [327, 'shared_column', 0]];
  for (const [deg, name, rot] of cols) {
    const a = THREE.MathUtils.degToRad(deg), x = ARENA.x + Math.cos(a) * 13.1, z = ARENA.z + Math.sin(a) * 13.1;
    put(kit, name, x, z, rot, { dy: -0.12, s: 1.25, solid: 0.8 });
  }

  // ---- stairs, approach --------------------------------------------------------------------------
  // kit stairs climb towards -Z locally (4.8 wide, 2.4 deep, 1.5 rise); rotate so they climb `dir`.
  for (const r of RAMPS) {
    const st = put(kit, 'shared_stairs', r.x + r.dx * r.len / 2, r.z + r.dz * r.len / 2, Math.atan2(-r.dx, -r.dz), { y: r.y0 });
    st.scale.y = (r.y1 - r.y0) / 1.5;
  }
  put(kit, 'ved_deepastambha', -4.4, -13.2, 0, { solid: 0.95 });
  put(kit, 'ved_deepastambha', 4.4, -13.2, 0, { solid: 0.95 });
  put(kit, 'dao_paifang', 0.4, -24, 0, { dy: -0.05 });
  solids.push([-3.6, -24, 0.55], [4.4, -24, 0.55]);
  for (const [x, z, r] of [[-3.4, -18.5, 1], [3.6, -18.5, -1], [-3.2, -30, 1], [2.2, -31, -1], [-6.6, -39, 1], [-1.2, -41, -1]] as const)
    put(kit, 'dao_stone_lantern', x, z, r * H, { dy: -0.05, solid: 0.75 });
  const flag = (pts: [number, number][], step = 3.9, s = 1) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / (step * s)));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        const f = put(own, 'path_flagstones', x, z, 0, { dy: 0.03, s });
        // lie along the path and follow the slope
        const y0 = ground(x - ux * 1.8, z - uz * 1.8), y1 = ground(x + ux * 1.8, z + uz * 1.8);
        f.position.y = (y0 + y1) / 2 + 0.03;
        f.rotation.set(0, 0, 0);
        f.rotateY(Math.atan2(ux, uz) + Math.PI);
        f.rotateX(Math.atan2(y1 - y0, 3.6));
      }
    }
  };
  flag([[0, -13.4], ...SOUTH_PATH.slice(1)]);
  flag(EAST_PATH, 3.9, 0.85);
  flag([[-11.2, 3], [-14.4, 3]], 3.9, 0.8);

  // ---- north: gate terrace + planter around the gold tree ----------------------------------------
  put(kit, 'dao_stone_lantern', -4.6, 17.4, H, { solid: 0.75 });
  put(kit, 'dao_stone_lantern', 4.6, 17.4, -H, { solid: 0.75 });
  put(own, 'tree_planter', TREE.x, TREE.z, 0, { dy: -0.6 });
  solids.push([TREE.x, TREE.z, 4.3]);
  put(own, 'crystal_a', -6.4, 26.5, 0.4, { dy: -0.1, solid: 0.8 }).traverse((m) => { if ((m as THREE.Mesh).material === crystalMat) (m as THREE.Mesh).material = crystalGold; });
  put(own, 'crystal_b', 6.2, 27.5, 2.2, { dy: -0.1, solid: 0.7 }).traverse((m) => { if ((m as THREE.Mesh).material === crystalMat) (m as THREE.Mesh).material = crystalGold; });

  // ---- west: ruined chapel wall around the Tree of Life ------------------------------------------
  const wy = ARENA.y - 0.08;
  put(kit, 'kab_medallion', WEST.x + 2.2, WEST.z, H, { y: wy - 0.22 });
  put(kit, 'kab_tree_of_life', WEST.x - 2.6, WEST.z, H, { y: wy, solid: 1.3 });
  put(kit, 'shared_wall_arch', WEST.x - 3.6, WEST.z - 4.6, H, { y: wy - 0.1, solid: 1.4 });
  put(kit, 'shared_wall_ruin', WEST.x - 3.6, WEST.z + 4.6, H, { y: wy - 0.1, solid: 1.4 });
  put(kit, 'shared_wall_ruin', WEST.x - 1.2, WEST.z - 8.2, Math.PI * 0.8, { dy: -0.15, solid: 1.4 });
  put(kit, 'kab_menorah', WEST.x - 1.6, WEST.z - 1.9, H, { y: wy, solid: 0.5 });
  put(kit, 'kab_menorah', WEST.x - 1.6, WEST.z + 1.9, H, { y: wy, solid: 0.5 });
  put(kit, 'kab_armillary', WEST.x + 1.5, WEST.z + 6.4, 0.6, { solid: 0.8 });
  put(kit, 'shared_column_broken', WEST.x + 2.5, WEST.z - 6.2, 1.2, { dy: -0.1, solid: 0.8 });
  put(own, 'crystal_c', WEST.x - 5.6, WEST.z + 1.2, 1.0, { dy: -0.15, solid: 1.0 });
  put(own, 'crystal_b', WEST.x - 4.6, WEST.z - 8.4, 0.2, { dy: -0.1, solid: 0.7 });

  // ---- east: pond, island pavilion, bridge -------------------------------------------------------
  const PAV_FLOOR = 0.0;
  put(kit, 'dao_pavilion', POND.x, POND.z, H, { y: ISLAND_Y - 0.05 });
  put(kit, 'dao_bagua_altar', POND.x, POND.z, 0, { y: ISLAND_Y - 0.05 + PAV_FLOOR, solid: 1.3 });
  const bridgeMid = (BRIDGE.x0 + BRIDGE.x1) / 2;
  put(kit, 'dao_footbridge', bridgeMid, BRIDGE.z, 0, { y: POND.y + 0.75 });
  put(kit, 'dao_stone_lantern', BRIDGE.x0 - 1.2, BRIDGE.z - 2.3, 0, { solid: 0.75 });
  put(kit, 'dao_stone_lantern', BRIDGE.x0 - 1.2, BRIDGE.z + 2.3, 0, { solid: 0.75 });
  put(kit, 'dao_stele', 19.2, -9.5, -0.5, { solid: 0.8 });
  const lotusSpots: [number, number, number, number][] = [[30.5, -9.6, 0, 1.3], [41.5, -12.5, 2, 1.5], [42.5, -21.5, 4, 1.2], [33, -25.2, 1, 1.4], [27.4, -21.6, 3, 1.1], [38, -9.2, 5, 1.0]];
  const floaters: { o: THREE.Object3D; ph: number; y: number; amp: number }[] = [];
  for (const [x, z, r, s] of lotusSpots) put(own, 'lotus_cluster', x, z, r, { y: POND.y + 0.01, s });
  for (const [x, z, ph] of [[29.5, -12.5, 0], [40.6, -18.5, 2], [36.5, -24.6, 4], [26.6, -19.2, 1], [43.4, -14.6, 3]] as const) {
    const l = put(own, 'spirit_lamp', x, z, ph, { y: POND.y - 0.06, s: 0.9 });
    floaters.push({ o: l, ph, y: POND.y - 0.06, amp: 0.03 });
  }
  put(own, 'crystal_a', 45.6, -24.4, 2.0, { dy: -0.2, solid: 0.8 }).traverse((m) => { if ((m as THREE.Mesh).material === crystalMat) (m as THREE.Mesh).material = crystalJade; });
  put(own, 'crystal_b', 30.4, -29.2, 0.7, { dy: -0.1, solid: 0.7 }).traverse((m) => { if ((m as THREE.Mesh).material === crystalMat) (m as THREE.Mesh).material = crystalJade; });

  const water = makeWater(wenv, rig, new THREE.CircleGeometry(POND.r * 1.5, 48).rotateX(-Math.PI / 2), {
    shallow: 0x58f0d8, deep: 0x1a78d8, depthFalloff: 1.1, clarity: 0.55, foamWidth: 0.35, foamLines: 2, refract: 0.035,
    normalScale: 0.09, normalStrength: 0.2, reflectivity: 0.7, glint: 1.0, toon: 0.35,
  });
  water.mesh.position.set(POND.x, POND.y, POND.z);
  water.mesh.renderOrder = 2;
  root.add(water.mesh);

  // ---- rocks (in-house plane-cut kit; no UVs, so a flat painted stone colour) ---------------------
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xb9bfd0, roughness: 0.92 });
  addCaustics(rockMat, wenv, POND.y, 0.35);
  const farMat = new THREE.MeshStandardMaterial({ color: 0xa9b6cc, roughness: 1 });
  const rocks = rockG.map((g) => {
    const meshes: THREE.Mesh[] = [];
    g.scene.traverse((c) => { if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh); });
    const m = meshes[0];
    m.geometry.computeBoundingBox();
    return { geo: m.geometry, box: m.geometry.boundingBox!.clone(), scale: m.getWorldScale(new THREE.Vector3()).x };
  });
  const rock = (i: number, x: number, z: number, size: number, rot: number, sink = 0.3, solid = true, mat = rockMat) => {
    const r = rocks[i];
    const span = Math.max(r.box.max.x - r.box.min.x, r.box.max.z - r.box.min.z);
    const s = size / span;
    const m = new THREE.Mesh(r.geo, mat);
    m.scale.setScalar(s);
    m.rotation.y = rot;
    m.position.set(x, ground(x, z) - r.box.min.y * s - sink * size, z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    if (solid) solids.push([x, z, size * 0.42]);
    return m;
  };
  // pond rim
  const rim: [number, number, number][] = [[0.3, 2.6, 0], [0.75, 1.4, 1], [1.5, 3.2, 2], [2.1, 1.7, 0], [2.55, 1.2, 1], [3.6, 2.2, 2], [4.3, 3.0, 0], [4.75, 1.3, 1], [5.4, 2.0, 2], [5.9, 1.5, 0]];
  for (const [a, size, k] of rim) {
    let rr = POND.r;
    for (let it = 0; it < 12; it++) rr *= 1.04 / pondShape(POND.x + Math.cos(a) * rr, POND.z + Math.sin(a) * rr);
    rock(k, POND.x + Math.cos(a) * rr, POND.z + Math.sin(a) * rr, size, a * 3.1, 0.22);
  }
  for (const [x, z, s, k] of [[-7.5, -15.5, 1.6, 0], [8.2, -17.2, 2.1, 1], [13.6, -6.5, 1.5, 2], [-13.2, 12.6, 2.2, 0], [7.6, 20.6, 1.8, 1], [-7.2, 20.2, 2.4, 2], [-23.5, 9.5, 3.0, 1], [-22.5, -6.5, 2.2, 0], [12.5, 11.5, 1.2, 2], [-4.6, -44.5, 1.8, 0], [4.8, -36, 1.3, 1]] as const)
    rock(k, x, z, s, x * 1.7 + z, 0.25);
  rock(6, WEST.x - 7.5, WEST.z - 3.5, 5, 0.7, 0.1);
  // distant karst pillars (Jueyun / Liurnia skyline); far outside the playable ring, no collision
  for (const [k, x, z, hgt, rot] of [[3, -95, 120, 62, 0.3], [4, -40, 150, 80, 1.9], [5, 70, 135, 70, 4.0], [4, 130, 60, 54, 2.6], [3, -140, 40, 58, 5.2], [5, 20, 175, 95, 1.0]] as const) {
    const r = rocks[k], s = hgt / (r.box.max.y - r.box.min.y);
    const m = new THREE.Mesh(r.geo, farMat);
    m.scale.set(s * 1.25, s, s * 1.25);
    m.rotation.y = rot;
    m.position.set(x, ground(x, z) - r.box.min.y * s - 4, z);
    root.add(m);
  }

  // ---- lights and glow ---------------------------------------------------------------------------
  // A fixed set of four unshadowed point lights (adding/removing lights recompiles every lit material).
  const lights: { l: THREE.PointLight; base: number }[] = [];
  const light = (x: number, y: number, z: number, color: number, base: number, dist: number) => {
    const l = new THREE.PointLight(color, base, dist, 1.6);
    l.position.set(x, y, z);
    root.add(l);
    lights.push({ l, base });
  };
  light(ARENA.x, ARENA.y + 1.6, ARENA.z, 0x66ffd8, 14, 16);
  light(WEST.x - 1, wy + 2.4, WEST.z, 0x7ab8ff, 22, 15);
  light(POND.x, ISLAND_Y + 2.6, POND.z, 0xffc070, 24, 18);
  light(TREE.x, ground(TREE.x, TREE.z) + 2.2, TREE.z - 5.5, 0xffd060, 20, 16);
  const halo = new THREE.SpriteMaterial({ map: softSprite(), color: 0xffc070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false });
  const haloBlue = halo.clone(); haloBlue.color.set(0x6fa8ff);
  const haloGold = halo.clone(); haloGold.color.set(0xffc850);
  const haloJade = halo.clone(); haloJade.color.set(0x50ffc0);
  const halos: THREE.SpriteMaterial[] = [halo, haloBlue, haloGold, haloJade];
  root.traverse((c) => {
    if (c.name === 'spirit_lamp' || c.name === 'dao_stone_lantern' || c.name.startsWith('crystal_')) {
      let mat = halo, h = c.name === 'spirit_lamp' ? 0.4 : 1.45, s = 1.7;
      if (c.name.startsWith('crystal_')) {
        let m0: THREE.Material | undefined;
        c.traverse((m) => { const mm = (m as THREE.Mesh).material; if (mm === crystalMat || mm === crystalGold || mm === crystalJade) m0 = mm as THREE.Material; });
        mat = m0 === crystalGold ? haloGold : m0 === crystalJade ? haloJade : haloBlue;
        h = 1.2; s = 4.2;
      }
      const sp = new THREE.Sprite(mat);
      sp.position.set(0, h, 0);
      sp.scale.setScalar(s);
      sp.name = 'halo';
      c.add(sp);
    }
  });

  // drifting motes over the seal, the pond and the tree: cheap magic in the air
  const N = 220;
  const mpos = new Float32Array(N * 3), mseed = new Float32Array(N * 4);
  const anchors = [[ARENA.x, ARENA.z, 9, 0.4], [POND.x, POND.z, 12, 0.3], [TREE.x, TREE.z, 7, 0.2], [WEST.x, WEST.z, 6, 0.1]];
  for (let i = 0; i < N; i++) {
    const u = Math.random();
    const a = anchors[u < 0.4 ? 0 : u < 0.7 ? 1 : u < 0.9 ? 2 : 3];
    const ang = Math.random() * 6.283, r = Math.sqrt(Math.random()) * a[2];
    mseed.set([a[0] + Math.cos(ang) * r, a[1] + Math.sin(ang) * r, Math.random() * 6.283, 0.25 + Math.random() * 0.5], i * 4);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mpos, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ map: softSprite(), color: 0xfff0b0, size: 0.16, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  motes.frustumCulled = false;
  root.add(motes);

  // ---- walkable height ---------------------------------------------------------------------------
  const heightAt = (x: number, z: number) => {
    let y = ground(x, z);
    if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 0.6) y = Math.max(y, ARENA.y);
    for (const r of RAMPS) {
      const along = (x - r.x) * r.dx + (z - r.z) * r.dz;
      if (along < 0 || along > r.len || Math.abs((x - r.x) * r.dz - (z - r.z) * r.dx) > r.halfW) continue;
      y = Math.max(y, THREE.MathUtils.lerp(r.y0, r.y1, along / r.len));
    }
    if (x > BRIDGE.x0 && x < BRIDGE.x1 && Math.abs(z - BRIDGE.z) < BRIDGE.halfW) {
      const u = (x - bridgeMid) / (BRIDGE_LEN / 2);
      y = Math.max(y, POND.y + 0.75 + BRIDGE_ARC * (1 - u * u) - 0.08);
    }
    // pavilion plinth: step (0.2) then paved floor (0.47) above the kit piece's base
    const pr = Math.hypot(x - POND.x, z - POND.z);
    if (pr < 3.5) y = Math.max(y, ISLAND_Y - 0.05 + (pr < 2.95 ? 0.47 : 0.2));
    return y;
  };
  const grassMask = (x: number, z: number) => {
    let g = smooth(ARENA.r + 1.8, ARENA.r + 4.2, Math.hypot(x - ARENA.x, z - ARENA.z));
    if (g <= 0) return 0;
    g = Math.min(g, smooth(2.2, 3.6, distToPath(x, z, SOUTH_PATH)), smooth(1.9, 3.0, distToPath(x, z, EAST_PATH)), smooth(1.9, 3.0, distToPath(x, z, WEST_PATH)));
    g = Math.min(g, smooth(5, 7.5, Math.hypot(x - WEST.x, z - WEST.z)), smooth(3.8, 5.6, Math.hypot(x, z - 18.6)), smooth(4.4, 6.2, Math.hypot(x - TREE.x, z - TREE.z)));
    g = Math.min(g, smooth(1.16, 1.34, pondShape(x, z)));
    return g;
  };
  const collide = (p: THREE.Vector3, radius = 0.4) => {
    for (const [x, z, r] of solids) {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), min = r + radius;
      if (d < min && d > 1e-4) { p.x = x + (dx / d) * min; p.z = z + (dz / d) * min; }
    }
  };

  // ---- per-frame ---------------------------------------------------------------------------------
  let t = 0;
  const tmp = new THREE.Color();
  const update = (dt: number) => {
    t += dt;
    waterTime.value = t;
    // how dark the mood is: lamps, seals and halos come up as the key light goes down
    const key = sun ? sun.intensity * (0.2126 * sun.color.r + 0.7152 * sun.color.g + 0.0722 * sun.color.b) : 2.5;
    const dusk = 1 - smooth(0.6, 2.4, key);
    for (const { l, base } of lights) l.intensity = base * (0.25 + 1.1 * dusk);
    for (const h of halos) h.opacity = 0.14 + 0.3 * dusk;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.3);
    sealGlow.emissiveIntensity = (1.5 + 0.9 * pulse) * (0.8 + 0.6 * dusk);
    for (const c of [crystalMat, crystalGold, crystalJade]) c.emissiveIntensity = (1.1 + 0.35 * Math.sin(t * 0.9 + c.id)) * (0.8 + 0.7 * dusk);
    for (const g of glowMats) g.m.emissiveIntensity = g.base * (0.75 + 0.6 * dusk);
    for (const f of floaters) { f.o.position.y = f.y + Math.sin(t * 1.1 + f.ph) * f.amp; f.o.rotation.z = Math.sin(t * 0.8 + f.ph) * 0.04; }
    for (let i = 0; i < N; i++) {
      const x = mseed[i * 4], z = mseed[i * 4 + 1], ph = mseed[i * 4 + 2], sp = mseed[i * 4 + 3];
      const life = (t * sp * 0.25 + ph) % 1;
      mpos[i * 3] = x + Math.sin(t * 0.5 + ph * 3) * 0.6;
      mpos[i * 3 + 1] = ground(x, z) + 0.3 + life * 4.5;
      mpos[i * 3 + 2] = z + Math.cos(t * 0.4 + ph * 5) * 0.6;
    }
    moteGeo.attributes.position.needsUpdate = true;
    (motes.material as THREE.PointsMaterial).opacity = 0.45 + 0.5 * dusk;

    // water sky colours from the live mood
    const su = wenv.skyUniforms;
    if (fog) {
      (su.uSkyHorizon.value as THREE.Color).copy(fog.color);
      (su.uSkyGround.value as THREE.Color).copy(fog.color).multiplyScalar(0.8);
      (water.uniforms.uFogColor.value as THREE.Color).copy(fog.color);
      water.uniforms.uFogDensity.value = fog.density;
    }
    if (hemi) (su.uSkyZenith.value as THREE.Color).copy(tmp.copy(hemi.color).multiply(tmp2.setRGB(0.22, 0.48, 0.95)).multiplyScalar(1 - 0.55 * dusk));
    if (sun) {
      (su.uSunDir.value as THREE.Vector3).copy(sun.position).sub(sun.target.position).normalize();
      (su.uSunColor.value as THREE.Color).copy(sun.color);
    }
    su.uCloud.value = 0.6 * (1 - dusk);
    su.uStars.value = dusk > 0.7 ? 1 : 0;
  };
  const tmp2 = new THREE.Color();
  const size = new THREE.Vector2();
  // Photo mode: /lab/world/?view=arena|approach|chapel|pond|gate|vista pins the camera to a fixed
  // vantage point, so the sanctuary can be compared against the reference shots from the same angles.
  const VIEWS: Record<string, [number, number, number, number, number, number]> = {
    arena: [0, 4.2, -10.5, 0, 1.6, 12],
    approach: [-3.5, 3.2, -38, 0.5, 4.2, -10],
    chapel: [-4, 2.6, 6.5, -20, 2.4, 2.4],
    pond: [31, 4.5, -36, 35, 0.8, -17],
    bridge: [17.5, 3.2, -17, 36, 1.2, -17],
    gate: [5, 2.2, 6, -2.5, 4.5, 30],
    vista: [16, 19, -44, -2, 0, 12],
  };
  const view = VIEWS[new URLSearchParams(location.search).get('view') ?? ''];
  let rtChecked = false;
  const prepass = (renderer: THREE.WebGLRenderer, sc: THREE.Scene, camera: THREE.PerspectiveCamera) => {
    if (view) {
      camera.position.set(view[0], heightAt(view[0], view[2]) + view[1], view[2]);
      camera.lookAt(view[3], heightAt(view[3], view[5]) + view[4], view[5]);
    }
    // Pond out of view or far away: skip the pre-pass and draw the frame once.
    const dist = Math.hypot(camera.position.x - POND.x, camera.position.z - POND.z);
    water.mesh.visible = dist <= 140;
    if (dist > 140) return;
    water.mesh.visible = false;
    if (!rtChecked) {
      rtChecked = true;
      // no renderable half-float targets (the case WorldPost falls back on): use an 8-bit scene target
      if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) rig.sceneRT.texture.type = THREE.UnsignedByteType;
    }
    renderer.getDrawingBufferSize(size);
    if (rig.sceneRT.width !== size.x || rig.sceneRT.height !== size.y) rig.sceneRT.setSize(size.x, size.y);
    rig.uniforms.uRes.value.copy(size);
    rig.uniforms.uNear.value = camera.near;
    rig.uniforms.uFar.value = camera.far;
    // the pre-pass reuses last frame's shadow maps; the caller's final pass redraws them
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rig.sceneRT);
    renderer.clear();
    renderer.render(sc, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    water.mesh.visible = true;
  };

  update(0);
  return { heightAt, grassMask, collide, update, prepass };
}

// dao_footbridge in the kit: 8 m span, deck crest 1.3 m above its ends
const BRIDGE_ARC = 1.3;
const BRIDGE_LEN = 8.0;
