"""Assembles the fighter: loads the sculpted parts, decimates, paints vertex colours from the sculpt
fields, UV-maps the face, copies skin weights from the UAL mannequin (same rest pose), and exports a
skinned GLB bound to the UAL bone names so the Universal Animation Library clips play on it directly.

    blender -b --python build_character.py
"""
import bpy, bmesh, os, sys, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import character_sculpt as cs
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
SC = os.path.join(HERE, '..', 'out', 'sculpt')
UAL = os.path.join(ROOT, 'public', 'models', 'AnimationLibrary_Godot_Standard.gltf')
OUT = os.path.join(ROOT, 'public', 'inhouse', 'fighter.glb')
BLEND = os.path.join(HERE, '..', 'blend', 'fighter.blend')


def hexc(h):
    return np.array([(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)])


def mix(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a[None] * (1 - t) + b[None] * t


def mix_a(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a * (1 - t) + b[None] * t


def sstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


SKIN = hexc('f3d6c6'); GOLD = hexc('e0b455'); CREAM = hexc('f7f3ea'); TEAL = hexc('36b6c6'); DEEP = hexc('1d6f8c')
INDIGO = hexc('2c3a86'); NAVY = hexc('252f55'); CORAL = hexc('d9534f'); HAIR = hexc('e9eefa'); HAIRTIP = hexc('63cfd6')
CYAN = hexc('7fe9ff')

# name: (target triangles, material)
SPEC = {
    'head': (9000, 'skin'), 'arms': (5000, 'cloth'), 'hair': (14000, 'hair'), 'hairpin': (900, 'gold'),
    'bodice': (9000, 'cloth'), 'brooch': (700, 'gold'), 'skirt': (7000, 'cloth'), 'tail_c': (1800, 'cloth'),
    'tail_l': (1500, 'cloth'), 'tail_r': (1500, 'cloth'), 'sash': (3000, 'cloth'), 'charm': (2500, 'gold'),
    'gem': (300, 'gem'), 'leggings': (10 ** 9, 'cloth'), 'sleeves': (8000, 'cloth'), 'shoes': (5000, 'cloth'),
}


def paint(name, V, N):
    """Returns (rgb linear Nx3, gold mask N, gem mask N) for sculpt-space vertex positions."""
    P = V.astype(np.float32); z = P[:, 2]; n = len(P)
    gold = np.zeros(n, bool); gem = np.zeros(n, bool)
    one = lambda c: np.repeat(c[None], n, 0)
    if name == 'head':
        col = one(np.ones(3))      # the face texture carries the skin colour
    elif name == 'arms':
        col = one(SKIN)
    elif name == 'hair':
        col = mix(HAIR, HAIRTIP, sstep(1.42 - z, 0.0, 0.42) * 0.9)
        # painted strand streaks that follow the fall of the hair
        a = np.arctan2(P[:, 0], P[:, 1] - 0.02)
        streak = 0.5 + 0.5 * np.sin(a * 23 + 2.0 * np.sin(z * 9)) * np.sin(a * 7.3 + 1.0)
        col = mix_a(col, hexc('aebcec'), 0.38 * sstep(streak, 0.55, 0.95))
        col = mix_a(col, np.ones(3), 0.5 * sstep(z, 1.74, 1.80) * sstep(1.86 - z, 0.0, 0.04) * sstep(streak, 0.2, 0.0))   # sheen band
    elif name == 'hairpin':
        col = one(GOLD); gold[:] = True
    elif name == 'bodice':
        cs.p_bodice(P); trim = cs.AUX['trim']
        Q = np.abs(P[:, 0])
        seam = 1.262 + 0.035 * np.cos(np.clip(Q / 0.14, 0, 1) * np.pi * 0.9)
        col = mix(CREAM, DEEP, sstep(seam - z, -0.002, 0.004) * (P[:, 1] < 0.2))
        col = np.where((z < seam)[:, None], mix(TEAL, DEEP, sstep(z, 1.25, 1.03)), col)
        gold = trim < 0.0022
    elif name == 'brooch':
        cs.p_brooch(P); gem = cs.AUX['gem'] < 0.0012; gold = ~gem; col = one(GOLD)
    elif name == 'skirt':
        cs.p_skirt(P); band = cs.AUX['band']
        col = mix(TEAL, CREAM, sstep(z, 0.98, 0.80))
        gold = band < 0.0022
    elif name.startswith('tail'):
        cs.PARTS[name][0](P); e, t = cs.AUX['tail']
        col = mix(TEAL, INDIGO, sstep(t, 0.15, 0.95))
        gold = (e > 0.86) | (e < 0.07)
    elif name == 'sash':
        cs.p_sash(P)
        col = one(NAVY); gold = cs.AUX['cord'] < 0.002
        col = np.where(((P[:, 1] > 0.094) & ~gold)[:, None], one(CORAL), col)
    elif name == 'charm':
        col = one(GOLD); gold[:] = True
        tas = z < 0.899
        col = np.where(tas[:, None], one(CORAL), col); gold &= ~tas
    elif name == 'gem':
        col = one(CYAN); gem[:] = True
    elif name == 'leggings':
        # thigh-high stockings with a gold garter band, bare thigh, dark shorts under the skirt
        col = mix(hexc('34427a'), hexc('1c2348'), sstep(z, 0.74, 0.15))
        col = np.where(((z > 0.745) & (z < 0.865))[:, None], one(SKIN), col)
        col = np.where((np.abs(z - 0.740) < 0.011)[:, None], one(GOLD), col)
        col = np.where((z >= 0.865)[:, None], one(NAVY), col)
    elif name == 'sleeves':
        cs.p_sleeves(P); t = cs.AUX['t']
        col = mix(CREAM, TEAL, sstep(t, 0.45, 1.0))
        gold = cs.AUX['gold'] < 0.0022
    elif name == 'shoes':
        cs.p_shoes(P)
        col = one(hexc('2a3566')); gold = cs.AUX['gold'] < 0.0022
        col = np.where((cs.AUX['sole'] < 0.002)[:, None] & ~gold[:, None], one(hexc('141a36')), col)
    col = np.where(gold[:, None], one(GOLD), col)
    col = np.where(gem[:, None], one(CYAN), col)
    # painted occlusion: probe the part's own distance field along the normal; creases get a tinted shadow
    if name not in ('gem',):
        fn = cs.PARTS[name][0]; h = 0.014
        Pp = P + N.astype(np.float32) * h
        d = fn(np.abs(Pp) * [1, 0, 0] + Pp * [0, 1, 1] if name == 'arms' else Pp)
        ao = np.clip(d / h, 0, 1) ** 0.8
        tint = hexc('f0b9b0') if name in ('head', 'arms') else hexc('8f9fe0') if name == 'hair' else hexc('7a86c8')
        k = 0.30 if name == 'head' else 0.55
        col = col * (1 - (1 - ao)[:, None] * k * (1 - tint[None]))
    whole_gold = name in ('hairpin', 'charm', 'brooch')
    return col, gold & whole_gold, gem


def head_warp(V):
    """Enlarges the head ~12% for anime proportions; applied to head, hair and hairpin alike."""
    c = np.array([0, 0.02, 1.565]); s = 1 + 0.13 * sstep(V[:, 2], 1.545, 1.625)
    return c + (V - c) * s[:, None]


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UAL)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
man = bpy.data.objects['Mannequin']
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
arm.animation_data_clear()
for o in list(bpy.data.objects):
    if o not in (arm, man): bpy.data.objects.remove(o)

# helper bones for runtime spring-bone secondary motion (no animation keys; simulated in lab/physics)
SOFT = {'Breast': ('DEF-spine.003', (0.068, -0.020, 1.338), (0.068, -0.110, 1.338), (0.068, -0.066, 1.338), (0.072, 0.062, 0.066)),
        'Glute': ('DEF-hips', (0.072, 0.030, 0.945), (0.072, 0.140, 0.945), (0.072, 0.075, 0.945), (0.092, 0.080, 0.096))}
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
from mathutils import Vector
inv = arm.matrix_world.inverted()
for base, (parent, h, t, c, r) in SOFT.items():
    for side, sx in (('L', 1), ('R', -1)):
        b = arm.data.edit_bones.new(f'{base}.{side}')
        b.head = inv @ Vector((sx * h[0], h[1], h[2])); b.tail = inv @ Vector((sx * t[0], t[1], t[2]))
        b.parent = arm.data.edit_bones[parent]; b.use_deform = True; b.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# materials
img = bpy.data.images.load(os.path.join(HERE, '..', 'out', 'face.png')); img.pack()


def material(name, rough, metal=0.0, tex=None, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = tex; nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    else:
        c = nt.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'Color'; nt.links.new(c.outputs['Color'], b.inputs['Base Color'])
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 2.5
    m.use_backface_culling = False
    return m


MATS = {'cloth': material('cloth', 0.78), 'skin': material('skin', 0.62, tex=img), 'hair': material('hair', 0.42),
        'gold': material('gold', 0.32, 1.0), 'gem': material('gem', 0.1, 0.0, emit=CYAN)}
MAT_ORDER = list(MATS)
objs = []
for name, (target, matname) in SPEC.items():
    z = np.load(os.path.join(SC, name + '.npz')); V = z['verts'].astype(np.float64); Fc = z['faces']
    if name == 'arms':     # sculpted for the left side only
        Vm = V.copy(); Vm[:, 0] *= -1
        Fc = np.vstack([Fc, Fc[:, ::-1] + len(V)]); V = np.vstack([V, Vm])
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], Fc.tolist()); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    for x in bpy.data.objects: x.select_set(x is o)
    md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = min(1.0, target / len(Fc))
    bpy.ops.object.modifier_apply(modifier='dec')
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    V = np.array([v.co for v in me.vertices])
    N = np.array([v.normal for v in me.vertices])
    col, gold, gem = paint(name, V, N)
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', np.hstack([col, np.ones((len(V), 1))]).ravel())
    for m in MAT_ORDER: me.materials.append(MATS[m])
    for p in me.polygons:
        vs = list(p.vertices)
        if gem[vs].all(): mn = 'gem'
        elif gold[vs].sum() >= 2: mn = 'gold'
        elif matname in ('gold', 'gem'): mn = 'cloth'
        else: mn = matname
        if name == 'arms': mn = 'cloth'      # skin on arms uses the flat vertex colour
        p.material_index = MAT_ORDER.index(mn)
    # face UVs (planar front projection, see face_texture.py); everything else lands on plain skin texels
    uv = me.uv_layers.new(name='UVMap')
    u = np.clip((V[:, 0] + 0.1) / 0.2, 0.01, 0.99); vv = np.clip((V[:, 2] - 1.58) / 0.2, 0.01, 0.99)
    vv = np.where(V[:, 1] < 0.012, vv, 0.01)
    if name != 'head': u[:] = 0.02; vv[:] = 0.02
    li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li)
    uv.data.foreach_set('uv', np.stack([u[li], vv[li]], 1).ravel())
    # skin weights from the mannequin
    dt = o.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = man; dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    bpy.ops.object.datalayout_transfer(modifier='dt'); bpy.ops.object.modifier_apply(modifier='dt')

    def set_w(weights):       # {bone: per-vertex array}; replaces all groups
        for g in o.vertex_groups: g.remove(range(len(V)))
        for bone, w in weights.items():
            g = o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone)
            for i in np.nonzero(w > 1e-4)[0]: g.add([int(i)], float(w[i]), 'REPLACE')
    zz = V[:, 2]; ones = np.ones(len(V))
    if name in ('hair', 'hairpin'):
        h = sstep(zz, 1.36, 1.52); set_w({'DEF-head': h, 'DEF-spine.003': 1 - h})
    elif name == 'brooch':
        set_w({'DEF-spine.003': ones})
    elif name in ('charm', 'gem'):
        set_w({'DEF-hips': ones})
    elif name.startswith('tail'):
        t = sstep(1.06 - zz, 0.0, 0.35); sx = {'tail_c': 0.5, 'tail_l': 0.8, 'tail_r': 0.2}[name]
        set_w({'DEF-hips': 1 - 0.75 * t, 'DEF-thigh.L': 0.75 * t * sx, 'DEF-thigh.R': 0.75 * t * (1 - sx)})
    elif name == 'sleeves':
        for side in 'LR':
            fa = o.vertex_groups.get('DEF-forearm.' + side)
            for g in list(o.vertex_groups):
                if g.name.endswith('.' + side) and ('hand' in g.name or 'f_' in g.name or 'thumb' in g.name):
                    for v in me.vertices:
                        for ge in v.groups:
                            if ge.group == g.index and ge.weight > 0:
                                fa.add([v.index], ge.weight, 'ADD')
                    o.vertex_groups.remove(g)
    for base, parts_ in (('Breast', ('bodice', 'head', 'brooch')), ('Glute', ('leggings',))):
        if name not in parts_: continue
        parent, _, _, c, r = SOFT[base]
        for side, sx in (('L', 1), ('R', -1)):
            q = np.sqrt((((V - [sx * c[0], c[1], c[2]]) / r) ** 2).sum(1))
            w = 0.8 * sstep(q, 1.15, 0.35) * ((V[:, 1] < 0.0) if base == 'Breast' else (V[:, 1] > 0.035))
            idx = np.nonzero(w > 1e-3)[0]
            for i in idx:
                for ge in me.vertices[int(i)].groups: ge.weight *= (1 - w[i])
            g = o.vertex_groups.new(name=f'{base}.{side}')
            for i in idx: g.add([int(i)], float(w[i]), 'REPLACE')
    if name in ('skirt', 'sleeves', 'sash', 'bodice'):
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=12 if name == 'skirt' else 4)
        bpy.ops.object.mode_set(mode='OBJECT')
    if name in ('head', 'hair', 'hairpin'):
        me.vertices.foreach_set('co', head_warp(V).ravel()); me.update()
    objs.append(o)

bpy.data.objects.remove(man)
for x in bpy.data.objects: x.select_set(x in objs)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = objs[0]; body.name = 'Fighter'; body.data.name = 'Fighter'
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
body.parent = arm
md = body.modifiers.new('Armature', 'ARMATURE'); md.object = arm
arm.name = 'Rig'
body.data.validate()
print('fighter tris', len(body.data.polygons), 'verts', len(body.data.vertices))
os.makedirs(os.path.dirname(BLEND), exist_ok=True); os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))
for x in bpy.data.objects: x.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False, export_yup=True,
                          export_vertex_color='MATERIAL', export_all_vertex_colors=False, export_image_format='AUTO')
print('wrote', OUT, os.path.getsize(OUT))
