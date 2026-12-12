"""In-house sanctuary pieces for /lab/world/ (Blender 4.2).

    blender -b -P lab/world/blender/build_sanctuary.py

Writes public/world/sanctuary.glb. Every root object is one piece, origin at its footing:
  arena_dais        20 m ring-paved duelling floor with a recess for a kit floor seal, curb, glow inlay
  path_flagstones   4 x 3 m patch of irregular flagstones for approach paths
  tree_planter      low ring wall + steps around the shrine tree
  crystal_a/b/c     glintstone shard clusters (emissive, tinted per mood in code)
  lotus_cluster     lily pads with lotus blossoms for the pond
  spirit_lamp       floating paper-lamp frame with a glowing core (pond / path light)
Materials are placeholders named after inhouse_kit.glb materials (paving, limestone, mossy, gold,
glow_dao, ...); src/lab/world/environment.ts swaps in the kit's textured materials by name, so no new
textures ship. UVs are world-scale box projections (1 UV unit = 4 m) to match that kit.
Vertex colours carry per-stone tint variation.
"""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, Euler

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/world/sanctuary.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(7)
MATS = {}


def mat(name, color=(0.8, 0.8, 0.8), emissive=None, rough=0.8, metal=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emissive:
        b.inputs['Emission Color'].default_value = (*emissive, 1)
        b.inputs['Emission Strength'].default_value = 1.0
    MATS[name] = m
    return m


class Piece:
    """Collects geometry per material into one object."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new('Col')
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.slots = []

    def slot(self, m):
        if m not in self.slots:
            self.slots.append(m)
        return self.slots.index(m)

    def absorb(self, bm, material, tint=(1, 1, 1), smooth=False, uvscale=0.25):
        """Merge a scratch bmesh; box-project UVs, write a flat vertex colour."""
        idx = self.slot(material)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me); bm.free()
        n0 = len(self.bm.faces)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        self.bm.faces.ensure_lookup_table()
        for f in self.bm.faces[n0:]:
            f.material_index = idx
            f.smooth = smooth
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                c = l.vert.co
                u, v = [(c.y, c.z), (c.x, c.z), (c.x, c.y)][ax]
                l[self.uv].uv = (u * uvscale, v * uvscale)
                l[self.col] = (*tint, 1)

    def finish(self, bevel=0.0, wn=True):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me); self.bm.free()
        for m in self.slots:
            me.materials.append(m)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if bevel:
            b = ob.modifiers.new('bevel', 'BEVEL')
            b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40)
        ob.modifiers.new('tri', 'TRIANGULATE')
        if wn:
            w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = True
        return ob


def prism(points, z0, z1, inset=0.0):
    """Extruded convex polygon (points CCW in XY), optionally inset towards its centroid."""
    c = Vector((sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)))
    pts = []
    for p in points:
        d = Vector(p) - c
        L = d.length
        pts.append(c + d * max(0.05, (L - inset) / L) if L > 1e-6 else c)
    bm = bmesh.new()
    lo = [bm.verts.new((p.x, p.y, z0)) for p in pts]
    hi = [bm.verts.new((p.x, p.y, z1)) for p in pts]
    n = len(pts)
    bm.faces.new(hi)
    bm.faces.new(list(reversed(lo)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    return bm


def wedge(r0, r1, a0, a1, z0, z1, gap=0.02, segs=None):
    """Annular sector slab with a mortar gap on every side."""
    da = gap / max(r0, 0.5)
    a0 += da; a1 -= da; r0 += gap; r1 -= gap
    segs = segs or max(1, int((a1 - a0) * r1 / 0.9))
    outer = [(math.cos(a0 + (a1 - a0) * i / segs) * r1, math.sin(a0 + (a1 - a0) * i / segs) * r1) for i in range(segs + 1)]
    inner = [(math.cos(a0 + (a1 - a0) * i / segs) * r0, math.sin(a0 + (a1 - a0) * i / segs) * r0) for i in range(segs + 1)]
    bm = bmesh.new()
    def ring(pts, z): return [bm.verts.new((x, y, z)) for x, y in pts]
    ot, it, ob_, ib = ring(outer, z1), ring(inner, z1), ring(outer, z0), ring(inner, z0)
    for i in range(segs):
        bm.faces.new((it[i], ot[i], ot[i + 1], it[i + 1]))
        bm.faces.new((ob_[i], ot[i], ot[i + 1], ob_[i + 1]))
        bm.faces.new((ib[i], it[i], it[i + 1], ib[i + 1]))
    bm.faces.new((ib[0], ob_[0], ot[0], it[0]))
    bm.faces.new((ib[segs], ob_[segs], ot[segs], it[segs]))
    return bm


def stone_tint(base=0.92, spread=0.1, warm=0.03):
    v = base + rng.uniform(-spread, spread)
    w = rng.uniform(-warm, warm)
    return (min(1, v + w), min(1, v), min(1, v - w))


# ---------------------------------------------------------------- arena dais
def arena_dais():
    p = Piece('arena_dais')
    paving, lime, mossy = mat('paving'), mat('limestone'), mat('mossy')
    gold, glow = mat('gold', (1, 0.8, 0.3), metal=1, rough=0.3), mat('glow_arena', (0.2, 0.9, 0.8), emissive=(0.3, 1, 0.85))
    R, HOLE = 10.0, 3.96
    # solid core under the slabs (also the visible side skirt where the meadow falls away)
    core = bmesh.new()
    bmesh.ops.create_cone(core, cap_ends=True, segments=72, radius1=R + 0.75, radius2=R + 0.55, depth=2.4)
    bmesh.ops.translate(core, verts=core.verts, vec=(0, 0, -1.2 - 0.07))
    p.absorb(core, lime, (0.86, 0.85, 0.82))
    # recess floor for the kit seal
    # ring courses: (inner r, outer r, slab count, material)
    courses = [(HOLE, 4.5, 24, lime), (4.5, 6.3, 20, paving), (6.3, 6.42, 0, None), (6.42, 6.75, 48, lime),
               (6.75, 8.6, 30, paving), (8.6, 9.0, 60, lime), (9.0, R, 44, paving)]
    for ci, (r0, r1, n, m) in enumerate(courses):
        if m is None:
            continue
        off = rng.uniform(0, 1)
        for i in range(n):
            a0, a1 = (i + off) / n * math.tau, (i + 1 + off) / n * math.tau
            dz = rng.uniform(-0.012, 0.012)
            chipped = rng.random() < 0.07 and m is paving
            mm = mossy if chipped else m
            p.absorb(wedge(r0, r1, a0, a1, -0.12, dz - (0.03 if chipped else 0)), mm, stone_tint(0.93 if m is paving else 0.98, 0.09))
    # glowing channel between the courses + eight diamond studs (the eight trigrams / directions)
    g = wedge(6.3, 6.42, 0, math.tau, -0.1, -0.012, gap=0.0, segs=96)
    p.absorb(g, glow)
    for i in range(8):
        a = i / 8 * math.tau + math.tau / 16
        c = Vector((math.cos(a), math.sin(a))) * 7.7
        t = Vector((-math.sin(a), math.cos(a)))
        r = Vector((math.cos(a), math.sin(a)))
        d = [c + r * 0.55, c + t * 0.3, c - r * 0.55, c - t * 0.3]
        p.absorb(prism(d, -0.05, 0.016), gold)
        p.absorb(prism(d, -0.05, 0.022, inset=0.12), glow)
    # gold trim ring around the seal recess
    p.absorb(wedge(HOLE - 0.1, HOLE + 0.04, 0, math.tau, -0.3, 0.012, gap=0.0, segs=72), gold)
    # curb: raised rim blocks, open at the four cardinal entrances (+-Y is world Z after export)
    n = 56
    for i in range(n):
        a0, a1 = i / n * math.tau, (i + 1) / n * math.tau
        am = (a0 + a1) / 2
        if min(abs(math.remainder(am - k * math.pi / 2, math.tau)) for k in range(4)) < 0.3:
            continue
        broken = rng.random() < 0.18
        h = rng.uniform(0.12, 0.2) if broken else 0.34 + rng.uniform(-0.01, 0.01)
        p.absorb(wedge(R + 0.02, R + 0.6, a0, a1, -0.1, h, gap=0.015), mossy if broken else lime, stone_tint(0.97, 0.06))
    # 4 pairs of low plinths at the entrances (lantern footings)
    for k in range(4):
        for s in (-1, 1):
            a = k * math.pi / 2 + s * 0.33
            c = Vector((math.cos(a), math.sin(a))) * (R + 0.32)
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, verts=bm.verts, vec=(0.95, 0.95, 0.62))
            bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(a, 3, 'Z'))
            bmesh.ops.translate(bm, verts=bm.verts, vec=(c.x, c.y, 0.2))
            p.absorb(bm, lime, stone_tint(1.0, 0.03))
    return p.finish(bevel=0.012)


# ---------------------------------------------------------------- flagstones
def path_flagstones():
    p = Piece('path_flagstones')
    paving, mossy = mat('paving'), mat('mossy')
    nx, ny, w, l = 5, 6, 3.4, 4.0
    pts = {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            jx = 0 if False else rng.uniform(-0.2, 0.2)
            # jitter is periodic along the path so patches tile end to end
            jj = j % ny
            key = (i, jj)
            if key not in pts:
                pts[key] = (rng.uniform(-0.18, 0.18), rng.uniform(-0.2, 0.2))
            ox, oy = pts[key]
            edge = 0.25 * (1 if i in (0, nx) else 0)
            pts[(i, j, 'p')] = Vector((-w / 2 + i * w / nx + ox + (rng.uniform(-edge, edge)), -l / 2 + j * l / ny + oy))
    for i in range(nx):
        for j in range(ny):
            if i in (0, nx - 1) and rng.random() < 0.3:
                continue
            q = [pts[(i, j, 'p')], pts[(i + 1, j, 'p')], pts[(i + 1, j + 1, 'p')], pts[(i, j + 1, 'p')]]
            h = 0.05 + rng.uniform(-0.012, 0.015)
            p.absorb(prism(q, -0.15, h, inset=0.035), mossy if rng.random() < 0.12 else paving, stone_tint(0.9, 0.1))
    return p.finish(bevel=0.014)


# ---------------------------------------------------------------- tree planter
def tree_planter():
    p = Piece('tree_planter')
    lime, mossy, gold, glow = mat('limestone'), mat('mossy'), mat('gold'), mat('glow_arena')
    R = 4.2
    for tier, (r0, r1, h) in enumerate([(R, R + 1.5, 0.3), (R - 0.1, R + 0.75, 0.6), (R - 0.8, R, 0.95)]):
        n = 40 - tier * 4
        off = rng.uniform(0, 1)
        for i in range(n):
            a0, a1 = (i + off) / n * math.tau, (i + 1 + off) / n * math.tau
            moss = rng.random() < 0.15
            p.absorb(wedge(r0, r1, a0, a1, -1.0, h + rng.uniform(-0.012, 0.012), gap=0.012), mossy if moss else lime, stone_tint(0.97, 0.06))
    p.absorb(wedge(R - 0.45, R - 0.33, 0, math.tau, 0.9, 0.975, gap=0, segs=72), glow)
    p.absorb(wedge(R - 0.33, R - 0.27, 0, math.tau, 0.9, 0.97, gap=0, segs=72), gold)
    p.absorb(wedge(R - 0.51, R - 0.45, 0, math.tau, 0.9, 0.97, gap=0, segs=72), gold)
    soil = bmesh.new()
    bmesh.ops.create_cone(soil, cap_ends=True, segments=48, radius1=R - 0.7, radius2=R - 0.75, depth=0.2)
    bmesh.ops.translate(soil, verts=soil.verts, vec=(0, 0, 0.72))
    p.absorb(soil, mossy, (0.75, 0.9, 0.6))
    return p.finish(bevel=0.014)


# ---------------------------------------------------------------- crystals
def shard(radius, height, tip=0.35, sides=6):
    bm = bmesh.new()
    ring0 = [bm.verts.new((math.cos(i / sides * math.tau) * radius * 0.8, math.sin(i / sides * math.tau) * radius * 0.8, 0)) for i in range(sides)]
    ring1 = [bm.verts.new((math.cos(i / sides * math.tau) * radius, math.sin(i / sides * math.tau) * radius, height * (1 - tip))) for i in range(sides)]
    top = bm.verts.new((radius * 0.15, 0, height))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        bm.faces.new((ring1[i], ring1[j], top))
    bm.faces.new(list(reversed(ring0)))
    return bm


def crystal(name, seed, n, big):
    r = random.Random(seed)
    p = Piece(name)
    m = mat('crystal', (0.55, 0.75, 1.0), emissive=(0.4, 0.6, 1.0), rough=0.15)
    rock = mat('basalt', (0.25, 0.27, 0.33))
    for i in range(n):
        a = r.uniform(0, math.tau)
        d = r.uniform(0, 0.55) * (0 if i == 0 else 1)
        h = big if i == 0 else big * r.uniform(0.3, 0.75)
        bm = shard(h * r.uniform(0.11, 0.16), h, sides=r.choice((5, 6)))
        tilt = 0.08 if i == 0 else r.uniform(0.25, 0.6)
        rot = Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'Y') @ Matrix.Rotation(r.uniform(0, 6), 4, 'Z')
        bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation((math.cos(a) * d, math.sin(a) * d, -0.1)) @ rot)
        p.absorb(bm, m, (1, 1, 1))
    # vertex colour = height gradient (dark root, bright tip) used as emissive mask in code
    p.bm.verts.ensure_lookup_table()
    for f in p.bm.faces:
        for l in f.loops:
            t = max(0.0, min(1.0, l.vert.co.z / big))
            v = 0.25 + 0.75 * t
            l[p.col] = (v, v, v, 1)
    for i in range(5):
        a = i / 5 * math.tau + r.uniform(-0.3, 0.3)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r.uniform(0.22, 0.38))
        bmesh.ops.scale(bm, verts=bm.verts, vec=(1.2, 1, 0.55))
        bmesh.ops.translate(bm, verts=bm.verts, vec=(math.cos(a) * 0.6, math.sin(a) * 0.6, 0.02))
        p.absorb(bm, rock, (0.8, 0.8, 0.85))
    return p.finish(bevel=0.0, wn=False)


# ---------------------------------------------------------------- lotus
def lotus_cluster():
    p = Piece('lotus_cluster')
    pad = mat('lilypad', (0.25, 0.62, 0.3), rough=0.5)
    petal = mat('lotus_petal', (1.0, 0.72, 0.82), emissive=(0.35, 0.12, 0.2), rough=0.6)
    core = mat('gold')
    spots = [(0, 0, 0.62), (1.05, 0.5, 0.48), (-0.7, 0.95, 0.42), (0.35, -1.0, 0.52), (-1.2, -0.45, 0.36), (1.6, -0.7, 0.3)]
    for k, (x, y, r) in enumerate(spots):
        notch = rng.uniform(0, math.tau)
        bm = bmesh.new()
        n = 20
        c = bm.verts.new((x, y, 0.012))
        vs = []
        for i in range(n + 1):
            a = notch + 0.18 + (math.tau - 0.36) * i / n
            rr = r * (1 + 0.04 * math.sin(a * 5 + k))
            vs.append(bm.verts.new((x + math.cos(a) * rr, y + math.sin(a) * rr, 0.012 + 0.025 * r)))
        for i in range(n):
            bm.faces.new((c, vs[i], vs[i + 1]))
        p.absorb(bm, pad, (0.9 + rng.uniform(-0.1, 0.1),) * 3, smooth=True)
        if k in (0, 2, 3):
            for ring, (cnt, lean, ln, wd) in enumerate([(8, 1.05, 0.34, 0.11), (7, 0.6, 0.3, 0.1), (5, 0.25, 0.24, 0.08)]):
                for i in range(cnt):
                    a = i / cnt * math.tau + ring * 0.4
                    bm = bmesh.new()
                    pts = [(0, -wd * 0.4, 0), (ln * 0.5, -wd, 0.02), (ln, 0, 0.0), (ln * 0.5, wd, 0.02), (0, wd * 0.4, 0)]
                    vv = [bm.verts.new(q) for q in pts]
                    bm.faces.new(vv)
                    bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation((x, y, 0.07)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-(math.pi / 2 - lean), 4, 'Y'))
                    t = 0.85 + ring * 0.07
                    p.absorb(bm, petal, (1, t, t), smooth=True)
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.05, radius2=0.07, depth=0.1)
            bmesh.ops.translate(bm, verts=bm.verts, vec=(x, y, 0.12))
            p.absorb(bm, core)
    return p.finish(wn=False)


# ---------------------------------------------------------------- spirit lamp
def spirit_lamp():
    p = Piece('spirit_lamp')
    frame, glow, cap = mat('lacquer', (0.6, 0.1, 0.08)), mat('paper', (1, 0.85, 0.55), emissive=(1, 0.7, 0.3)), mat('gold')
    body = bmesh.new()
    bmesh.ops.create_cone(body, cap_ends=True, segments=8, radius1=0.2, radius2=0.26, depth=0.5)
    for v in body.verts:
        if abs(v.co.z) < 0.01:
            pass
    bmesh.ops.translate(body, verts=body.verts, vec=(0, 0, 0.35))
    p.absorb(body, glow, smooth=False)
    for z, r, h in [(0.08, 0.23, 0.05), (0.62, 0.3, 0.05)]:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r, radius2=r * 0.92, depth=h)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z))
        p.absorb(bm, frame)
    roof = bmesh.new()
    bmesh.ops.create_cone(roof, cap_ends=True, segments=8, radius1=0.36, radius2=0.03, depth=0.2)
    bmesh.ops.translate(roof, verts=roof.verts, vec=(0, 0, 0.75))
    p.absorb(roof, frame)
    fin = bmesh.new()
    bmesh.ops.create_icosphere(fin, subdivisions=1, radius=0.05)
    bmesh.ops.translate(fin, verts=fin.verts, vec=(0, 0, 0.88))
    p.absorb(fin, cap)
    for i in range(8):
        a = i / 8 * math.tau + math.tau / 16
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, verts=bm.verts, vec=(0.025, 0.025, 0.52))
        bmesh.ops.translate(bm, verts=bm.verts, vec=(math.cos(a) * 0.245, math.sin(a) * 0.245, 0.35))
        p.absorb(bm, frame)
    return p.finish(bevel=0.006)


arena_dais(); path_flagstones(); tree_planter()
crystal('crystal_a', 11, 7, 2.6); crystal('crystal_b', 23, 5, 1.5); crystal('crystal_c', 37, 9, 3.6)
lotus_cluster(); spirit_lamp()

tris = 0
dg = bpy.context.evaluated_depsgraph_get()
for o in bpy.context.scene.objects:
    o.select_set(True)
    me = o.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    print(o.name, len(me.loop_triangles), 'tris')
    tris += len(me.loop_triangles)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_normals=True)
print('EXPORTED', tris, 'tris', os.path.getsize(OUT) // 1024, 'kB')
