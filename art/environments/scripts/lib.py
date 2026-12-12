"""Shared Blender (bpy) modelling helpers for the De Magia duel-arena environments.

All geometry is authored in metres, Z-up. Every builder returns a bpy object.
Run a build with:  blender -b --python art/environments/scripts/build_<id>.py
"""
import bpy, bmesh, math, os, json, random
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ART))
CACHE = os.path.join(ART, "_cache")
OUT = os.path.join(REPO, "public", "environments")
TAU = math.tau


# ----------------------------------------------------------------- scene

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    return sc


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def new_obj(name, verts, faces, mat=None, smooth=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    ob = link(bpy.data.objects.new(name, me))
    if mat is not None:
        me.materials.append(mat)
    if smooth is not None:
        shade(ob, smooth)
    return ob


def shade(ob, angle=40):
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(angle))
    return ob


def activate(ob):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_mods(ob):
    activate(ob)
    for m in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except RuntimeError as e:
            print("modifier failed", ob.name, m.name, e)
            ob.modifiers.remove(m)
    return ob


def apply_xf(ob):
    activate(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def place(ob, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), apply=True):
    ob.location = loc
    ob.rotation_euler = rot
    ob.scale = scale if hasattr(scale, "__len__") else (scale,) * 3
    if apply:
        apply_xf(ob)
    return ob


def join(objs, name=None):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    for o in objs:
        if o.type == "MESH" and o.data.validate():
            print("INVALID MESH FIXED:", o.name)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    if name:
        ob.name = name
        ob.data.name = name
    return ob


def dup(ob, loc=None, rot=None, scale=None, linked=True, name=None):
    c = ob.copy()
    if not linked:
        c.data = ob.data.copy()
    link(c)
    if loc is not None:
        c.location = loc
    if rot is not None:
        c.rotation_euler = rot
    if scale is not None:
        c.scale = scale if hasattr(scale, "__len__") else (scale,) * 3
    if name:
        c.name = name
    return c


def bevel(ob, width=0.02, segments=2, angle=35):
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    apply_mods(ob)
    return ob


def boolean(ob, cutter, op="DIFFERENCE", delete=True):
    m = ob.modifiers.new("bool", "BOOLEAN")
    m.object = cutter
    m.operation = op
    m.solver = "EXACT"
    apply_mods(ob)
    if delete:
        bpy.data.objects.remove(cutter)
    return ob


# ----------------------------------------------------------------- materials

_img_cache = {}


def _img(path, noncolor=False):
    key = (path, noncolor)
    if key not in _img_cache:
        im = bpy.data.images.load(path)
        if noncolor:
            im.colorspace_settings.name = "Non-Color"
        _img_cache[key] = im
    return _img_cache[key]


def derive_diffuse(tex, tag, tint=(1, 1, 1), sat=1.0, bright=1.0, contrast=1.0):
    """Write a recoloured copy of a Poly Haven diffuse map into the cache and return its path."""
    from_path = os.path.join(CACHE, "textures", tex, "diff.jpg")
    import hashlib
    key = hashlib.md5(repr((tint, sat, bright, contrast)).encode()).hexdigest()[:8]
    out = os.path.join(CACHE, "derived", f"{tex}__{tag}_{key}.jpg")
    if os.path.exists(out):
        return out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im = bpy.data.images.load(from_path)
    import numpy as np
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    rgb = px[:, :3]
    lum = (rgb * np.array([0.3, 0.59, 0.11], dtype=np.float32)).sum(1, keepdims=True)
    rgb = lum + (rgb - lum) * sat
    rgb = (rgb - 0.5) * contrast + 0.5
    rgb = rgb * bright * np.array(tint, dtype=np.float32)
    px[:, :3] = np.clip(rgb, 0, 1)
    im2 = bpy.data.images.new("tmp_derive", w, h)
    im2.pixels.foreach_set(px.reshape(-1))
    im2.filepath_raw = out
    im2.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = 92
    im2.save()
    bpy.data.images.remove(im)
    bpy.data.images.remove(im2)
    return out


