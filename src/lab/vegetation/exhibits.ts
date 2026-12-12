// Every thing made or tried, as a selectable exhibit. Verdicts mirror lab/vegetation/NOTES.md.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { Environment, groundHeight } from './env';
import { inhouse, inhouseGeometry, instanced, polyhaven, quaternius, type InhouseOpts, type Place } from './assets';
import { makeGrass, rng } from './grass';
import { bakeImpostor, impostorField } from './impostor';
import { shared } from './env';

export interface Ctx { root: THREE.Group; renderer: THREE.WebGLRenderer; env: Environment; density: number }
export interface Exhibit {
  id: string; section: string; name: string; note: string; verdict: 'keep' | 'maybe' | 'drop';
  palette?: string; cam: [number, number, number, number, number, number];
  build(ctx: Ctx): Promise<void>;
}

const TREES: Record<string, InhouseOpts> = {
  tree_puffy_a: { leafMap: 'leaf_puff', leafKind: 'leaf' },
  tree_puffy_b: { leafMap: 'leaf_puff', leafKind: 'accent' },
  tree_erd: { leafMap: 'leaf_broad', leafKind: 'erd' },
  tree_conifer: { leafMap: 'pine_branch', leafKind: 'conifer', billboard: false },
  bush_a: { leafMap: 'leaf_puff', leafKind: 'leaf' },
  bush_b: { leafMap: 'leaf_broad', leafKind: 'accent' },
  sapling_glow: { glowTint: 0xffe9a0, glow: 1.3 },
  vine_wisteria: { leafMap: 'leaf_broad', leafKind: 'leaf' },
};
const ih = (n: string) => inhouse(n, TREES[n] ?? {});

function scatter(n: number, rMin: number, rMax: number, seed: number, s: [number, number] = [0.8, 1.25], keep?: (x: number, z: number) => boolean): Place[] {
  const r = rng(seed); const out: Place[] = [];
  for (let i = 0; i < n * 4 && out.length < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(rMin * rMin + (rMax * rMax - rMin * rMin) * r());
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (keep && !keep(x, z)) continue;
    out.push({ x, z, s: s[0] + (s[1] - s[0]) * r(), yaw: r() * Math.PI * 2 });
  }
  return out;
}
const far = (x: number, z: number) => Math.hypot(x, z - 34) > 26;
const row = (objs: THREE.Object3D[], gap: number) => objs.forEach((o, i) => { o.position.x = (i - (objs.length - 1) / 2) * gap; });
const lawn = (ctx: Ctx, radius = 40, n = 60000) => ctx.root.add(makeGrass({ count: Math.round(n * ctx.density), radius, height: [0.18, 0.4], seed: 9 }));

async function single(ctx: Ctx, names: string[], gap: number, grass = true) {
  const objs = await Promise.all(names.map(ih)); row(objs, gap); ctx.root.add(...objs);
  if (grass) lawn(ctx);
}

async function flowerField(ctx: Ctx, kinds: [string, number, number][], radius: number, emissive = 0) {
  for (const [name, n, seed] of kinds) {
    const m = await inhouse(name, { vcolEmissive: emissive });
    // flowers grow in drifts, not uniformly: keep only where a low-frequency mask is high
    const places = scatter(Math.round(n * ctx.density), 1, radius, seed, [0.8, 1.5], (x, z) => Math.sin(x * 0.21 + seed) * Math.cos(z * 0.17 + seed * 1.7) + 0.35 * Math.sin(x * 0.9 + z * 0.7) > 0.05);
    const g = instanced(m, places, groundHeight); g.children.forEach((c) => (c.userData.noShadow = true));
    ctx.root.add(g);
  }
}

function ezTree(preset: string, seed: number, targetH: number): Tree {
  const t = new Tree(); t.loadPreset(preset); t.options.seed = seed; t.generate();
  const b = new THREE.Box3().setFromObject(t); t.scale.setScalar(targetH / (b.max.y - b.min.y));
  return t;
}

