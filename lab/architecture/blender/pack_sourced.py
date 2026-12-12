"""Packs a curated subset of a downloaded third-party kit into one GLB contact sheet.

Usage: blender -b --python pack_sourced.py -- <out.glb> <columns> <max_texture_px> <file> [<file> ...]

Each source file becomes one root node named after the file, laid out on a grid.
"""
import os, sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
out, cols, max_px, files = args[0], int(args[1]), int(args[2]), args[3:]
bpy.ops.wm.read_factory_settings(use_empty=True)
roots = []
for f in files:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f)
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(os.path.basename(f).split(".")[0], None)
    bpy.context.scene.collection.objects.link(root)
    for o in new:
        if o.parent is None:
            o.parent = root
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    roots.append((root, lo, hi))

cell = max(max(hi.x - lo.x, hi.y - lo.y) for _, lo, hi in roots) * 1.15
if len(sys.argv) and os.environ.get("CELL"):
    cell = float(os.environ["CELL"])
for i, (root, lo, hi) in enumerate(roots):
    c = (lo + hi) / 2
    root.location = (((i % cols) - (cols - 1) / 2) * cell - c.x, -(i // cols) * cell - c.y, -lo.z)
for img in bpy.data.images:
    if img.size[0] > max_px or img.size[1] > max_px:
        s = max_px / max(img.size)
        img.scale(max(1, int(img.size[0] * s)), max(1, int(img.size[1] * s)))
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="WEBP", export_image_quality=85, export_yup=True)
print("PACKED", len(roots), "cell", round(cell, 2), out)
