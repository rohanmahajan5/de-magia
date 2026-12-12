"""Surya Kund: red-sandstone Vedic temple courtyard ringed by a lotus tank. blender -b --python build_vedic.py"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

ID = "vedic"
reset()
rng = random.Random(11)
man = Manifest(ID, "Surya Kund")

# ---- materials
# Palette from references: Genshin Chenyu Vale sunrise + Sumeru City (warm stone, lush green, turquoise water),
# Elden Ring Leyndell gilding. Rose-orange sandstone, cream trim, gold finials, pink lotus.
M_red = pbr("ved_sandstone", "red_sandstone_wall", 2.6, recolor=dict(sat=1.5, bright=1.5, tint=(1.25, 0.82, 0.62)))
M_cream = pbr("ved_cream", "sandstone_blocks_05", 2.8, recolor=dict(sat=1.1, bright=1.2, tint=(1.06, 0.98, 0.86)))
M_floor = pbr("ved_floor", "marble_01", 3.0, recolor=dict(sat=1.15, bright=0.98, tint=(1.08, 0.96, 0.82)))
M_pave = pbr("ved_pave", "red_sandstone_pavement", 3.0, recolor=dict(sat=1.4, bright=1.9, tint=(1.2, 0.85, 0.7)))
M_ground = pbr("ved_ground", "aerial_grass_rock", 9.0, recolor=dict(sat=1.5, bright=1.25, tint=(0.8, 1.1, 0.62)))
M_bark = pbr("ved_bark", "pine_bark", 1.2, recolor=dict(sat=0.8, bright=1.1))
M_gold = flat("ved_gold", (1.0, 0.7, 0.25), 0.85, 0.3, emission=(1.0, 0.55, 0.12), strength=0.6)
M_inlay = flat("ved_inlay", (1.0, 0.62, 0.2), 0.6, 0.35, emission=(1.0, 0.45, 0.1), strength=1.5)
M_leaf = flat("ved_leaf", (0.1, 0.45, 0.12), 0.0, 0.85)
M_leaf2 = flat("ved_blossom", (1.0, 0.25, 0.45), 0.0, 0.85, emission=(1.0, 0.3, 0.5), strength=0.1)
M_pad = flat("ved_lotus_pad", (0.2, 0.6, 0.3), 0.0, 0.6)
M_lotus = flat("ved_lotus", (1.0, 0.55, 0.75), 0.0, 0.6, emission=(1.0, 0.4, 0.6), strength=0.5)
M_water = flat("fx_water_ved", (0.1, 0.6, 0.65), 0.0, 0.1)
M_veil = flat("fx_veil_ved", (1.0, 0.8, 0.5), 0.0, 1.0, emission=(1.0, 0.62, 0.22), strength=5.0)
M_cloth = flat("ved_flag", (1.0, 0.45, 0.08), 0.0, 0.8, emission=(1.0, 0.35, 0.05), strength=0.15)

static, props = [], []
S = static.append
SQ = math.pi / 4

def sq(name, half, z0, z1, mat, loc=(0, 0, 0), half1=None):
    """Square slab/frustum of half-width `half` (to half1 at the top)."""
    k = math.sqrt(2)
    if half1 is None:
        return box(name, (half * 2, half * 2, z1 - z0), (loc[0], loc[1], loc[2] + z0), mat)
    return lathe(name, [(half * k, z0), (half1 * k, z1)], 4, mat, loc, rot=SQ)

# ---- terrain: garden plateau, low hills beyond
def ground_h(x, y):
    r = math.hypot(x, y)
    h = fbm(x, y, 0.03, 4, 5.0) * 2.0 + fbm(x, y, 0.1, 3, 2.0) * 0.4
    far = max(0.0, min(1.0, (r - 34) / 70))
    h += far * far * (8 + 12 * fbm(x, y, 0.011, 3, 8.0))
    k = max(0.0, min(1.0, (r - 27) / 9)); k = k * k * (3 - 2 * k)
    return -2.2 * (1 - k) + (h - 0.2) * k
ground = terrain("ground", 280, 130, ground_h, M_ground)

# ---- duelling floor (r 11), ring tank (11..15.2), outer terrace (15.2..26)
R_IN, R_OUT, R_TER = 11.0, 15.2, 26.0
S(lathe("duel_floor", [(R_IN, -1.4), (R_IN, 0.18), (R_IN - 0.25, 0.18), (R_IN - 0.25, 0.3), (0.001, 0.3)], 96, M_floor, cap=False))
S(ring("duel_kerb", R_IN - 0.25, R_IN + 0.12, 0.18, 0.34, 96, M_red))
# tank steps descending from the outer terrace, and the terrace itself
for i in range(4):
    r0 = R_OUT + i * 0.45
    S(ring("ghat_step", r0, r0 + 0.5, -1.4, -0.75 + i * 0.25, 96, M_red))
S(ring("terrace", R_OUT + 1.75, R_TER, -1.4, 0.2, 96, M_pave))
S(ring("terrace_kerb", R_TER - 0.5, R_TER + 0.3, -1.6, 0.42, 96, M_red))
S(ring("tank_bed", R_IN - 0.1, R_OUT + 0.1, -1.5, -1.4, 96, M_red))
props.append(ring("water", R_IN, R_OUT + 0.9, -0.52, -0.5, 96, M_water))
# four causeways
for k in range(4):
    a = k * math.pi / 2
    c = box("causeway", (R_OUT + 2.2 - R_IN + 0.6, 3.4, 1.62), (0, 0, -1.4), M_floor, 0.03)
    place(c, ((R_IN + R_OUT + 1.6) / 2 * math.cos(a), (R_IN + R_OUT + 1.6) / 2 * math.sin(a), 0), (0, 0, a))
    box_uv(c); S(c)
    for sy in (-1, 1):   # low parapet posts with lamps
        for t in (0.25, 0.75):
            rr = R_IN + 0.5 + (R_OUT + 1.2 - R_IN) * t
            px = rr * math.cos(a) - sy * 1.55 * math.sin(a); py = rr * math.sin(a) + sy * 1.55 * math.cos(a)
            S(lathe("lamp_post", [(0.2, 0.2), (0.22, 0.3), (0.13, 0.4), (0.16, 0.75), (0.1, 0.85), (0.24, 1.0), (0.2, 1.06), (0.001, 1.06)],
                    12, M_cream, (px, py, 0)))
            man.flame(px, py, 1.1, 0.14, 0.5, light=False)

# ---- Sri-Yantra style inlay
ZI = 0.3
for r in (10.2, 9.9, 6.6, 4.7):
    S(ring("yantra_ring", r - 0.05, r + 0.05, ZI, ZI + 0.012, 96, M_inlay))
def petals(n, r0, r1, phase=0.0):
    for i in range(n):
        a0 = TAU * i / n + phase; am = a0 + math.pi / n; a1 = a0 + TAU / n
        p0 = (r0 * math.cos(a0), r0 * math.sin(a0)); pm = (r1 * math.cos(am), r1 * math.sin(am)); p1 = (r0 * math.cos(a1), r0 * math.sin(a1))
        q0 = ((p0[0] + pm[0]) / 2 * 1.06, (p0[1] + pm[1]) / 2 * 1.06); q1 = ((p1[0] + pm[0]) / 2 * 1.06, (p1[1] + pm[1]) / 2 * 1.06)
        for u, v in ((p0, q0), (q0, pm), (pm, q1), (q1, p1)):
            S(strip("petal", u, v, 0.07, ZI, M_inlay))
petals(16, 6.65, 9.85)
petals(8, 4.75, 6.55, math.pi / 8)
def tri(r, up, yoff=0.0, w=0.08):
    pts = [(r * math.cos(math.pi / 2 * up + TAU * k / 3), r * math.sin(math.pi / 2 * up + TAU * k / 3) + yoff) for k in range(3)]
    for k in range(3):
        S(strip("yantra_tri", pts[k], pts[(k + 1) % 3], w, ZI, M_inlay))
for r, up, yo in ((4.6, 1, -0.5), (3.5, 1, -0.2), (2.4, 1, 0.1), (1.3, 1, 0.3), (4.6, -1, 0.5), (3.6, -1, 0.25), (2.6, -1, 0.0), (1.7, -1, -0.2), (0.9, -1, -0.3)):
    tri(r, up, yo)
S(disc("bindu", 0.28, ZI + 0.012, 24, M_inlay, thickness=0.012))
man.anchor("sigil", 0, 0, ZI + 0.05, r=1.6, n=6)

# ---- carved pillar (stambha)
def stambha(x, y, h=4.2, r=0.42, mat=None, name="stambha"):
    mat = mat or M_red
    parts = [sq("st_base", r * 1.7, 0, 0.3, mat), sq("st_base2", r * 1.4, 0.3, 0.55, mat)]
    prof = [(r * 1.15, 0.55), (r * 1.25, 0.7), (r, 0.85), (r, 1.3), (r * 1.3, 1.5), (r * 1.3, 1.62), (r * 0.92, 1.75)]
    hh = h - 2.6
    prof += [(r * 0.92 - 0.04 * math.sin(math.pi * i / 6), 1.75 + hh * i / 6) for i in range(1, 7)]
    t = 1.75 + hh
    prof += [(r * 1.25, t + 0.12), (r * 1.25, t + 0.22), (r * 0.8, t + 0.34), (r * 1.1, t + 0.5), (r * 1.45, t + 0.62), (r * 1.45, t + 0.7)]
    parts.append(lathe("st_shaft", prof, 16, mat, flutes=8, flute_depth=0.06, flute_z=(1.76, t)))
    parts.append(sq("st_abacus", r * 1.9, t + 0.7, t + 0.85, mat))
    ob = join(parts, name)
    place(ob, (x, y, 0), (0, 0, rng.choice((0, SQ))))
    return ob, t + 0.85

# ---- chhatri pavilions on the diagonals (cover-free backdrop) and lamp towers
def chhatri(x, y, s=1.0, base=0.2):
    parts = [sq("ch_plinth", 2.3 * s, 0, 0.5, M_red), sq("ch_plinth2", 2.05 * s, 0.5, 0.7, M_cream)]
    top = 0
    for sx in (-1, 1):
        for sy in (-1, 1):
            p, top = stambha(sx * 1.6 * s, sy * 1.6 * s, 3.6 * s, 0.24 * s, M_cream)
            place(p, (0, 0, 0.7)); parts.append(p)
    z = top + 0.7
    parts.append(sq("ch_beam", 2.0 * s, z, z + 0.35, M_red))
    parts.append(sq("ch_eave", 2.75 * s, z + 0.35, z + 0.47, M_cream, half1=2.2 * s))
    parts.append(lathe("ch_drum", [(1.75 * s, z + 0.47), (1.75 * s, z + 0.8), (1.85 * s, z + 0.86)], 8, M_red, rot=math.pi / 8))
    dome = [(1.8 * s * math.cos(t) ** 0.8, z + 0.86 + 1.5 * s * math.sin(t)) for t in [i * math.pi / 2 / 10 for i in range(10)]]
    parts.append(lathe("ch_dome", dome + [(0.16 * s, z + 2.4 * s)], 32, M_cream, flutes=16, flute_depth=0.04, flute_z=(z + 0.9, z + 2.3 * s)))
    zf = z + 2.38 * s
    parts.append(lathe("ch_finial", [(0.3 * s, zf), (0.34 * s, zf + 0.1), (0.1 * s, zf + 0.2), (0.24 * s, zf + 0.42), (0.08 * s, zf + 0.62), (0.14 * s, zf + 0.74), (0.001, zf + 1.1)], 16, M_gold))
    ob = join(parts, "chhatri")
    place(ob, (x, y, base))
    return ob
for k in range(4):
    a = SQ + k * math.pi / 2
    x, y = 20.6 * math.cos(a), 20.6 * math.sin(a)
    S(chhatri(x, y))
    man.anchor("lamp", x, y, 4.6, angle=a)
    man.flame(x, y, 1.75, 0.3, 1.2, light=True)
    S(lathe("ch_brazier", [(0.3, 0.9), (0.2, 1.0), (0.12, 1.3), (0.5, 1.55), (0.56, 1.6), (0.001, 1.6)], 16, M_gold, (x, y, 0)))

# ---- cover on the duelling floor: four stambhas and two fire altars
for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
    x, y = sx * 5.6, sy * 5.6
    broken = (sx, sy) == (-1, -1)
    p, top = stambha(x, y, 2.6 if broken else 4.6, 0.5)
    S(p)
    if not broken:
        S(lathe("st_lamp", [(0.5, top), (0.6, top + 0.12), (0.3, top + 0.2), (0.5, top + 0.45), (0.001, top + 0.45)], 16, M_gold, (x, y, 0)))
        man.flame(x, y, top + 0.55, 0.3, 1.0, light=False)
    place(p, (0, 0, 0.3)) if False else None
    man.cover("stambha_%d" % (len(man.d["covers"])), x, y, 0.95, 4.0)
def havan(x, y):
    parts = [sq("hv1", 1.5, 0.3, 0.6, M_red), sq("hv2", 1.25, 0.6, 0.9, M_cream), sq("hv3", 1.0, 0.9, 1.25, M_red),
             sq("hv_rim", 0.8, 1.25, 1.4, M_gold, half1=0.9)]
    ob = join(parts, "havan_kund"); place(ob, (x, y, 0), (0, 0, SQ))
    man.flame(x, y, 1.5, 0.55, 1.6, light=True)
    man.cover("havan_%s" % ("e" if x > 0 else "w"), x, y, 1.7, 1.4)
    return ob
S(havan(8.0, 0)); S(havan(-8.0, 0))
S(box("fallen_stambha", (0.9, 2.6, 0.9), (-6.6, -3.4, 0.3), M_red, 0.2, rot=(0, 0, 0.5)))
man.cover("fallen_stambha", -6.6, -3.4, 1.4, 0.9)

# ---- main shrine (north): garbhagriha under a curvilinear shikhara, with a pillared porch
SY = 22.5
def shikhara(base, height, tiers=22, mat=None, name="shikhara"):
    mat = mat or M_red
    parts = []
    for i in range(tiers):
        t0, t1 = i / tiers, (i + 1) / tiers
        h0 = base * (1 - 0.82 * t0 ** 1.7); h1 = base * (1 - 0.82 * t1 ** 1.7)
        z0, z1 = height * t0, height * t1
        zm = z0 + (z1 - z0) * 0.78
        parts.append(sq("sh_tier", h0, z0, zm, mat, half1=(h0 + h1) / 2))
        parts.append(sq("sh_lip", (h0 + h1) / 2 * 1.04, zm, z1, M_cream if i % 3 == 2 else mat, half1=h1))
        # projecting central offsets (rathas) on each face
        for k in range(4):
            a = k * math.pi / 2
            b = box("sh_ratha", (h0 * 0.9, h0 * 0.16, zm - z0), (0, 0, z0), mat, 0.0, uv=False)
            place(b, ((h0 + h0 * 0.07) * math.cos(a), (h0 + h0 * 0.07) * math.sin(a), 0), (0, 0, a + math.pi / 2))
            parts.append(b)
    top = base * 0.18
    parts.append(lathe("amalaka", [(top * 0.9, height), (top * 1.75, height + top * 0.35), (top * 1.9, height + top * 0.7), (top * 1.75, height + top * 1.05), (top * 0.8, height + top * 1.3)],
                       32, M_cream, flutes=16, flute_depth=0.16, flute_z=(height + 0.01, height + top * 1.29)))
    zf = height + top * 1.3
    parts.append(lathe("kalasha", [(top * 0.7, zf), (top * 0.9, zf + top * 0.3), (top * 0.3, zf + top * 0.6), (top * 0.75, zf + top * 1.2), (top * 0.5, zf + top * 1.7),
                                   (top * 0.15, zf + top * 2.0), (top * 0.3, zf + top * 2.3), (0.001, zf + top * 3.4)], 20, M_gold))
    ob = join(parts, name)
    box_uv(ob)
    return ob, zf + top * 3.4
S(sq("shrine_plinth", 6.2, 0.2, 1.4, M_red, (0, SY, 0)))
S(moulding("shrine_plinth_cap", [(0, 0), (0.25, 0.08), (0.25, 0.2), (0.08, 0.3), (0, 0.3)], 6.2, 6.2, M_cream, (0, SY, 1.3)))
for i in range(6):
    S(box("shrine_step", (5.2, 0.42, 0.2), (0, SY - 6.3 - (5 - i) * 0.42, 0.2 + i * 0.2), M_cream, 0.02))
# sanctum body with cusped doorway
body = extrude_outline("sanctum_front", arch_outline(8.4, 5.6, 2.6, 2.2, "ogee", 12), 0.9, M_red, (0, SY - 3.75, 1.6))
S(body)
S(extrude_outline("sanctum_trim", arch_outline(3.5, 4.6, 2.6, 2.2, "ogee", 12), 1.1, M_cream, (0, SY - 3.75, 1.6)))
S(box("sanctum_w", (0.9, 7.6, 5.6), (-3.75, SY, 1.6), M_red)); S(box("sanctum_e", (0.9, 7.6, 5.6), (3.75, SY, 1.6), M_red))
S(box("sanctum_n", (8.4, 0.9, 5.6), (0, SY + 3.75, 1.6), M_red))
S(moulding("sanctum_cornice", [(0, 0), (0.35, 0.12), (0.35, 0.3), (0.12, 0.42), (0, 0.42)], 4.2, 4.2, M_cream, (0, SY, 7.2)))
props.append(veil_quad("veil", 2.7, 4.2, (0, SY - 3.5, 1.6), M_veil))
man.anchor("veil", 0, SY - 3.2, 3.6)
man.anchor("sigil", 0, SY - 4.32, 8.4, r=1.3, n=8, vertical=True, yaw=0)
sh, sh_top = shikhara(4.3, 13.5)
place(sh, (0, SY, 7.6)); S(sh)
for sx in (-1, 1):
    for sy in (-1, 1):
        m, _ = shikhara(1.5, 5.0, 12, name="urushringa")
        place(m, (sx * 3.3, SY + sy * 3.3, 7.6)); S(m)
# porch
for sx in (-1, 1):
    for dy in (5.2, 7.6):
        p, top = stambha(sx * 2.6, SY - dy - (0 if dy < 6 else 0.0), 4.4, 0.32, M_cream)
        place(p, (0, 0, 1.4 if dy < 6 else 0.2)); S(p)
S(box("porch_roof", (6.6, 3.2, 0.4), (0, SY - 5.3, 6.9), M_red, 0.04))
S(sq("porch_cap", 2.0, 7.3, 8.3, M_cream, (0, SY - 5.3, 0), half1=0.6))
man.anchor("shaft", 14, SY - 6, 30, to=[0, 3.0, -(SY - 5)], r0=0.9, r1=3.0)
man.anchor("shaft", 12, -3, 30, to=[0, 0.3, 0], r0=1.4, r1=4.6)
# banners
for sx in (-1, 1):
    S(tube("flag_pole", [(sx * 5.4, SY - 5.6, 1.4), (sx * 5.4, SY - 5.6, 9.5)], 0.06, M_gold, 6))
    f = new_obj("flag", [(0, 0, 0), (1.9, 0, -0.35), (0, 0, -1.3)], [(0, 1, 2)], M_cloth)
    place(f, (sx * 5.4, SY - 5.6, 9.4), (0, 0, 0.5 * sx)); props.append(f)

# ---- torana gate (south) and guardian elephants
GY = -19.5
for sx in (-1, 1):
    p, top = stambha(sx * 2.8, GY, 5.6, 0.5)
    S(p)
    S(lathe("torana_finial", [(0.5, top), (0.3, top + 0.2), (0.45, top + 0.6), (0.001, top + 1.2)], 12, M_gold, (sx * 2.8, GY, 0)))
for i, (w, z) in enumerate(((7.6, 5.0), (8.4, 5.75), (7.0, 6.5))):
    b = box("torana_beam", (w, 0.6, 0.42), (0, GY, z), M_red if i != 1 else M_cream, 0.05)
    S(b)
ele = ph_model("carved_wooden_elephant", 0.5, scale=1.0)
es = 2.6 / max(ele.dimensions)
retexture(ele, M_cream)
for sx in (-1, 1):
    x, y = sx * 5.0, -16.9
    S(sq("ele_plinth", 1.5, 0.2, 1.0, M_red, (x, y, 0)))
    e = inst(ele, (x, y, 1.0), math.pi / 2 - sx * 0.5, es)
    e.data = e.data.copy(); apply_xf(e); box_uv(e); S(e)

# ---- lotus pads and blooms in the tank
pad_t = lathe("lotus_pad_t", [(0.001, 0), (0.42, 0.0), (0.45, 0.02)], 12, M_pad, cap=False); pad_t["template"] = 1
bl = [lathe("lotus_a", [(0.03, 0.02), (0.16, 0.1), (0.22, 0.26), (0.12, 0.36), (0.001, 0.2)], 10, M_lotus, flutes=5, flute_depth=0.35, flute_z=(0.05, 0.4)),
      lathe("lotus_b", [(0.05, 0.02), (0.3, 0.06), (0.36, 0.14), (0.3, 0.16), (0.05, 0.08)], 10, M_lotus, flutes=5, flute_depth=0.45, flute_z=(0.03, 0.4))]
bloom_t = join(bl, "lotus_bloom_t"); bloom_t["template"] = 1
for i in range(110):
    a = rng.uniform(0, TAU)
    if min(abs((a - k * math.pi / 2 + math.pi) % TAU - math.pi) for k in range(4)) < 0.2:
        continue
    r = rng.uniform(R_IN + 0.6, R_OUT + 0.3)
    x, y = r * math.cos(a), r * math.sin(a)
    props.append(inst(pad_t, (x, y, -0.495), rng.uniform(0, TAU), rng.uniform(0.6, 1.3)))
    if rng.random() < 0.45:
        props.append(inst(bloom_t, (x + rng.uniform(-0.2, 0.2), y + rng.uniform(-0.2, 0.2), -0.48), rng.uniform(0, TAU), rng.uniform(0.9, 1.5)))

# ---- garden: flowering and green trees, rocks, urns
for i in range(16):
    a = TAU * i / 16 + rng.uniform(-0.12, 0.12)
    if abs((a - math.pi / 2 + math.pi) % TAU - math.pi) < 0.35 and i % 2 == 0:
        continue
    r = rng.uniform(30, 40); h = rng.uniform(12, 18)
    x, y = r * math.cos(a), r * math.sin(a)
    tr, fo = leafy_tree("tree", (x, y, ground_h(x, y) - 0.3), h, M_bark, M_leaf2 if i % 3 == 0 else M_leaf, seed=i + 20, depth=4, blob=0.14,
                        lean=(rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2)))
    S(tr); props.append(fo)
boul = [ph_model("boulder_01", 0.15), ph_model("rock_07", 0.4, 6.0)]
for i in range(10):
    a = rng.uniform(0, TAU); r = rng.uniform(28, 40)
    x, y = r * math.cos(a), r * math.sin(a); s = rng.uniform(0.6, 1.6)
    props.append(inst(rng.choice(boul), (x, y, ground_h(x, y) - 0.15 * s), rng.uniform(0, TAU), s))
vase = ph_model("brass_vase_01", scale=1.0)
vs = 1.1 / max(vase.dimensions.z, 1e-3)
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4
    props.append(inst(vase, (17.6 * math.cos(a), 17.6 * math.sin(a), 0.2), rng.uniform(0, TAU), vs))

man.spawn(0, -7.0); man.spawn(0, 7.0)
arch = join(static, "architecture")
if "--nobake" not in sys.argv:
    bake_ao([arch, ground], ID, 2048, 40)
man.write()
export(ID)