def pbr(name, tex, scale=2.0, normal=1.0, recolor=None, emission=None):
    """Tiling PBR material from a Poly Haven texture set. `scale` = metres per UV tile."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    d = os.path.join(CACHE, "textures", tex)
    diff = derive_diffuse(tex, name, **recolor) if recolor else os.path.join(d, "diff.jpg")
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = _img(diff)
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    a = nt.nodes.new("ShaderNodeTexImage"); a.image = _img(os.path.join(d, "arm.jpg"), True)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(a.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = _img(os.path.join(d, "nor.jpg"), True)
    nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = normal
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if emission:
        b.inputs["Emission Color"].default_value = (*emission[0], 1)
        b.inputs["Emission Strength"].default_value = emission[1]
    m["uv_scale"] = scale
    return m


def flat(name, color, metallic=0.0, roughness=0.5, emission=None, strength=1.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if emission:
        b.inputs["Emission Color"].default_value = (*emission, 1)
        b.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    m["uv_scale"] = 1.0
    return m


def box_uv(ob, scale=None, rot=False):
    """World-space box projection so tiling textures keep a constant texel density."""
    me = ob.data
    uv = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    mw = ob.matrix_world
    n3 = mw.to_3x3()
    cos = [mw @ v.co for v in me.vertices]
    for p in me.polygons:
        s = scale
        if s is None:
            mat = me.materials[p.material_index] if me.materials else None
            s = mat.get("uv_scale", 2.0) if mat else 2.0
        n = n3 @ p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = cos[me.loops[li].vertex_index]
            if ax == 0:
                u, v = c.y, c.z
            elif ax == 1:
                u, v = c.x, c.z
            else:
                u, v = c.x, c.y
            if rot:
                u, v = v, u
            uv.data[li].uv = (u / s, v / s)
    return ob


# ----------------------------------------------------------------- primitives built as real meshes

def box(name, size, loc=(0, 0, 0), mat=None, bev=0.0, rot=(0, 0, 0), uv=True, segs=2):
    """Box with its base at loc.z."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, sz / 2), verts=bm.verts)
    if bev > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=segs, profile=0.5, affect="EDGES")
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me))
    if mat:
        me.materials.append(mat)
    place(ob, loc, rot)
    if bev > 0:
        shade(ob, 50)
    if uv:
        box_uv(ob)
    return ob


def lathe(name, prof, segs=32, mat=None, loc=(0, 0, 0), flutes=0, flute_depth=0.0, flute_z=None,
          cap=True, smooth=40, rot=0.0, uv_scale=None, twist=0.0):
    """Revolve a (radius, z) profile. segs=4/8 gives square/octagonal shafts. Generates seam-free UVs."""
    verts, faces = [], []
    nrow = len(prof)
    for i, (r, z) in enumerate(prof):
        for j in range(segs):
            a = TAU * j / segs + rot + twist * z
            rr = r
            if flutes and flute_z and flute_z[0] <= z <= flute_z[1]:
                rr = r * (1 - flute_depth * (0.5 + 0.5 * math.cos(a * flutes)))
            verts.append((rr * math.cos(a), rr * math.sin(a), z))
    for i in range(nrow - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            faces.append((i * segs + j, i * segs + j2, (i + 1) * segs + j2, (i + 1) * segs + j))
    nside = len(faces)
    if cap:
        if prof[0][0] > 1e-5:
            faces.append(tuple(reversed(range(segs))))
        if prof[-1][0] > 1e-5:
            faces.append(tuple((nrow - 1) * segs + j for j in range(segs)))
    ob = new_obj(name, verts, faces, mat)
    me = ob.data
    s = uv_scale or (mat.get("uv_scale", 2.0) if mat else 2.0)
    rmax = max(r for r, _ in prof)
    tiles = max(1, round(TAU * rmax / s))
    arc = [0.0]
    for i in range(1, nrow):
        arc.append(arc[-1] + math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]))
    uv = me.uv_layers.new(name="UVMap")
    for pi, p in enumerate(me.polygons):
        if pi < nside:
            i, j = divmod(pi, segs)
            quad = [(j, i), (j + 1, i), (j + 1, i + 1), (j, i + 1)]
            for li, (jj, ii) in zip(p.loop_indices, quad):
                uv.data[li].uv = (jj / segs * tiles, arc[ii] / s)
        else:
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                uv.data[li].uv = (c.x / s, c.y / s)
    if smooth:
        shade(ob, smooth)
    place(ob, loc)
    return ob


