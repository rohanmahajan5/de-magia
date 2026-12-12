"""In-house cumulus assets for lab/sky. Run: blender -b -P make_clouds.py -- <out_dir>

For each seeded cloud it builds a puff cluster (icospheres -> voxel remesh -> smooth), then
  1. exports the decimated surface meshes to cloud_meshes.glb (toon-shaded mesh clouds)
  2. turns the same mesh into a noise-displaced volume and renders it with Cycles twice from the
     front with coloured sun lamps: A = light from right/top/front in R/G/B, B = left/bottom/back.
     Alpha = volume opacity. This is the "six-way lightmap" trick used for relightable smoke/cloud
     cards: the shader weights the six channels by the sun direction in card space.
"""
import bpy, sys, math, random
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
N_CLOUDS = 4
RES = 512
SAMPLES = 64

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def make_cluster(seed):
    rnd = random.Random(seed)
    parts = []
    length = rnd.uniform(3.0, 5.5)
    n = rnd.randint(5, 8)
    for i in range(n):
        t = i / (n - 1) - 0.5
        r = rnd.uniform(0.75, 1.25) * (1.0 - 1.1 * t * t)
        x = t * length
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=(x, rnd.uniform(-0.35, 0.35), r * 0.55))
        parts.append(bpy.context.object)
        # billows stacked on top of the base puffs
        for _ in range(rnd.randint(2, 5)):
            r2 = r * rnd.uniform(0.3, 0.7)
            a = rnd.uniform(0, math.tau)
            bpy.ops.mesh.primitive_ico_sphere_add(
                subdivisions=3, radius=r2,
                location=(x + math.cos(a) * r * 0.6, math.sin(a) * r * 0.4, r * rnd.uniform(0.9, 1.5)))
            parts.append(bpy.context.object)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY')
    ob.location = (0, 0, 0)
    bpy.ops.object.transform_apply(location=True)
    # flat cumulus base
    for v in ob.data.vertices:
        if v.co.z < -0.3:
            v.co.z = -0.3 - (-0.3 - v.co.z) * 0.15
    m = ob.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = 0.09
    s = ob.modifiers.new('smooth', 'SMOOTH')
    s.factor = 1.0
    s.iterations = 6
    bpy.ops.object.modifier_apply(modifier='remesh')
    bpy.ops.object.modifier_apply(modifier='smooth')
    # centre horizontally, sit on z=0
    xs = [v.co.x for v in ob.data.vertices]
    zs = [v.co.z for v in ob.data.vertices]
    cx = (min(xs) + max(xs)) / 2
    for v in ob.data.vertices:
        v.co.x -= cx
        v.co.z -= min(zs)
    return ob


clusters = [make_cluster(100 + i * 7) for i in range(N_CLOUDS)]

# ---------- 1. surface meshes -> GLB
exports = []
for i, src in enumerate(clusters):
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = f'cloud_{i}'
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    d = ob.modifiers.new('dec', 'DECIMATE')
    d.ratio = 0.14
    bpy.ops.object.modifier_apply(modifier='dec')
    for p in ob.data.polygons:
        p.use_smooth = True
    exports.append(ob)
bpy.ops.object.select_all(action='DESELECT')
for ob in exports:
    ob.select_set(True)
    print('mesh', ob.name, len(ob.data.polygons), 'polys')
bpy.ops.export_scene.gltf(filepath=f'{out}/cloud_meshes.glb', use_selection=True, export_materials='NONE',
                          export_yup=True, export_apply=True)
for ob in exports:
    bpy.data.objects.remove(ob)

# ---------- 2. six-way lit volume cards
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.volume_bounces = 3
scene.cycles.max_bounces = 6
scene.cycles.volume_step_rate = 0.5
scene.render.film_transparent = True
scene.render.resolution_x = RES
scene.render.resolution_y = RES
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.color_depth = '8'
scene.view_settings.view_transform = 'Raw'
scene.view_settings.look = 'None'
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
scene.world = world

cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_euler = (math.pi / 2, 0, 0)  # looks along +Y, X right, Z up


def sun(name, direction, color):
    d = bpy.data.lights.new(name, 'SUN')
    d.energy = 4.0
    d.color = color
    d.angle = math.radians(20)
    o = bpy.data.objects.new(name, d)
    scene.collection.objects.link(o)
    # sun lamps shine along local -Z; point that along -direction (light travels from `direction`)
    o.rotation_euler = Vector(direction).to_track_quat('Z', 'Y').to_euler()
    return o


setA = [sun('right', (1, 0, 0), (1, 0, 0)), sun('top', (0, 0, 1), (0, 1, 0)), sun('front', (0, -1, 0), (0, 0, 1))]
setB = [sun('left', (-1, 0, 0), (1, 0, 0)), sun('bottom', (0, 0, -1), (0, 1, 0)), sun('back', (0, 1, 0), (0, 0, 1))]

mat = bpy.data.materials.new('cloudvol')
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
outn = nt.nodes.new('ShaderNodeOutputMaterial')
pv = nt.nodes.new('ShaderNodeVolumePrincipled')
pv.inputs['Color'].default_value = (1, 1, 1, 1)
pv.inputs['Density'].default_value = 5.0
pv.inputs['Anisotropy'].default_value = 0.2
nt.links.new(pv.outputs['Volume'], outn.inputs['Volume'])

tex = bpy.data.textures.new('billow', 'CLOUDS')
tex.noise_scale = 0.38
tex.noise_depth = 4

for i, src in enumerate(clusters):
    for c in clusters:
        c.hide_render = True
    vol = bpy.data.objects.new(f'vol_{i}', bpy.data.volumes.new(f'vol_{i}'))
    scene.collection.objects.link(vol)
    m = vol.modifiers.new('m2v', 'MESH_TO_VOLUME')
    m.object = src
    m.resolution_mode = 'VOXEL_AMOUNT'
    m.voxel_amount = 160
    m.density = 1.0
    dsp = vol.modifiers.new('disp', 'VOLUME_DISPLACE')
    dsp.texture = tex
    dsp.strength = 0.55
    dsp.texture_map_mode = 'GLOBAL'
    vol.data.materials.append(mat)

    xs = [v.co.x for v in src.data.vertices]
    zs = [v.co.z for v in src.data.vertices]
    w = max(xs) - min(xs)
    h = max(zs) - min(zs)
    size = max(w, h * 2.0) * 1.22  # card is 2:1? no: square frame, cloud centred horizontally, base low
    cam_data.ortho_scale = size
    cam.location = (0, -20, size * 0.5 - size * 0.08)
    print(f'cloud {i}: w={w:.2f} h={h:.2f} frame={size:.2f}')
    for name, on, off in (('a', setA, setB), ('b', setB, setA)):
        for o in on:
            o.hide_render = False
        for o in off:
            o.hide_render = True
        scene.render.filepath = f'{out}/cloud_card_{i}_{name}.png'
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(vol)
