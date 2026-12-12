"""In-house vegetation models, generated in Blender (bpy) and exported as glb.

Run:  blender -b -P src/lab/vegetation/blender/build_vegetation.py
Writes public/vegetation/inhouse/*.glb

Conventions the three.js foliage shader relies on:
  material "leaves"  -> alpha-tested leaf cards. UV 0..1 per card, vertex normal = soft "puffy" normal
                        (points away from the blob / canopy centre, not the card face),
                        COLOR_0.r = occlusion (0 inside canopy .. 1 outside), .g = per-card random, .b = sway weight,
                        _CENTER = card centre (already Y-up) so the shader can billboard the card.
  material "bark"    -> tube geometry, UV tiles along the branch, COLOR_0.b = sway weight.
  material "vcol"    -> flat geometry coloured by COLOR_0 rgb (flowers, ferns, ivy leaves), alpha = sway weight.
  material "glow"    -> emissive (Erdtree sapling, spirit lily).
  material "stone"   -> proxy support geometry for vines (not an architecture asset).
"""
import bpy, math, random, os, sys
from mathutils import Vector, Matrix, Quaternion

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../../public/vegetation/inhouse'))
os.makedirs(OUT, exist_ok=True)
UP = Vector((0, 0, 1))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_mats = {}


def mat(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        col = {'leaves': (0.3, 0.6, 0.2, 1), 'bark': (0.35, 0.25, 0.18, 1), 'vcol': (1, 1, 1, 1),
               'glow': (1, 0.9, 0.5, 1), 'stone': (0.6, 0.6, 0.58, 1)}.get(name, (1, 1, 1, 1))
        bsdf.inputs['Base Color'].default_value = col
        m.use_backface_culling = False
    return m


class MB:
    """Accumulates per-vertex data for one mesh."""

    def __init__(self):
        self.v, self.f, self.uv, self.n, self.c, self.ctr, self.fm = [], [], [], [], [], [], []
        self.mats = []

    def mi(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    def vert(self, p, n, uv, c, ctr=None):
        self.v.append(tuple(p)); self.n.append(tuple(n)); self.uv.append(uv); self.c.append(c)
        self.ctr.append(tuple(ctr) if ctr is not None else tuple(p))
        return len(self.v) - 1

    def face(self, idx, m):
        self.f.append(idx); self.fm.append(self.mi(m))

    def card(self, centre, normal, size, soft_n, col, m='leaves', roll=None, rnd=random, aspect=1.0, pivot_bottom=False):
        n = Vector(normal).normalized()
        t = n.cross(UP)
        if t.length < 1e-3:
            t = Vector((1, 0, 0))
        t.normalize()
        b = n.cross(t).normalized()
        a = rnd.uniform(0, math.tau) if roll is None else roll
        t2 = t * math.cos(a) + b * math.sin(a)
        b2 = n.cross(t2).normalized()
        hw, hh = size * 0.5 * aspect, size * 0.5
        c = Vector(centre)
        if pivot_bottom:
            corners = [(-hw, 0, 0, 0), (hw, 0, 1, 0), (hw, 2 * hh, 1, 1), (-hw, 2 * hh, 0, 1)]
        else:
            corners = [(-hw, -hh, 0, 0), (hw, -hh, 1, 0), (hw, hh, 1, 1), (-hw, hh, 0, 1)]
        ids = [self.vert(c + t2 * x + b2 * y, soft_n, (u, v), col, c) for x, y, u, v in corners]
        self.face(ids, m)

    def tube(self, pts, radii, m='bark', k=7, col=(1, 1, 1, 1), sway=None, cap=True, vscale=0.35):
        # parallel-transport frame
        tang = [(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(len(pts))]
        ref = Vector((1, 0, 0)) if abs(tang[0].x) < 0.9 else Vector((0, 1, 0))
        nrm = tang[0].cross(ref).normalized()
        rings = []
        dist = 0.0
        for i, p in enumerate(pts):
            if i > 0:
                dist += (p - pts[i - 1]).length
                q = tang[i - 1].rotation_difference(tang[i])
                nrm = (q @ nrm).normalized()
            bn = tang[i].cross(nrm).normalized()
            ring = []
            cc = col if sway is None else (col[0], col[1], sway[i], col[3])
            for j in range(k + 1):
                a = j / k * math.tau
                d = nrm * math.cos(a) + bn * math.sin(a)
                ring.append(self.vert(p + d * radii[i], d, (j / k * 2.0, dist * vscale), cc))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for j in range(k):
                self.face([rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]], m)
        if cap:
            cc = col if sway is None else (col[0], col[1], sway[-1], col[3])
            tip = self.vert(pts[-1] + tang[-1] * radii[-1], tang[-1], (0.5, dist * vscale), cc)
            for j in range(k):
                self.face([rings[-1][j], rings[-1][j + 1], tip], m)

    def poly(self, pts, normal, col, m='vcol', cols=None):
        ids = [self.vert(p, normal, (0.5, 0.5), cols[i] if cols else col) for i, p in enumerate(pts)]
        self.face(ids, m)

    def build(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        for mn in self.mats:
            me.materials.append(mat(mn))
        me.polygons.foreach_set('material_index', self.fm)
        uvl = me.uv_layers.new(name='UVMap')
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(self.c):
            ca.data[i].color = c
        ct = me.attributes.new('_CENTER', 'FLOAT_VECTOR', 'POINT')
        for i, c in enumerate(self.ctr):
            ct.data[i].vector = (c[0], c[2], -c[1])  # pre-converted to glTF Y-up
        for poly in me.polygons:
            for li in poly.loop_indices:
                uvl.data[li].uv = self.uv[me.loops[li].vertex_index]
        for p in me.polygons:
            p.use_smooth = True
        me.normals_split_custom_set_from_vertices([Vector(n).normalized() if Vector(n).length > 0 else UP for n in self.n])
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def export(name):
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True,
                              export_normals=True, export_texcoords=True, export_attributes=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                              export_active_vertex_color_when_no_material=True,
                              export_materials='EXPORT', export_animations=False)
    print('EXPORTED', name, os.path.getsize(path) // 1024, 'KB')


# ---------------------------------------------------------------------------------------------
# Tree skeleton
# ---------------------------------------------------------------------------------------------
def rand_perp(d, rnd):
    r = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
    p = d.cross(r)
    return p.normalized() if p.length > 1e-4 else Vector((1, 0, 0))


def grow(P, rnd, start, direction, length, radius, level, out, height):
    segs = P['segs'][min(level, len(P['segs']) - 1)]
    pts, radii = [start.copy()], [radius]
    d = direction.normalized()
    p = start.copy()
    step = length / segs
    for i in range(segs):
        wob = P['wobble'][min(level, len(P['wobble']) - 1)]
        d = (d + rand_perp(d, rnd) * wob + UP * P['tropism'][min(level, len(P['tropism']) - 1)]).normalized()
        p = p + d * step
        t = (i + 1) / segs
        pts.append(p.copy())
        radii.append(radius * (1 - t * P['taper']) if level > 0 else radius * (1 - t * P['trunk_taper']))
    if level == 0:
        radii[0] *= P.get('flare', 1.5)
        radii[1] *= 1.0 + (P.get('flare', 1.5) - 1) * 0.3
    out['branches'].append((pts, radii, level))
    if level >= P['levels']:
        out['tips'].append((pts[-1].copy(), d.copy(), level))
        for i in range(1, len(pts)):
            out['twigs'].append((pts[i].copy(), (pts[i] - pts[i - 1]).normalized()))
        return
    nchild = P['children'][level]
    lo = P['child_start'][level]
    for c in range(nchild):
        t = lo + (1 - lo) * (c + rnd.uniform(0.2, 0.8)) / nchild
        fi = t * segs
        i0 = min(int(fi), segs - 1)
        fr = fi - i0
        sp = pts[i0].lerp(pts[i0 + 1], fr)
        pd = (pts[i0 + 1] - pts[i0]).normalized()
        az = c * 2.399963 + rnd.uniform(-0.4, 0.4)  # golden angle keeps branches spread around the trunk
        perp = rand_perp(pd, random.Random(level * 7 + 1))
        perp = Quaternion(pd, az) @ perp
        ang = math.radians(P['angle'][level] + rnd.uniform(-10, 10))
        cd = (pd * math.cos(ang) + perp * math.sin(ang)).normalized()
        cr = (radii[i0] * (1 - fr) + radii[i0 + 1] * fr) * P['child_radius']
        cl = length * P['child_len'][level] * rnd.uniform(0.8, 1.15) * (1.0 - 0.35 * t if level == 0 else 1.0)
        grow(P, rnd, sp, cd, cl, cr, level + 1, out, height)
    if P.get('leader', True):
        out['tips'].append((pts[-1].copy(), d.copy(), level))


def skeleton(P, seed):
    rnd = random.Random(seed)
    out = {'branches': [], 'tips': [], 'twigs': []}
    grow(P, rnd, Vector((0, 0, 0)), Vector((rnd.uniform(-.05, .05), rnd.uniform(-.05, .05), 1)), P['height'], P['radius'], 0, out, P['height'])
    return out


def add_branches(mb, sk, height, m='bark', min_r=0.0, k0=9):
    for pts, radii, level in sk['branches']:
        if max(radii) < min_r:
            continue
        k = max(4, k0 - level * 2)
        sway = [min(1.0, (p.z / height) ** 2 * (0.4 + 0.3 * level)) for p in pts]
        mb.tube(pts, radii, m, k=k, sway=sway)


def canopy_centre(points):
    c = Vector((0, 0, 0))
    for p in points:
        c += p
    return c / max(1, len(points))


PUFFY = dict(height=4.6, radius=0.34, trunk_taper=0.55, taper=0.75, flare=1.7, levels=2, segs=[7, 5, 4], wobble=[0.10, 0.22, 0.3],
             tropism=[0.06, 0.10, 0.05], children=[6, 3], child_start=[0.45, 0.35], angle=[58, 45], child_radius=0.55,
             child_len=[0.62, 0.6])
ERD = dict(height=9.0, radius=0.42, trunk_taper=0.6, taper=0.8, flare=2.0, levels=3, segs=[10, 6, 5, 4], wobble=[0.07, 0.2, 0.3, 0.35],
           tropism=[0.05, 0.12, 0.10, 0.04], children=[9, 4, 3], child_start=[0.4, 0.3, 0.3], angle=[62, 48, 42], child_radius=0.5,
           child_len=[0.55, 0.55, 0.6])
SAPLING = dict(height=2.6, radius=0.05, trunk_taper=0.75, taper=0.9, flare=1.4, levels=2, segs=[9, 6, 5], wobble=[0.16, 0.3, 0.35],
               tropism=[0.05, 0.16, 0.12], children=[6, 3], child_start=[0.3, 0.3], angle=[40, 38], child_radius=0.6,
               child_len=[0.6, 0.55])


def puffy_canopy(mb, centres, rnd, blob_r, cards_per, card_size, squash=0.8):
    cc = canopy_centre(centres)
    far = max((c - cc).length for c in centres) + blob_r
    for c in centres:
        r = blob_r * rnd.uniform(0.8, 1.25)
        for _ in range(cards_per):
            # points on a sphere, biased to the upper / outer half where they are visible
            n = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1) + 0.35)).normalized()
            p = c + Vector((n.x * r, n.y * r, n.z * r * squash))
            outward = (p - cc).normalized()
            soft = (n * 0.55 + outward * 0.45 + UP * 0.15).normalized()
            occ = min(1.0, max(0.0, ((p - cc).length / far) * 0.75 + 0.25 * (n.z * 0.5 + 0.5)))
            sway = min(1.0, 0.5 + 0.5 * (p - cc).length / far)
            face_n = (n + rand_perp(n, rnd) * 0.5).normalized()
            mb.card(p, face_n, card_size * rnd.uniform(0.8, 1.25), soft, (occ, rnd.random(), sway, 1), rnd=rnd)