def extrude_outline(name, pts, depth, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.0):
    """Extrude a closed 2D outline (x, z) along Y by `depth`, centred on Y=0. Concave outlines allowed."""
    clean = []
    for p in pts:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-4:
            clean.append(p)
    if math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 1e-4:
        clean.pop()
    pts = clean
    n = len(pts)
    bm = bmesh.new()
    front = [bm.verts.new((x, -depth / 2, z)) for x, z in pts]
    back = [bm.verts.new((x, depth / 2, z)) for x, z in pts]
    from mathutils.geometry import tessellate_polygon
    for a, b, c in tessellate_polygon([[Vector((x, z, 0)) for x, z in pts]]):
        bm.faces.new((front[a], front[b], front[c]))
        bm.faces.new((back[c], back[b], back[a]))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[j], front[i], back[i], back[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me))
    if mat:
        me.materials.append(mat)
    if bev:
        bevel(ob, bev, 2, 30)
    shade(ob, 35)
    place(ob, loc, rot)
    box_uv(ob)
    return ob


def ruin_top(w, h, seed=0, drop=0.5, course=0.45, side=0, floor=1.2):
    """Stepped, crumbled wall-top silhouette (left to right) in whole masonry courses.
    side: -1 collapses towards the left end, +1 towards the right, 0 both ends ragged."""
    rng = random.Random(seed * 131 + 7)
    pts = []
    x = -w / 2
    while x < w / 2 - 1e-6:
        step = min(rng.uniform(0.5, 1.3), w / 2 - x)
        t = (x + step / 2) / (w / 2)                      # -1..1
        fall = max(0.0, t * side) if side else abs(t) ** 2 * 0.6
        z = h * (1 - drop * fall) - course * rng.randint(0, 3) * (0.4 + fall)
        z = max(floor, round(z / course) * course)
        pts += [(x, z), (x + step, z)]
        x += step
    return pts