async function meadowScene(ctx: Ctx, variant: 'meadow' | 'altus' | 'limgrave', cam: [number, number]) {
  const gold = variant === 'altus';
  // [model, leaf colour kind, near count]
  const trees: [string, string, number][] = gold ? [['tree_erd', 'erd', 6], ['tree_puffy_b', 'erd', 5], ['tree_puffy_a', 'accent', 3]]
    : variant === 'limgrave' ? [['tree_puffy_a', 'leaf', 7], ['tree_puffy_b', 'leaf', 4], ['tree_conifer', 'conifer', 6]]
    : [['tree_puffy_a', 'leaf', 8], ['tree_puffy_b', 'leaf', 5], ['tree_puffy_b', 'accent', 2], ['tree_conifer', 'conifer', 4]];
  const clear = (x: number, z: number) => Math.hypot(x - cam[0], z - cam[1]) > 13 && Math.hypot(x - cam[0] * 0.4, z - cam[1] * 0.4) > 7;
  for (const [i, [name, kind, n]] of trees.entries()) {
    const t = await inhouse(name, { ...TREES[name], leafKind: kind });
    ctx.root.add(instanced(t, scatter(n, 12, 46, 11 + i * 7, [0.8, 1.35], clear), groundHeight));
    // distant belt as impostors
    const imp = bakeImpostor(ctx.renderer, ctx.env, t, 12, 256);
    ctx.root.add(impostorField(imp, scatter(n * 40, 55, 170, 31 + i, [0.8, 1.5])));
  }
  for (const [i, b] of (variant === 'meadow' ? ['bush_a', 'bush_b'] : ['bush_a']).entries()) ctx.root.add(instanced(await ih(b), scatter(14, 6, 42, 51 + i, [0.6, 1.2], clear), groundHeight));
  ctx.root.add(instanced(await ih('fern'), scatter(60, 5, 40, 77, [0.8, 1.6]), groundHeight));
  if (gold) { const s = await ih('sapling_glow'); ctx.root.add(instanced(s, [{ x: -3, z: 2, s: 1.2, yaw: 0 }, { x: 9, z: -6, s: 0.9, yaw: 2 }], groundHeight)); }
  ctx.root.add(makeGrass({ count: Math.round(220000 * ctx.density), radius: 70, height: variant === 'limgrave' ? [0.3, 0.7] : [0.22, 0.55], seed: 3 }));
  await flowerField(ctx, gold ? [['flower_star', 2600, 2], ['flower_lily', 500, 5]] : variant === 'limgrave' ? [['flower_lily', 500, 5], ['flower_star', 500, 4]] : [['flower_windflower', 900, 1], ['flower_poppy', 500, 3], ['flower_lily', 600, 5], ['flower_star', 500, 2]], 45, gold ? 0.35 : 0);
}