def make_puffy_tree(name, seed, P=PUFFY, blob_r=0.95, cards=34, card=1.25):
    reset()
    rnd = random.Random(seed)
    sk = skeleton(P, seed)
    mb = MB()
    add_branches(mb, sk, P['height'] * 1.4)
    centres = [t[0] for t in sk['tips']]
    puffy_canopy(mb, centres, rnd, blob_r, cards, card)
    mb.build(name)
    export(name)


def make_bush(name, seed, n=5, spread=0.7, blob_r=0.55, cards=30, card=0.8):
    reset()
    rnd = random.Random(seed)
    mb = MB()
    centres = [Vector((rnd.uniform(-spread, spread), rnd.uniform(-spread, spread), blob_r * rnd.uniform(0.6, 1.2))) for _ in range(n)]
    for c in centres:  # a few twigs so the bush is not floating when seen from below
        mb.tube([Vector((c.x * 0.2, c.y * 0.2, 0)), c * 0.6 + Vector((0, 0, 0.1)), c], [0.035, 0.025, 0.008], k=4, sway=[0, 0.3, 0.6])
    puffy_canopy(mb, centres, rnd, blob_r, cards, card, squash=0.75)
    mb.build(name)
    export(name)


def make_erdtree(name, seed):
    """Minor-Erdtree silhouette: tall bare trunk, wide flat-topped spreading crown of small cards."""
    reset()
    rnd = random.Random(seed)
    sk = skeleton(ERD, seed)
    mb = MB()
    add_branches(mb, sk, ERD['height'] * 1.5, min_r=0.012)
    pts = [t[0] for t in sk['twigs']]
    cc = canopy_centre(pts)
    far = max((p - cc).length for p in pts)
    for p, d in sk['twigs']:
        for _ in range(3):
            q = p + Vector((rnd.gauss(0, .28), rnd.gauss(0, .28), rnd.gauss(0, .22)))
            outward = (q - cc).normalized()
            soft = (outward * 0.7 + UP * 0.45).normalized()
            occ = min(1.0, max(0.0, (q - cc).length / far * 0.8 + 0.2 * (outward.z * 0.5 + 0.5)))
            mb.card(q, (outward + rand_perp(outward, rnd) * 0.8).normalized(), rnd.uniform(0.55, 0.9), soft,
                    (occ, rnd.random(), min(1.0, 0.5 + 0.5 * occ), 1), rnd=rnd)
    mb.build(name)
    export(name)