def arch_outline(w, h, ow, spring, kind="round", n=20, rise=None, top=None):
    """Wall panel w x h with an arched opening ow wide springing at `spring`. Returns (x, z) outline."""
    pts = [(-w / 2, 0)] + (list(top) if top else [(-w / 2, h), (w / 2, h)]) + [(w / 2, 0), (ow / 2, 0), (ow / 2, spring)]
    r = ow / 2
    if kind == "round":
        for i in range(1, n):
            a = math.pi * i / n
            pts.append((r * math.cos(a), spring + r * math.sin(a)))
    elif kind == "pointed":
        rr = ow * (rise or 0.85)  # arcs centred beyond the opposite jamb
        cx = r - rr
        a_top = math.acos(-cx / rr)
        for i in range(1, n // 2 + 1):
            a = a_top * i / (n // 2)
            pts.append((cx + rr * math.cos(a), spring + rr * math.sin(a)))
        for i in range(n // 2 - 1, 0, -1):
            a = a_top * i / (n // 2)
            pts.append((-(cx + rr * math.cos(a)), spring + rr * math.sin(a)))
    elif kind == "horseshoe":
        rr = r * 1.12
        a0 = -math.asin(min(1, (rr - r) / rr * 2.2))
        for i in range(0, n + 1):
            a = a0 + (math.pi - 2 * a0) * i / n
            pts.append((rr * math.cos(a), spring + rr * 0.45 + rr * math.sin(a)))
    elif kind == "ogee":  # multifoil / cusped Indian arch
        lobes = 5
        for i in range(1, n * 2):
            a = math.pi * i / (n * 2)
            cusp = 0.07 * abs(math.sin(a * lobes))
            rr = r * (1 - cusp)
            pts.append((rr * math.cos(a), spring + r * 1.15 * math.sin(a) ** 0.8 * (1 - cusp * 0.5)))
    pts.append((-ow / 2, spring))
    pts.append((-ow / 2, 0))
    return pts


def moulding(name, prof, hx, hy, mat=None, loc=(0, 0, 0), closed=True):
    """Sweep an (offset, z) profile around a rectangle of half-extents hx, hy with mitred corners."""
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    verts, faces = [], []
    n = len(prof)
    for cx, cy in corners:
        for off, z in prof:
            verts.append((cx * (hx + off), cy * (hy + off), z))
    for c in range(4):
        c2 = (c + 1) % 4
        for i in range(n - 1):
            faces.append((c * n + i, c2 * n + i, c2 * n + i + 1, c * n + i + 1))
    if closed:
        faces.append(tuple(c * n for c in reversed(range(4))))
        faces.append(tuple(c * n + n - 1 for c in range(4)))
    ob = new_obj(name, verts, faces, mat)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data); bm.free()
    shade(ob, 50)
    place(ob, loc)
    box_uv(ob)
    return ob


def ring(name, r0, r1, z0, z1, segs=64, mat=None, a0=0.0, a1=TAU, loc=(0, 0, 0)):
    """Annular slab (or arc segment of one) with square section."""
    full = abs((a1 - a0) - TAU) < 1e-6
    k = segs if full else segs + 1
    verts, faces = [], []
    for j in range(k):
        a = a0 + (a1 - a0) * j / segs
        c, s = math.cos(a), math.sin(a)
        verts += [(r0 * c, r0 * s, z0), (r1 * c, r1 * s, z0), (r1 * c, r1 * s, z1), (r0 * c, r0 * s, z1)]
    m = segs if full else segs
    for j in range(m):
        j2 = (j + 1) % k
        for q in range(4):
            q2 = (q + 1) % 4
            faces.append((j * 4 + q, j2 * 4 + q, j2 * 4 + q2, j * 4 + q2))
    if not full:
        faces.append((3, 2, 1, 0))
        e = (k - 1) * 4
        faces.append((e, e + 1, e + 2, e + 3))
    ob = new_obj(name, verts, faces, mat)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data); bm.free()
    shade(ob, 40)
    place(ob, loc)
    box_uv(ob)
    return ob


def disc(name, r, z=0.0, segs=64, mat=None, loc=(0, 0, 0), thickness=0.0):
    if thickness:
        return lathe(name, [(r, z - thickness), (r, z)], segs, mat, loc)
    verts = [(r * math.cos(TAU * j / segs), r * math.sin(TAU * j / segs), z) for j in range(segs)]
    ob = new_obj(name, verts, [tuple(range(segs))], mat)
    place(ob, loc)
    box_uv(ob)
    return ob


def strip(name, p0, p1, width, z, mat=None, height=0.012):
    """Thin inlay bar between two floor points (x, y)."""
    d = Vector((p1[0] - p0[0], p1[1] - p0[1], 0))
    L = d.length
    ob = box(name, (L, width, height), ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, z), mat,
             rot=(0, 0, math.atan2(d.y, d.x)), uv=False)
    box_uv(ob)
    return ob


def tube(name, pts, radius, mat=None, segs=8, cap=True, radii=None):
    """Tube along a polyline of 3D points (parallel-transport frames)."""
    pts = [Vector(p) for p in pts]
    verts, faces = [], []
    up = Vector((0, 0, 1))
    prev_n = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n = prev_n if prev_n is not None else (up.cross(t) if abs(t.z) < 0.99 else Vector((1, 0, 0)).cross(t))
        n = (n - t * n.dot(t)).normalized()
        b = t.cross(n)
        prev_n = n
        r = radii[i] if radii else radius
        for j in range(segs):
            a = TAU * j / segs
            verts.append(p + (n * math.cos(a) + b * math.sin(a)) * r)
    for i in range(len(pts) - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            faces.append((i * segs + j, i * segs + j2, (i + 1) * segs + j2, (i + 1) * segs + j))
    if cap:
        faces.append(tuple(reversed(range(segs))))
        faces.append(tuple((len(pts) - 1) * segs + j for j in range(segs)))
    ob = new_obj(name, verts, faces, mat)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data); bm.free()
    shade(ob, 60)
    box_uv(ob)
    return ob


def terrain(name, size, res, height_fn, mat=None, uv_scale=None):
    n = res + 1
    verts = []
    for iy in range(n):
        for ix in range(n):
            x = (ix / res - 0.5) * size
            y = (iy / res - 0.5) * size
            verts.append((x, y, height_fn(x, y)))
    faces = [(iy * n + ix, iy * n + ix + 1, (iy + 1) * n + ix + 1, (iy + 1) * n + ix)
             for iy in range(res) for ix in range(res)]
    ob = new_obj(name, verts, faces, mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    uv = ob.data.uv_layers.new(name="UVMap")
    s = uv_scale or (mat.get("uv_scale", 4.0) if mat else 4.0)
    for l in ob.data.loops:
        c = ob.data.vertices[l.vertex_index].co
        uv.data[l.index].uv = (c.x / s, c.y / s)
    return ob


def fbm(x, y, scale=1.0, octaves=4, seed=0.0):
    return noise.fractal(Vector((x * scale + seed, y * scale - seed, seed * 0.37)), 1.0, 2.0, octaves,
                         noise_basis="PERLIN_ORIGINAL")


def roughen(ob, strength=0.05, scale=0.6, seed=0.0, subdiv=0):
    """Noise-displace vertices so hand-cut stone doesn't read as CAD-perfect."""
    me = ob.data
    if subdiv:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=subdiv, use_grid_fill=True)
        bm.to_mesh(me); bm.free()
    mw = ob.matrix_world
    inv = mw.inverted()
    for v in me.vertices:
        w = mw @ v.co
        d = noise.noise_vector(w * scale + Vector((seed, seed * 1.3, -seed)))
        v.co = inv @ (w + d * strength)
    me.update()
    return ob


def breaker(loc, radius, seed=0, rough=0.35):
    """Lumpy cutter volume for boolean damage (broken column tops, bitten wall edges)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=radius)
    for v in bm.verts:
        d = noise.noise(v.co * (1.3 / radius) + Vector((seed * 3.1, seed, -seed)))
        v.co *= 1 + d * rough
    me = bpy.data.meshes.new("breaker")
    bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new("breaker", me))
    ob.location = loc
    return ob


def text(name, body, font_path, size=1.0, depth=0.01, mat=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    cu.font = bpy.data.fonts.load(font_path, check_existing=True)
    cu.size = size
    cu.extrude = depth
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.resolution_u = 3
    ob = link(bpy.data.objects.new(name, cu))
    activate(ob)
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.view_layer.objects.active
    if mat:
        ob.data.materials.append(mat)
    place(ob, loc, rot)
    box_uv(ob)
    return ob


# ----------------------------------------------------------------- Poly Haven models

_model_cache = {}


def ph_model(name, decimate=None, scale=1.0, recenter=True):
    """Import a cached Poly Haven glTF, join it into one mesh, optionally decimate. Returns a hidden template."""
    key = (name, decimate, scale)
    if key in _model_cache:
        return _model_cache[key]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, "models", name, name + ".gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        activate(o)
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    others = [o.name for o in new if o.type != "MESH"]
    ob = join(meshes, "PH_" + name)
    for n in others:
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n])
    apply_xf(ob)
    if decimate:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = decimate
        apply_mods(ob)
    if scale != 1.0:
        ob.scale = (scale,) * 3
        apply_xf(ob)
    if recenter:
        bb = [Vector(c) for c in ob.bound_box]
        cx = sum(c.x for c in bb) / 8; cy = sum(c.y for c in bb) / 8; zmin = min(c.z for c in bb)
        ob.data.transform(Matrix.Translation((-cx, -cy, -zmin)))
    ob.hide_render = True
    ob["template"] = True
    ob.location = (0, 0, -500)
    _model_cache[key] = ob
    return ob


def inst(template, loc, rot_z=0.0, scale=1.0, rot=None, name=None):
    c = dup(template, loc, rot or (0, 0, rot_z), scale, linked=True, name=name)
    c.hide_render = False
    if "template" in c:
        del c["template"]
    return c


def retexture(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    box_uv(ob)
    return ob


# ----------------------------------------------------------------- manifest (gameplay metadata)

class Manifest:
    def __init__(self, env_id, name):
        self.d = {"id": env_id, "name": name, "radius": 15, "covers": [], "spawns": [], "flames": [],
                  "anchors": {}}

    def cover(self, name, x, y, radius, height):
        """Cover object footprint as a circle, in game coordinates (x, z) = (blender x, -blender y)."""
        self.d["covers"].append({"name": name, "x": round(x, 3), "z": round(-y, 3), "radius": round(radius, 3),
                                 "height": round(height, 3)})

    def spawn(self, x, y):
        self.d["spawns"].append({"x": x, "z": -y})

    def flame(self, x, y, z, size=0.25, intensity=1.0, color=(1.0, 0.62, 0.25), light=True):
        self.d["flames"].append({"p": [round(x, 3), round(z, 3), round(-y, 3)], "size": size,
                                 "intensity": intensity, "color": list(color), "light": light})

    def anchor(self, key, x, y, z, **extra):
        self.d["anchors"].setdefault(key, []).append({"p": [round(x, 3), round(z, 3), round(-y, 3)], **extra})

    def write(self):
        p = os.path.join(OUT, self.d["id"], "manifest.json")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        json.dump(self.d, open(p, "w"), indent=1)


# ----------------------------------------------------------------- AO lightmap bake + export

def _gltf_settings_group():
    ng = bpy.data.node_groups.get("glTF Material Output")
    if not ng:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        ng.nodes.new("NodeGroupInput")
    return ng


def bake_ao(objs, env_id, size=2048, samples=48, distance=4.0):
    """Unwrap `objs` into one shared lightmap atlas (UV1), bake Cycles AO, wire it as glTF occlusion."""
    sc = bpy.context.scene
    objs = [o for o in objs if o and o.type == "MESH"]
    for o in objs:
        if "lightmap" not in o.data.uv_layers:
            o.data.uv_layers.new(name="lightmap")
        o.data.uv_layers.active = o.data.uv_layers["lightmap"]
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0015, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new(env_id + "_ao", size, size, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    mats = {m for o in objs for m in o.data.materials if m}
    nodes = {}
    for m in mats:
        nt = m.node_tree
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = img; t.name = "AO_BAKE"
        uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "lightmap"
        nt.links.new(uvn.outputs["UV"], t.inputs["Vector"])
        for nd in nt.nodes:
            nd.select = False
        t.select = True
        nt.nodes.active = t
        nodes[m] = t
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 6
    sc.render.bake.use_selected_to_active = False
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = distance
    for o in objs:
        o.select_set(True)
    bpy.ops.object.bake(type="AO", use_clear=True, margin=6)
    path = os.path.join(CACHE, "bakes", env_id + "_ao.png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    ng = _gltf_settings_group()
    for m, t in nodes.items():
        nt = m.node_tree
        g = nt.nodes.new("ShaderNodeGroup"); g.node_tree = ng
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["UVMap"]
        o.data.uv_layers["UVMap"].active_render = True
    return img


def export(env_id, save_blend=True):
    for o in list(bpy.data.objects):
        if o.get("template"):
            bpy.data.objects.remove(o)
    raw = os.path.join(CACHE, "export")
    os.makedirs(raw, exist_ok=True)
    if save_blend:
        # Textures stay external (in _cache, rebuilt by fetch_assets.py + this script) to keep the .blend small.
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ART, env_id + ".blend"), compress=True,
                                    relative_remap=True)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.ops.export_scene.gltf(filepath=os.path.join(raw, env_id + ".glb"), export_format="GLB",
                              export_apply=True, export_yup=True, export_extras=True, export_cameras=False,
                              export_lights=False, export_image_format="AUTO", export_tangents=False,
                              export_animations=False)
    print("EXPORTED", env_id)


def preview(path, cam, target, hdri=None, res=(960, 540), samples=24, strength=1.0, lens=24, sun=None):
    """Quick Cycles look-dev render (not shipped) to check modelling before the browser pass."""
    sc = bpy.context.scene
    w = sc.world or bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    if hdri:
        e = nt.nodes.get("env") or nt.nodes.new("ShaderNodeTexEnvironment")
        e.name = "env"
        e.image = _img(os.path.join(CACHE, "hdris", hdri + "_1k.hdr"))
        nt.links.new(e.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    if sun and "pv_sun" not in bpy.data.objects:
        s = link(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
        s.data.energy = sun[1]
        s.rotation_euler = sun[0]
        s["template"] = True
    c = bpy.data.objects.get("pv_cam") or link(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
    c["template"] = True
    c.location = cam
    c.rotation_euler = (Vector(target) - Vector(cam)).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens
    c.data.clip_end = 2000
    sc.camera = c
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def bare_tree(name, base, height, mat, seed=0, depth=4, spread=0.75, lean=(0, 0), tips=None):
    """Leafless gnarled tree from tapered tubes (recursive branching)."""
    rng = random.Random(seed)
    parts = []

    def branch(start, d, length, r0, level):
        n = 6
        pts, radii = [Vector(start)], [r0]
        p = Vector(start)
        d = Vector(d).normalized()
        for i in range(n):
            wob = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 0.6))) * (0.28 if level else 0.14)
            d = (d + wob).normalized()
            p = p + d * (length / n)
            pts.append(p.copy())
            radii.append(r0 * (1 - 0.45 * (i + 1) / n))
        parts.append(tube(name + "_b", pts, r0, mat, segs=8 if level < 2 else 5, radii=radii))
        if level < depth:
            for k in range(rng.choice((2, 3)) if level else 3):
                t = rng.uniform(0.45, 1.0)
                idx = min(n, max(1, int(t * n)))
                side = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0.0, 0.7))).normalized()
                nd = (d * (1 - spread) + side * spread).normalized()
                branch(pts[idx], nd, length * rng.uniform(0.55, 0.75), radii[idx] * 0.7, level + 1)
        elif tips is not None:
            tips.append(pts[-1].copy())

    branch(base, (lean[0], lean[1], 1), height * 0.5, height * 0.045, 0)
    ob = join(parts, name)
    return ob


def leaf_blob(name, loc, radius, mat, seed=0, squash=0.7):
    """Chunky stylised foliage mass: a noise-displaced, flattened icosphere."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
    for v in bm.verts:
        d = noise.noise(v.co * (1.6 / radius) + Vector((seed * 2.3, -seed, seed * 0.7)))
        v.co *= 1 + 0.32 * d
        v.co.z *= squash
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    shade(ob, 80)
    place(ob, loc)
    return ob


def leafy_tree(name, base, height, bark, leaf, seed=0, depth=3, lean=(0, 0), blob=0.2, spread=0.75, squash=None):
    """Stylised broadleaf tree: branching trunk with clustered foliage masses at the branch tips.
    Returns (trunk, foliage) as separate objects."""
    rng = random.Random(seed * 31 + 5)
    tips = []
    trunk = bare_tree(name, base, height, bark, seed, depth, spread, lean, tips)
    blobs = []
    for i, t in enumerate(tips):
        if rng.random() < 0.25:
            continue
        r = height * blob * rng.uniform(0.7, 1.25)
        blobs.append(leaf_blob(name + "_leaf", (t.x, t.y, t.z + r * 0.15), r, leaf, seed * 17 + i, squash or rng.uniform(0.6, 0.85)))
    return trunk, join(blobs, name + "_foliage")


def cn_roof(name, W, D, H, ridge, lift, mat, nx=28, ny=18, thick=0.16):
    """East-Asian hip roof with a ridge of half-length `ridge`, concave slopes and upturned eave corners."""
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -W + 2 * W * i / nx; y = -D + 2 * D * j / ny
            fx = max(0.0, (abs(x) - ridge) / (W - ridge)); fy = abs(y) / D
            m = max(fx, fy)
            z = H * (0.65 * (1 - m) ** 2 + 0.35 * (1 - m)) + lift * (fx * fy) ** 1.6
            verts.append((x, y, z))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    ob = new_obj(name, verts, faces, mat)
    m = ob.modifiers.new("solid", "SOLIDIFY"); m.thickness = thick; m.offset = -1
    apply_mods(ob)
    shade(ob, 50)
    box_uv(ob)
    return ob


def veil_quad(name, w, h, loc, mat):
    """Single upright quad facing -Y (base centre at loc) for runtime veil/portal shaders."""
    ob = new_obj(name, [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h)], [(0, 1, 2, 3)], mat)
    uv = ob.data.uv_layers.new(name="UVMap")
    for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = c
    place(ob, loc)
    return ob
