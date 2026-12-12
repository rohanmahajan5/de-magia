"""In-house Blender weapon builder for De Magia `/lab/armory/`.

Generates 12 distinct GLB weapon models (4 Sword variants, 4 Bow variants,
4 Grimoire variants) with multi-part geometry, distinct silhouettes, and
PBR/emissive materials.

Usage:
    blender -b -P src/lab/armory/blender/build_weapons.py -- public/armory

Orientation convention (Blender Z-up -> glTF Y-up on export):
    - Origin (0, 0, 0) at primary hand grip (or spine hover center for grimoires).
    - +Z in Blender (+Y in glTF): blade tip / upper bow limb / book top.
    - +X in Blender (+X in glTF): primary cutting edge / bow forward aim / open pages.
"""

import json
import math
import os
import sys
from math import cos, pi, radians, sin

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


# ---------------------------------------------------------------------------
# Scene & material helpers
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.45, metal=0.0, emit=None, emit_strength=0.0):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit is not None and emit_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emit, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emit_strength
    return mat


def link_mesh(name, bm, mat, auto_smooth_deg=38.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    if hasattr(mesh, "use_auto_smooth"):
        mesh.use_auto_smooth = True
        mesh.auto_smooth_angle = radians(auto_smooth_deg)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def loft_rings(bm, rings, cap_start=True, cap_end=True):
    """Loft a list of vertex rings (each ring = list of Vector, equal length)."""
    vert_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(vert_rings[0])
    for r0, r1 in zip(vert_rings[:-1], vert_rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if cap_start:
        bm.faces.new(list(reversed(vert_rings[0])))
    if cap_end:
        bm.faces.new(vert_rings[-1])
    return vert_rings


def add_tube(bm, points, radii, segs=12, cap_start=True, cap_end=True):
    """Sweep a circular cross-section along a polyline of Vector points."""
    rings = []
    n_pts = len(points)
    for idx, p in enumerate(points):
        if idx == 0:
            tangent = (points[1] - points[0]).normalized()
        elif idx == n_pts - 1:
            tangent = (points[-1] - points[-2]).normalized()
        else:
            tangent = (points[idx + 1] - points[idx - 1]).normalized()
        up = Vector((0, 1, 0)) if abs(tangent.y) < 0.92 else Vector((1, 0, 0))
        side = tangent.cross(up).normalized()
        binorm = side.cross(tangent).normalized()
        r = radii[idx] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for s in range(segs):
            a = 2.0 * pi * s / segs
            ring.append(p + (side * cos(a) + binorm * sin(a)) * r)
        rings.append(ring)
    return loft_rings(bm, rings, cap_start=cap_start, cap_end=cap_end)


def add_torus(bm, center, major_r, minor_r, maj_segs=28, min_segs=10, rot=(0, 0, 0), arc=2.0 * pi):
    """Build a full or partial torus in bmesh."""
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    c = Vector(center)
    full = abs(arc - 2.0 * pi) < 1e-4
    steps = maj_segs if full else maj_segs + 1
    rings = []
    for i in range(steps):
        u = (arc * i / maj_segs) if not full else (2.0 * pi * i / maj_segs)
        ca, sa = cos(u), sin(u)
        ring = []
        for j in range(min_segs):
            v = 2.0 * pi * j / min_segs
            cv, sv = cos(v), sin(v)
            local = Vector(((major_r + minor_r * cv) * ca, (major_r + minor_r * cv) * sa, minor_r * sv))
            ring.append(c + (rot_m @ local))
        rings.append(ring)
    vert_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    loop_count = len(vert_rings) if full else len(vert_rings) - 1
    for i in range(loop_count):
        r0 = vert_rings[i]
        r1 = vert_rings[(i + 1) % len(vert_rings)]
        for j in range(min_segs):
            k = (j + 1) % min_segs
            bm.faces.new((r0[j], r0[k], r1[k], r1[j]))
    if not full:
        bm.faces.new(list(reversed(vert_rings[0])))
        bm.faces.new(vert_rings[-1])


def add_box(bm, center, size, rot=(0, 0, 0), bevel=0.0):
    """Create a box transformed to center/size/rot, with optional edge bevel."""
    mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel > 0.0:
        verts = res["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    return res["verts"]


def add_prism_gem(bm, center, rx, ry, rz, segs=6, rot=(0, 0, 0)):
    """Faceted bipyramid crystal/gem."""
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    c = Vector(center)
    top = bm.verts.new(c + rot_m @ Vector((0, 0, rz)))
    bot = bm.verts.new(c + rot_m @ Vector((0, 0, -rz)))
    mid = []
    for i in range(segs):
        a = 2.0 * pi * i / segs
        mid.append(bm.verts.new(c + rot_m @ Vector((rx * cos(a), ry * sin(a), 0))))
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((mid[i], mid[j], top))
        bm.faces.new((mid[j], mid[i], bot))


def add_cylinder(bm, z0, z1, r0, r1, segs=16, center_xy=(0.0, 0.0), rot=(0, 0, 0)):
    """Tapered cylinder between z0 and z1."""
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    cx, cy = center_xy
    ring0, ring1 = [], []
    for i in range(segs):
        a = 2.0 * pi * i / segs
        ca, sa = cos(a), sin(a)
        ring0.append(rot_m @ Vector((cx + r0 * ca, cy + r0 * sa, z0)))
        ring1.append(rot_m @ Vector((cx + r1 * ca, cy + r1 * sa, z1)))
    loft_rings(bm, [ring0, ring1], cap_start=True, cap_end=True)


def add_grip(bm, z0, z1, rx=0.017, ry=0.013, wraps=9):
    """Cord-wrapped oval weapon grip."""
    rings = []
    segs = 14
    steps = wraps * 2 + 1
    for i in range(steps):
        t = i / (steps - 1)
        z = z0 + (z1 - z0) * t
        bulge = 1.0 + 0.08 * sin(t * pi)
        ridge = 1.0 + (0.06 if i % 2 == 1 else -0.02)
        ring = []
        for s in range(segs):
            a = 2.0 * pi * s / segs
            ring.append(Vector((rx * bulge * ridge * cos(a), ry * bulge * ridge * sin(a), z)))
        rings.append(ring)
    loft_rings(bm, rings, cap_start=True, cap_end=True)


def add_tassel(bm_cord, bm_fringe, start_pt, length=0.14):
    """Hanging silk knot + fringed tassel."""
    p0 = Vector(start_pt)
    pts = [p0 + Vector((0.008 * sin(t * 2.5), 0.004 * cos(t * 2.0), -length * 0.45 * t)) for t in [0.0, 0.33, 0.66, 1.0]]
    add_tube(bm_cord, pts, 0.0045, segs=8)
    bead_c = pts[-1]
    bmesh.ops.create_icosphere(bm_cord, subdivisions=2, radius=0.010, matrix=Matrix.Translation(bead_c))
    # Flared fringe cone
    add_cylinder(bm_fringe, bead_c.z - length * 0.55, bead_c.z - 0.005, 0.017, 0.006, segs=12, center_xy=(bead_c.x, bead_c.y))


def export_glb(out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
    )
    # Collect geometry summary
    tris = 0
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        tris += len(mesh.loop_triangles)
        for v in mesh.vertices:
            co = obj.matrix_world @ v.co
            mins.x = min(mins.x, co.x); mins.y = min(mins.y, co.y); mins.z = min(mins.z, co.z)
            maxs.x = max(maxs.x, co.x); maxs.y = max(maxs.y, co.y); maxs.z = max(maxs.z, co.z)
    size = maxs - mins
    return {
        "file": os.path.basename(out_path),
        "bytes": os.path.getsize(out_path),
        "triangles": tris,
        "bounds_m": [round(size.x, 3), round(size.z, 3), round(size.y, 3)],  # X, Y(up in glTF), Z
    }


# ---------------------------------------------------------------------------
# SWORD VARIANTS (4)
# ---------------------------------------------------------------------------

def build_sword_moonwater():
    """1. Moonwater Jian — straight double-edged ritual sword with crescent guard & jade fuller."""
    clear_scene()
    m_steel = make_mat("steel", (0.76, 0.82, 0.89), rough=0.22, metal=0.95)
    m_brass = make_mat("brass", (0.86, 0.66, 0.30), rough=0.28, metal=0.96)
    m_grip = make_mat("grip_navy", (0.12, 0.22, 0.30), rough=0.78, metal=0.0)
    m_jade = make_mat("gem_jade", (0.16, 0.88, 0.65), rough=0.18, metal=0.1, emit=(0.18, 0.95, 0.72), emit_strength=3.6)
    m_silk = make_mat("silk_teal", (0.16, 0.56, 0.52), rough=0.82, metal=0.0)

    # Diamond-section straight jian blade
    bm = bmesh.new()
    profile = [
        (0.11, 0.028, 0.0085),
        (0.26, 0.026, 0.0080),
        (0.56, 0.023, 0.0068),
        (0.84, 0.018, 0.0052),
        (0.95, 0.008, 0.0028),
        (1.01, 0.0005, 0.0005),
    ]
    rings = [
        [Vector((w, 0, z)), Vector((0, t, z)), Vector((-w, 0, z)), Vector((0, -t, z))]
        for z, w, t in profile
    ]
    loft_rings(bm, rings)
    link_mesh("jian_blade", bm, m_steel, auto_smooth_deg=25)

    # Glowing jade fuller inlay strip on both faces
    bm = bmesh.new()
    add_box(bm, (0, 0, 0.45), (0.007, 0.0155, 0.56), bevel=0.001)
    link_mesh("jian_fuller_glow", bm, m_jade)

    # Upturned crescent brass guard + collars + ring pommel
    bm = bmesh.new()
    pts_guard = []
    for i in range(15):
        u = -1.0 + 2.0 * i / 14.0
        x = u * 0.095
        z = 0.098 + 0.032 * (u * u)
        pts_guard.append(Vector((x, 0.0, z)))
    radii_guard = [0.007 + 0.011 * (1.0 - abs(-1.0 + 2.0 * i / 14.0)) for i in range(15)]
    add_tube(bm, pts_guard, radii_guard, segs=10)
    # Guard collar & pommel collar
    add_cylinder(bm, 0.082, 0.112, 0.020, 0.024, segs=12)
    add_cylinder(bm, -0.105, -0.085, 0.019, 0.016, segs=12)
    # Ring pommel
    add_torus(bm, (0, 0, -0.132), 0.028, 0.0075, maj_segs=24, min_segs=10, rot=(pi / 2, 0, 0))
    link_mesh("jian_fittings", bm, m_brass)

    # Center guard jade gem
    bm = bmesh.new()
    add_prism_gem(bm, (0, 0, 0.102), 0.012, 0.016, 0.016, segs=6)
    link_mesh("jian_gem", bm, m_jade)

    # Cord-wrapped grip
    bm = bmesh.new()
    add_grip(bm, -0.09, 0.085, rx=0.017, ry=0.013, wraps=9)
    link_mesh("jian_grip", bm, m_grip)

    # Hanging tassel from pommel ring
    bm_c = bmesh.new()
    bm_f = bmesh.new()
    add_tassel(bm_c, bm_f, (0, 0, -0.16), length=0.14)
    link_mesh("jian_tassel_cord", bm_c, m_brass)
    link_mesh("jian_tassel_fringe", bm_f, m_silk)


def build_sword_sunbreaker():
    """2. Sunbreaker Greatsword — heavy broad two-handed solar blade with flared sun crossguard."""
    clear_scene()
    m_blade = make_mat("sun_steel", (0.78, 0.72, 0.60), rough=0.28, metal=0.92)
    m_brass = make_mat("sun_brass", (0.90, 0.62, 0.22), rough=0.26, metal=0.96)
    m_bronze = make_mat("sun_bronze", (0.36, 0.22, 0.14), rough=0.42, metal=0.85)
    m_leather = make_mat("sun_leather", (0.28, 0.13, 0.08), rough=0.82, metal=0.0)
    m_ember = make_mat("gem_solar", (1.0, 0.58, 0.12), rough=0.15, metal=0.1, emit=(1.0, 0.52, 0.08), emit_strength=4.2)

    # Broad stepped hexagonal greatsword blade
    bm = bmesh.new()
    profile = [
        (0.16, 0.044, 0.013),   # ricasso
        (0.28, 0.056, 0.014),   # stepped shoulder flare
        (0.68, 0.052, 0.0125),
        (1.06, 0.044, 0.010),
        (1.24, 0.024, 0.006),
        (1.34, 0.001, 0.001),
    ]
    rings = []
    for z, w, t in profile:
        rings.append([
            Vector((w, 0, z)),
            Vector((w * 0.45, t, z)),
            Vector((-w * 0.45, t, z)),
            Vector((-w, 0, z)),
            Vector((-w * 0.45, -t, z)),
            Vector((w * 0.45, -t, z)),
        ])
    loft_rings(bm, rings)
    link_mesh("great_blade", bm, m_blade, auto_smooth_deg=28)

    # Twin glowing solar rune channels
    bm = bmesh.new()
    for sx in (-0.016, 0.016):
        add_box(bm, (sx, 0, 0.64), (0.007, 0.025, 0.68), bevel=0.001)
    add_prism_gem(bm, (0, 0, 0.15), 0.024, 0.024, 0.028, segs=8)
    link_mesh("great_solar_glow", bm, m_ember)

    # Wide flared solar crossguard + ray spikes + heavy faceted pommel
    bm = bmesh.new()
    for side in (-1, 1):
        # Main sweeping arm
        pts = [
            Vector((side * 0.02, 0, 0.145)),
            Vector((side * 0.10, 0, 0.150)),
            Vector((side * 0.17, 0, 0.175)),
            Vector((side * 0.21, 0, 0.205)),
        ]
        add_tube(bm, pts, [0.024, 0.019, 0.014, 0.007], segs=8)
        # Secondary lower sun-ray fin
        pts2 = [
            Vector((side * 0.04, 0, 0.125)),
            Vector((side * 0.12, 0, 0.118)),
            Vector((side * 0.16, 0, 0.132)),
        ]
        add_tube(bm, pts2, [0.014, 0.010, 0.005], segs=8)
    # Central guard housing
    add_box(bm, (0, 0, 0.148), (0.10, 0.042, 0.052), bevel=0.008)
    # Two-hand grip collars
    add_cylinder(bm, 0.10, 0.13, 0.024, 0.028, segs=12)
    add_cylinder(bm, -0.02, 0.01, 0.023, 0.023, segs=12)
    add_cylinder(bm, -0.18, -0.15, 0.026, 0.022, segs=12)
    # Heavy octahedron pommel
    add_prism_gem(bm, (0, 0, -0.215), 0.036, 0.032, 0.042, segs=6)
    link_mesh("great_guard_pommel", bm, m_brass)

    # Dark bronze blade collar plates
    bm = bmesh.new()
    add_box(bm, (0, 0, 0.22), (0.068, 0.028, 0.08), bevel=0.005)
    link_mesh("great_ricasso_plate", bm, m_bronze)

    # Long two-handed wrapped grip
    bm = bmesh.new()
    add_grip(bm, -0.16, 0.105, rx=0.021, ry=0.017, wraps=13)
    link_mesh("great_grip", bm, m_leather)


def build_sword_seraph_rapier():
    """3. Seraphic Estoc — slender diamond-section thrusting sword with swept silver-blue basket hilt."""
    clear_scene()
    m_silver = make_mat("seraph_silver", (0.85, 0.90, 0.96), rough=0.16, metal=0.98)
    m_blue_metal = make_mat("seraph_alloy", (0.34, 0.50, 0.76), rough=0.26, metal=0.92)
    m_grip = make_mat("seraph_grip", (0.14, 0.19, 0.34), rough=0.72, metal=0.0)
    m_sapphire = make_mat("gem_sapphire", (0.38, 0.74, 1.0), rough=0.12, metal=0.1, emit=(0.35, 0.72, 1.0), emit_strength=4.2)

    # Long needle-tapered diamond estoc blade
    bm = bmesh.new()
    profile = [
        (0.11, 0.016, 0.009),
        (0.24, 0.014, 0.008),
        (0.62, 0.011, 0.0065),
        (0.96, 0.007, 0.0042),
        (1.14, 0.0006, 0.0006),
    ]
    rings = [
        [Vector((w, 0, z)), Vector((0, t, z)), Vector((-w, 0, z)), Vector((0, -t, z))]
        for z, w, t in profile
    ]
    loft_rings(bm, rings)
    link_mesh("estoc_blade", bm, m_silver, auto_smooth_deg=22)

    # Swept silver basket-hilt arcs & quillons
    bm = bmesh.new()
    # Cross quillons (S-curved)
    q_pts = [
        Vector((-0.11, 0, 0.085)),
        Vector((-0.055, 0, 0.098)),
        Vector((0.0, 0, 0.102)),
        Vector((0.055, 0, 0.106)),
        Vector((0.11, 0, 0.122)),
    ]
    add_tube(bm, q_pts, [0.0045, 0.0065, 0.009, 0.0065, 0.0045], segs=10)
    # Knuckle bow curving from front quillon to pommel
    bow_pts = []
    for i in range(13):
        t = i / 12.0
        a = -0.35 * pi + t * 0.95 * pi
        x = 0.052 + 0.036 * sin(t * pi)
        z = 0.10 - t * 0.215
        bow_pts.append(Vector((x, 0.0, z)))
    add_tube(bm, bow_pts, 0.0055, segs=10)
    # Side basket rings (two swept protective loops on +Y and -Y)
    for sy in (-1, 1):
        loop = []
        for i in range(13):
            t = i / 12.0
            ang = t * pi
            x = 0.025 + 0.032 * sin(ang)
            y = sy * (0.012 + 0.034 * sin(ang))
            z = 0.102 - 0.115 * t
            loop.append(Vector((x, y, z)))
        add_tube(bm, loop, 0.0042, segs=8)
    # Finger ring above quillon
    add_torus(bm, (0.018, 0, 0.122), 0.020, 0.0042, maj_segs=20, min_segs=8, rot=(pi / 2, 0, 0))
    # Teardrop pommel
    add_prism_gem(bm, (0, 0, -0.125), 0.018, 0.018, 0.028, segs=10)
    link_mesh("estoc_basket", bm, m_silver)

    # Blue-alloy cup collar & ricasso sleeve
    bm = bmesh.new()
    add_cylinder(bm, 0.088, 0.115, 0.016, 0.030, segs=16)
    add_cylinder(bm, 0.115, 0.185, 0.015, 0.012, segs=8)
    link_mesh("estoc_cup", bm, m_blue_metal)

    # Floating sapphire focus gem in the swept hilt
    bm = bmesh.new()
    add_prism_gem(bm, (0.048, 0, 0.035), 0.010, 0.010, 0.018, segs=6)
    add_box(bm, (0, 0, 0.34), (0.0045, 0.014, 0.28), bevel=0.0008)
    link_mesh("estoc_sapphire", bm, m_sapphire)

    # Fluted grip
    bm = bmesh.new()
    add_grip(bm, -0.098, 0.088, rx=0.014, ry=0.012, wraps=10)
    link_mesh("estoc_grip", bm, m_grip)


def build_sword_crimson_dao():
    """4. Jade-Edge Dao — curved single-edged saber with disc guard and jade spine."""
    clear_scene()
    m_dark_steel = make_mat("dao_steel", (0.38, 0.44, 0.46), rough=0.25, metal=0.94)
    m_brass = make_mat("dao_brass", (0.85, 0.65, 0.28), rough=0.30, metal=0.95)
    m_crimson = make_mat("dao_crimson", (0.64, 0.13, 0.12), rough=0.78, metal=0.0)
    m_jade = make_mat("gem_dao_jade", (0.14, 0.88, 0.58), rough=0.16, metal=0.1, emit=(0.14, 0.92, 0.62), emit_strength=3.6)

    # Curved single-edged saber blade widening toward a clipped tip
    bm = bmesh.new()
    steps = 16
    rings = []
    for i in range(steps):
        t = i / (steps - 1)
        z = 0.095 + t * 0.80
        # Gentle backward curve of spine, forward belly near tip
        curve_x = -0.095 * (t ** 2.1)
        # Blade widens near t=0.72 then clips sharply to tip
        if t < 0.78:
            width = 0.034 + 0.026 * (t / 0.78) ** 1.3
        else:
            u = (t - 0.78) / 0.22
            width = 0.060 * (1.0 - u ** 1.2) + 0.001
        thick = 0.008 * (1.0 - 0.55 * t)
        # Single-edged cross-section: flat spine at x_back, sharp edge at x_front
        x_back = curve_x - width * 0.35
        x_mid = curve_x + width * 0.12
        x_edge = curve_x + width * 0.65
        rings.append([
            Vector((x_edge, 0.0, z)),
            Vector((x_mid, thick, z)),
            Vector((x_back, thick * 0.85, z)),
            Vector((x_back, -thick * 0.85, z)),
            Vector((x_mid, -thick, z)),
        ])
    loft_rings(bm, rings)
    link_mesh("dao_blade", bm, m_dark_steel, auto_smooth_deg=28)

    # Glowing jade spine inlay following blade curve
    bm = bmesh.new()
    pts_jade = []
    for i in range(10):
        t = 0.08 + 0.66 * (i / 9.0)
        z = 0.095 + t * 0.80
        curve_x = -0.095 * (t ** 2.1)
        width = 0.034 + 0.026 * (t / 0.78) ** 1.3
        pts_jade.append(Vector((curve_x - width * 0.22, 0.0, z)))
    add_tube(bm, pts_jade, 0.0068, segs=6)
    link_mesh("dao_jade_spine", bm, m_jade)

    # Beveled disc guard (hushou) + brass collar + pommel cap
    bm = bmesh.new()
    add_cylinder(bm, 0.084, 0.098, 0.056, 0.052, segs=24)
    add_torus(bm, (0, 0, 0.091), 0.055, 0.006, maj_segs=24, min_segs=8)
    add_cylinder(bm, 0.098, 0.125, 0.024, 0.020, segs=12)
    add_cylinder(bm, -0.118, -0.095, 0.022, 0.018, segs=12)
    add_torus(bm, (0, 0, -0.132), 0.018, 0.0055, maj_segs=18, min_segs=8, rot=(pi / 2, 0, 0))
    link_mesh("dao_brass", bm, m_brass)

    # Crimson cord grip
    bm = bmesh.new()
    add_grip(bm, -0.098, 0.084, rx=0.017, ry=0.014, wraps=9)
    link_mesh("dao_grip", bm, m_crimson)

    # Hanging tassel
    bm_c = bmesh.new()
    bm_f = bmesh.new()
    add_tassel(bm_c, bm_f, (0, 0, -0.15), length=0.11)
    link_mesh("dao_tassel_cord", bm_c, m_brass)
    link_mesh("dao_tassel_fringe", bm_f, m_crimson)


# ---------------------------------------------------------------------------
# BOW VARIANTS (4)
# ---------------------------------------------------------------------------

def add_nocked_arrow(bm_shaft, bm_head, bm_fletch, x_tail=-0.22, x_tip=0.46, z_pos=0.032, head_scale=1.0):
    """Add a slender arrow resting across the bow shelf so the bow silhouette reads clearly."""
    add_tube(bm_shaft, [Vector((x_tail, 0.018, z_pos)), Vector((x_tip - 0.06, 0.018, z_pos))], 0.0045, segs=8)
    # Broadhead
    head_rings = [
        [
            Vector((x_tip - 0.065, 0.018, z_pos + 0.011 * head_scale)),
            Vector((x_tip - 0.065, 0.018 + 0.005 * head_scale, z_pos)),
            Vector((x_tip - 0.065, 0.018, z_pos - 0.011 * head_scale)),
            Vector((x_tip - 0.065, 0.018 - 0.005 * head_scale, z_pos)),
        ],
        [
            Vector((x_tip, 0.018, z_pos + 0.0005)),
            Vector((x_tip, 0.018 + 0.0005, z_pos)),
            Vector((x_tip, 0.018, z_pos - 0.0005)),
            Vector((x_tip, 0.018 - 0.0005, z_pos)),
        ],
    ]
    loft_rings(bm_head, head_rings)
    # Three fletching vanes
    for k in range(3):
        ang = k * (2.0 * pi / 3.0) + 0.4
        dy = cos(ang) * 0.018
        dz = sin(ang) * 0.018
        v0 = bm_fletch.verts.new(Vector((x_tail + 0.02, 0.018, z_pos)))
        v1 = bm_fletch.verts.new(Vector((x_tail + 0.11, 0.018, z_pos)))
        v2 = bm_fletch.verts.new(Vector((x_tail + 0.085, 0.018 + dy, z_pos + dz)))
        v3 = bm_fletch.verts.new(Vector((x_tail + 0.01, 0.018 + dy * 0.85, z_pos + dz * 0.85)))
        bm_fletch.faces.new((v0, v1, v2, v3))


def build_bow_ash_recurve():
    """5. Windrise Recurve — laminated ash & horn recurve bow with leather grip & arrow."""
    clear_scene()
    m_wood = make_mat("ash_wood", (0.52, 0.34, 0.18), rough=0.58, metal=0.0)
    m_horn = make_mat("horn_tip", (0.84, 0.78, 0.65), rough=0.38, metal=0.0)
    m_leather = make_mat("bow_leather", (0.30, 0.18, 0.10), rough=0.82, metal=0.0)
    m_string = make_mat("bow_string", (0.90, 0.88, 0.80), rough=0.65, metal=0.0)
    m_steel = make_mat("arrow_steel", (0.74, 0.78, 0.84), rough=0.25, metal=0.92)
    m_fletch = make_mat("fletch_sky", (0.88, 0.94, 0.98), rough=0.75, metal=0.0)

    # Smooth recurve limb curve (upper & lower symmetric)
    bm = bmesh.new()
    pts = []
    radii = []
    steps = 25
    for i in range(steps):
        s = -1.0 + 2.0 * i / (steps - 1)  # -1 .. +1
        a = abs(s)
        z = s * 0.68
        # Classic recurve: forward riser, sweeps back through working limb, tips recurve forward
        x = 0.02 - 0.24 * (a ** 1.75) + 0.095 * (a ** 4.2)
        pts.append(Vector((x, 0.0, z)))
        radii.append(0.020 - 0.012 * (a ** 1.2))
    add_tube(bm, pts, radii, segs=12)
    # Sculpted arrow shelf block
    add_box(bm, (0.028, 0.016, 0.022), (0.044, 0.024, 0.014), bevel=0.003)
    link_mesh("recurve_limbs", bm, m_wood)

    # Horn tip overlays (siyahs)
    bm = bmesh.new()
    for sign in (-1, 1):
        tip_pts = [
            Vector((-0.135, 0, sign * 0.60)),
            Vector((-0.125, 0, sign * 0.68)),
            Vector((-0.095, 0, sign * 0.73)),
        ]
        add_tube(bm, tip_pts, [0.011, 0.0085, 0.0055], segs=10)
    link_mesh("recurve_tips", bm, m_horn)

    # Leather wrapped riser grip
    bm = bmesh.new()
    add_grip(bm, -0.095, 0.065, rx=0.023, ry=0.018, wraps=8)
    link_mesh("recurve_grip", bm, m_leather)

    # Taut bowstring
    bm = bmesh.new()
    add_tube(bm, [Vector((-0.105, 0, -0.71)), Vector((-0.105, 0, 0.71))], 0.0024, segs=6)
    link_mesh("recurve_string", bm, m_string)

    # Resting arrow
    bm_s, bm_h, bm_f = bmesh.new(), bmesh.new(), bmesh.new()
    add_nocked_arrow(bm_s, bm_h, bm_f, x_tail=-0.12, x_tip=0.48, z_pos=0.036, head_scale=1.0)
    link_mesh("recurve_arrow_shaft", bm_s, m_wood)
    link_mesh("recurve_arrow_head", bm_h, m_steel)
    link_mesh("recurve_arrow_fletch", bm_f, m_fletch)


def build_bow_surya_greatbow():
    """6. Surya Greatbow — tall golden-brass & dark-iron solar warbow with limb fins."""
    clear_scene()
    m_brass = make_mat("surya_brass", (0.90, 0.66, 0.24), rough=0.25, metal=0.96)
    m_iron = make_mat("surya_iron", (0.24, 0.17, 0.14), rough=0.40, metal=0.88)
    m_ember = make_mat("surya_ember", (1.0, 0.56, 0.12), rough=0.14, metal=0.1, emit=(1.0, 0.52, 0.08), emit_strength=4.5)
    m_grip = make_mat("surya_grip", (0.48, 0.16, 0.08), rough=0.78, metal=0.0)
    m_string = make_mat("surya_string", (0.95, 0.80, 0.45), rough=0.45, metal=0.4)

    # Heavy dark-iron core limbs (tall 1.8m warbow)
    bm = bmesh.new()
    pts, radii = [], []
    for i in range(27):
        s = -1.0 + 2.0 * i / 26.0
        a = abs(s)
        z = s * 0.88
        x = 0.03 - 0.30 * (a ** 1.65) + 0.08 * (a ** 4.0)
        pts.append(Vector((x, 0, z)))
        radii.append(0.026 - 0.015 * (a ** 1.15))
    add_tube(bm, pts, radii, segs=8)
    link_mesh("surya_limbs", bm, m_iron)

    # Brass solar fin plates & twin curved stabilizer arcs
    bm = bmesh.new()
    add_box(bm, (0.045, 0, 0.0), (0.055, 0.036, 0.26), bevel=0.008)
    for sign in (-1, 1):
        # Swept stabilizer arc on outer face of each limb
        arc_pts = [
            Vector((0.04, 0, sign * 0.14)),
            Vector((0.06, 0, sign * 0.34)),
            Vector((-0.02, 0, sign * 0.54)),
            Vector((-0.14, 0, sign * 0.72)),
        ]
        add_tube(bm, arc_pts, [0.012, 0.010, 0.008, 0.005], segs=8)
        # Solar ray fins sticking forward
        for zf, xf, sz in [(0.24, 0.06, 0.065), (0.44, 0.01, 0.055), (0.64, -0.08, 0.045)]:
            add_box(bm, (xf + 0.025, 0, sign * zf), (sz, 0.012, 0.022), rot=(0, sign * 0.42, 0), bevel=0.002)
        # Heavy brass tip caps
        add_prism_gem(bm, (-0.19, 0, sign * 0.89), 0.014, 0.014, 0.035, segs=6)
    link_mesh("surya_brass", bm, m_brass)

    # Glowing amber solar core crystal & glowing arrow rest ring
    bm = bmesh.new()
    add_prism_gem(bm, (0.085, 0, 0.042), 0.016, 0.016, 0.026, segs=8)
    add_torus(bm, (0.048, 0.018, 0.042), 0.026, 0.004, maj_segs=20, min_segs=8, rot=(0, pi / 2, 0))
    link_mesh("surya_ember_core", bm, m_ember)

    # Grip
    bm = bmesh.new()
    add_grip(bm, -0.10, 0.07, rx=0.025, ry=0.020, wraps=9)
    link_mesh("surya_grip", bm, m_grip)

    # Heavy bowstring
    bm = bmesh.new()
    add_tube(bm, [Vector((-0.19, 0, -0.87)), Vector((-0.19, 0, 0.87))], 0.0032, segs=6)
    link_mesh("surya_string", bm, m_string)

    # Heavy war arrow with ember broadhead
    bm_s, bm_h, bm_f = bmesh.new(), bmesh.new(), bmesh.new()
    add_nocked_arrow(bm_s, bm_h, bm_f, x_tail=-0.20, x_tip=0.58, z_pos=0.042, head_scale=1.55)
    link_mesh("surya_arrow_shaft", bm_s, m_iron)
    link_mesh("surya_arrow_head", bm_h, m_ember)
    link_mesh("surya_arrow_fletch", bm_f, m_brass)


def build_bow_zephyr_shortbow():
    """7. Bamboo Swallow Shortbow — compact asymmetric reflex lacquer-and-jade horsebow."""
    clear_scene()
    m_jade_lacq = make_mat("zephyr_jade", (0.14, 0.42, 0.34), rough=0.32, metal=0.15)
    m_crimson = make_mat("zephyr_crimson", (0.68, 0.14, 0.13), rough=0.65, metal=0.0)
    m_brass = make_mat("zephyr_brass", (0.86, 0.68, 0.30), rough=0.28, metal=0.95)
    m_glow = make_mat("zephyr_glow", (0.18, 0.90, 0.62), rough=0.16, metal=0.1, emit=(0.18, 0.92, 0.64), emit_strength=3.6)
    m_string = make_mat("zephyr_string", (0.92, 0.90, 0.84), rough=0.65, metal=0.0)

    # Compact strongly reflexed asymmetric horsebow
    bm = bmesh.new()
    pts, radii = [], []
    for i in range(25):
        s = -1.0 + 2.0 * i / 24.0
        # Asymmetric: upper limb slightly longer
        z = s * 0.56 + 0.03
        a = abs(s)
        x = 0.035 - 0.25 * (a ** 1.55) + 0.14 * (a ** 3.4)
        pts.append(Vector((x, 0, z)))
        radii.append(0.017 - 0.009 * (a ** 1.1))
    add_tube(bm, pts, radii, segs=10)
    link_mesh("zephyr_limbs", bm, m_jade_lacq)

    # Crimson silk wrapping bands along limbs + grip
    bm = bmesh.new()
    add_grip(bm, -0.075, 0.065, rx=0.020, ry=0.015, wraps=7)
    for z_band in (-0.32, -0.18, 0.22, 0.38):
        s = (z_band - 0.03) / 0.56
        a = abs(s)
        xb = 0.035 - 0.25 * (a ** 1.55) + 0.14 * (a ** 3.4)
        add_box(bm, (xb, 0, z_band), (0.032, 0.032, 0.036), bevel=0.006)
    link_mesh("zephyr_crimson", bm, m_crimson)

    # Glowing jade limb tips (siyahs)
    bm = bmesh.new()
    for sign in (-1, 1):
        z0 = sign * 0.48 + 0.03
        z1 = sign * 0.58 + 0.03
        add_tube(bm, [Vector((-0.10, 0, z0)), Vector((-0.055, 0, z1))], [0.010, 0.006], segs=8)
    link_mesh("zephyr_jade_tips", bm, m_glow)

    # Hanging tassel on lower limb
    bm_c, bm_f = bmesh.new(), bmesh.new()
    add_tassel(bm_c, bm_f, (-0.06, 0, -0.55), length=0.12)
    link_mesh("zephyr_tassel_cord", bm_c, m_brass)
    link_mesh("zephyr_tassel_fringe", bm_f, m_crimson)

    # String
    bm = bmesh.new()
    add_tube(bm, [Vector((-0.07, 0, -0.54)), Vector((-0.07, 0, 0.60))], 0.0022, segs=6)
    link_mesh("zephyr_string", bm, m_string)

    # Twin arrows (highlighting Twin Nock behavior!)
    bm_s, bm_h, bm_f = bmesh.new(), bmesh.new(), bmesh.new()
    add_nocked_arrow(bm_s, bm_h, bm_f, x_tail=-0.08, x_tip=0.40, z_pos=0.048, head_scale=0.9)
    add_nocked_arrow(bm_s, bm_h, bm_f, x_tail=-0.08, x_tip=0.39, z_pos=0.022, head_scale=0.9)
    link_mesh("zephyr_arrows_shaft", bm_s, m_jade_lacq)
    link_mesh("zephyr_arrows_head", bm_h, m_brass)
    link_mesh("zephyr_arrows_fletch", bm_f, m_crimson)


def build_bow_sephirot_arbalest():
    """8. Astral Sight Bow — silver-alloy geometric compound-arc bow with twin sighting rings & sapphire prisms."""
    clear_scene()
    m_silver = make_mat("astral_silver", (0.82, 0.88, 0.96), rough=0.18, metal=0.96)
    m_indigo = make_mat("astral_indigo", (0.18, 0.28, 0.48), rough=0.34, metal=0.82)
    m_sapphire = make_mat("astral_sapphire", (0.38, 0.74, 1.0), rough=0.12, metal=0.1, emit=(0.35, 0.72, 1.0), emit_strength=4.4)
    m_grip = make_mat("astral_grip", (0.14, 0.18, 0.28), rough=0.75, metal=0.0)

    # Faceted angular silver-alloy limbs with split twin spars
    bm = bmesh.new()
    for sign in (-1, 1):
        # Inner spar
        p_in = [
            Vector((0.02, 0, sign * 0.11)),
            Vector((-0.02, 0, sign * 0.34)),
            Vector((-0.12, 0, sign * 0.56)),
            Vector((-0.16, 0, sign * 0.72)),
        ]
        add_tube(bm, p_in, [0.014, 0.012, 0.010, 0.007], segs=6)
        # Outer offset geometric strut
        p_out = [
            Vector((0.055, 0, sign * 0.16)),
            Vector((0.045, 0, sign * 0.36)),
            Vector((-0.06, 0, sign * 0.58)),
            Vector((-0.16, 0, sign * 0.72)),
        ]
        add_tube(bm, p_out, [0.009, 0.008, 0.007, 0.006], segs=6)
    # Twin concentric sighting rings at the riser
    add_torus(bm, (0.065, 0, 0.03), 0.072, 0.0055, maj_segs=28, min_segs=8, rot=(0, pi / 2, 0))
    add_torus(bm, (0.095, 0, 0.03), 0.042, 0.0040, maj_segs=24, min_segs=8, rot=(0, pi / 2, 0))
    link_mesh("astral_frame", bm, m_silver)

    # Indigo alloy riser housing & cam wheels at limb tips
    bm = bmesh.new()
    add_box(bm, (0.02, 0, 0.0), (0.042, 0.028, 0.24), bevel=0.006)
    for sign in (-1, 1):
        add_torus(bm, (-0.16, 0, sign * 0.72), 0.024, 0.006, maj_segs=18, min_segs=8, rot=(pi / 2, 0, 0))
    link_mesh("astral_indigo", bm, m_indigo)

    # Floating sapphire focus prisms & luminous energy bowstring
    bm = bmesh.new()
    for sign in (-1, 1):
        add_prism_gem(bm, (0.005, 0, sign * 0.36), 0.013, 0.013, 0.032, segs=6)
    add_tube(bm, [Vector((-0.175, 0, -0.72)), Vector((-0.175, 0, 0.72))], 0.0028, segs=6)
    link_mesh("astral_sapphire", bm, m_sapphire)

    # Grip
    bm = bmesh.new()
    add_grip(bm, -0.09, 0.07, rx=0.019, ry=0.015, wraps=8)
    link_mesh("astral_grip", bm, m_grip)

    # Crystal-tipped arrow
    bm_s, bm_h, bm_f = bmesh.new(), bmesh.new(), bmesh.new()
    add_nocked_arrow(bm_s, bm_h, bm_f, x_tail=-0.18, x_tip=0.46, z_pos=0.03, head_scale=1.1)
    link_mesh("astral_arrow_shaft", bm_s, m_silver)
    link_mesh("astral_arrow_head", bm_h, m_sapphire)
    link_mesh("astral_arrow_fletch", bm_f, m_sapphire)


# ---------------------------------------------------------------------------
# GRIMOIRE VARIANTS (4)
# ---------------------------------------------------------------------------

def build_open_book_base(
    cover_w=0.22,
    cover_h=0.31,
    cover_t=0.014,
    open_angle=radians(36),
    page_layers=5,
    page_w_frac=0.90,
    page_h_frac=0.92,
):
    """Build reusable bmeshes (covers, spine, pages) for an open floating grimoire."""
    bm_cover = bmesh.new()
    bm_pages = bmesh.new()

    # Spine centered on origin, facing -X, pages opening toward +X
    add_box(bm_cover, (-0.012, 0, 0), (0.026, 0.044, cover_h + 0.006), bevel=0.005)
    # Raised spine ribs
    for rz in (-0.36, -0.14, 0.14, 0.36):
        add_box(bm_cover, (-0.022, 0, rz * cover_h), (0.012, 0.048, 0.012), bevel=0.002)

    # Two angled hardcover boards opening toward +X
    for side in (-1, 1):
        ang = side * open_angle
        # Pivot around (0, side*0.016, 0)
        dx = cos(ang) * (cover_w * 0.5)
        dy = side * (0.016 + sin(abs(ang)) * (cover_w * 0.5))
        add_box(
            bm_cover,
            (dx, dy, 0),
            (cover_w, cover_t, cover_h),
            rot=(0, 0, ang),
            bevel=0.003,
        )

    # Fanned parchment page blocks between the covers
    pw = cover_w * page_w_frac
    ph = cover_h * page_h_frac
    for side in (-1, 1):
        for k in range(page_layers):
            frac = (k + 0.5) / page_layers
            ang = side * (open_angle * (0.22 + 0.68 * frac))
            dx = cos(ang) * (pw * 0.5) + 0.004
            dy = side * (0.008 + sin(abs(ang)) * (pw * 0.5))
            add_box(
                bm_pages,
                (dx, dy, 0),
                (pw, 0.0065, ph),
                rot=(0, 0, ang),
                bevel=0.001,
            )

    return bm_cover, bm_pages


def build_grimoire_sefer():
    """9. Sefer Yetzirah Codex — indigo-leather tome with silver clasps & orbiting sapphire rune ring."""
    clear_scene()
    m_leather = make_mat("sefer_indigo", (0.12, 0.19, 0.36), rough=0.68, metal=0.05)
    m_silver = make_mat("sefer_silver", (0.82, 0.88, 0.95), rough=0.20, metal=0.96)
    m_parch = make_mat("sefer_parchment", (0.92, 0.88, 0.78), rough=0.86, metal=0.0)
    m_glow = make_mat("sefer_sapphire", (0.40, 0.76, 1.0), rough=0.14, metal=0.1, emit=(0.38, 0.74, 1.0), emit_strength=4.2)

    open_ang = radians(38)
    cw, ch = 0.23, 0.32
    bm_cover, bm_pages = build_open_book_base(cover_w=cw, cover_h=ch, open_angle=open_ang, page_layers=5)
    link_mesh("sefer_cover", bm_cover, m_leather)
    link_mesh("sefer_pages", bm_pages, m_parch)

    # Silver corner clasps & Tree-of-Life cover relief studs
    bm = bmesh.new()
    for side in (-1, 1):
        ang = side * open_ang
        ca, sa = cos(ang), sin(ang)
        for sz in (-1, 1):
            cx = ca * (cw - 0.018)
            cy = side * (0.016 + abs(sa) * (cw - 0.018))
            add_box(bm, (cx, cy, sz * (ch * 0.5 - 0.018)), (0.040, 0.022, 0.040), rot=(0, 0, ang), bevel=0.003)
        # Geometric emblem nodes on the outer face of each cover
        nx, ny = -sin(ang) * side * 0.012, cos(ang) * side * 0.012
        for u, v in [(0.5, 0.30), (0.35, 0.16), (0.65, 0.16), (0.5, 0.0), (0.35, -0.16), (0.65, -0.16), (0.5, -0.30)]:
            px = ca * (cw * u) + nx
            py = side * (0.016 + abs(sa) * (cw * u)) + ny
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.009, matrix=Matrix.Translation((px, py, ch * v)))
    # Orbiting silver halo ring
    add_torus(bm, (0.09, 0, 0.0), 0.245, 0.0055, maj_segs=36, min_segs=8, rot=(radians(62), radians(22), 0))
    link_mesh("sefer_silver", bm, m_silver)

    # Glowing sapphire core rune + orbiting ring segments + page glyph lines
    bm = bmesh.new()
    add_torus(bm, (0.09, 0, 0.0), 0.232, 0.0032, maj_segs=32, min_segs=6, rot=(radians(62), radians(22), 0))
    add_prism_gem(bm, (0.16, 0, 0.04), 0.016, 0.016, 0.036, segs=6)
    for k in range(4):
        a = k * pi / 2.0
        add_prism_gem(bm, (0.09 + 0.245 * cos(a), 0.12 * sin(a), 0.21 * sin(a)), 0.008, 0.008, 0.014, segs=4)
    link_mesh("sefer_glow", bm, m_glow)


def build_grimoire_agni_sutra():
    """10. Agni Mandala Folio — wide saffron-and-gold solar folio with brass mandala & ember crystal."""
    clear_scene()
    m_saffron = make_mat("agni_saffron", (0.76, 0.30, 0.08), rough=0.62, metal=0.08)
    m_gold = make_mat("agni_gold", (0.94, 0.70, 0.24), rough=0.22, metal=0.96)
    m_parch = make_mat("agni_parchment", (0.95, 0.86, 0.66), rough=0.84, metal=0.0)
    m_ember = make_mat("agni_ember", (1.0, 0.60, 0.14), rough=0.14, metal=0.1, emit=(1.0, 0.56, 0.10), emit_strength=4.5)

    # Wide horizontal folio proportions (shorter, wider than codex)
    open_ang = radians(48)
    cw, ch = 0.28, 0.22
    bm_cover, bm_pages = build_open_book_base(cover_w=cw, cover_h=ch, open_angle=open_ang, page_layers=6)
    link_mesh("agni_cover", bm_cover, m_saffron)
    link_mesh("agni_pages", bm_pages, m_parch)

    # Concentric brass mandala plates on covers & gilded frame borders
    bm = bmesh.new()
    for side in (-1, 1):
        ang = side * open_ang
        ca, sa = cos(ang), sin(ang)
        cx = ca * (cw * 0.52)
        cy = side * (0.016 + abs(sa) * (cw * 0.52))
        nx = -sin(ang) * side * 0.011
        ny = cos(ang) * side * 0.011
        # Concentric mandala rings on outer cover
        add_torus(bm, (cx + nx, cy + ny, 0), 0.068, 0.005, maj_segs=24, min_segs=8, rot=(pi / 2, 0, ang))
        add_torus(bm, (cx + nx, cy + ny, 0), 0.040, 0.004, maj_segs=20, min_segs=8, rot=(pi / 2, 0, ang))
        # Gilded spine & edge strips
        add_box(bm, (ca * (cw - 0.008), side * (0.016 + abs(sa) * (cw - 0.008)), 0), (0.018, 0.020, ch + 0.006), rot=(0, 0, ang), bevel=0.002)
    # Concentric floating mandala rings above the open pages
    add_torus(bm, (0.18, 0, 0.0), 0.115, 0.0045, maj_segs=28, min_segs=8, rot=(0, pi / 2, 0))
    add_torus(bm, (0.20, 0, 0.0), 0.072, 0.0035, maj_segs=24, min_segs=8, rot=(0, pi / 2, 0))
    link_mesh("agni_gold", bm, m_gold)

    # Radiant floating solar ember crystal + ray spokes
    bm = bmesh.new()
    add_prism_gem(bm, (0.19, 0, 0.0), 0.024, 0.024, 0.034, segs=8)
    for k in range(8):
        a = k * pi / 4.0
        add_box(bm, (0.19, 0.095 * cos(a), 0.095 * sin(a)), (0.006, 0.032, 0.007), rot=(a, 0, 0))
    link_mesh("agni_ember", bm, m_ember)


def build_grimoire_jade_scroll():
    """11. Verdant Talisman Compendium — jade-lacquered accordion folio with floating paper talismans."""
    clear_scene()
    m_jade_wood = make_mat("comp_jade", (0.12, 0.44, 0.34), rough=0.32, metal=0.14)
    m_vermilion = make_mat("comp_vermilion", (0.72, 0.16, 0.14), rough=0.70, metal=0.0)
    m_brass = make_mat("comp_brass", (0.86, 0.68, 0.30), rough=0.28, metal=0.94)
    m_paper = make_mat("comp_paper", (0.94, 0.90, 0.74), rough=0.88, metal=0.0)
    m_talisman = make_mat("comp_talisman", (0.22, 0.92, 0.64), rough=0.25, metal=0.05, emit=(0.20, 0.94, 0.66), emit_strength=3.6)

    # Accordion-fold scripture fan: wooden end covers + zig-zag folded panels
    bm_cov = bmesh.new()
    bm_pap = bmesh.new()
    panel_w = 0.095
    panel_h = 0.29
    zig_angles = [-radians(44), radians(42), -radians(40), radians(40), -radians(42), radians(44)]
    # Start slightly left so the accordion fans across Y
    cur = Vector((0.02, -0.20, 0.0))
    # Left wooden end board
    add_box(bm_cov, (cur.x - 0.015, cur.y - 0.012, 0), (0.018, panel_w * 1.12, panel_h + 0.016), rot=(0, 0, radians(14)), bevel=0.003)
    for idx, ang in enumerate(zig_angles):
        step = Vector((sin(ang) * panel_w, cos(ang) * panel_w * 0.72, 0.0))
        mid = cur + step * 0.5
        yaw = math.atan2(step.y, step.x)
        add_box(bm_pap, mid, (step.length, 0.0055, panel_h), rot=(0, 0, yaw), bevel=0.0008)
        cur = cur + step
    # Right wooden end board
    add_box(bm_cov, (cur.x + 0.015, cur.y + 0.012, 0), (0.018, panel_w * 1.12, panel_h + 0.016), rot=(0, 0, -radians(14)), bevel=0.003)
    link_mesh("comp_covers", bm_cov, m_jade_wood)
    link_mesh("comp_accordion_pages", bm_pap, m_paper)

    # Brass corner caps & decorative jade bi-disc medallion behind the fan
    bm = bmesh.new()
    add_torus(bm, (-0.04, 0.0, 0.0), 0.115, 0.009, maj_segs=28, min_segs=8, rot=(0, pi / 2, 0))
    for sy in (-0.21, 0.21):
        for sz in (-0.14, 0.14):
            add_box(bm, (0.02, sy, sz), (0.024, 0.032, 0.028), bevel=0.003)
    link_mesh("comp_brass", bm, m_brass)

    # Vermilion binding cord & hanging tassel
    bm_c, bm_f = bmesh.new(), bmesh.new()
    add_tassel(bm_c, bm_f, (-0.04, 0.0, -0.12), length=0.14)
    link_mesh("comp_cord", bm_c, m_brass)
    link_mesh("comp_tassel", bm_f, m_vermilion)

    # 3 floating glowing paper talisman slips fanning out in front (+X)
    bm = bmesh.new()
    for oy, oz, rz in [(-0.12, 0.08, -0.25), (0.0, 0.14, 0.0), (0.12, 0.06, 0.25)]:
        add_box(bm, (0.16, oy, oz), (0.004, 0.048, 0.135), rot=(rz, -0.18, 0.12), bevel=0.0006)
    link_mesh("comp_talismans", bm, m_talisman)


def build_grimoire_obsidian_lexicon():
    """12. Hollow Lexicon — heavy chained basalt & brass grimoire with recessed violet-amber rift crystal."""
    clear_scene()
    m_basalt = make_mat("lex_basalt", (0.16, 0.17, 0.22), rough=0.52, metal=0.22)
    m_brass = make_mat("lex_brass", (0.76, 0.56, 0.26), rough=0.34, metal=0.92)
    m_iron = make_mat("lex_iron", (0.22, 0.24, 0.28), rough=0.45, metal=0.90)
    m_parch = make_mat("lex_parchment", (0.82, 0.76, 0.64), rough=0.90, metal=0.0)
    m_rift = make_mat("lex_rift", (0.74, 0.42, 1.0), rough=0.12, metal=0.1, emit=(0.72, 0.36, 1.0), emit_strength=4.5)

    # Heavy thick basalt tome
    open_ang = radians(32)
    cw, ch = 0.25, 0.35
    bm_cover, bm_pages = build_open_book_base(cover_w=cw, cover_h=ch, cover_t=0.022, open_angle=open_ang, page_layers=5)
    link_mesh("lex_cover", bm_cover, m_basalt)
    link_mesh("lex_pages", bm_pages, m_parch)

    # Notched iron spine teeth & draped binding chain links
    bm = bmesh.new()
    for rz in (-0.14, -0.07, 0.0, 0.07, 0.14):
        add_box(bm, (-0.032, 0, rz), (0.026, 0.056, 0.022), bevel=0.003)
    # Chain links wrapping horizontally across the outer covers
    for side in (-1, 1):
        ang = side * open_ang
        ca, sa = cos(ang), sin(ang)
        nx, ny = -sin(ang) * side * 0.018, cos(ang) * side * 0.018
        for k in range(5):
            u = 0.18 + k * 0.17
            px = ca * (cw * u) + nx
            py = side * (0.016 + abs(sa) * (cw * u)) + ny
            rot_x = pi / 2 if k % 2 == 0 else 0.0
            add_torus(bm, (px, py, 0.06), 0.016, 0.0045, maj_segs=14, min_segs=6, rot=(rot_x, 0, ang))
            add_torus(bm, (px, py, -0.06), 0.016, 0.0045, maj_segs=14, min_segs=6, rot=(rot_x, 0, ang))
    link_mesh("lex_iron_chains", bm, m_iron)

    # Weathered brass corner armor brackets
    bm = bmesh.new()
    for side in (-1, 1):
        ang = side * open_ang
        ca, sa = cos(ang), sin(ang)
        for sz in (-1, 1):
            cx = ca * (cw - 0.022)
            cy = side * (0.016 + abs(sa) * (cw - 0.022))
            add_box(bm, (cx, cy, sz * (ch * 0.5 - 0.022)), (0.052, 0.032, 0.052), rot=(0, 0, ang), bevel=0.004)
    link_mesh("lex_brass_corners", bm, m_brass)

    # Floating violet rift prism & twin shard splinters between open pages
    bm = bmesh.new()
    add_prism_gem(bm, (0.17, 0, 0.0), 0.022, 0.022, 0.064, segs=6)
    add_prism_gem(bm, (0.15, 0.055, 0.075), 0.009, 0.009, 0.028, segs=5, rot=(0.25, 0.1, 0))
    add_prism_gem(bm, (0.15, -0.055, -0.070), 0.009, 0.009, 0.028, segs=5, rot=(-0.25, -0.1, 0))
    link_mesh("lex_rift_crystal", bm, m_rift)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

BUILDERS = [
    ("sword_moonwater", build_sword_moonwater),
    ("sword_sunbreaker", build_sword_sunbreaker),
    ("sword_seraph_rapier", build_sword_seraph_rapier),
    ("sword_crimson_dao", build_sword_crimson_dao),
    ("bow_ash_recurve", build_bow_ash_recurve),
    ("bow_surya_greatbow", build_bow_surya_greatbow),
    ("bow_zephyr_shortbow", build_bow_zephyr_shortbow),
    ("bow_sephirot_arbalest", build_bow_sephirot_arbalest),
    ("grimoire_sefer", build_grimoire_sefer),
    ("grimoire_agni_sutra", build_grimoire_agni_sutra),
    ("grimoire_jade_scroll", build_grimoire_jade_scroll),
    ("grimoire_obsidian_lexicon", build_grimoire_obsidian_lexicon),
]


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    out_dir = args[0] if args else "public/armory"
    os.makedirs(out_dir, exist_ok=True)
    manifest = []
    for name, fn in BUILDERS:
        fn()
        info = export_glb(os.path.join(out_dir, f"{name}.glb"))
        manifest.append(info)
        print(f"[armory] {info['file']}: {info['triangles']} tris, {info['bytes']} B, bounds={info['bounds_m']}")
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"[armory] Exported {len(manifest)} GLBs to {out_dir}")


if __name__ == "__main__":
    main()