def make_sapling(name, seed):
    """Bare luminous sapling (the golden seed sapling in the Altus reference): branches only, material 'glow'."""
    reset()
    sk = skeleton(SAPLING, seed)
    mb = MB()
    add_branches(mb, sk, SAPLING['height'] * 1.2, m='glow', k0=6)
    mb.build(name)
    export(name)


def make_conifer(name, seed, height=9.0):
    reset()
    rnd = random.Random(seed)
    mb = MB()
    n = 12
    pts = [Vector((rnd.uniform(-.03, .03) * i, rnd.uniform(-.03, .03) * i, height * i / n)) for i in range(n + 1)]
    radii = [0.26 * (1 - i / n) + 0.015 for i in range(n + 1)]
    radii[0] *= 1.5
    mb.tube(pts, radii, k=7, sway=[(i / n) ** 2 * 0.5 for i in range(n + 1)])
    whorls = 15
    for w in range(whorls):
        t = 0.16 + 0.84 * w / (whorls - 1)
        z = height * t
        reach = (1 - t) * 2.6 + 0.35
        cnt = max(4, int(9 - 5 * t))
        for b in range(cnt):
            az = b / cnt * math.tau + w * 0.9 + rnd.uniform(-.2, .2)
            out = Vector((math.cos(az), math.sin(az), 0))
            droop = rnd.uniform(0.25, 0.5) - 0.5 * t
            d = (out - UP * droop).normalized()
            # a branch is one long card (pine_branch.png runs root->tip along +V) plus a crossed copy
            side = d.cross(UP).normalized()
            up2 = side.cross(d).normalized()
            base = Vector((0, 0, z))
            L = reach * rnd.uniform(0.85, 1.15)
            W = L * 0.55
            soft = (out * 0.8 + UP * 0.6).normalized()
            occ = 0.35 + 0.65 * rnd.random()
            for tilt in (0.0, 1.2):
                s2 = (side * math.cos(tilt) + up2 * math.sin(tilt)).normalized()
                c = base + d * L * 0.5
                col0 = (0.25, rnd.random(), t * 0.4, 1)
                col1 = (occ, rnd.random(), min(1.0, t * 0.4 + 0.6), 1)
                ids = [mb.vert(base - s2 * W * 0.5, soft, (0, 0), col0, c), mb.vert(base + s2 * W * 0.5, soft, (1, 0), col0, c),
                       mb.vert(base + d * L + s2 * W * 0.5 - UP * 0.15 * L, soft, (1, 1), col1, c),
                       mb.vert(base + d * L - s2 * W * 0.5 - UP * 0.15 * L, soft, (0, 1), col1, c)]
                mb.face(ids, 'leaves')
    mb.build(name)
    export(name)


