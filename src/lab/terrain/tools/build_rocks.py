"""Builds the in-house rock kit + the Blender-authored 'shardlake' landscape (Blender 4.2).

    blender -b -P src/lab/terrain/tools/build_rocks.py

Technique: "plane-cut" stylised rocks. Start from a block, slice it with random planes
(bmesh bisect + cap), bevel the cut edges and use weighted normals, so the result reads as
a few large chiselled faces (the Genshin rock language) instead of noisy photogrammetry.
Writes one .glb per piece to public/terrain/models/. No UVs: the lab shades them triplanar.
"""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, Euler, noise

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../../public/terrain/models')
os.makedirs(OUT, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def cut_block(rng, size, cuts=10, vertical_bias=0.8, keep_top=True, taper=0.0, depth=(0.72, 0.98)):
    """Returns a bmesh: box of `size` (x, y, z; z up, base at z=0) sliced by random planes."""
    bm = bmesh.new()
    # irregular n-gon prism rather than a box, so silhouettes are not rectangular
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=rng.randint(5, 8),
                          radius1=0.56, radius2=0.56, depth=1.0)
    sx, sy, sz = size
    jit = {}
    for v in bm.verts:
        key = round(math.atan2(v.co.y, v.co.x), 2)
        j = jit.setdefault(key, rng.uniform(0.78, 1.15))
        v.co.x *= j; v.co.y *= j
        k = 1.0 - taper * (v.co.z + 0.5)
        v.co = Vector((v.co.x * sx * k, v.co.y * sy * k, (v.co.z + 0.5) * sz))
    for _ in range(cuts):
        a = rng.uniform(0, math.tau)
        # mostly sideways-facing planes give columnar faces; a few tilted ones give ledges
        tilt = rng.uniform(-0.25, 0.25) if rng.random() < vertical_bias else rng.uniform(0.3, 0.9)
        n = Vector((math.cos(a), math.sin(a), tilt)).normalized()
        if keep_top and n.z > 0.5:
            n.z *= 0.3; n.normalize()
        d = rng.uniform(*depth)
        co = Vector((n.x * sx * 0.5 * d, n.y * sy * 0.5 * d, sz * rng.uniform(0.2, 0.8) + n.z * sz * 0.4 * d))
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=n, clear_outer=True)
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    return bm


def add(bm_dst, bm_src, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    m = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)
    me = bpy.data.meshes.new('tmp')
    bm_src.to_mesh(me); bm_src.free()
    me.transform(m)
    bm_dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def finish(bm, name, bevel=0.12):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if bevel > 0:
        b = ob.modifiers.new('bevel', 'BEVEL')
        b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(25)
        b.harden_normals = False
    t = ob.modifiers.new('tri', 'TRIANGULATE')
    w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
    w.keep_sharp = False; w.weight = 80
    return ob


