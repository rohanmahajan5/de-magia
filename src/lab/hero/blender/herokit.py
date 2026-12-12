"""In-house outfit kit: dresses a CC0 VRoid base body with garments built in Blender.

Three kinds of geometry, all skinned to the base armature:
  * skin pieces  - body surface cut along an iso-line of a scalar field and pushed outwards
                   (bodices, stockings, boots, belts); they inherit the body's skin weights
  * panels       - parametric cloth sheets (skirts, coat tails, sleeves, ribbons) weighted to new
                   spring-bone chains named S_<group>_<chain>_<segment>
  * trims / props - piping tubes along garment borders and lathe-turned ornaments
Textures are painted with numpy from signed distance fields, in body-UV space for skin pieces
and in metric (u, v) space for panels.
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector

TMP = os.environ.get('HERO_TMP', '/tmp/hero_tex')
os.makedirs(TMP, exist_ok=True)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


# ----------------------------------------------------------------------------- base
class Base:
    pass


def load_base(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    b = Base()
    b.arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    b.body = bpy.data.objects['Body']
    b.face = bpy.data.objects['Face']
    b.hair = bpy.data.objects.get('Hair001')
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY' or o.name == 'Icosphere':
            bpy.data.objects.remove(o)
    # strip the stock outfit
    me = b.body.data
    bm = bmesh.new(); bm.from_mesh(me)
    kill = [i for i, m in enumerate(me.materials) if 'CLOTH' in m.name]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in kill], context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(me); bm.free()
    # drop the stock skirt / sleeve spring bones
    bpy.context.view_layer.objects.active = b.arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = b.arm.data.edit_bones
    for e in [e for e in eb if e.name.startswith('J_Sec') and 'Bust' not in e.name]:
        eb.remove(e)
    bpy.ops.object.mode_set(mode='OBJECT')
    refresh(b)
    b.covered = np.zeros(len(me.vertices), bool)
    b.new_bones = []
    b.objects = []
    return b


def clean_skin(b, grow=3):
    """Paints out outfits that VRoid baked into the body skin texture (anything that is not skin
    coloured), filling the holes from the surrounding skin with a push-pull pyramid."""
    mat = next(m for m in b.body.data.materials if 'SKIN' in m.name)
    node = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and any(
        l.to_socket.name == 'Base Color' for l in n.outputs['Color'].links))
    img = node.image
    w, h = img.size
    px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rgb = px[..., :3]
    bad = (rgb[..., 2] > 0.86 * rgb[..., 0]) | (rgb[..., 0] < 0.45)
    for _ in range(grow):
        g = bad.copy()
        g[1:] |= bad[:-1]; g[:-1] |= bad[1:]; g[:, 1:] |= bad[:, :-1]; g[:, :-1] |= bad[:, 1:]
        bad = g
    wgt = (~bad).astype(np.float32)
    levels = [(rgb * wgt[..., None], wgt)]
    while levels[-1][0].shape[0] > 1:
        c, a = levels[-1]
        c = c.reshape(c.shape[0] // 2, 2, c.shape[1] // 2, 2, 3).sum((1, 3))
        a = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2).sum((1, 3))
        levels.append((c, a))
    c, a = levels[-1]
    fill = c / np.maximum(a, 1e-6)[..., None]
    for c, a in reversed(levels[:-1]):
        up = fill.repeat(2, 0).repeat(2, 1)
        k = np.clip(a, 0, 1)[..., None]
        fill = np.where(a[..., None] > 0, c / np.maximum(a, 1e-6)[..., None], up) * k + up * (1 - k)
    for _ in range(6):   # soften the blocky pull result inside the holes
        blur = (fill + np.roll(fill, 1, 0) + np.roll(fill, -1, 0) + np.roll(fill, 1, 1) + np.roll(fill, -1, 1)) / 5
        fill = np.where(bad[..., None], blur, fill)
    px[..., :3] = np.where(bad[..., None], fill, rgb)
    img.pixels.foreach_set(px.ravel()); img.update(); img.pack()


def tint_images(match, mul):
    """Multiply every image whose name contains `match` (hair recolour)."""
    for img in bpy.data.images:
        if match in img.name and 'nml' not in img.name and img.size[0]:
            px = np.empty(img.size[0] * img.size[1] * 4, np.float32); img.pixels.foreach_get(px)
            px = px.reshape(-1, 4); px[:, :3] *= np.asarray(mul, np.float32)
            img.pixels.foreach_set(px.ravel()); img.update(); img.pack()


def refresh(b):
    me = b.body.data
    n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get('co', co); b.co = co.reshape(n, 3)
    names = [g.name for g in b.body.vertex_groups]
    W = np.zeros((n, len(names)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    b.W = W / np.maximum(W.sum(1, keepdims=True), 1e-6)

    def grp(*subs):
        idx = [i for i, nm in enumerate(names) if any(s in nm for s in subs)]
        return b.W[:, idx].sum(1)
    fingers = ('Thumb', 'Index', 'Middle', 'Ring', 'Little')
    b.R = {
        'arm': grp('UpperArm', 'LowerArm', 'Hand', *fingers),
        'armL': grp('_L_UpperArm', '_L_LowerArm', '_L_Hand') + grp(*['_L_' + f for f in fingers]),
        'armR': grp('_R_UpperArm', '_R_LowerArm', '_R_Hand') + grp(*['_R_' + f for f in fingers]),
        'hand': grp('Hand', *fingers),
        'legL': grp('_L_UpperLeg', '_L_LowerLeg', '_L_Foot', '_L_Toe'),
        'legR': grp('_R_UpperLeg', '_R_LowerLeg', '_R_Foot', '_R_Toe'),
        'foot': grp('Foot', 'Toe'),
        'head': grp('Head', 'Neck'),
        'neck': grp('Neck'),
    }
    b.R['leg'] = b.R['legL'] + b.R['legR']
    b.J = {bn.name: np.array(b.arm.matrix_world @ bn.head_local) for bn in b.arm.data.bones}


def J(b, name):
    return b.J['J_Bip_' + name]


def link(b, obj):
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = b.arm
    m = obj.modifiers.new('Armature', 'ARMATURE'); m.object = b.arm
    b.objects.append(obj)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


# ----------------------------------------------------------------------------- materials
def new_image(name, arr, srgb=True):
    """arr: (h, w, 3|4) float 0..1, row 0 = bottom."""
    h, w, c = arr.shape
    if c == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), arr.dtype)], 2)
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    img.filepath_raw = os.path.join(TMP, name + '.png'); img.file_format = 'PNG'; img.save()
    if not srgb:
        img.colorspace_settings.name = 'Non-Color'
    return img


def make_mat(name, color=(1, 1, 1), img=None, orm=None, metallic=0.0, rough=0.75, alpha=False, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = rough
    if emission:
        p.inputs['Emission Color'].default_value = (*emission, 1)
        p.inputs['Emission Strength'].default_value = 1.0
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
        nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
        if alpha:
            nt.links.new(t.outputs['Alpha'], p.inputs['Alpha'])
            m.blend_method = 'CLIP'
    if orm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = orm
        s = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs['Color'], s.inputs['Color'])
        nt.links.new(s.outputs['Green'], p.inputs['Roughness'])
        nt.links.new(s.outputs['Blue'], p.inputs['Metallic'])
    m.use_backface_culling = True
    return m


# ----------------------------------------------------------------------------- skin pieces
def skin_piece(b, name, field, offset=0.004, mat=None, layer=0, hide=True, hide_margin=0.012):
    """Cut the body surface where field(co, R, b) > 0 and push it outwards by `offset`."""
    me = b.body.data
    f = np.asarray(field(b.co, b.R, b), np.float64).copy()
    f[f == 0] = 1e-7
    bm = bmesh.new(); bm.from_mesh(me)
    fl = bm.verts.layers.float.new('f')
    for v in bm.verts:
        v[fl] = f[v.index]
    skin = [i for i, m in enumerate(me.materials) if 'SKIN' in m.name]
    bmesh.ops.delete(bm, geom=[fa for fa in bm.faces if fa.material_index not in skin], context='FACES')
    for e in list(bm.edges):
        a, c = e.verts
        fa, fc = a[fl], c[fl]
        if (fa > 0) != (fc > 0):
            _, nv = bmesh.utils.edge_split(e, a, fa / (fa - fc))
            nv[fl] = 0.0; nv.tag = True
    for face in list(bm.faces):
        cut = [v for v in face.verts if v.tag]
        if len(cut) == 2:
            try:
                bmesh.utils.face_split(face, cut[0], cut[1])
            except Exception:
                pass
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[fl] < 0 and not v.tag], context='VERTS')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.normal_update()
    off = offset if callable(offset) else (lambda co, fv: offset)
    for v in bm.verts:
        v.co += v.normal * off(v.co, v[fl])
    uvl = bm.loops.layers.uv.active
    for face in bm.faces:
        face.material_index = 0
        for l in face.loops:
            l[uvl].uv.x = (l[uvl].uv.x + layer)
    nm = bpy.data.meshes.new(name)
    bm.to_mesh(nm); bm.free()
    obj = bpy.data.objects.new(name, nm)
    for g in b.body.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    nm.materials.append(mat)
    link(b, obj)
    if hide:
        b.covered |= f > hide_margin
    obj['layer'] = layer
    return obj


def finish_body(b):
    """Delete body faces completely hidden under opaque skin pieces."""
    me = b.body.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(b.covered[v.index] for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()


def border_loops(obj, where=None):
    """Ordered boundary vertex chains of a mesh: list of (indices, closed)."""
    me = obj.data
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    edges = [e for e in bm.edges if len(e.link_faces) == 1]
    if where:
        edges = [e for e in edges if all(where(np.array(v.co)) for v in e.verts)]
    adj = {}
    for e in edges:
        a, c = e.verts[0].index, e.verts[1].index
        adj.setdefault(a, []).append(c); adj.setdefault(c, []).append(a)
    seen = set(); loops = []
    starts = [v for v, n in adj.items() if len(n) == 1] + list(adj.keys())
    for s in starts:
        if s in seen:
            continue
        chain = [s]; seen.add(s)
        while True:
            nxt = [n for n in adj[chain[-1]] if n not in seen]
            if not nxt:
                break
            chain.append(nxt[0]); seen.add(nxt[0])
        closed = len(chain) > 2 and chain[0] in adj[chain[-1]]
        if len(chain) >= 3:
            loops.append((chain, closed))
    bm.free()
    return loops


def trim(b, name, src, mat, radius=0.004, where=None, flat=0.6, lift=0.5, sides=6, smooth=2, min_len=0.05, loops=None):
    """Piping tube along the borders of `src` (or explicit vertex chains), skinned like the border vertices."""
    me = src.data
    loops = loops if loops is not None else border_loops(src, where)
    bm = bmesh.new()
    dl = bm.verts.layers.deform.verify()
    count = 0
    for chain, closed in loops:
        P = np.array([me.vertices[i].co for i in chain])
        N = np.array([me.vertices[i].normal for i in chain])
        seg = np.linalg.norm(np.diff(P, axis=0), axis=1).sum()
        if seg < min_len:
            continue
        for _ in range(smooth):
            if closed:
                P = (np.roll(P, 1, 0) + 2 * P + np.roll(P, -1, 0)) / 4
            else:
                P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
        n = len(P)
        rings = []
        for i in range(n):
            a = P[(i - 1) % n] if (closed or i > 0) else P[i]
            c = P[(i + 1) % n] if (closed or i < n - 1) else P[i]
            t = c - a; t /= np.linalg.norm(t) + 1e-9
            nrm = N[i] - t * N[i].dot(t); nrm /= np.linalg.norm(nrm) + 1e-9
            bi = np.cross(t, nrm)
            ring = []
            for s in range(sides):
                ang = 2 * math.pi * s / sides
                p = P[i] + nrm * radius * (lift + flat * math.cos(ang)) + bi * radius * math.sin(ang)
                v = bm.verts.new(p)
                for g in me.vertices[chain[i]].groups:
                    v[dl][g.group] = g.weight
                ring.append(v)
            rings.append(ring)
        m = n if closed else n - 1
        for i in range(m):
            r0, r1 = rings[i], rings[(i + 1) % n]
            for s in range(sides):
                bm.faces.new((r0[s], r0[(s + 1) % sides], r1[(s + 1) % sides], r1[s]))
        count += 1
    nm = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(nm); bm.free()
    obj = bpy.data.objects.new(name, nm)
    for g in src.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    nm.materials.append(mat)
    return link(b, obj)


def panel_trim(b, name, obj, mat, radius=0.005, sides='lbr', **kw):
    """Piping along the edges of a panel: l/r side edges, b hem, t top."""
    rows, nu = obj['grid']
    closed = bool(obj.get('closed'))
    idx = lambda j, i: j * nu + i
    loops = []
    if closed:
        if 'b' in sides:
            loops.append(([idx(rows - 1, i) for i in range(nu)], True))
        if 't' in sides:
            loops.append(([idx(0, i) for i in range(nu)], True))
    else:
        chain = []
        if 'l' in sides:
            chain += [idx(j, 0) for j in range(rows)]
        if 'b' in sides:
            chain += [idx(rows - 1, i) for i in range(nu)]
        if 'r' in sides:
            chain += [idx(j, nu - 1) for j in range(rows - 1, -1, -1)]
        chain = [c for k, c in enumerate(chain) if k == 0 or c != chain[k - 1]]
        loops.append((chain, False))
        if 't' in sides:
            loops.append(([idx(0, i) for i in range(nu)], False))
    return trim(b, name, obj, mat, radius, loops=loops, **kw)


def body_env(b, z_lo, z_hi, step=0.03, cx=0.0, cy=0.0):
    """Body radius as a function of (theta, z) between two heights (legs included)."""
    zs = np.arange(z_lo, z_hi + 1e-6, step)
    fns = [ring_radius(b, z, cx, cy, band=step * 0.6) for z in zs]

    def env(theta, z):
        t = np.clip((z - z_lo) / step, 0, len(zs) - 1)
        i0 = int(math.floor(t)); i1 = min(i0 + 1, len(zs) - 1)
        return float(fns[i0](theta) * (1 - (t - i0)) + fns[i1](theta) * (t - i0))
    return env


# ----------------------------------------------------------------------------- body measurements
def ring_radius(b, z, cx=0.0, cy=0.0, n=72, band=0.02, region=None):
    """Body radius around (cx, cy) at height z, as a function of angle (0 = front +Y, + towards -X)."""
    co = b.co
    base = b.R['arm'] < 0.3
    if region is not None:
        base &= region
    m = (np.abs(co[:, 2] - z) < band) & base
    while m.sum() < 24:
        band *= 1.4
        m = (np.abs(co[:, 2] - z) < band) & base
    p = co[m]
    ang = np.arctan2(-(p[:, 0] - cx), p[:, 1] - cy)
    rad = np.hypot(p[:, 0] - cx, p[:, 1] - cy)
    bins = ((ang + math.pi) / (2 * math.pi) * n).astype(int) % n
    r = np.zeros(n)
    for i in range(n):
        s = rad[bins == i]
        r[i] = s.max() if len(s) else np.nan
    # fill gaps, then smooth
    idx = np.arange(n); ok = ~np.isnan(r)
    r = np.interp(idx, idx[ok], r[ok], period=n)
    for _ in range(3):
        r = np.maximum(r, (np.roll(r, 1) + r + np.roll(r, -1)) / 3)

    def fn(theta):
        t = ((np.asarray(theta) + math.pi) / (2 * math.pi) * n - 0.5) % n
        i0 = np.floor(t).astype(int) % n
        fr = t - np.floor(t)
        return r[i0] * (1 - fr) + r[(i0 + 1) % n] * fr
    return fn


# ----------------------------------------------------------------------------- panels
class Atlas:
    """Shelf packer + painter for panel textures."""

    def __init__(self, name, size=2048, ppm=1100):
        self.name, self.size, self.ppm = name, size, ppm
        self.rgb = np.zeros((size, size, 3), np.float32)
        self.orm = np.zeros((size, size, 3), np.float32); self.orm[..., 1] = 0.8
        self.x = self.y = self.rowh = 4

    def alloc(self, w_m, h_m, paint, ppm=None):
        ppm = ppm or self.ppm
        w = max(8, int(w_m * ppm)); h = max(8, int(h_m * ppm))
        sc = min(1.0, (self.size - 8) / w, (self.size - 8) / h)
        w, h = int(w * sc), int(h * sc)
        if self.x + w + 4 > self.size:
            self.x = 4; self.y += self.rowh + 8; self.rowh = 0
        assert self.y + h + 4 <= self.size, 'atlas full: ' + self.name
        x0, y0 = self.x, self.y
        self.x += w + 8; self.rowh = max(self.rowh, h)
        X, Y = np.meshgrid((np.arange(w) + 0.5) / w * w_m, (np.arange(h) + 0.5) / h * h_m)
        res = paint(X, Y, w_m, h_m)
        rgb, metal = res if isinstance(res, tuple) else (res, None)
        # pad by 3px so bilinear filtering never bleeds black
        pad = 3
        ys = np.clip(np.arange(-pad, h + pad), 0, h - 1); xs = np.clip(np.arange(-pad, w + pad), 0, w - 1)
        self.rgb[y0 - pad:y0 + h + pad, x0 - pad:x0 + w + pad] = rgb[np.ix_(ys, xs)]
        if metal is not None:
            mm = metal[np.ix_(ys, xs)]
            self.orm[y0 - pad:y0 + h + pad, x0 - pad:x0 + w + pad, 2] = mm
            self.orm[y0 - pad:y0 + h + pad, x0 - pad:x0 + w + pad, 1] = 0.8 - 0.45 * mm
        s = self.size
        # uv rect; Y (down the garment) grows with image row
        return (x0 / s, y0 / s, w / s, h / s)

    def material(self):
        img = new_image(self.name + '_col', self.rgb)
        orm = new_image(self.name + '_orm', self.orm, srgb=False)
        return img, orm


def add_chain(b, name, pts, parent):
    """Create a spring chain; pts are joint positions (n+1 points -> n bones)."""
    b.new_bones.append((name, [tuple(p) for p in pts], parent))
    return [f'{name}_{k}' for k in range(len(pts) - 1)]


def commit_bones(b):
    bpy.context.view_layer.objects.active = b.arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = b.arm.data.edit_bones
    for name, pts, parent in b.new_bones:
        prev = eb[parent]
        for k in range(len(pts) - 1):
            e = eb.new(f'{name}_{k}')
            e.head = pts[k]; e.tail = pts[k + 1]
            e.parent = prev; e.use_connect = False
            prev = e
    bpy.ops.object.mode_set(mode='OBJECT')
    b.new_bones = []


def panel(b, name, surf, mat, rect, cols, rows, chains=None, group=None, attach='J_Bip_C_Hips', segs=4,
          closed=False, lining=None, lining_uv=None, weight_fn=None, thickness=0.004, flip=False):
    """Parametric sheet surf(u, v) -> xyz, u across (0..1), v down (0..1).

    chains: list of u positions for spring chains (weights blend between neighbours).
    weight_fn(u, v, p) -> {bone: w} overrides the chain weighting.
    """
    us = np.linspace(0, 1, cols + (0 if closed else 1), endpoint=not closed)
    vs = np.linspace(0, 1, rows + 1)
    P = np.array([[surf(u, v) for u in us] for v in vs])  # (rows+1, nu, 3)
    nu = len(us)
    bones = None
    if chains is not None:
        bones = []
        for ci, cu in enumerate(chains):
            pts = [surf(cu, k / segs) for k in range(segs + 1)]
            bones.append(add_chain(b, f'S_{group or name}_{name}{ci}', pts, attach))
    bm = bmesh.new()
    dl = bm.verts.layers.deform.verify()
    uvl = bm.loops.layers.uv.new('UVMap')
    wmap = {}

    def weights(u, v, p):
        if weight_fn:
            return weight_fn(u, v, p)
        w = {}
        nc = len(chains)
        # neighbouring chains
        cu = np.array(chains)
        if closed:
            d = (u - cu) % 1.0
            i0 = int(np.argmin(d)); i1 = (i0 + 1) % nc
            span = (cu[i1] - cu[i0]) % 1.0 or 1.0
            tu = d[i0] / span
        elif u <= cu[0]:
            i0 = i1 = 0; tu = 0
        elif u >= cu[-1]:
            i0 = i1 = nc - 1; tu = 0
        else:
            i1 = int(np.searchsorted(cu, u)); i0 = i1 - 1
            tu = (u - cu[i0]) / (cu[i1] - cu[i0])
        s = v * segs - 0.5
        lo = math.floor(s); tv = s - lo
        for ci, wu in ((i0, 1 - tu), (i1, tu)):
            if wu <= 0:
                continue
            for k, wv in ((lo, 1 - tv), (lo + 1, tv)):
                k = min(k, segs - 1)
                nm = attach if k < 0 else bones[ci][k]
                w[nm] = w.get(nm, 0) + wu * wv
        return w

    grid = []
    for j, v in enumerate(vs):
        row = []
        for i, u in enumerate(us):
            vert = bm.verts.new(P[j, i])
            wmap[vert] = weights(u, v, P[j, i])
            row.append(vert)
        grid.append(row)
    x0, y0, w, h = rect
    ncol = nu if closed else nu - 1
    for j in range(rows):
        for i in range(ncol):
            i1 = (i + 1) % nu
            quad = (grid[j][i], grid[j + 1][i], grid[j + 1][i1], grid[j][i1])
            if flip:
                quad = quad[::-1]
            f = bm.faces.new(quad)
            uvq = [(i / ncol, vs[j]), (i / ncol, vs[j + 1]), ((i + 1) / ncol, vs[j + 1]), ((i + 1) / ncol, vs[j])]
            if flip:
                uvq = uvq[::-1]
            for l, (uu, vv) in zip(f.loops, uvq):
                l[uvl].uv = (x0 + uu * w, y0 + vv * h)
            f.material_index = 0
    bm.normal_update()
    if lining is not None:
        lx, ly, lw, lh = lining_uv
        back = {}
        for row in grid:
            for vert in row:
                nv = bm.verts.new(vert.co - vert.normal * thickness)
                wmap[nv] = wmap[vert]; back[vert] = nv
        for f in [f for f in bm.faces if f.material_index == 0]:
            vs_ = [back[v] for v in f.verts][::-1]
            if len(set(vs_)) < 3:
                continue
            nf = bm.faces.new(vs_)
            src = [l[uvl].uv.copy() for l in f.loops][::-1]
            for l, uv in zip(nf.loops, src):
                l[uvl].uv = (lx + (uv.x - x0) / w * lw, ly + (uv.y - y0) / h * lh)
            nf.material_index = 1
    nm = bpy.data.meshes.new(name)
    bm.verts.index_update()
    order = list(bm.verts)
    bm.to_mesh(nm); bm.free()
    obj = bpy.data.objects.new(name, nm)
    nm.materials.append(mat)
    if lining is not None:
        nm.materials.append(lining)
    groups = {}
    for i, vert in enumerate(order):
        for bn, wt in wmap[vert].items():
            if wt <= 1e-4:
                continue
            g = groups.get(bn) or groups.setdefault(bn, obj.vertex_groups.new(name=bn))
            g.add([i], float(wt), 'REPLACE')
    link(b, obj)
    obj['grid'] = (rows + 1, nu)
    obj['closed'] = closed
    return obj


def lathe(profile, n=16):
    """profile: list of (radius, height) -> verts, faces around +Z."""
    vs, fs = [], []
    for r, h in profile:
        for i in range(n):
            a = 2 * math.pi * i / n
            vs.append((r * math.cos(a), r * math.sin(a), h))
    for j in range(len(profile) - 1):
        for i in range(n):
            a, c = j * n + i, j * n + (i + 1) % n
            fs.append((a, c, c + n, a + n))
    return vs, fs


def prop(b, name, parts, bone):
    """parts: list of (verts, faces, material, matrix). Rigid ornament bound to one bone."""
    nm = bpy.data.meshes.new(name)
    bm = bmesh.new()
    mats = []
    for vs, fs, mat, mtx in parts:
        if mat not in mats:
            mats.append(mat)
        bv = [bm.verts.new(mtx @ Vector(v)) for v in vs]
        for f in fs:
            try:
                face = bm.faces.new([bv[i] for i in f]); face.material_index = mats.index(mat)
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(nm); bm.free()
    obj = bpy.data.objects.new(name, nm)
    for m in mats:
        nm.materials.append(m)
    g = obj.vertex_groups.new(name=bone)
    g.add(list(range(len(nm.vertices))), 1.0, 'REPLACE')
    return link(b, obj)


# ----------------------------------------------------------------------------- painting skin pieces
def raster(uv, attr, w, h, pad=0.0):
    """uv (T,3,2) in pixels, attr (T,3,K) -> image (h,w,K), mask."""
    K = attr.shape[2]
    out = np.zeros((h, w, K), np.float32); mask = np.zeros((h, w), bool)
    for t in range(len(uv)):
        (x0, y0), (x1, y1), (x2, y2) = uv[t]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        ax, bx = max(int(min(x0, x1, x2) - pad - 1), 0), min(int(max(x0, x1, x2) + pad + 2), w)
        ay, by = max(int(min(y0, y1, y2) - pad - 1), 0), min(int(max(y0, y1, y2) + pad + 2), h)
        if ax >= bx or ay >= by:
            continue
        X, Y = np.meshgrid(np.arange(ax, bx) + 0.5, np.arange(ay, by) + 0.5)
        l0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / den
        l1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / den
        l2 = 1 - l0 - l1
        if pad > 0:
            e0 = math.hypot(x2 - x1, y2 - y1); e1 = math.hypot(x0 - x2, y0 - y2); e2 = math.hypot(x1 - x0, y1 - y0)
            a = abs(den)
            m = (l0 * a / e0 >= -pad) & (l1 * a / e1 >= -pad) & (l2 * a / e2 >= -pad)
        else:
            m = (l0 >= 0) & (l1 >= 0) & (l2 >= 0)
        if not m.any():
            continue
        val = l0[m][:, None] * attr[t, 0] + l1[m][:, None] * attr[t, 1] + l2[m][:, None] * attr[t, 2]
        sub = out[ay:by, ax:bx]; sub[m] = val
        mask[ay:by, ax:bx][m] = True
    return out, mask


def paint_skin_pieces(name, pieces, layers, res=2048):
    """pieces: list of (obj, shader). shader(P, f) -> rgba (n,4), metal (n,).

    All pieces share one atlas `layers` body-UV tiles wide. Returns (colour image, orm image).
    """
    W = res * layers
    rgba = np.zeros((res, W, 4), np.float32)
    orm = np.zeros((res, W, 3), np.float32); orm[..., 1] = 0.8
    for obj, shader in pieces:
        me = obj.data
        me.calc_loop_triangles()
        uvd = me.uv_layers[0].data
        fl = me.attributes['f'].data
        T = len(me.loop_triangles)
        uv = np.zeros((T, 3, 2)); at = np.zeros((T, 3, 4), np.float32)
        for i, tri in enumerate(me.loop_triangles):
            for k in range(3):
                u = uvd[tri.loops[k]].uv
                uv[i, k] = (u.x * res, u.y * res)
                v = tri.vertices[k]
                at[i, k, :3] = me.vertices[v].co
                at[i, k, 3] = fl[v].value
        for pad in (4.0, 0.0):
            img, m = raster(uv, at, W, res, pad)
            if not m.any():
                continue
            col, metal = shader(img[m][:, :3], img[m][:, 3])
            rgba[m] = col
            orm[m, 2] = metal; orm[m, 1] = 0.8 - 0.45 * metal
    # normalise piece UVs into the atlas
    for obj, _ in pieces:
        for l in obj.data.uv_layers[0].data:
            l.uv.x /= layers
    return new_image(name + '_col', rgba), new_image(name + '_orm', orm, srgb=False)


# ----------------------------------------------------------------------------- 2D pattern helpers
def band(d, lo, hi, aa=0.0008):
    """1 inside lo<d<hi with soft edges."""
    return smoothstep(lo - aa, lo + aa, d) * (1 - smoothstep(hi - aa, hi + aa, d))


def rosette(x, y, r, petals=6, aa=0.0008):
    """Flower: petals as lens shapes around the centre; returns coverage 0..1."""
    ang = np.arctan2(y, x); rad = np.hypot(x, y)
    seg = 2 * math.pi / petals
    a = (ang + seg / 2) % seg - seg / 2
    px, py = rad * np.cos(a), rad * np.sin(a)
    # lens between two circles
    R = r * 0.62
    d = np.maximum(np.hypot(px - r * 0.5, py - R * 0.72) - R, np.hypot(px - r * 0.5, py + R * 0.72) - R)
    petal = 1 - smoothstep(-aa, aa, d)
    core = 1 - smoothstep(-aa, aa, rad - r * 0.14)
    return np.maximum(petal, core)


def scroll(s, d, period, amp, width, aa=0.0008):
    """Vine: two phase-shifted sine stems plus leaf dots, along s, across d (d=0 centre)."""
    k = 2 * math.pi / period
    g = 1 - smoothstep(width - aa, width + aa, np.abs(d - amp * np.sin(k * s)) / np.sqrt(1 + (amp * k * np.cos(k * s)) ** 2))
    g2 = 1 - smoothstep(width * .7 - aa, width * .7 + aa, np.abs(d + amp * np.sin(k * s)) / np.sqrt(1 + (amp * k * np.cos(k * s)) ** 2))
    cell = (s / (period / 2) + 0.5) % 1.0 - 0.5
    sign = np.where((np.floor(s / (period / 2) + 0.5) % 2) == 0, 1.0, -1.0)
    leaf = rosette(cell * period / 2, d - sign * amp * 1.0 * 0, amp * 0.55, 4, aa)
    return np.maximum(np.maximum(g, g2), leaf)


def damask(x, y, cell, aa=0.001):
    """All-over tone-on-tone lattice: rosettes on a diamond grid joined by ogee lines."""
    u = (x / cell) % 1.0 - 0.5; v = (y / (cell * 1.5)) % 1.0 - 0.5
    u2 = ((x / cell) + 0.5) % 1.0 - 0.5; v2 = ((y / (cell * 1.5)) + 0.5) % 1.0 - 0.5
    r1 = rosette(u * cell, v * cell * 1.5, cell * 0.26, 8, aa)
    r2 = rosette(u2 * cell, v2 * cell * 1.5, cell * 0.2, 4, aa)
    og = 1 - smoothstep(0.03, 0.05, np.abs(np.abs(u) + np.abs(v) - 0.5))
    return np.clip(np.maximum(np.maximum(r1, r2), og * 0.7), 0, 1)


def weave(x, y, scale=0.0012):
    """Fine thread shading multiplier around 1."""
    return 1 + 0.035 * np.sin(2 * math.pi * x / scale) * np.sin(2 * math.pi * y / scale)


# ----------------------------------------------------------------------------- export / preview
def export(b, path):
    commit_bones(b)
    for o in bpy.data.objects:
        o.select_set(False)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=88,
                              export_animations=False, export_skins=True, export_morph=True, export_yup=True,
                              export_apply=False, export_extras=True, export_all_influences=False)
    print('exported', path, os.path.getsize(path) // 1024, 'KiB')


def preview(path, views=((0, 'f'), (math.pi, 'b'), (2.2, 'q')), res=(560, 980), scale=1.95, zc=0.86, samples=12):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.62, 0.68, 0.78, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 2.5; sun.rotation_euler = (math.radians(55), 0, math.radians(150))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = scale
    for ang, tag in views:
        # ang 0 = looking at the character's front (+Y)
        cam.location = (-math.sin(ang) * 4, math.cos(ang) * 4, zc)
        cam.rotation_euler = (math.pi / 2, 0, math.pi + ang)
        sc.render.filepath = f'{path}_{tag}.png'
        bpy.ops.render.render(write_still=True)