# ---------------------------------------------------------------------------------------------
# Flowers / ground plants (material "vcol": colour in COLOR_0.rgb, sway weight in alpha)
# ---------------------------------------------------------------------------------------------
def petal(mb, base, out_dir, up_tilt, length, width, col_in, col_out, curl=0.25, rows=3, h0=1.0, tip=0.35):
    side = out_dir.cross(UP).normalized()
    grid = []
    for r in range(rows + 1):
        t = r / rows
        w = width * (math.sin(math.pi * (0.12 + 0.88 * t) ** 0.8) * (1 - tip * t) + 0.04)
        rise = math.sin(up_tilt) * t - curl * t * t
        c = base + (out_dir * math.cos(up_tilt) * t + UP * rise) * length
        col = tuple(col_in[i] * (1 - t) + col_out[i] * t for i in range(3)) + (h0,)
        n = (UP * math.cos(up_tilt) - out_dir * math.sin(up_tilt) + UP * 0.6).normalized()
        grid.append([mb.vert(c - side * w, (n - side * 0.4).normalized(), (0, t), col),
                     mb.vert(c + UP * (-0.08 * w), n, (0.5, t), col),
                     mb.vert(c + side * w, (n + side * 0.4).normalized(), (1, t), col)])
    for r in range(rows):
        for j in range(2):
            mb.face([grid[r][j], grid[r][j + 1], grid[r + 1][j + 1], grid[r + 1][j]], 'vcol')