def export(name):
    for o in bpy.context.scene.objects:
        o.select_set(True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True,
                              export_yup=True, export_materials='NONE', export_texcoords=False,
                              export_normals=True)
    tris = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons)
               for o in bpy.context.scene.objects)
    print('EXPORTED', name, tris, 'tris', os.path.getsize(path) // 1024, 'kB')


def boulder(name, seed, size):
    reset(); rng = random.Random(seed)
    bm = bmesh.new()
    add(bm, cut_block(rng, size, cuts=12, vertical_bias=0.45, keep_top=False, depth=(0.6, 0.95)),
        loc=(0, 0, -size[2] * 0.12), rot=(rng.uniform(-.2, .2), rng.uniform(-.2, .2), 0))
    finish(bm, name, bevel=0.06 * min(size))
    export(name)


def butte(name, seed, base, height, levels):
    """Genshin-style stacked block mesa with a flat (grass-ready) top."""
    reset(); rng = random.Random(seed)
    bm = bmesh.new()
    z = 0.0; w = base
    for i in range(levels):
        h = height / levels * rng.uniform(0.8, 1.25)
        add(bm, cut_block(rng, (w * rng.uniform(.9, 1.1), w * rng.uniform(.8, 1.05), h + 2), cuts=9, taper=0.08),
            loc=(rng.uniform(-1, 1) * w * .08, rng.uniform(-1, 1) * w * .08, z - 1), rot=(0, 0, rng.uniform(0, 6.28)))
        z += h; w *= rng.uniform(0.66, 0.85)
    # skirt blocks leaning against the base
    for i in range(4):
        a = rng.uniform(0, math.tau); r = base * 0.5
        s = base * rng.uniform(0.3, 0.5)
        add(bm, cut_block(rng, (s, s, height * rng.uniform(0.2, 0.5)), cuts=8, taper=0.15),
            loc=(math.cos(a) * r, math.sin(a) * r, -0.5), rot=(0, 0, rng.uniform(0, 6.28)))
    finish(bm, name, bevel=0.25)
    export(name)


def pillar(name, seed, width, height):
    """Karst pillar (Jueyun Karst / Huaguang): tall columnar stack, slight overhangs, flat cap."""
    reset(); rng = random.Random(seed)
    bm = bmesh.new()
    z = -3.0; i = 0
    while z < height:
        h = rng.uniform(0.18, 0.3) * height
        k = 1.0 + 0.08 * math.sin(i * 1.7 + seed) - 0.38 * max(z, 0) / height
        w = width * k
        add(bm, cut_block(rng, (w, w * rng.uniform(.8, 1.0), h + 3), cuts=11, vertical_bias=0.9, taper=rng.uniform(-0.1, 0.1)),
            loc=(rng.uniform(-1, 1) * width * .07, rng.uniform(-1, 1) * width * .07, z), rot=(0, 0, rng.uniform(0, 6.28)))
        z += h; i += 1
    for j in range(5):  # buttress columns of varying height
        a = rng.uniform(0, math.tau); r = width * rng.uniform(0.4, 0.55)
        s = width * rng.uniform(0.3, 0.5)
        add(bm, cut_block(rng, (s, s, height * rng.uniform(0.25, 0.8)), cuts=9, vertical_bias=0.9, taper=0.1),
            loc=(math.cos(a) * r, math.sin(a) * r, -3), rot=(0, 0, rng.uniform(0, 6.28)))
    finish(bm, name, bevel=0.3)
    export(name)


def arch(name, seed, span, height):
    reset(); rng = random.Random(seed)
    bm = bmesh.new()
    t = span * 0.26
    for sgn in (-1, 1):
        add(bm, cut_block(rng, (t * 1.2, t * 1.3, height), cuts=10, taper=0.12),
            loc=(sgn * span * 0.5, 0, -1), rot=(0, -sgn * 0.14, rng.uniform(-.3, .3)))
    add(bm, cut_block(rng, (span * 1.5, t * 1.1, t * 0.9), cuts=10, vertical_bias=0.5, keep_top=False),
        loc=(0, 0, height * 0.86), rot=(0, rng.uniform(-.06, .06), rng.uniform(-.1, .1)))
    add(bm, cut_block(rng, (t, t, height * 0.35), cuts=8, taper=0.2), loc=(span * 0.72, t * 0.3, -1))
    finish(bm, name, bevel=0.2)
    export(name)


def shard_bm(rng, length, width):
    bm = cut_block(rng, (width, width * rng.uniform(.5, .9), length), cuts=7, vertical_bias=1.0, taper=0.93, keep_top=False)
    return bm


def shards(name, seed, n, length, bm_out=None, at=(0, 0, 0)):
    """Jagged leaning spikes (Elden Ring Mt. Gelmir / Liurnia stone fingers)."""
    own = bm_out is None
    if own:
        reset()
    rng = random.Random(seed)
    bm = bm_out or bmesh.new()
    lean_dir = rng.uniform(0, math.tau)
    for i in range(n):
        L = length * rng.uniform(0.35, 1.0) * (1.0 if i else 1.15)
        r = 0 if i == 0 else rng.uniform(0.1, 0.45) * length
        a = rng.uniform(0, math.tau)
        lean = rng.uniform(0.1, 0.45)
        add(bm, shard_bm(rng, L, L * rng.uniform(0.16, 0.26)),
            loc=(at[0] + math.cos(a) * r, at[1] + math.sin(a) * r, at[2] - L * 0.08),
            rot=(lean * math.sin(lean_dir), lean * math.cos(lean_dir), rng.uniform(0, 6.28)))
    if own:
        finish(bm, name, bevel=0.15)
        export(name)


def shardlake():
    """A whole landscape authored as a Blender mesh (not a heightmap): shallow lake basin,
    terraced shore, overhanging shard clusters. Overhangs are the point: a heightmap can't do them."""
    reset(); rng = random.Random(77)
    bm = bmesh.new()
    size = 360.0; seg = 180
    bmesh.ops.create_grid(bm, x_segments=seg, y_segments=seg, size=size / 2)
    for v in bm.verts:
        p = v.co
        r = math.hypot(p.x * 0.85, p.y)
        n1 = noise.fractal(Vector((p.x, p.y, 3.1)) * 0.012, 1.0, 2.0, 5)
        n2 = noise.noise(Vector((p.x, p.y, 9.7)) * 0.05)
        shore = min(max((r + n1 * 30 - 70) / 90, 0.0), 1.0)
        h = shore * shore * (3 - 2 * shore) * 34
        # terraces on the shore slope
        t = h / 7.0
        f = t - math.floor(t)
        h = (math.floor(t) + min(max((f - 0.55) / 0.35, 0), 1) ** 2) * 7.0 * 0.75 + h * 0.25
        h += n1 * 3.0 + n2 * 0.5 - 2.2
        v.co.z = h
    spots = [(-30, 20, 14, 46), (38, -42, 9, 34), (70, 36, 8, 30), (-78, -50, 9, 38), (4, 78, 7, 26),
             (-110, 60, 8, 42), (118, -20, 8, 44), (10, -6, 5, 18)]
    for i, (x, y, n, L) in enumerate(spots):
        shards('', 100 + i, n, L, bm_out=bm, at=(x, y, -2.0))
    finish(bm, 'shardlake', bevel=0.0)
    export('shardlake')


boulder('boulder_a', 1, (3.2, 2.6, 2.0))
boulder('boulder_b', 2, (5.0, 3.4, 2.6))
boulder('boulder_c', 3, (2.0, 2.2, 3.4))
butte('butte_a', 11, 22, 26, 3)
butte('butte_b', 12, 30, 16, 2)
pillar('pillar_a', 21, 20, 80)
pillar('pillar_b', 22, 15, 58)
pillar('pillar_c', 23, 26, 100)
arch('arch_a', 31, 16, 15)
shards('shards_a', 41, 7, 30)
shards('shards_b', 42, 5, 18)
shardlake()