export const exhibits: Exhibit[] = [
  // ---------------- composed
  { id: 'scene-meadow', section: 'Composed test scenes', name: 'Bright meadow (Genshin ref G1-G3)', verdict: 'keep', palette: 'meadow', cam: [-9, 3.2, 20, 3, 2.6, 0],
    note: 'Everything in-house together: puffy card-canopy trees, conifers, bushes, ferns, 220k instanced blades, flower drifts, impostor tree belt. One shared gust field drives all of it.',
    build: (c) => meadowScene(c, 'meadow', [-9, 20]) },
  { id: 'scene-altus', section: 'Composed test scenes', name: 'Golden plateau (Elden Ring ref E3-E5)', verdict: 'keep', palette: 'altus', cam: [-12, 2.6, 19, 2, 4.2, 0],
    note: 'Same models, Altus palette: gold-leaf trees with emissive rim, star-flower carpet, glowing saplings. Shows the palette system re-skinning the set without re-authoring assets.',
    build: (c) => meadowScene(c, 'altus', [-12, 19]) },
  { id: 'scene-limgrave', section: 'Composed test scenes', name: 'Hazy green (Elden Ring ref E1-E2)', verdict: 'maybe', palette: 'limgrave', cam: [-10, 2.4, 20, 2, 3.2, 0],
    note: 'Limgrave read: desaturated greens, heavy blue aerial haze, taller grass. The toon ramp fights this look; try "toon ramp" at 0 in the panel.',
    build: (c) => meadowScene(c, 'limgrave', [-10, 20]) },

  // ---------------- in-house models
  { id: 'ih-puffy', section: 'In-house (Blender, generated)', name: 'Puffy canopy trees A / B', verdict: 'keep', palette: 'meadow', cam: [0, 5, 22, 0, 4.5, 0],
    note: 'Skeleton grown in a Blender script, canopy made of leaf cards whose normals point out from the cluster centre (soft normals) and which turn to face the camera in the shader. This is the standard anime/Genshin tree recipe. Slide "card billboarding" and "toon ramp" to see what each part buys.',
    build: (c) => single(c, ['tree_puffy_a', 'tree_puffy_b'], 11) },
  { id: 'ih-erd', section: 'In-house (Blender, generated)', name: 'Golden tree (minor Erdtree)', verdict: 'keep', palette: 'dusk', cam: [0, 4, 24, 0, 6.5, 0],
    note: 'Tall spreading silhouette with emissive gold leaf ramp. Needs bloom (post-processing area) to fully sell the glow; here it is plain emissive colour only.',
    build: (c) => single(c, ['tree_erd'], 0) },
  { id: 'ih-conifer', section: 'In-house (Blender, generated)', name: 'Conifer', verdict: 'maybe', palette: 'meadow', cam: [0, 4, 17, 0, 4.5, 0],
    note: 'Layered drooping branch cards (no billboarding: branches have a direction). Reads as a fir from mid distance; thin and card-like up close and from above.',
    build: (c) => single(c, ['tree_conifer'], 0) },
  { id: 'ih-sapling', section: 'In-house (Blender, generated)', name: 'Glowing sapling', verdict: 'maybe', palette: 'dusk', cam: [0, 2, 7, 0, 1.6, 0],
    note: 'Leafless emissive sapling (Elden Ring golden sapling idea). A magic prop more than vegetation; depends on bloom.',
    build: (c) => single(c, ['sapling_glow'], 0) },
  { id: 'ih-bush', section: 'In-house (Blender, generated)', name: 'Bushes A / B', verdict: 'keep', palette: 'meadow', cam: [0, 2, 8, 0, 0.8, 0],
    note: 'Same card-cluster method at bush scale. Cheap (under 1k tris) and they instance well.',
    build: (c) => single(c, ['bush_a', 'bush_b'], 4.5) },
  { id: 'ih-flowers', section: 'In-house (Blender, generated)', name: 'Flowers x4 and fern', verdict: 'keep', palette: 'meadow', cam: [0, 0.9, 2.6, 0, 0.25, 0],
    note: 'Real petal/stem geometry with vertex colours, no textures: windflower, star flower, poppy, lily, plus a fern. Built to be instanced by the thousand.',
    build: (c) => single(c, ['flower_windflower', 'flower_star', 'flower_poppy', 'flower_lily', 'fern'], 0.8, false) },
  { id: 'ih-ivy', section: 'In-house (Blender, generated)', name: 'Ivy on a pillar', verdict: 'maybe', palette: 'meadow', cam: [0, 3.2, 9, 0, 3, 0],
    note: 'Vine strands crawl a proxy pillar and drop leaves along the way (every leaf is geometry). Looks right but is 2.7 MB: needs leaf cards or instancing before it is usable.',
    build: (c) => single(c, ['vine_ivy_pillar'], 0) },
  { id: 'ih-wisteria', section: 'In-house (Blender, generated)', name: 'Wisteria arch', verdict: 'keep', palette: 'meadow', cam: [0, 2.2, 9, 0, 2, 0],
    note: 'Hanging blossom racemes as card chains that swing from the top in the wind. Closest thing here to Genshin Inazuma/Liyue set dressing.',
    build: (c) => single(c, ['vine_wisteria'], 0) },

  // ---------------- techniques
  { id: 'tech-grass', section: 'Techniques', name: 'Instanced grass field (blades)', verdict: 'keep', palette: 'meadow', cam: [0, 1.6, 14, 0, 0.8, 0],
    note: '350k blades in one draw call. Root colour is sampled from the ground so blades melt into it, tips take a patchy palette colour, and a scrolling gust field bends and brightens them. Density, height and camera-facing are in the panel.',
    build: async (c) => { c.root.add(makeGrass({ count: Math.round(350000 * c.density), radius: 60, seed: 2 })); } },
  { id: 'tech-tufts', section: 'Techniques', name: 'Instanced grass (Blender tuft mesh)', verdict: 'drop', palette: 'meadow', cam: [0, 1.6, 14, 0, 0.8, 0],
    note: 'Same shader but each instance is the modelled 7-blade tuft. More triangles for a clumpier, less even field; single blades look better and cost less.',
    build: async (c) => { c.root.add(makeGrass({ count: Math.round(60000 * c.density), radius: 60, seed: 2, base: await inhouseGeometry('grass_tuft'), height: [0.4, 0.8] })); } },
  { id: 'tech-flowers', section: 'Techniques', name: 'Flower carpet (instanced meshes)', verdict: 'keep', palette: 'altus', cam: [0, 3, 13, 0, 0.3, 0],
    note: '12k instanced flowers in noise-driven drifts over short grass (Altus golden carpet, ref E5). Switch palette to meadow for the white/red Genshin version.',
    build: async (c) => { lawn(c, 45, 120000); await flowerField(c, [['flower_star', 8000, 2], ['flower_lily', 2000, 5], ['flower_windflower', 2000, 1]], 26, 0.3); } },
  { id: 'tech-impostor', section: 'Techniques', name: 'Billboard impostor forest', verdict: 'keep', palette: 'meadow', cam: [0, 7, 34, 0, 5, 0],
    note: 'The tree is rendered from 12 directions into an atlas at load, then 3,000 trees are drawn as one instanced quad each, cross-fading between the two nearest views. The four trees in the middle are real meshes for comparison. Weak point: view from above (no top-down frames) and lighting is frozen at bake time.',
    build: async (c) => {
      const a = await ih('tree_puffy_a'), b = await ih('tree_conifer');
      c.root.add(instanced(a, [{ x: -6, z: 4, s: 1, yaw: 0 }, { x: 7, z: 2, s: 1.1, yaw: 2 }], groundHeight), instanced(b, [{ x: 0, z: -2, s: 1, yaw: 0 }, { x: 13, z: -5, s: 1.2, yaw: 1 }], groundHeight));
      c.root.add(impostorField(bakeImpostor(c.renderer, c.env, a), scatter(1800, 22, 190, 5, [0.8, 1.25], far)), impostorField(bakeImpostor(c.renderer, c.env, b), scatter(1200, 22, 190, 6, [0.8, 1.25], far)));
      lawn(c, 30, 50000);
    } },
  { id: 'tech-instanced-forest', section: 'Techniques', name: 'Instanced full-mesh forest', verdict: 'maybe', palette: 'meadow', cam: [0, 7, 34, 0, 5, 0],
    note: '400 full card-canopy trees via InstancedMesh, no LOD. Use the stats readout against the impostor exhibit: this is the cost impostors remove.',
    build: async (c) => {
      c.root.add(instanced(await ih('tree_puffy_a'), scatter(200, 8, 120, 5, [0.8, 1.25], far), groundHeight), instanced(await ih('tree_conifer'), scatter(200, 8, 120, 6, [0.8, 1.25], far), groundHeight));
      lawn(c, 30, 50000);
    } },

  // ---------------- generators
  { id: 'gen-eztree', section: 'Tree generators', name: 'ez-tree presets (oak, ash, aspen, pine)', verdict: 'maybe', palette: 'limgrave', cam: [0, 6, 30, 0, 5, 0],
    note: 'Procedural trees generated in the browser by @dgreenheck/ez-tree with its own PBR bark/leaf textures and wind. Believable branching for free, but the look is realistic, not stylised, and each tree is 20-60k tris. Best use: grow skeletons, then swap in our canopy shader.',
    build: async (c) => { const ts = [ezTree('Oak Medium', 1, 9), ezTree('Ash Medium', 2, 10), ezTree('Aspen Medium', 3, 10), ezTree('Pine Medium', 4, 11), ezTree('Bush 1', 5, 2)]; row(ts, 9); c.root.add(...ts); c.root.userData.tick = (t: number) => ts.forEach((x) => x.update(t)); lawn(c); } },
  { id: 'gen-eztree-styled', section: 'Tree generators', name: 'ez-tree skeleton + flat palette leaves', verdict: 'maybe', palette: 'meadow', cam: [0, 5, 22, 0, 5, 0],
    note: 'ez-tree oaks with their leaf material tinted to the meadow palette and lighting flattened. Closer, but leaves are still individual quads rather than rounded masses; the in-house puffy trees answer the reference better.',
    build: async (c) => {
      const ts = [ezTree('Oak Medium', 7, 9), ezTree('Ash Large', 8, 11)]; row(ts, 11);
      ts.forEach((t) => { const m = t.leavesMesh.material as THREE.MeshPhongMaterial; m.color.setHex(0x9fe04a); m.emissive?.setHex(0x1c5a2a); (t.branchesMesh.material as THREE.MeshPhongMaterial).color.setHex(0xc0a080); });
      c.root.add(...ts); c.root.userData.tick = (t: number) => ts.forEach((x) => x.update(t)); lawn(c);
    } },

  // ---------------- sourced
  { id: 'src-q-trees', section: 'Sourced packs', name: 'Quaternius Stylized Nature: trees', verdict: 'maybe', palette: 'meadow', cam: [0, 4, 19, 0, 3, 0],
    note: 'CC0 pack, converted FBX to GLB, shown with stock Lambert lighting, its own hand-painted textures and our wind. Good silhouettes and low poly counts. They do not follow the palette system or the toon ramp, so they sit a little apart from the in-house trees; fixable by running them through the foliage shader.',
    build: async (c) => { const o = await Promise.all(['NormalTree_1', 'NormalTree_3', 'BirchTree_1', 'MapleTree_1', 'PineTree_1'].map(quaternius)); row(o, 6.5); c.root.add(...o); lawn(c); } },
  { id: 'src-q-plants', section: 'Sourced packs', name: 'Quaternius Stylized Nature: bushes, flowers', verdict: 'maybe', palette: 'meadow', cam: [0, 2.2, 9, 0, 0.5, 0],
    note: 'Bushes, flower clumps and plants from the same pack. Flower clumps are usable filler as-is.',
    build: async (c) => { const o = await Promise.all(['Bush', 'Bush_Large_Flowers', 'Flower_1_Clump', 'Flower_3_Clump', 'Plant_1', 'Plant_Flowers'].map(quaternius)); row(o, 2.4); c.root.add(...o); } },
  { id: 'src-polyhaven', section: 'Sourced packs', name: 'Poly Haven scans: fern, shrub, flower', verdict: 'drop', palette: 'meadow', cam: [0, 0.8, 2.6, 0, 0.3, 0],
    note: 'CC0 photoscanned plants with PBR textures. High quality but photoreal: they clash with the stylised set and are heavy. Included to show the realistic end of the range (the Elden Ring end).',
    build: async (c) => { const o = await Promise.all(['fern_02', 'shrub_03', 'flower_empodium'].map(polyhaven)); row(o, 1.1); c.root.add(...o); } },
];
void shared;