def stem(mb, base, top, r, col, bend=0.08, k=4, segs=4, rnd=random):
    off = Vector((rnd.uniform(-bend, bend), rnd.uniform(-bend, bend), 0))
    pts, sw = [], []
    for i in range(segs + 1):
        t = i / segs
        pts.append(base.lerp(top, t) + off * math.sin(math.pi * t))
        sw.append(t * t)
    # sway weight goes in alpha for vcol geometry
    tang_col = col
    start = len(mb.v)
    mb.tube(pts, [r * (1 - 0.4 * i / segs) for i in range(segs + 1)], 'vcol', k=k, col=tang_col, cap=False)
    per = k + 1
    for i in range(segs + 1):
        for j in range(per):
            c = mb.c[start + i * per + j]
            mb.c[start + i * per + j] = (c[0], c[1], c[2], sw[i])
    return pts[-1]


def blade_leaf(mb, base, d, length, width, col, lift=0.6, rows=3):
    side = d.cross(UP).normalized()
    prev = None
    for r in range(rows + 1):
        t = r / rows
        c = base + d * length * t + UP * length * (lift * t - 0.5 * t * t)
        w = width * math.sin(math.pi * (0.1 + 0.9 * t) ** 0.7) * (1 - 0.5 * t)
        cc = (col[0] * (0.8 + 0.3 * t), col[1] * (0.8 + 0.3 * t), col[2] * (0.8 + 0.3 * t), (c.z / max(0.01, (base.z + length))) ** 2)
        cur = [mb.vert(c - side * w, UP, (0, t), cc), mb.vert(c + side * w, UP, (1, t), cc)]
        if prev:
            mb.face([prev[0], prev[1], cur[1], cur[0]], 'vcol')
        prev = cur


G_STEM = (0.25, 0.5, 0.16, 1)
G_LEAF = (0.3, 0.62, 0.2, 1)


def make_flower(name, kind, seed, n=1):
    reset()
    rnd = random.Random(seed)
    mb = MB()
    for i in range(n):
        ox = Vector((rnd.uniform(-.16, .16), rnd.uniform(-.16, .16), 0)) if n > 1 else Vector((0, 0, 0))
        h = {'windflower': 0.34, 'star': 0.22, 'poppy': 0.42, 'lily': 0.5}[kind] * rnd.uniform(0.8, 1.15)
        top = stem(mb, ox, ox + Vector((rnd.uniform(-.04, .04), rnd.uniform(-.04, .04), h)), 0.008, G_STEM, rnd=rnd)
        for l in range(3):
            az = rnd.uniform(0, math.tau)
            blade_leaf(mb, ox + Vector((0, 0, 0.01)), Vector((math.cos(az), math.sin(az), 0)), h * rnd.uniform(0.5, 0.8), 0.022, G_LEAF)
        if kind == 'windflower':  # five broad white petals, yellow eye (Genshin meadow flower read)
            for p in range(5):
                az = p / 5 * math.tau + rnd.uniform(-.1, .1)
                petal(mb, top, Vector((math.cos(az), math.sin(az), 0)), 0.35, 0.075, 0.034, (1.0, 0.97, 0.85), (1, 1, 1), curl=0.2)
            disc(mb, top + UP * 0.006, 0.014, (1.0, 0.78, 0.1, 1))
        elif kind == 'star':  # six thin gold rays, low to the ground (Altus gold carpet)
            for p in range(6):
                az = p / 6 * math.tau + rnd.uniform(-.1, .1)
                petal(mb, top, Vector((math.cos(az), math.sin(az), 0)), 0.25, 0.085, 0.017, (1.0, 0.62, 0.05), (1.0, 0.9, 0.3), curl=0.1, tip=0.8)
            disc(mb, top + UP * 0.004, 0.009, (0.75, 0.35, 0.02, 1))
        elif kind == 'poppy':  # four cupped red petals
            for p in range(4):
                az = p / 4 * math.tau + rnd.uniform(-.15, .15)
                petal(mb, top, Vector((math.cos(az), math.sin(az), 0)), 0.95, 0.07, 0.05, (0.75, 0.05, 0.04), (1.0, 0.2, 0.12), curl=-0.1, tip=0.1)
            disc(mb, top + UP * 0.01, 0.012, (0.12, 0.08, 0.1, 1))
        elif kind == 'lily':  # drooping luminous bell, material glow for the petals
            for p in range(6):
                az = p / 6 * math.tau
                petal(mb, top, Vector((math.cos(az), math.sin(az), 0)), -0.9, 0.11, 0.03, (0.55, 0.85, 1.0), (0.9, 1.0, 1.0), curl=-0.55, tip=0.6)
            disc(mb, top - UP * 0.02, 0.012, (1.0, 1.0, 0.8, 1))
    mb.build(name)
    export(name)


