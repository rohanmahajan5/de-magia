"""Preview render of an exported GLB: blender -b --python render_glb.py -- in.glb out.png views [cx,cy,cz,size] [res]"""
import bpy, sys, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
src, out, views = a[0], a[1], a[2].split('+')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
pts = np.array([o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == 'MESH' for c in o.bound_box])
lo, hi = pts.min(0), pts.max(0); c = (lo + hi) / 2; size = float((hi - lo).max()) * 1.08
if len(a) > 3 and a[3]:
    b = [float(x) for x in a[3].split(',')]; c = np.array(b[:3]); size = b[3]
res = int(a[4]) if len(a) > 4 else 800
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 32; sc.cycles.use_denoising = True
sc.render.resolution_x = res; sc.render.resolution_y = res
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.68, 0.80, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.0; sun.data.angle = 0.3
sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = size
dirs = {'front': (0, -1, 0.05), 'side': (1, 0, 0.05), 'back': (0, 1, 0.05), 'q': (0.6, -1, 0.25), 'qb': (-0.7, 1, 0.3), 'top': (0, -0.3, 1)}
for v in views:
    d = Vector(dirs[v]).normalized()
    cam.location = Vector(c) + d * 20; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    ld = (Vector((0.5, -0.8, 0.9)) if d.y <= 0 else Vector((-0.5, 0.8, 0.9))).normalized()
    sun.rotation_euler = ld.to_track_quat('Z', 'Y').to_euler()
    sc.render.filepath = out.replace('.png', f'_{v}.png'); bpy.ops.render.render(write_still=True)
