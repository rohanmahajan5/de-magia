"""Rig a static T-pose humanoid GLB with a UAL-named skeleton (Blender automatic weights).

  blender -b -P tools/rig_static.py -- in.glb out.glb [crotch=0.45] [arm=0.78] [shoulder=0.11]

The fractions are of the character height (crotch, arm line) and of the height (shoulder half-width);
omitted ones are estimated from the mesh. `front=+x|-x` (default -x) is the facing of models whose arms run along Y. Used for the Polygonal Mind characters from Poly Pizza.
"""
import sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src, dst = argv[:2]
opt = dict(a.split('=') for a in argv[2:])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
for o in list(bpy.context.scene.objects):
    if o != body:
        bpy.data.objects.remove(o)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

vs = [v.co.copy() for v in body.data.vertices]
if max(v.y for v in vs) - min(v.y for v in vs) > max(v.x for v in vs) - min(v.x for v in vs):
    # Arms run along Y: turn the model so it faces -Y (glTF +Z).
    front = {'+x': 1, '-x': -1}[opt.get('front', '-x')]
    import math
    body.rotation_mode = 'XYZ'
    body.rotation_euler = (0, 0, -front * math.pi / 2)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    vs = [v.co.copy() for v in body.data.vertices]
    print('RIG front', front)
zmin = min(v.z for v in vs)
zmax = max(v.z for v in vs)
cx = (min(v.x for v in vs) + max(v.x for v in vs)) / 2
cy = sorted(v.y for v in vs)[len(vs) // 2]
H = zmax - zmin
# Ground the model and centre it.
for v in body.data.vertices:
    v.co.x -= cx
    v.co.z -= zmin
vs = [v.co.copy() for v in body.data.vertices]
xmax = max(abs(v.x) for v in vs)

tips = [v for v in vs if abs(v.x) > 0.85 * xmax]
arm_z = float(opt['arm']) * H if 'arm' in opt else sum(v.z for v in tips) / len(tips)
arm_y = sum(v.y for v in tips) / len(tips)
if 'crotch' in opt:
    crotch = float(opt['crotch']) * H
else:
    crotch = 0.56 * arm_z
sh = float(opt.get('shoulder', 0.11)) * H
hip_x = float(opt.get('hip', 0.06)) * H
leg = [v for v in vs if v.z < crotch * 0.5 and v.x > 0]
if leg:
    hip_x = max(0.03 * H, min(0.12 * H, sum(v.x for v in leg) / len(leg)))
hips_z = crotch + 0.04 * H
neck_z = arm_z + 0.035 * H
head_z = neck_z + 0.05 * H
hand_x = xmax * 0.86
el_x = sh + (hand_x - sh) * 0.5
y = cy
print('RIG', dict(H=H, arm=arm_z / H, crotch=crotch / H, hip_x=hip_x / H, xmax=xmax / H))

arm = bpy.data.armatures.new('Armature')
rig = bpy.data.objects.new('Armature', arm)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')


def bone(name, head, tail, parent=None, connect=False):
    b = arm.edit_bones.new(name)
    b.head, b.tail = Vector(head), Vector(tail)
    if parent:
        b.parent = arm.edit_bones[parent]
        b.use_connect = connect
    return b


sp = [hips_z + (neck_z - hips_z) * t for t in (0, 0.3, 0.55, 0.8, 1)]
bone('DEF-hips', (0, y, sp[0]), (0, y, sp[1]))
bone('DEF-spine.001', (0, y, sp[1]), (0, y, sp[2]), 'DEF-hips', True)
bone('DEF-spine.002', (0, y, sp[2]), (0, y, sp[3]), 'DEF-spine.001', True)
bone('DEF-spine.003', (0, y, sp[3]), (0, y, sp[4]), 'DEF-spine.002', True)
bone('DEF-neck', (0, y, neck_z), (0, y, head_z), 'DEF-spine.003', True)
bone('DEF-head', (0, y, head_z), (0, y, H), 'DEF-neck', True)
for s, k in (('L', 1), ('R', -1)):
    bone(f'DEF-shoulder.{s}', (k * 0.02 * H, arm_y, arm_z), (k * sh, arm_y, arm_z), 'DEF-spine.003')
    bone(f'DEF-upper_arm.{s}', (k * sh, arm_y, arm_z), (k * el_x, arm_y, arm_z), f'DEF-shoulder.{s}', True)
    bone(f'DEF-forearm.{s}', (k * el_x, arm_y, arm_z), (k * hand_x, arm_y, arm_z), f'DEF-upper_arm.{s}', True)
    bone(f'DEF-hand.{s}', (k * hand_x, arm_y, arm_z), (k * xmax, arm_y, arm_z), f'DEF-forearm.{s}', True)
    knee = hips_z * 0.52
    ankle = 0.05 * H
    bone(f'DEF-thigh.{s}', (k * hip_x, y, hips_z), (k * hip_x, y - 0.005 * H, knee), 'DEF-hips')
    bone(f'DEF-shin.{s}', (k * hip_x, y - 0.005 * H, knee), (k * hip_x, y, ankle), f'DEF-thigh.{s}', True)
    bone(f'DEF-foot.{s}', (k * hip_x, y, ankle), (k * hip_x, y - 0.07 * H, 0.01 * H), f'DEF-shin.{s}', True)
bpy.ops.object.mode_set(mode='OBJECT')

# Bone heat needs a welded mesh; weld on a copy, then transfer weights back so UV seams survive.
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.duplicate()
proxy = bpy.context.view_layer.objects.active
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=H * 1e-4)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
proxy.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
if not any(g.weight > 0 for v in proxy.data.vertices for g in v.groups):
    print('RIG bone heat failed, using envelopes')
    bpy.ops.object.parent_set(type='ARMATURE_ENVELOPE')

for b in arm.bones:
    body.vertex_groups.new(name=b.name)
mod = body.modifiers.new('xfer', 'DATA_TRANSFER')
mod.object = proxy
mod.use_vert_data = True
mod.data_types_verts = {'VGROUP_WEIGHTS'}
mod.vert_mapping = 'POLYINTERP_NEAREST'
bpy.context.view_layer.objects.active = body
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.data.objects.remove(proxy)
body.parent = rig
am = body.modifiers.new('Armature', 'ARMATURE')
am.object = rig
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)

bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=False, export_yup=True)
print('RIG wrote', dst)