def disc(mb, c, r, col, k=7):
    cc = (col[0], col[1], col[2], 1.0)
    ctr = mb.vert(c + UP * r * 0.5, UP, (0.5, 0.5), cc)
    ring = [mb.vert(c + Vector((math.cos(j / k * math.tau), math.sin(j / k * math.tau), 0)) * r, UP, (0.5, 0.5), cc) for j in range(k)]
    for j in range(k):
        mb.face([ctr, ring[j], ring[(j + 1) % k]], 'vcol')


def make_grass_tuft(name, seed, blades=9, h=0.55):
    """Blade clump for instancing. UV.y = height fraction (the grass shader bends by it)."""
    reset()
    rnd = random.Random(seed)
    mb = MB()
    for b in range(blades):
        az = rnd.uniform(0, math.tau)
        d = Vector((math.cos(az), math.sin(az), 0))
        side = Vector((-d.y, d.x, 0))
        base = d * rnd.uniform(0, 0.09)
        H = h * rnd.uniform(0.55, 1.0)
        lean = rnd.uniform(0.05, 0.35)
        w = rnd.uniform(0.018, 0.03)
        segs = 4
        prev = None
        for s in range(segs + 1):
            t = s / segs
            c = base + UP * H * t + d * H * lean * t * t
            ww = w * (1 - t) ** 0.8
            n = (d * -0.3 + UP).normalized()
            if s == segs:
                tip = mb.vert(c, n, (0.5, 1), (1, rnd.random(), t, 1))
                mb.face([prev[0], prev[1], tip], 'vcol')
            else:
                cur = [mb.vert(c - side * ww, n, (0, t), (1, 0.5, t, 1)), mb.vert(c + side * ww, n, (1, t), (1, 0.5, t, 1))]
                if prev:
                    mb.face([prev[0], prev[1], cur[1], cur[0]], 'vcol')
                prev = cur
    mb.build(name)
    export(name)


def make_fern(name, seed, fronds=11, length=0.9):
    reset()
    rnd = random.Random(seed)
    mb = MB()
    for f in range(fronds):
        az = f / fronds * math.tau + rnd.uniform(-.25, .25)
        d = Vector((math.cos(az), math.sin(az), 0))
        side = Vector((-d.y, d.x, 0))
        L = length * rnd.uniform(0.7, 1.1)
        lift = rnd.uniform(0.9, 1.5)
        n = 14
        spine = []
        for i in range(n + 1):
            t = i / n
            spine.append(d * L * t * 0.85 + UP * L * (lift * t - 1.05 * t * t) * 0.8)
        mb.tube(spine, [0.008 * (1 - 0.8 * i / n) for i in range(n + 1)], 'vcol', k=3,
                col=(0.2, 0.42, 0.12, 0), cap=False)
        for i in range(1, n):
            t = i / n
            pl = L * 0.26 * math.sin(math.pi * t ** 0.75) + 0.01
            pw = L * 0.035
            fwd = (spine[i + 1] - spine[i - 1]).normalized()
            g = 0.55 + 0.35 * t + rnd.uniform(-.05, .05)
            for sgn in (-1, 1):
                o = (side * sgn + fwd * 0.45).normalized()
                tipp = spine[i] + o * pl - UP * pl * 0.25
                sw = min(1.0, t * t + 0.2)
                cols = [(0.16, g * 0.8, 0.10, sw), (0.3, g, 0.14, sw), (0.42, g * 1.1, 0.18, sw), (0.3, g, 0.14, sw)]
                mb.poly([spine[i] - fwd * pw * 0.3, spine[i] + o * pl * 0.5 - fwd * pw, tipp, spine[i] + o * pl * 0.5 + fwd * pw],
                        (UP + o * 0.3).normalized(), None, cols=cols)
    mb.build(name)
    export(name)


# ---------------------------------------------------------------------------------------------
# Vines
# ---------------------------------------------------------------------------------------------
def ivy_leaf(mb, base, normal, down, size, rnd):
    n = normal.normalized()
    d = (down - n * down.dot(n)).normalized()
    s = n.cross(d).normalized()
    # five-lobed ivy outline in (side, down) space
    outline = [(0, 0), (-0.42, 0.12), (-0.5, 0.48), (-0.24, 0.52), (-0.2, 0.82), (0, 1.0), (0.2, 0.82), (0.24, 0.52), (0.5, 0.48), (0.42, 0.12)]
    g = rnd.uniform(0.38, 0.62)
    red = rnd.random() < 0.08
    base_col = (0.5, 0.16, 0.08) if red else (0.10 + 0.12 * rnd.random(), g, 0.10)
    lift = n * size * 0.18
    centre = mb.vert(base + d * size * 0.45 + lift, n, (0.5, 0.5), (base_col[0] * 1.25, base_col[1] * 1.25, base_col[2] * 1.2, 0.6))
    ring = [mb.vert(base + s * x * size + d * y * size + lift * (0.3 if i else 0) - n * abs(x) * size * 0.15, (n + s * x * 0.5).normalized(), (0.5 + x, y),
                    (base_col[0], base_col[1] * (0.85 + 0.2 * y), base_col[2], y)) for i, (x, y) in enumerate(outline)]
    for j in range(len(ring)):
        mb.face([centre, ring[j], ring[(j + 1) % len(ring)]], 'vcol')


