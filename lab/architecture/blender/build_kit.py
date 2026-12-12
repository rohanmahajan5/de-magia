"""In-house architecture and prop kit for De Magia, generated in Blender.

Usage: blender -b --python build_kit.py -- <texture_dir> <out.glb>

Every piece is one root object in the exported GLB (named `<group>_<piece>`),
modelled around its own origin on a 4 m grid so pieces snap together.
"""
import math, os, random, sys
from math import cos, pi, radians, sin

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

TEX, OUT = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
COL = bpy.context.scene.collection
random.seed(7)

# ---------------------------------------------------------------- materials
_img = {}


def image(file, data=False):
    if file not in _img:
        im = bpy.data.images.load(os.path.join(TEX, file))
        if data:
            im.colorspace_settings.name = "Non-Color"
        _img[file] = im
    return _img[file]


def material(name, tex=None, color=(1, 1, 1), rough=0.8, metal=0.0, emit=None, emit_tex=None, strength=1.0, scale=2.0, albedo=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal

    def tex_node(file, data=False):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = image(file, data)
        return n

    if tex:
        nt.links.new(tex_node(tex + "_d.jpg").outputs["Color"], b.inputs["Base Color"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex_node(tex + "_r.jpg", True).outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex_node(tex + "_n.jpg", True).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if albedo:
        nt.links.new(tex_node(albedo).outputs["Color"], b.inputs["Base Color"])
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    if emit_tex:
        nt.links.new(tex_node(emit_tex).outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = strength
    m["scale"] = scale
    return m


GLOW = {"kab": (0.45, 0.72, 1.0), "ved": (1.0, 0.55, 0.12), "dao": (0.25, 1.0, 0.72)}

LIME = material("limestone", "limestone", scale=2.4)
MARBLE = material("marble", "marble", scale=3.0)
PAVING = material("paving", "paving", scale=2.5)
REDSTONE = material("redstone", "redstone", scale=2.4)
PLASTER = material("plaster", "plaster", scale=3.0)
LACQUER = material("lacquer", "lacquer", scale=2.0, rough=0.5)
TIMBER = material("timber", "timber", scale=2.0)
ROOF_TEAL = material("rooftile_teal", "rooftile_teal", scale=2.2)
ROOF_AMBER = material("rooftile_amber", "rooftile_amber", scale=2.2)
MOSSY = material("mossy", "mossy", scale=2.4)
GOLD = material("gold", color=(1.0, 0.72, 0.28), rough=0.28, metal=1.0)
BRASS = material("brass", color=(0.86, 0.62, 0.25), rough=0.38, metal=1.0)
BRONZE = material("bronze", color=(0.36, 0.42, 0.34), rough=0.5, metal=1.0)
DARKSTONE = material("darkstone", "limestone", color=(1, 1, 1), scale=2.4)
BASALT = material("basalt", color=(0.12, 0.12, 0.16), rough=0.45)
PAPER = material("paper", color=(1.0, 0.55, 0.2), rough=0.9, emit=(1.0, 0.42, 0.1), strength=2.5)
FLAME = material("flame", color=(1.0, 0.7, 0.3), emit=(1.0, 0.55, 0.15), strength=5.0)
WAX = material("wax", color=(0.95, 0.9, 0.78), rough=0.6)
PARCH = material("parchment", color=(0.9, 0.82, 0.62), rough=0.9)
LOTUS = material("lotus", color=(0.95, 0.55, 0.62), rough=0.6)
SAFFRON = material("saffron_cloth", color=(1.0, 0.5, 0.08), rough=0.9)
CRIMSON = material("crimson_cloth", color=(0.75, 0.08, 0.08), rough=0.9)
JADE = material("jade", color=(0.35, 0.75, 0.6), rough=0.25)
GLOWMAT = {k: material(f"glow_{k}", color=v, emit=v, strength=4.0) for k, v in GLOW.items()}
BAND = {
    "kab": material("band_kab", color=(0.05, 0.07, 0.12), rough=0.4, emit_tex="band_hebrew.jpg", emit=GLOW["kab"], strength=3.0),
    "ved": material("band_ved", color=(0.12, 0.06, 0.03), rough=0.4, emit_tex="band_varnamala.jpg", emit=GLOW["ved"], strength=3.0),
    "dao": material("band_dao", color=(0.03, 0.1, 0.08), rough=0.4, emit_tex="band_trigram.jpg", emit=GLOW["dao"], strength=3.0),
}
STELE = {
    "kab": material("stele_kab", color=(0.08, 0.1, 0.16), rough=0.35, emit_tex="stele_hebrew.jpg", strength=3.0),
    "ved": material("stele_ved", color=(0.16, 0.07, 0.04), rough=0.35, emit_tex="stele_varnamala.jpg", strength=3.0),
    "dao": material("stele_dao", color=(0.04, 0.12, 0.1), rough=0.35, emit_tex="stele_trigram.jpg", strength=3.0),
}
MEDAL = {
    "kab": material("medallion_kab", albedo="medallion_tree_d.jpg", rough=0.7, emit_tex="medallion_tree_e.jpg", strength=1.2),
    "ved": material("medallion_ved", albedo="medallion_yantra_d.jpg", rough=0.7, emit_tex="medallion_yantra_e.jpg", strength=1.2),
    "dao": material("medallion_dao", albedo="medallion_bagua_d.jpg", rough=0.7, emit_tex="medallion_bagua_e.jpg", strength=1.2),
}

# ---------------------------------------------------------------- geometry helpers


def obj_from(bm, mat, loc=(0, 0, 0), rot=(0, 0, 0), uv="box", bevel=0.0):
    me = bpy.data.meshes.new("m")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("part", me)
    COL.objects.link(o)
    me.materials.append(mat)
    o.matrix_world = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()
    o["uv"] = uv
    if bevel:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
    return o


def box(sx, sy, sz, loc=(0, 0, 0), mat=LIME, rot=(0, 0, 0), bevel=0.03, uv="box"):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, sz / 2), verts=bm.verts)
    return obj_from(bm, mat, loc, rot, uv, bevel)


def cyl(r, h, loc=(0, 0, 0), mat=LIME, segs=24, r2=None, rot=(0, 0, 0), bevel=0.0, uv="box"):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(bm, vec=(0, 0, h / 2), verts=bm.verts)
    return obj_from(bm, mat, loc, rot, uv, bevel)


def cyl_between(p1, p2, r, mat, segs=10):
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=d.length)
    o = obj_from(bm, mat)
    o.matrix_world = Matrix.Translation((p1 + p2) / 2) @ Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    return o


def tube(points, r, mat, segs=10):
    out = [cyl_between(a, b, r, mat, segs) for a, b in zip(points, points[1:])]
    out += [sphere(r, p, mat, u=segs, v=6) for p in points[1:-1]]
    return out


def sphere(r, loc=(0, 0, 0), mat=LIME, scale=(1, 1, 1), u=20, v=12, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return obj_from(bm, mat, loc, rot)


def lathe(profile, loc=(0, 0, 0), mat=LIME, segs=32, rot=(0, 0, 0), flutes=0, flute_depth=0.0, uv="box", sides_twist=0.0):
    """Revolve [(radius, z), ...] around Z. `flutes` scallops the radius (fluted columns, lobed domes)."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(segs):
            a = 2 * pi * i / segs + sides_twist
            rr = r
            if flutes and r > 1e-3:
                rr = r * (1 - flute_depth * abs(sin(flutes * a / 2)) ** 0.6) if flute_depth > 0 else r * (1 - flute_depth * abs(sin(flutes * a / 2)))
            ring.append(bm.verts.new((rr * cos(a), rr * sin(a), z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(reversed(rings[0]))
    bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    return obj_from(bm, mat, loc, rot, uv)


def torus(R, r, loc=(0, 0, 0), mat=GOLD, rot=(0, 0, 0), arc=2 * pi, start=0.0, segs=40, tsegs=10):
    bm = bmesh.new()
    closed = abs(arc - 2 * pi) < 1e-6
    n = segs if closed else segs + 1
    rings = []
    for i in range(n):
        a = start + arc * i / segs
        c = Vector((R * cos(a), R * sin(a), 0))
        ring = []
        for j in range(tsegs):
            b = 2 * pi * j / tsegs
            ring.append(bm.verts.new(c + Vector((cos(a), sin(a), 0)) * (r * cos(b)) + Vector((0, 0, r * sin(b)))))
        rings.append(ring)
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for j in range(tsegs):
            k = (j + 1) % tsegs
            bm.faces.new((a[j], b[j], b[k], a[k]))
    if not closed:
        bm.faces.new(reversed(rings[0]))
        bm.faces.new(rings[-1])
    return obj_from(bm, mat, loc, rot)


def disc(r, loc, mat, segs=48):
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=segs, radius=r)
    return obj_from(bm, mat, loc, uv="fitz")


def roof(corners_fn, h, lift, mat, loc=(0, 0, 0), nseg=8, nt=8, curve=1.8, thick=0.14, rot=(0, 0, 0), ridge_mat=None, t0=0.0):
    """Curved hip roof. corners_fn(t) -> list of (x, y) ring corners, t=0 ridge/apex, t=1 eave.

    Height falls off concavely and the corners lift toward the eave (flying eaves).
    Returns [roof, *hip ridge tubes].
    """
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rings, meta = [], []
    for it in range(nt + 1):
        t = t0 + (1 - t0) * it / nt
        cs = corners_fn(t)
        ring, m = [], []
        k = len(cs)
        for s in range(k):
            a, b = Vector(cs[s]), Vector(cs[(s + 1) % k])
            for i in range(nseg):
                u = i / nseg
                c = abs(2 * u - 1)
                z = h * (1 - t) ** curve + lift * c ** 3 * t ** 2.5
                p = a.lerp(b, u)
                ring.append(bm.verts.new((p.x, p.y, z)))
                m.append((s + u, t))
        rings.append(ring)
        meta.append(m)
    eave = corners_fn(1.0)
    per = sum((Vector(eave[i]) - Vector(eave[(i + 1) % len(eave)])).length for i in range(len(eave)))
    slope = math.hypot(h, (Vector(eave[0]) - Vector(corners_fn(t0)[0])).length)
    sc = mat["scale"]
    n = len(rings[0])
    k = len(eave)
    for it in range(nt):
        for i in range(n):
            j = (i + 1) % n
            vs = (rings[it][i], rings[it + 1][i], rings[it + 1][j], rings[it][j])
            if len({v.co.to_tuple(5) for v in vs}) < 3:
                continue
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            us = [meta[it][i][0], meta[it + 1][i][0], meta[it + 1][j][0] if j else k, meta[it][j][0] if j else k]
            ts = [meta[it][i][1], meta[it + 1][i][1], meta[it + 1][i][1], meta[it][i][1]]
            for lp, u, t in zip(f.loops, us, ts):
                lp[uvl].uv = (u / k * per / sc, -t * slope / sc)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    o = obj_from(bm, mat, loc, rot, uv="custom")
    sol = o.modifiers.new("solid", "SOLIDIFY")
    sol.thickness = thick
    sol.offset = -1
    out = [o]
    base = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()
    for s in range(k):
        pts = []
        for it in range(nt + 1):
            t = t0 + (1 - t0) * it / nt
            c = corners_fn(t)[s]
            pts.append(base @ Vector((c[0], c[1], h * (1 - t) ** curve + lift * t ** 2.5 + 0.05)))
        out += tube(pts, 0.07, ridge_mat or mat, segs=8)
        out.append(sphere(0.13, pts[-1], ridge_mat or mat, u=10, v=6))
    return out


def poly_ring(n, R, phase=0.0):
    return lambda t: [(R * max(t, 0.001) * cos(phase + 2 * pi * i / n), R * max(t, 0.001) * sin(phase + 2 * pi * i / n)) for i in range(n)]


def rect_ring(w, d, ridge):
    def f(t):
        a = ridge / 2 + (w / 2 - ridge / 2) * t
        b = max(d / 2 * t, 0.001)
        return [(a, b), (-a, b), (-a, -b), (a, -b)]
    return f


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me


def cut(o, cutter, op="DIFFERENCE"):
    apply_mods(o)
    mod = o.modifiers.new("bool", "BOOLEAN")
    mod.object = cutter
    mod.operation = op
    mod.solver = "EXACT"
    apply_mods(o)
    bpy.data.objects.remove(cutter)
    return o


def rubble_cutter(r, loc, scale=(1, 1, 1), rough=0.25):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
    for v in bm.verts:
        v.co *= 1 + random.uniform(-rough, rough)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return obj_from(bm, LIME, loc)


def uv_box(o):
    me = o.data
    sc = me.materials[0].get("scale", 2.0) if me.materials else 2.0
    uvl = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            uv = (c.y, c.z) if ax == 0 else (c.x, c.z) if ax == 1 else (c.x, c.y)
            uvl.data[li].uv = (uv[0] / sc, uv[1] / sc)


def uv_fit(o, mode):
    """fitz: planar from above; fity: planar facing -Y; cyl: wrap around Z. All normalised to the bounds."""
    me = o.data
    uvl = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    cs = [v.co for v in me.vertices]
    lo = Vector((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs)))
    hi = Vector((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
    size = Vector((max(hi.x - lo.x, 1e-6), max(hi.y - lo.y, 1e-6), max(hi.z - lo.z, 1e-6)))
    ctr = (lo + hi) / 2
    for p in me.polygons:
        uvs = []
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            if mode == "fitz":
                uvs.append([(c.x - lo.x) / size.x, (c.y - lo.y) / size.y])
            elif mode == "fity":
                uvs.append([(c.x - lo.x) / size.x, (c.z - lo.z) / size.z])
            else:
                uvs.append([math.atan2(c.y - ctr.y, c.x - ctr.x) / (2 * pi) + 0.5, (c.z - lo.z) / size.z])
        if mode == "cyl" and max(u[0] for u in uvs) - min(u[0] for u in uvs) > 0.5:
            for u in uvs:
                if u[0] < 0.5:
                    u[0] += 1
        for li, u in zip(p.loop_indices, uvs):
            uvl.data[li].uv = u


def flat(parts):
    if not isinstance(parts, (list, tuple)):
        return [parts]
    out = []
    for p in parts:
        out.extend(flat(p) if isinstance(p, (list, tuple)) else [p])
    return out


def moved(parts, loc=(0, 0, 0), rot=(0, 0, 0)):
    m = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()
    parts = flat(parts)
    for p in parts:
        p.matrix_world = m @ p.matrix_world
    return parts


PIECES = []


def piece(name, *parts):
    objs = flat(parts)
    for o in objs:
        apply_mods(o)
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        mode = o.get("uv", "box")
        if mode == "box":
            uv_box(o)
        elif mode != "custom":
            uv_fit(o, mode)
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.set_sharp_from_angle(angle=radians(38))
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
            bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    PIECES.append(objs[0])
    return objs[0]


# ---------------------------------------------------------------- shared parts


def column(h=4.0, r=0.32, mat=MARBLE, flutes=20, cap=GOLD):
    return [
        box(r * 2.9, r * 2.9, 0.18, mat=mat),
        lathe([(r * 1.35, 0.18), (r * 1.4, 0.26), (r * 1.15, 0.34), (r * 1.2, 0.42), (r, 0.5)], mat=mat),
        lathe([(r, 0.5), (r * 0.88, h - 0.55)], mat=mat, segs=flutes * 4, flutes=flutes, flute_depth=0.1),
        lathe([(r * 0.9, h - 0.55), (r * 1.0, h - 0.5), (r * 0.95, h - 0.44), (r * 1.3, h - 0.26), (r * 1.4, h - 0.2)], mat=cap),
        box(r * 3.0, r * 3.0, 0.2, loc=(0, 0, h - 0.2), mat=mat),
    ]


def glow_pedestal(k, r=1.0, h=1.2, stone=MARBLE):
    """Plinth with a glowing glyph band (after Genshin's Statue of The Seven base)."""
    return [
        lathe([(r * 1.25, 0), (r * 1.25, 0.14), (r * 1.1, 0.2), (r * 0.92, 0.3)], mat=stone, segs=40),
        lathe([(r * 0.9, 0.3), (r * 0.9, h - 0.36)], mat=BAND[k], segs=40, uv="cyl"),
        lathe([(r * 0.92, h - 0.36), (r * 1.12, h - 0.26), (r * 1.2, h - 0.1), (r * 1.2, h), (r * 1.05, h)], mat=stone, segs=40),
        torus(r * 1.22, 0.035, loc=(0, 0, h - 0.18), mat=GOLD),
        torus(r * 1.12, 0.03, loc=(0, 0, 0.22), mat=GOLD),
    ]


def candle(loc, h=0.3, r=0.03):
    x, y, z = loc
    return [cyl(r, h, loc=loc, mat=WAX, segs=10), sphere(r * 0.9, (x, y, z + h + r * 1.3), FLAME, scale=(1, 1, 1.9), u=8, v=6)]


def stele(k, stone, w=1.1, h=2.4):
    return [
        box(w + 0.5, 0.7, 0.3, mat=stone, bevel=0.05),
        box(w + 0.16, 0.34, h, loc=(0, 0, 0.3), mat=stone, bevel=0.06),
        lathe([(w / 2 + 0.08, 0), (w / 2 + 0.08, 0.17)], loc=(0, 0.17, h + 0.3), rot=(pi / 2, 0, 0), mat=stone, segs=32),
        box(w, 0.06, h - 0.2, loc=(0, -0.18, 0.4), mat=STELE[k], bevel=0, uv="fity"),
    ]


def medallion(k, stone):
    return [
        cyl(3.9, 0.16, mat=stone, segs=48, bevel=0.03),
        cyl(3.45, 0.06, loc=(0, 0, 0.16), mat=stone, segs=48),
        disc(3.4, (0, 0, 0.225), MEDAL[k]),
        torus(3.45, 0.05, loc=(0, 0, 0.22), mat=GOLD, segs=64, tsegs=6),
    ]


def seated_figure(mat=MARBLE, s=1.0):
    """Hooded seated figure sculpted from metaballs (stand-in for a real sculpt)."""
    mb = bpy.data.metaballs.new("fig")
    mb.resolution = 0.045
    mb.threshold = 0.6

    def el(co, size, kind="ELLIPSOID", rot=(0, 0, 0), radius=1.0):
        e = mb.elements.new(type=kind)
        e.co = co
        e.radius = radius
        e.size_x, e.size_y, e.size_z = size
        e.rotation = Euler(rot).to_quaternion()
        return e

    el((0, 0, 0.62), (0.34, 0.24, 0.42))             # torso
    el((0, 0.02, 0.34), (0.42, 0.34, 0.26))           # hips and lap
    el((0, -0.02, 1.2), (0.2, 0.22, 0.24))            # head
    el((0, 0.06, 1.24), (0.27, 0.27, 0.3))            # hood
    el((0, 0.12, 0.92), (0.4, 0.22, 0.3))             # hood drape on shoulders
    for sx in (-1, 1):
        el((0.3 * sx, -0.22, 0.2), (0.34, 0.2, 0.17), rot=(0, 0, 0.5 * sx))    # thigh
        el((0.1 * sx, -0.42, 0.17), (0.3, 0.15, 0.14), rot=(0, 0, -0.9 * sx))  # shin, crossed
        el((0.42 * sx, -0.02, 0.72), (0.14, 0.15, 0.3), rot=(0, 0.25 * sx, 0))  # upper arm
        el((0.3 * sx, -0.26, 0.5), (0.13, 0.28, 0.12), rot=(0, 0, -0.6 * sx))   # forearm to lap
    el((0, -0.4, 0.45), (0.16, 0.12, 0.1))            # hands cupped
    el((0, 0.1, 0.12), (0.62, 0.5, 0.14))             # robe pooling
    o = bpy.data.objects.new("fig", mb)
    COL.objects.link(o)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    bpy.data.objects.remove(o)
    m = bpy.data.objects.new("part", me)
    COL.objects.link(m)
    me.materials.append(mat)
    m["uv"] = "box"
    sm = m.modifiers.new("smooth", "SMOOTH")
    sm.iterations = 6
    sm.factor = 0.8
    m.matrix_world = Matrix.Scale(s, 4)
    return m


def statue(k, stone):
    extra = []
    if k == "kab":   # halo of ten lights
        extra += [torus(0.55, 0.025, loc=(0, 0.25, 3.1), rot=(pi / 2, 0, 0), mat=GOLD)]
        extra += [sphere(0.07, (0.55 * cos(a), 0.25, 3.1 + 0.55 * sin(a)), GLOWMAT[k], u=10, v=6) for a in [2 * pi * i / 10 for i in range(10)]]
        extra += [box(0.26, 0.2, 0.26, loc=(0, -0.62, 2.0), mat=GLOWMAT[k], bevel=0.02, rot=(0.3, 0, pi / 4))]
    elif k == "ved":  # lotus seat and flame aureole
        extra += lotus_ring(0.95, 10, 1.3, LOTUS, size=0.5)
        extra += [torus(0.7, 0.05, loc=(0, 0.3, 2.75), rot=(pi / 2, 0, 0), mat=BRASS)]
        extra += [sphere(0.08, (0.78 * cos(a), 0.3, 2.75 + 0.78 * sin(a)), FLAME, scale=(1, 1, 1.8), u=8, v=6) for a in [pi * i / 8 - 0 for i in range(0, 17)]]
        extra += [sphere(0.13, (0, -0.62, 2.02), GLOWMAT[k])]
    else:             # gourd and cloud collar
        extra += [torus(0.75, 0.06, loc=(0, 0, 1.36), mat=JADE)]
        extra += [sphere(0.15, (0, -0.62, 1.98), GLOWMAT[k]), sphere(0.1, (0, -0.62, 2.18), GLOWMAT[k])]
        extra += [cyl_between((0.7, 0.2, 1.3), (0.7, 0.2, 3.3), 0.035, TIMBER), sphere(0.12, (0.7, 0.2, 3.36), GLOWMAT[k], u=10, v=6)]
    return [glow_pedestal(k, r=1.0, h=1.3, stone=stone), moved(seated_figure(stone, s=1.45), (0, 0, 1.3)), extra]


def lotus_ring(r, n, z, mat, size=0.4, tilt=0.9, phase=0.0):
    out = []
    for i in range(n):
        a = phase + 2 * pi * i / n
        out.append(sphere(size, (r * cos(a), r * sin(a), z), mat, scale=(0.55, 0.16, 1.0), u=10, v=8, rot=(tilt, 0, a + pi / 2)))
    return out


def railing(length, mat=LIME, h=0.9, posts=3, loc=(0, 0, 0), rot=(0, 0, 0), cap=None):
    parts = [box(length, 0.14, 0.12, loc=(0, 0, h - 0.12), mat=mat, bevel=0.02), box(length, 0.1, 0.1, loc=(0, 0, 0.12), mat=mat, bevel=0.02)]
    for i in range(posts):
        x = -length / 2 + length * i / (posts - 1)
        parts.append(box(0.18, 0.18, h + 0.12, loc=(x, 0, 0), mat=mat, bevel=0.03))
        if cap:
            parts.append(sphere(0.09, (x, 0, h + 0.2), cap, u=10, v=6))
    n = int(length / 0.35)
    for i in range(1, n):
        x = -length / 2 + length * i / n
        parts.append(lathe([(0.03, 0.2), (0.06, 0.35), (0.03, 0.55), (0.04, h - 0.12)], loc=(x, 0, 0), mat=mat, segs=8))
    return moved(parts, loc, rot)


# ---------------------------------------------------------------- shared kit

piece("shared_floor_4x4", box(4, 4, 0.3, loc=(0, 0, -0.3), mat=PAVING, bevel=0.04))
piece("shared_stairs", [box(4, 0.4, 0.2 * (i + 1), loc=(0, -1.0 + 0.4 * i, 0), mat=LIME, bevel=0.03) for i in range(6)],
      [box(0.4, 2.4, 1.5, loc=(sx * 2.2, 0, 0), mat=MARBLE, bevel=0.05) for sx in (-1, 1)])
piece("shared_wall_4x4", box(4, 0.6, 4, mat=LIME, bevel=0.04), box(4.1, 0.75, 0.3, mat=MARBLE, bevel=0.04), box(4.1, 0.75, 0.25, loc=(0, 0, 3.75), mat=MARBLE, bevel=0.04))

w = box(4, 0.6, 4, mat=LIME, bevel=0)
c = box(2.0, 2, 2.2, loc=(0, 0, -0.1), mat=LIME, bevel=0)
cut(w, c)
cut(w, cyl(1.0, 2, loc=(0, 1, 2.1), rot=(pi / 2, 0, 0), mat=LIME, segs=40))
piece("shared_wall_arch", w, box(4.1, 0.75, 0.25, loc=(0, 0, 3.75), mat=MARBLE, bevel=0.04),
      torus(1.08, 0.09, loc=(0, -0.3, 2.1), rot=(pi / 2, 0, 0), arc=pi, mat=GOLD, tsegs=8),
      torus(1.08, 0.09, loc=(0, 0.3, 2.1), rot=(pi / 2, 0, 0), arc=pi, mat=GOLD, tsegs=8),
      [box(0.3, 0.8, 0.22, loc=(sx * 1.12, 0, 1.9), mat=MARBLE, bevel=0.04) for sx in (-1, 1)])

w = box(4, 0.6, 4, mat=MOSSY, bevel=0)
cut(w, box(1.6, 2, 2.6, loc=(0.2, 0, -0.1), mat=LIME, bevel=0))
cut(w, cyl(0.8, 2, loc=(0.2, 1, 2.5), rot=(pi / 2, 0, 0), mat=LIME, segs=32))
cut(w, rubble_cutter(1.9, (2.2, 0, 4.3)))
cut(w, rubble_cutter(1.2, (-1.4, 0, 4.6), scale=(1.4, 1, 1)))
cut(w, rubble_cutter(0.7, (-2.2, 0.2, 2.2)))
piece("shared_wall_ruin", w, [box(random.uniform(0.3, 0.7), random.uniform(0.3, 0.5), random.uniform(0.2, 0.4), loc=(random.uniform(-1.8, 1.8), random.uniform(-1.3, -0.6), 0),
                                  rot=(random.uniform(-0.2, 0.2), random.uniform(-0.2, 0.2), random.uniform(0, 3)), mat=MOSSY, bevel=0.05) for _ in range(7)])

piece("shared_column", column())
col = column(mat=MOSSY, cap=MOSSY)
shaft = col[2]
cut(shaft, rubble_cutter(1.2, (0.3, 0, 3.9)))
for o in col[3:]:
    bpy.data.objects.remove(o)
piece("shared_column_broken", col[:3], lathe([(0.3, 0), (0.28, 1.1)], loc=(0.9, -0.4, 0.3), rot=(pi / 2, 0, 0.6), mat=MOSSY, segs=80, flutes=20, flute_depth=0.1))

deck = box(8, 3, 1.6, loc=(0, 0, -1.6), mat=LIME, bevel=0)
cut(deck, cyl(3.2, 5, loc=(0, 2.5, -3.4), rot=(pi / 2, 0, 0), mat=LIME, segs=48))
piece("shared_bridge_span", deck, box(8, 2.4, 0.08, loc=(0, 0, 0), mat=PAVING, bevel=0),
      railing(8, MARBLE, loc=(0, 1.38, 0), posts=5, cap=GOLD), railing(8, MARBLE, loc=(0, -1.38, 0), posts=5, cap=GOLD),
      torus(3.25, 0.1, loc=(0, -1.5, -3.4), rot=(pi / 2, 0, 0), arc=pi * 0.62, start=pi * 0.19, mat=MARBLE, tsegs=6),
      torus(3.25, 0.1, loc=(0, 1.5, -3.4), rot=(pi / 2, 0, 0), arc=pi * 0.62, start=pi * 0.19, mat=MARBLE, tsegs=6))

# ---------------------------------------------------------------- Kabbalistic

piece("kab_pedestal", glow_pedestal("kab"))
piece("kab_statue", statue("kab", MARBLE))
piece("kab_medallion", medallion("kab", MARBLE))
piece("kab_stele", stele("kab", BASALT))

# Domed rotunda: pale stone, round arches, gilt dome (Leyndell / Erdtree Sanctuary reference).
R = 3.2
parts = [cyl(4.2, 0.25, mat=LIME, segs=48, bevel=0.04), cyl(3.9, 0.25, loc=(0, 0, 0.25), mat=MARBLE, segs=48, bevel=0.04)]
for i in range(8):
    a = 2 * pi * i / 8 + pi / 8
    parts.append(moved(column(h=4.0, r=0.28), (R * cos(a), R * sin(a), 0.5), (0, 0, a)))
drum = lathe([(R + 0.45, 4.5), (R + 0.45, 5.6), (R + 0.6, 5.7), (R + 0.6, 5.9), (R - 0.45, 5.9), (R - 0.45, 4.5)], mat=LIME, segs=64)
for i in range(8):
    a = 2 * pi * i / 8
    cutter = cyl(1.0, 3, loc=(0, 0, 0), mat=LIME, segs=32)
    cutter.matrix_world = Matrix.Translation((R * cos(a), R * sin(a), 4.5)) @ Euler((pi / 2, 0, a + pi / 2)).to_matrix().to_4x4() @ Matrix.Translation((0, 0, -1.5))
    cut(drum, cutter)
parts.append(drum)
parts.append(lathe([(R + 0.5, 5.9), (R + 0.3, 6.1), (R + 0.2, 6.2)] + [((R + 0.1) * cos(t), 6.2 + (R * 0.95) * sin(t)) for t in [pi / 2 * j / 14 for j in range(14)]] + [(0.3, 6.2 + R * 0.95)],
                   mat=GOLD, segs=64, flutes=16, flute_depth=0.035))
parts.append(lathe([(0.34, 9.2), (0.2, 9.35), (0.3, 9.55), (0.08, 9.8), (0.16, 10.0), (0.03, 10.6)], mat=GOLD, segs=16))
parts.append(torus(R + 0.52, 0.07, loc=(0, 0, 5.9), mat=GOLD, segs=64, tsegs=6))
parts.append(torus(R + 0.47, 0.05, loc=(0, 0, 4.5), mat=GOLD, segs=64, tsegs=6))
piece("kab_rotunda", parts)

# Standing Tree of Life: ten sefirot, twenty-two paths.
u = 0.75
sef = {1: (0, 3), 2: (1, 2.4), 3: (-1, 2.4), 4: (1, 1), 5: (-1, 1), 6: (0, 0.3), 7: (1, -1), 8: (-1, -1), 9: (0, -1.7), 10: (0, -3)}
P = {k: Vector((x * 1.3 * u, 0, 3.4 + y * u)) for k, (x, y) in sef.items()}
paths = [(1, 2), (1, 3), (1, 6), (2, 3), (2, 6), (2, 4), (3, 6), (3, 5), (4, 5), (4, 6), (4, 7), (5, 6), (5, 8),
         (6, 7), (6, 8), (6, 9), (7, 8), (7, 9), (7, 10), (8, 9), (8, 10), (9, 10)]
parts = [box(2.6, 1.4, 0.3, mat=MARBLE, bevel=0.05), box(2.0, 1.0, 0.3, loc=(0, 0, 0.3), mat=MARBLE, bevel=0.05), cyl_between((0, 0, 0.6), P[10], 0.07, GOLD)]
parts += [cyl_between(P[a], P[b], 0.04, GOLD, segs=8) for a, b in paths]
for k, p in P.items():
    parts += [sphere(0.2, p, GLOWMAT["kab"], u=16, v=10), torus(0.27, 0.035, loc=p, rot=(pi / 2, 0, 0), mat=GOLD, segs=24, tsegs=6)]
piece("kab_tree_of_life", parts)


def pillar_pair_one(mat, x):
    r = 0.42
    cap = [lathe([(r * 0.9, 4.2), (r * 1.25, 4.35), (r * 1.45, 4.7), (r * 1.3, 5.0), (r * 0.9, 5.15), (r * 1.1, 5.3), (r * 0.5, 5.45)], mat=GOLD, segs=32, flutes=8, flute_depth=0.08),
           sphere(0.34, (0, 0, 5.75), GOLD, scale=(1, 1, 1.15)), lathe([(0.12, 6.05), (0.2, 6.2), (0.0, 6.25)], mat=GOLD, segs=12)]
    cap += [sphere(0.085, (r * 1.42 * cos(a), r * 1.42 * sin(a), 4.72), CRIMSON, u=8, v=6) for a in [2 * pi * i / 16 for i in range(16)]]
    return moved([box(1.3, 1.3, 0.4, mat=mat, bevel=0.05), lathe([(r * 1.3, 0.4), (r * 1.3, 0.55), (r, 0.7), (r * 0.9, 4.2)], mat=mat, segs=32), cap], (x, 0, 0))


piece("kab_pillars", pillar_pair_one(MARBLE, -1.6), pillar_pair_one(BASALT, 1.6))

parts = [lathe([(0.34, 0), (0.3, 0.06), (0.12, 0.12), (0.05, 0.25), (0.09, 0.4), (0.05, 0.5), (0.05, 1.5)], mat=GOLD, segs=20)]
for i in (1, 2, 3):
    Rr = 0.22 * i
    parts.append(torus(Rr, 0.035, loc=(0, 0, 1.5 - 0.9 + 0.9), rot=(pi / 2, 0, 0), arc=pi, start=pi, mat=GOLD, segs=24, tsegs=8))
for i in range(-3, 4):
    x = 0.22 * i
    parts += [lathe([(0.03, 0), (0.07, 0.05), (0.09, 0.1)], loc=(x, 0, 1.5), mat=GOLD, segs=12), candle((x, 0, 1.58), h=0.14, r=0.028)]
piece("kab_menorah", moved(parts, (0, 0, 0)))

piece("kab_altar",
      box(2.4, 1.2, 0.2, mat=MARBLE, bevel=0.04), box(2.0, 0.9, 0.8, loc=(0, 0, 0.2), mat=LIME, bevel=0.04), box(2.3, 1.1, 0.14, loc=(0, 0, 1.0), mat=MARBLE, bevel=0.04),
      [torus(0.26, 0.03, loc=(x, -0.46, 0.55), rot=(pi / 2, 0, 0), arc=pi, mat=GOLD, tsegs=6, segs=16) for x in (-0.66, 0, 0.66)],
      [cyl(0.07, 0.9, loc=(0, y, 1.22), rot=(0, pi / 2, 0), mat=PARCH, segs=12) for y in (-0.12, 0.12)],
      [cyl(0.03, 1.1, loc=(-0.1, y, 1.22), rot=(0, pi / 2, 0), mat=TIMBER, segs=8) for y in (-0.12, 0.12)],
      box(0.9, 0.5, 0.03, loc=(0, 0, 1.14), mat=CRIMSON, bevel=0),
      [candle((sx * 0.95, 0.3, 1.14), h=0.35, r=0.04) for sx in (-1, 1)])

# Armillary / orrery (Carian Study Hall reference).
parts = [lathe([(0.5, 0), (0.45, 0.08), (0.16, 0.2), (0.08, 0.5), (0.14, 0.7), (0.06, 0.85), (0.06, 1.3)], mat=GOLD, segs=24),
         sphere(0.42, (0, 0, 2.0), material("orb", "marble", scale=1.2)),
         torus(0.75, 0.04, loc=(0, 0, 2.0), rot=(pi / 2, 0, 0), mat=GOLD), torus(0.7, 0.03, loc=(0, 0, 2.0), rot=(pi / 2, 0, pi / 2), mat=GOLD),
         torus(0.66, 0.03, loc=(0, 0, 2.0), rot=(0.41, 0, 0), mat=GOLD), torus(0.6, 0.025, loc=(0, 0, 2.0), rot=(pi / 2 - 0.4, 0.5, 0), mat=GOLD),
         cyl_between((0, 0, 1.25), (0, 0, 2.8), 0.02, GOLD), sphere(0.06, (0, 0, 2.82), GLOWMAT["kab"], u=10, v=6)]
piece("kab_armillary", parts)

# ---------------------------------------------------------------- Vedic

piece("ved_pedestal", glow_pedestal("ved", stone=REDSTONE))
piece("ved_statue", statue("ved", REDSTONE))
piece("ved_medallion", medallion("ved", REDSTONE))
piece("ved_stele", stele("ved", REDSTONE))


def amalaka(z, r, mat=REDSTONE):
    return [lathe([(r * 0.6, z), (r * 0.95, z + r * 0.12), (r, z + r * 0.28), (r * 0.95, z + r * 0.44), (r * 0.6, z + r * 0.56)], mat=mat, segs=96, flutes=24, flute_depth=0.14)]


def kalasha(z, s=1.0, mat=GOLD):
    return [lathe([(0.12 * s, z), (0.2 * s, z + 0.05 * s), (0.08 * s, z + 0.14 * s), (0.3 * s, z + 0.3 * s), (0.34 * s, z + 0.45 * s), (0.22 * s, z + 0.62 * s),
                   (0.08 * s, z + 0.7 * s), (0.14 * s, z + 0.78 * s), (0.05 * s, z + 0.9 * s), (0.0, z + 1.15 * s)], mat=mat, segs=24)]


# Nagara shikhara: curvilinear tower over a square sanctum, amalaka and kalasha on top.
parts = [box(5.6, 5.6, 0.35, mat=REDSTONE, bevel=0.05), box(5.0, 5.0, 0.35, loc=(0, 0, 0.35), mat=REDSTONE, bevel=0.05)]
cella = box(3.6, 3.6, 3.0, loc=(0, 0, 0.7), mat=REDSTONE, bevel=0)
cut(cella, box(1.3, 2, 2.0, loc=(0, -1.8, 0.7), mat=REDSTONE, bevel=0))
cut(cella, cyl(0.65, 2, loc=(0, -0.8, 2.7), rot=(pi / 2, 0, 0), mat=REDSTONE, segs=24))
parts.append(cella)
parts += [box(0.3, 0.3, 2.3, loc=(sx * 0.85, -1.85, 0.7), mat=MARBLE, bevel=0.03) for sx in (-1, 1)]
parts += [torus(0.75, 0.08, loc=(0, -1.85, 2.7), rot=(pi / 2, 0, 0), arc=pi, mat=GOLD, tsegs=6)]
parts.append(box(4.0, 4.0, 0.3, loc=(0, 0, 3.7), mat=MARBLE, bevel=0.05))
z, tiers = 4.0, 11
for i in range(tiers):
    t = i / (tiers - 1)
    wdt = 3.6 * (1 - t ** 1.7 * 0.72)
    hgt = 0.62 - 0.2 * t
    parts.append(box(wdt, wdt, hgt * 0.72, loc=(0, 0, z), mat=REDSTONE, bevel=0.05))
    parts.append(box(wdt + 0.16, wdt + 0.16, hgt * 0.28, loc=(0, 0, z + hgt * 0.72), mat=MARBLE if i % 2 else REDSTONE, bevel=0.03))
    # central offset (ratha) on each face, catches the light like the real projections
    for a in range(4):
        parts.append(box(wdt * 0.42, 0.2, hgt, loc=(cos(a * pi / 2) * (wdt / 2), sin(a * pi / 2) * (wdt / 2), z), rot=(0, 0, a * pi / 2 + pi / 2), mat=REDSTONE, bevel=0.03))
    z += hgt
parts += amalaka(z, 0.95) + kalasha(z + 0.5, 1.1)
parts += [cyl_between((0, 0, z + 1.6), (0, 0, z + 2.6), 0.02, GOLD), box(0.02, 0.7, 0.4, loc=(0, 0.35, z + 2.15), mat=SAFFRON, bevel=0)]
piece("ved_shikhara", parts)


def mandapa_pillar(h=4.0):
    return [box(0.9, 0.9, 0.35, mat=REDSTONE, bevel=0.04), box(0.66, 0.66, 0.9, loc=(0, 0, 0.35), mat=REDSTONE, bevel=0.04),
            lathe([(0.36, 1.25), (0.36, 1.9)], mat=REDSTONE, segs=8, sides_twist=pi / 8),
            lathe([(0.3, 1.9), (0.36, 2.0), (0.3, 2.1), (0.3, 2.9), (0.38, 3.0), (0.38, 3.1), (0.28, 3.2)], mat=REDSTONE, segs=64, flutes=16, flute_depth=0.08),
            lathe([(0.28, 3.2), (0.45, 3.35), (0.5, 3.45), (0.3, 3.55)], mat=GOLD, segs=32, flutes=16, flute_depth=0.12),
            box(1.3, 0.5, 0.2, loc=(0, 0, h - 0.45), mat=REDSTONE, bevel=0.04), box(0.5, 1.3, 0.2, loc=(0, 0, h - 0.45), mat=REDSTONE, bevel=0.04),
            box(0.9, 0.9, 0.25, loc=(0, 0, h - 0.25), mat=REDSTONE, bevel=0.04)]


piece("ved_mandapa_pillar", mandapa_pillar())

# Torana gateway with a cusped arch.
parts = [moved(mandapa_pillar(), (sx * 1.9, 0, 0)) for sx in (-1, 1)]
parts += [box(5.4, 0.7, 0.4, loc=(0, 0, 4.0), mat=REDSTONE, bevel=0.05), box(4.6, 0.6, 0.3, loc=(0, 0, 4.4), mat=MARBLE, bevel=0.05), box(5.8, 0.8, 0.25, loc=(0, 0, 4.7), mat=REDSTONE, bevel=0.05)]
for i in range(5):
    a0 = pi * i / 5
    cx, cz = 1.45 * cos(a0 + pi / 10), 1.45 * sin(a0 + pi / 10)
    parts.append(torus(0.48, 0.07, loc=(cx * 0.92, 0, 2.55 + cz * 0.92), rot=(pi / 2, 0, 0), arc=pi * 1.1, start=a0 + pi / 10 - pi * 0.55, mat=GOLD, tsegs=6, segs=16))
parts += kalasha(4.95, 0.9) + moved(kalasha(4.95, 0.6), (2.3, 0, 0)) + moved(kalasha(4.95, 0.6), (-2.3, 0, 0))
parts += [sphere(0.1, (sx * 0.5 * j, 0, 3.9 - 0.12 * abs(j)), SAFFRON, u=8, v=6) for j in range(1, 4) for sx in (-1, 1)]
piece("ved_torana", parts)

# Deepastambha: lamp tower.
parts = [lathe([(0.9, 0), (0.9, 0.25), (0.7, 0.3), (0.7, 0.55), (0.5, 0.6)], mat=REDSTONE, segs=8, sides_twist=pi / 8)]
z = 0.6
for i in range(7):
    r = 0.42 - 0.035 * i
    parts.append(lathe([(r, z), (r * 0.9, z + 0.5), (r * 2.1, z + 0.62), (r * 2.1, z + 0.68), (r * 0.9, z + 0.72)], mat=REDSTONE if i % 2 == 0 else BRASS, segs=32))
    for j in range(8):
        a = 2 * pi * j / 8 + i * 0.39
        parts.append(sphere(0.05, (r * 1.9 * cos(a), r * 1.9 * sin(a), z + 0.76), FLAME, scale=(1, 1, 1.8), u=8, v=6))
    z += 0.72
parts += kalasha(z, 0.7)
piece("ved_deepastambha", parts)

# Yajna kunda: stepped fire altar.
parts = []
for i in range(3):
    s = 2.6 - 0.5 * i
    b = box(s, s, 0.28, loc=(0, 0, 0.28 * i), mat=REDSTONE, bevel=0.03)
    if i == 2:
        cut(b, box(1.0, 1.0, 1, loc=(0, 0, 0.6), mat=REDSTONE, bevel=0))
    parts.append(b)
parts += [box(0.95, 0.95, 0.04, loc=(0, 0, 0.62), mat=material("embers", color=(0.2, 0.05, 0.02), emit=(1.0, 0.3, 0.05), strength=4.0), bevel=0)]
parts += [cyl_between((0.38 * cos(a), 0.38 * sin(a), 0.66), (-0.3 * cos(a), -0.3 * sin(a), 0.86), 0.05, TIMBER, segs=6) for a in (0.2, 1.3, 2.5, 3.9, 5.1)]
parts += [sphere(0.16, (0, 0, 1.0), FLAME, scale=(1, 1, 2.2), u=10, v=8), sphere(0.1, (0.15, 0.1, 0.92), FLAME, scale=(1, 1, 2.0), u=8, v=6), sphere(0.09, (-0.14, -0.08, 0.9), FLAME, scale=(1, 1, 1.8), u=8, v=6)]
parts += [moved(kalasha(0, 0.45, BRASS), (sx * 1.0, sy * 1.0, 0.28)) for sx in (-1, 1) for sy in (-1, 1)]
piece("ved_yajna_kunda", parts)

piece("ved_lotus_lingam", cyl(1.1, 0.2, mat=REDSTONE, segs=32, bevel=0.03), lotus_ring(0.8, 12, 0.42, LOTUS, size=0.42, tilt=1.15), lotus_ring(0.55, 8, 0.52, LOTUS, size=0.4, tilt=0.75, phase=0.3),
      lathe([(0.75, 0.2), (0.8, 0.3), (0.5, 0.4), (0.5, 0.55)], mat=BASALT, segs=32),
      lathe([(0.3, 0.55), (0.3, 1.15)] + [(0.3 * cos(t), 1.15 + 0.3 * sin(t)) for t in [pi / 2 * j / 8 for j in range(1, 9)]], mat=BASALT, segs=24),
      torus(0.31, 0.02, loc=(0, 0, 1.0), mat=GLOWMAT["ved"], tsegs=6))

piece("ved_bell_frame", [box(0.28, 0.28, 2.6, loc=(sx * 0.9, 0, 0), mat=REDSTONE, bevel=0.04) for sx in (-1, 1)], box(2.5, 0.34, 0.26, loc=(0, 0, 2.6), mat=REDSTONE, bevel=0.04),
      cyl_between((0, 0, 2.6), (0, 0, 2.2), 0.02, BRASS, segs=6),
      lathe([(0.05, 2.2), (0.12, 2.15), (0.2, 2.0), (0.26, 1.7), (0.36, 1.5), (0.4, 1.45), (0.36, 1.45), (0.0, 1.5)], mat=BRASS, segs=24),
      sphere(0.06, (0, 0, 1.4), BRASS, u=8, v=6))

piece("ved_trishula", lathe([(0.45, 0), (0.4, 0.12), (0.12, 0.2), (0.1, 0.3)], mat=REDSTONE, segs=16), cyl_between((0, 0, 0.2), (0, 0, 2.5), 0.035, BRASS),
      torus(0.3, 0.03, loc=(0, 0, 2.8), rot=(pi / 2, 0, 0), arc=pi, start=pi, mat=BRASS, tsegs=8, segs=20),
      [lathe([(0.035, 0), (0.06, 0.25), (0.0, 0.6)], loc=(x, 0, z), mat=BRASS, segs=8) for x, z in ((-0.3, 2.8), (0.3, 2.8), (0, 2.5))],
      sphere(0.09, (0, 0, 2.45), GLOWMAT["ved"], u=10, v=6), box(0.02, 0.4, 0.5, loc=(0, 0.22, 1.7), mat=SAFFRON, bevel=0))

# ---------------------------------------------------------------- Daoist

piece("dao_pedestal", glow_pedestal("dao", stone=LIME))
piece("dao_statue", statue("dao", LIME))
piece("dao_medallion", medallion("dao", LIME))
piece("dao_stele", stele("dao", BASALT))


def red_pillar(h, r=0.22, loc=(0, 0, 0)):
    return moved([lathe([(r * 1.7, 0), (r * 1.7, 0.12), (r * 1.3, 0.3), (r * 1.1, 0.34)], mat=LIME, segs=24),
                  lathe([(r, 0.34), (r * 0.94, h)], mat=LACQUER, segs=20), torus(r * 1.02, 0.025, loc=(0, 0, 0.5), mat=GOLD, tsegs=6, segs=20),
                  torus(r * 0.98, 0.025, loc=(0, 0, h - 0.3), mat=GOLD, tsegs=6, segs=20)], loc)


def brackets(w, loc, d=0.5):
    """Dougong-style stepped bracket row under an eave."""
    parts = []
    n = max(2, int(w / 0.6))
    for i in range(n + 1):
        x = -w / 2 + w * i / n
        parts += [box(0.16, d * 0.6, 0.12, loc=(x, 0, 0), mat=ROOF_TEAL, bevel=0.02), box(0.2, d, 0.12, loc=(x, 0, 0.12), mat=LACQUER, bevel=0.02), box(0.24, d * 1.4, 0.1, loc=(x, 0, 0.24), mat=GOLD, bevel=0.02)]
    return moved(parts, loc)


def finial(z, s=1.0):
    return [lathe([(0.2 * s, z), (0.28 * s, z + 0.1 * s), (0.1 * s, z + 0.2 * s), (0.22 * s, z + 0.4 * s), (0.08 * s, z + 0.58 * s), (0.14 * s, z + 0.7 * s), (0.0, z + 1.0 * s)], mat=GOLD, segs=20)]


# Paifang gate: four lacquer pillars, three flying-eave roofs.
parts = [red_pillar(5.2, loc=(sx * 1.8, 0, 0)) for sx in (-1, 1)] + [red_pillar(3.8, r=0.18, loc=(sx * 4.0, 0, 0)) for sx in (-1, 1)]
parts += [box(4.2, 0.3, 0.45, loc=(0, 0, 4.3), mat=LACQUER, bevel=0.03), box(3.6, 0.2, 0.7, loc=(0, 0, 3.55), mat=ROOF_TEAL, bevel=0.03), box(4.2, 0.3, 0.3, loc=(0, 0, 3.2), mat=LACQUER, bevel=0.03)]
parts += [box(1.6, 0.06, 0.5, loc=(0, -0.13, 3.65), mat=GOLD, bevel=0.01)]
parts += [box(2.4, 0.26, 0.4, loc=(sx * 2.9, 0, 3.1), mat=LACQUER, bevel=0.03) for sx in (-1, 1)] + [box(2.0, 0.18, 0.5, loc=(sx * 2.9, 0, 2.55), mat=ROOF_TEAL, bevel=0.03) for sx in (-1, 1)]
parts += brackets(3.6, (0, 0, 4.78)) + brackets(1.8, (2.9, 0, 3.5)) + brackets(1.8, (-2.9, 0, 3.5))
parts += roof(rect_ring(5.6, 2.6, 3.6), 1.1, 0.75, ROOF_TEAL, loc=(0, 0, 5.15), ridge_mat=GOLD)
parts += roof(rect_ring(3.4, 2.0, 2.0), 0.8, 0.55, ROOF_TEAL, loc=(3.2, 0, 3.85), ridge_mat=GOLD)
parts += roof(rect_ring(3.4, 2.0, 2.0), 0.8, 0.55, ROOF_TEAL, loc=(-3.2, 0, 3.85), ridge_mat=GOLD)
parts += [cyl_between((-1.8, 0, 6.3), (1.8, 0, 6.3), 0.12, GOLD)] + finial(6.3, 0.8)
parts += [moved([cyl_between((0, 0, 0), (0, 0, -0.5), 0.012, GOLD, segs=5), lathe([(0.06, -0.5), (0.2, -0.62), (0.23, -0.85), (0.2, -1.08), (0.06, -1.2)], mat=PAPER, segs=16, flutes=8, flute_depth=0.06)], (sx * 2.9, -0.6, 3.1)) for sx in (-1, 1)]
piece("dao_paifang", parts)

# Hexagonal pavilion with double roof.
R = 2.6
parts = [lathe([(R + 1.0, 0), (R + 1.0, 0.2), (R + 0.7, 0.2), (R + 0.7, 0.45)], mat=LIME, segs=6), lathe([(R + 0.7, 0.45), (R + 0.72, 0.47), (0.0, 0.47)], mat=PAVING, segs=6)]
for i in range(6):
    a = 2 * pi * i / 6
    parts.append(red_pillar(3.6, loc=(R * cos(a), R * sin(a), 0.45)))
    b = a + pi / 3
    pa, pb = Vector((R * cos(a), R * sin(a), 0)), Vector((R * cos(b), R * sin(b), 0))
    mid, ang = (pa + pb) / 2, math.atan2(pb.y - pa.y, pb.x - pa.x)
    parts.append(box((pb - pa).length, 0.22, 0.36, loc=(mid.x, mid.y, 3.55), rot=(0, 0, ang), mat=LACQUER, bevel=0.03))
    parts.append(box((pb - pa).length - 0.5, 0.1, 0.34, loc=(mid.x, mid.y, 3.15), rot=(0, 0, ang), mat=ROOF_TEAL, bevel=0.02))
    parts.append(moved(brackets((pb - pa).length - 0.4, (0, 0, 0)), (mid.x * 1.04, mid.y * 1.04, 3.9), (0, 0, ang)))
    if i != 4:
        parts.append(railing((pb - pa).length - 0.5, LACQUER, h=0.7, posts=2, loc=(mid.x, mid.y, 0.45), rot=(0, 0, ang)))
parts += roof(poly_ring(6, R + 1.7), 1.5, 1.0, ROOF_TEAL, loc=(0, 0, 4.2), ridge_mat=GOLD, t0=0.3)
parts += [lathe([(R * 0.55, 4.9), (R * 0.55, 5.9)], mat=LACQUER, segs=6), lathe([(R * 0.57, 5.1), (R * 0.57, 5.7)], mat=PLASTER, segs=6, sides_twist=pi / 6)]
parts += roof(poly_ring(6, R * 0.55 + 1.3), 1.6, 0.7, ROOF_TEAL, loc=(0, 0, 5.9), ridge_mat=GOLD)
parts += finial(7.45, 1.1)
piece("dao_pavilion", parts)

w = box(6, 0.5, 4.2, mat=PLASTER, bevel=0)
cut(w, cyl(1.5, 2, loc=(0, 1, 2.0), rot=(pi / 2, 0, 0), mat=PLASTER, segs=48))
piece("dao_moon_gate", w, box(6.1, 0.62, 0.35, mat=LIME, bevel=0.03),
      torus(1.56, 0.1, loc=(0, -0.25, 2.0), rot=(pi / 2, 0, 0), mat=LIME, tsegs=8, segs=48), torus(1.56, 0.1, loc=(0, 0.25, 2.0), rot=(pi / 2, 0, 0), mat=LIME, tsegs=8, segs=48),
      roof(rect_ring(6.4, 1.3, 6.0), 0.4, 0.12, ROOF_TEAL, loc=(0, 0, 4.2), ridge_mat=ROOF_TEAL, nt=4, curve=1.2), cyl_between((-3.05, 0, 4.62), (3.05, 0, 4.62), 0.09, ROOF_TEAL))

piece("dao_stone_lantern", lathe([(0.5, 0), (0.5, 0.12), (0.34, 0.2), (0.2, 0.3)], mat=LIME, segs=6), lathe([(0.16, 0.3), (0.14, 1.0), (0.2, 1.05)], mat=LIME, segs=16),
      lathe([(0.2, 1.05), (0.42, 1.2), (0.42, 1.28)], mat=LIME, segs=6),
      [box(0.06, 0.06, 0.4, loc=(0.3 * cos(a), 0.3 * sin(a), 1.28), mat=LIME, bevel=0.01) for a in [2 * pi * i / 6 for i in range(6)]],
      lathe([(0.24, 1.3), (0.24, 1.66)], mat=PAPER, segs=6),
      roof(poly_ring(6, 0.75), 0.35, 0.16, LIME, loc=(0, 0, 1.68), nt=4, nseg=4, thick=0.06), sphere(0.09, (0, 0, 2.08), LIME, u=10, v=6))

piece("dao_paper_lantern", cyl_between((0, 0, 2.6), (0, 0, 2.2), 0.012, GOLD, segs=5), lathe([(0.1, 2.2), (0.14, 2.17), (0.14, 2.12)], mat=GOLD, segs=16),
      lathe([(0.14, 2.12)] + [(0.14 + 0.24 * sin(pi * j / 10), 2.12 - 0.62 * j / 10) for j in range(1, 10)] + [(0.14, 1.5)], mat=PAPER, segs=32, flutes=12, flute_depth=0.05),
      lathe([(0.14, 1.5), (0.14, 1.45), (0.08, 1.42)], mat=GOLD, segs=16), [cyl_between((0.04 * cos(a), 0.04 * sin(a), 1.42), (0.06 * cos(a), 0.06 * sin(a), 1.05), 0.012, CRIMSON, segs=4) for a in [2 * pi * i / 6 for i in range(6)]])

piece("dao_incense_ding", [lathe([(0.1, 0), (0.07, 0.3), (0.1, 0.62)], loc=(0.48 * cos(a), 0.48 * sin(a), 0), rot=(0, 0, 0), mat=BRONZE, segs=10) for a in [2 * pi * i / 3 + 0.5 for i in range(3)]],
      lathe([(0.2, 0.55), (0.55, 0.62), (0.72, 0.85), (0.74, 1.1), (0.66, 1.25), (0.72, 1.3), (0.74, 1.36), (0.62, 1.36), (0.6, 1.25), (0.0, 1.22)], mat=BRONZE, segs=32),
      [torus(0.16, 0.035, loc=(sx * 0.72, 0, 1.42), rot=(pi / 2, 0, 0), arc=pi, mat=BRONZE, tsegs=6, segs=12) for sx in (-1, 1)],
      torus(0.745, 0.025, loc=(0, 0, 1.0), mat=GOLD, tsegs=6), cyl(0.58, 0.02, loc=(0, 0, 1.24), mat=material("ash", color=(0.75, 0.73, 0.7), rough=1.0), segs=24),
      [[cyl_between((x, y, 1.25), (x * 1.1, y * 1.1, 1.75), 0.008, CRIMSON, segs=4), sphere(0.018, (x * 1.1, y * 1.1, 1.76), FLAME, u=6, v=4)] for x, y in ((0.1, 0.05), (-0.12, 0.1), (0.0, -0.15))])

piece("dao_bagua_altar", lathe([(1.3, 0), (1.3, 0.15), (1.1, 0.2), (1.0, 0.9), (1.25, 1.0), (1.25, 1.12)], mat=LIME, segs=8, sides_twist=pi / 8),
      lathe([(1.02, 0.3), (1.01, 0.8)], mat=BAND["dao"], segs=8, sides_twist=pi / 8, uv="cyl"),
      moved(disc(1.1, (0, 0, 1.125), MEDAL["dao"], segs=8), rot=(0, 0, pi / 8)),
      [candle((0.9 * cos(a), 0.9 * sin(a), 1.12), h=0.18, r=0.03) for a in [2 * pi * i / 8 + pi / 8 for i in range(8)]])

# Arched lacquer footbridge.
parts = []
L, rise, n = 8.0, 1.3, 16
pts = [(-L / 2 + L * i / n, rise * (1 - (2 * i / n - 1) ** 2)) for i in range(n + 1)]
for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
    ln, ang = math.hypot(x1 - x0, z1 - z0), math.atan2(z1 - z0, x1 - x0)
    parts.append(box(ln + 0.02, 2.4, 0.16, loc=((x0 + x1) / 2, 0, (z0 + z1) / 2 - 0.16), rot=(0, -ang, 0), mat=TIMBER, bevel=0.02))
    for sy in (-1, 1):
        parts.append(box(ln + 0.02, 0.1, 0.1, loc=((x0 + x1) / 2, sy * 1.2, (z0 + z1) / 2 + 0.8), rot=(0, -ang, 0), mat=LACQUER, bevel=0.02))
        parts.append(box(ln + 0.02, 0.16, 0.3, loc=((x0 + x1) / 2, sy * 1.2, (z0 + z1) / 2 - 0.3), rot=(0, -ang, 0), mat=LACQUER, bevel=0.02))
for i, (x, z) in enumerate(pts):
    if i % 2 == 0:
        for sy in (-1, 1):
            parts += [box(0.14, 0.14, 1.1, loc=(x, sy * 1.2, z - 0.1), mat=LACQUER, bevel=0.02), sphere(0.1, (x, sy * 1.2, z + 1.06), GOLD, u=10, v=6)]
parts += [box(0.3, 0.3, 1.2, loc=(sx * 2.4, sy * 1.0, -1.2 + 0.5), mat=TIMBER, bevel=0.03) for sx in (-1, 1) for sy in (-1, 1)]
piece("dao_footbridge", parts)

# ---------------------------------------------------------------- export
for o in list(COL.objects):
    if o not in PIECES:
        bpy.data.objects.remove(o)
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in PIECES}
print("PIECES", len(PIECES), "TRIS", sum(tris.values()))
for k, v in tris.items():
    print(f"  {k}: {v}")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_image_format="JPEG", export_jpeg_quality=85, export_yup=True, export_extras=False)
