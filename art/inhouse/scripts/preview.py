"""Quick clay/colour preview render of sculpt parts: blender -b --python preview.py -- out.png view part[:hexcolor] ..."""
import bpy, sys, os, numpy as np, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
out, view, parts = argv[0], argv[1], argv[2:]
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'sculpt')
bpy.ops.wm.read_factory_settings(use_empty=True)
lo = np.full(3, 1e9); hi = -lo
for p in parts:
    name, _, col = p.partition(':')
    z = np.load(os.path.join(D, name + '.npz'))
    me = bpy.data.meshes.new(name)
    me.from_pydata(z['verts'].tolist(), [], z['faces'].tolist())
    for f in me.polygons: f.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    m = bpy.data.materials.new(name); m.use_nodes = True
    c = [int(col[i:i + 2], 16) / 255 for i in (0, 2, 4)] if col else [0.75, 0.72, 0.7]
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = [x ** 2.2 for x in c] + [1]; b.inputs['Roughness'].default_value = 0.6
    me.materials.append(m)
    lo = np.minimum(lo, z['verts'].min(0)); hi = np.maximum(hi, z['verts'].max(0))
sc = bpy.context.scene
c = (lo + hi) / 2; ext = hi - lo
if '@' in view:
    view, box_s = view.split('@', 1)
    b = [float(x) for x in box_s.split(',')]
    c = np.array(b[:3]); ext = np.array([b[3]] * 3)
dirs = {'front': (0, -1, 0.05), 'side': (1, 0, 0.05), 'back': (0, 1, 0.05), 'q': (0.6, -1, 0.25), 'qb': (-0.7, 1, 0.3), 'top': (0, -0.3, 1)}
views = view.split('+')
sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = True
sc.render.resolution_x = 700; sc.render.resolution_y = 900
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.25, 0.27, 0.3, 1)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5; sun.data.angle = 0.2
sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'
for i, vw in enumerate(views):
    d = Vector(dirs[vw]).normalized()
    cam.location = Vector(c) + d * 5
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    wdt = ext[0] if vw in ('front', 'back') else ext[1] if vw == 'side' else float(np.hypot(ext[0], ext[1]))
    cam.data.ortho_scale = max(ext[2], wdt * 900 / 700) * 1.08
    sun.rotation_euler = (d + Vector((0.5, 0, 0.8)).cross(d) * 0.6 + Vector((0, 0, 0.7))).to_track_quat('Z', 'Y').to_euler()
    sc.render.filepath = out.replace('.png', f'_{vw}.png')
    bpy.ops.render.render(write_still=True)