def make_ivy_pillar(name, seed, R=0.45, H=6.0):
    reset()
    rnd = random.Random(seed)
    mb = MB()
    # proxy pillar
    k = 20
    rings = []
    for z in (0, H):
        rings.append([mb.vert((math.cos(j / k * math.tau) * R, math.sin(j / k * math.tau) * R, z),
                              (math.cos(j / k * math.tau), math.sin(j / k * math.tau), 0), (j / k * 3, z * 0.5), (1, 1, 1, 0)) for j in range(k + 1)])
    for j in range(k):
        mb.face([rings[0][j], rings[0][j + 1], rings[1][j + 1], rings[1][j]], 'stone')
    capc = mb.vert((0, 0, H), UP, (0.5, 0.5), (1, 1, 1, 0))
    for j in range(k):
        mb.face([capc, mb.vert(mb.v[rings[1][j]], UP, (0, 0), (1, 1, 1, 0)), mb.vert(mb.v[rings[1][j + 1]], UP, (0, 0), (1, 1, 1, 0))], 'stone')

    def surf(theta, z, lift=0.02):
        return Vector((math.cos(theta) * (R + lift), math.sin(theta) * (R + lift), z))

    def runner(theta, z, dth, dz, steps, r0, depth):
        pts = []
        for i in range(steps):
            pts.append(surf(theta, z))
            dth += rnd.uniform(-0.09, 0.09)
            dth *= 0.92
            theta += dth
            z += dz * rnd.uniform(0.6, 1.3)
            if z > H - 0.05 or z < 0.02:
                break
            nrm = Vector((math.cos(theta), math.sin(theta), 0))
            if i % 2 == 0 or rnd.random() < 0.6:
                ivy_leaf(mb, surf(theta + rnd.uniform(-.25, .25) / 1.0 * 0.3, z + rnd.uniform(-.05, .05), 0.035),
                         (nrm + Vector((rnd.uniform(-.3, .3), rnd.uniform(-.3, .3), rnd.uniform(0.1, 0.5)))).normalized(),
                         Vector((rnd.uniform(-.5, .5), rnd.uniform(-.5, .5), -1)), rnd.uniform(0.11, 0.2) * (1.0 - 0.2 * depth), rnd)
            if depth < 2 and rnd.random() < 0.09:
                runner(theta, z, rnd.choice([-1, 1]) * rnd.uniform(0.08, 0.2), dz * 0.7, int(steps * 0.5), r0 * 0.6, depth + 1)
        if len(pts) > 2:
            mb.tube(pts, [r0 * (1 - 0.7 * i / len(pts)) for i in range(len(pts))], 'bark', k=4, sway=[0] * len(pts), vscale=1.0)

    for s in range(7):
        runner(s / 7 * math.tau + rnd.uniform(-.3, .3), 0.02, rnd.uniform(-.06, .06), 0.085, int(rnd.uniform(40, 75)), 0.022, 0)
    # hanging strands from the capital
    for s in range(9):
        th = rnd.uniform(0, math.tau)
        L = rnd.uniform(0.8, 2.4)
        pts = []
        n = 12
        out = Vector((math.cos(th), math.sin(th), 0))
        for i in range(n + 1):
            t = i / n
            pts.append(surf(th, H - 0.05, 0.03) + out * (0.25 * math.sin(t * 1.6)) - UP * L * t)
        mb.tube(pts, [0.012 * (1 - 0.6 * i / n) for i in range(n + 1)], 'bark', k=3, sway=[(i / n) ** 1.5 for i in range(n + 1)], vscale=1.0)
        for i in range(1, n + 1):
            for _ in range(2):
                start = len(mb.v)
                ivy_leaf(mb, pts[i] + Vector((rnd.uniform(-.04, .04), rnd.uniform(-.04, .04), 0)),
                         (out + Vector((rnd.uniform(-.8, .8), rnd.uniform(-.8, .8), 0.2))).normalized(), Vector((0, 0, -1)), rnd.uniform(0.09, 0.15), rnd)
                for vi in range(start, len(mb.v)):  # hanging leaves swing with the strand
                    c = mb.c[vi]
                    mb.c[vi] = (c[0], c[1], c[2], min(1.0, (i / n) ** 1.5 + 0.25))
    mb.build(name)
    export(name)


