"""Optional: quick Blender (workbench) contact sheet of the kit for checking silhouettes offline."""
import bpy, os, sys, math
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../../public/terrain/models')
bpy.ops.wm.read_factory_settings(use_empty=True)
x = 0
for n in ['boulder_a', 'boulder_b', 'boulder_c', 'butte_b', 'butte_a', 'arch_a', 'shards_b', 'shards_a', 'pillar_b', 'pillar_a', 'pillar_c']:
    bpy.ops.import_scene.gltf(filepath=os.path.join(d, n + '.glb'))
    o = bpy.context.selected_objects[0]
    w = max(o.dimensions.x, o.dimensions.y)
    x += w / 2; o.location.x = x; x += w / 2 + 4
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.scene.collection.objects.link(cam)
cam.location = (x / 2, -230, 60); cam.rotation_euler = (math.radians(82), 0, 0); cam.data.lens = 35
bpy.context.scene.camera = cam
s = bpy.context.scene
s.render.engine = 'BLENDER_WORKBENCH'; s.display.shading.light = 'MATCAP'; s.display.shading.show_cavity = True
s.render.resolution_x = 1800; s.render.resolution_y = 800
s.render.filepath = sys.argv[-1]
bpy.ops.render.render(write_still=True)
