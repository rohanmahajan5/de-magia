"""Builds the prop GLBs from the meshed sculpt parts: decimate, paint vertex colours (colour function
plus a tinted occlusion probe of the part's own distance field), assign materials, export.

    blender -b --python build_props.py [-- asset ...]
"""
import bpy, bmesh, os, sys, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import props_sculpt as ps
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
SRC = os.path.join(HERE, '..', 'out', 'props')
names = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else list(ps.ASSETS)
# material: (roughness, metallic, emission strength)
MATS = {'matte': (0.8, 0, 0), 'gold': (0.32, 1, 0), 'steel': (0.22, 1, 0), 'gem': (0.1, 0, 2.5), 'jade': (0.25, 0, 0),
        'stone': (0.9, 0, 0), 'lacquer': (0.45, 0, 0), 'tile': (0.4, 0, 0)}
AO_SCALE = {'sword': 0.006, 'staff': 0.008, 'talisman': 0.003, 'gate': 0.06}
for an in names:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {}
    for mn, (ro, me_, em) in MATS.items():
        m = bpy.data.materials.new(mn); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
        b.inputs['Roughness'].default_value = ro; b.inputs['Metallic'].default_value = me_
        c = nt.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'Color'; nt.links.new(c.outputs['Color'], b.inputs['Base Color'])
        if em:
            nt.links.new(c.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = em
        mats[mn] = m
    objs = []
    for p in ps.ASSETS[an]:
        z = np.load(os.path.join(SRC, p['name'] + '.npz'))
        me = bpy.data.meshes.new(p['name']); me.from_pydata(z['verts'].tolist(), [], z['faces'].tolist()); me.update()
        o = bpy.data.objects.new(p['name'], me); bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        for x in bpy.data.objects: x.select_set(x is o)
        md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = min(1.0, p['tris'] / len(z['faces']))
        bpy.ops.object.modifier_apply(modifier='dec')
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        for f in me.polygons: f.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
        V = np.array([v.co for v in me.vertices], dtype=np.float32); N = np.array([v.normal for v in me.vertices], dtype=np.float32)
        col = p['color'](V)
        if p['mat'] != 'gem':
            h = AO_SCALE[an]
            ao = np.clip(p['fn'](V + N * h) / h, 0, 1)
            tint = ps.hexc('7a86c8')
            col = col * (1 - (1 - ao)[:, None] * 0.6 * (1 - tint[None]))
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        ca.data.foreach_set('color', np.hstack([col, np.ones((len(V), 1))]).ravel())
        me.materials.append(mats[p['mat']])
        objs.append(o)
    for x in bpy.data.objects: x.select_set(x in objs)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = objs[0]; o.name = an; o.data.name = an; o.data.validate()
    print(an, 'tris', len(o.data.polygons))
    os.makedirs(os.path.join(HERE, '..', 'blend'), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(HERE, '..', 'blend', an + '.blend')))
    out = os.path.join(ROOT, 'public', 'inhouse', an + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='MATERIAL')
    print('wrote', out, os.path.getsize(out))