def make_wisteria(name, seed, span=5.0, height=3.2):
    """Flowering hanging vine on a proxy beam: twisting woody stem + racemes of blossom cards."""
    reset()
    rnd = random.Random(seed)
    mb = MB()
    # proxy beam + two posts
    def box(a, b):
        x0, y0, z0 = a; x1, y1, z1 = b
        quads = [((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (0, -1, 0)), ((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (0, 1, 0)),
                 ((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (-1, 0, 0)), ((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), (1, 0, 0)),
                 ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (0, 0, 1)), ((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0), (0, 0, -1))]
        for q in quads:
            mb.face([mb.vert(p, q[4], (0, 0), (1, 1, 1, 0)) for p in q[:4]], 'stone')
    box((-span / 2, -0.12, height), (span / 2, 0.12, height + 0.22))
    box((-span / 2, -0.12, 0), (-span / 2 + 0.24, 0.12, height))
    box((span / 2 - 0.24, -0.12, 0), (span / 2, 0.12, height))
    # woody stem climbing the left post and running along the beam
    pts = []
    for i in range(40):
        t = i / 39
        if t < 0.4:
            z = t / 0.4 * (height + 0.25)
            a = z * 3.0
            pts.append(Vector((-span / 2 + 0.12 + math.cos(a) * 0.2, math.sin(a) * 0.2, z)))
        else:
            x = -span / 2 + 0.12 + (t - 0.4) / 0.6 * (span - 0.4)
            a = x * 2.5
            pts.append(Vector((x, math.sin(a) * 0.17, height + 0.11 + math.cos(a) * 0.17 + 0.06)))
    mb.tube(pts, [0.07 * (1 - 0.6 * i / 39) for i in range(40)], 'bark', k=6, sway=[0] * 40)
    for i in range(46):
        x = rnd.uniform(-span / 2 + 0.2, span / 2 - 0.2)
        y = rnd.uniform(-0.3, 0.3)
        L = rnd.uniform(0.5, 1.5)
        top = Vector((x, y, height + rnd.uniform(-0.02, 0.1)))
        n = 7
        for j in range(n):
            t = (j + 0.5) / n
            c = top - UP * L * t
            size = (0.42 * (1 - t) + 0.12) * rnd.uniform(0.85, 1.15)
            soft = Vector((rnd.uniform(-.5, .5), rnd.uniform(-.5, .5), 0.6)).normalized()
            # r: occlusion, g: random, b: sway (tips swing most)
            mb.card(c, Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.2)).normalized(), size, soft,
                    (0.35 + 0.65 * (1 - t) * rnd.uniform(0.7, 1), rnd.random(), 0.15 + 0.85 * t, 1), m='blossom', rnd=rnd)
    for i in range(30):  # leaf clumps on top of the beam
        x = rnd.uniform(-span / 2, span / 2)
        c = Vector((x, rnd.uniform(-.25, .25), height + 0.3 + rnd.uniform(0, .15)))
        mb.card(c, Vector((rnd.uniform(-.6, .6), rnd.uniform(-.6, .6), 1)).normalized(), rnd.uniform(0.5, 0.8),
                Vector((rnd.uniform(-.3, .3), rnd.uniform(-.3, .3), 1)).normalized(), (0.6 + 0.4 * rnd.random(), rnd.random(), 0.3, 1), rnd=rnd)
    mb.build(name)
    export(name)


make_puffy_tree('tree_puffy_a', 3)
make_puffy_tree('tree_puffy_b', 11, P=dict(PUFFY, height=5.6, children=[7, 3], angle=[50, 42]), blob_r=0.85, cards=30, card=1.15)
make_erdtree('tree_erd', 5)
make_sapling('sapling_glow', 2)
make_conifer('tree_conifer', 4)
make_bush('bush_a', 1)
make_bush('bush_b', 9, n=8, spread=1.1, blob_r=0.5, cards=26, card=0.7)
make_flower('flower_windflower', 'windflower', 1, n=3)
make_flower('flower_star', 'star', 2, n=5)
make_flower('flower_poppy', 'poppy', 3, n=2)
make_flower('flower_lily', 'lily', 4, n=1)
make_grass_tuft('grass_tuft', 1)
make_fern('fern', 1)
make_ivy_pillar('vine_ivy_pillar', 1)
make_wisteria('vine_wisteria', 1)
print('ALL DONE')
