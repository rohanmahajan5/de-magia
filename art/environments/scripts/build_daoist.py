"""Cloud-Gate Terrace: Daoist shrine on a karst summit above a sea of clouds. blender -b --python build_daoist.py"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

ID = "daoist"
reset()
rng = random.Random(23)
man = Manifest(ID, "Cloud-Gate Terrace")

# ---- materials
# Palette from references: Genshin Qingyun Peak / Jueyun Karst (blue-grey karst, deep green pines, saturated sky),
# Chenyu Vale (jade, teal), Liyue vermilion-and-gold timber; Elden Ring glintstone cyan for the magic accents.
M_stone = pbr("dao_paving", "stone_tiles_02", 3.0, recolor=dict(sat=0.9, bright=0.82, tint=(0.88, 0.97, 1.06)))
M_block = pbr("dao_blocks", "japanese_stone_wall", 2.6, recolor=dict(sat=0.9, bright=1.3, tint=(0.95, 1.0, 1.05)))
M_rock = pbr("dao_karst", "rock_face_03", 12.0, recolor=dict(sat=1.1, bright=1.25, tint=(0.8, 0.92, 1.12)))
M_moss = pbr("dao_moss", "mossy_rock", 6.0, recolor=dict(sat=1.4, bright=1.0, tint=(0.7, 1.1, 0.7)))
M_roof = pbr("dao_roof", "ceramic_roof_01", 1.6, recolor=dict(sat=1.2, bright=0.8, tint=(0.25, 0.8, 0.85)))
M_wood = pbr("dao_wood", "dark_wood", 1.5, recolor=dict(sat=1.1, bright=1.1, tint=(1.1, 0.85, 0.75)))
M_bark = pbr("dao_bark", "pine_bark", 1.2, recolor=dict(sat=0.8, bright=1.0))
M_red = flat("dao_vermilion", (0.78, 0.1, 0.06), 0.0, 0.42)
M_white = flat("dao_plaster", (0.75, 0.72, 0.64), 0.0, 0.8)
M_gold = flat("dao_gold", (1.0, 0.72, 0.28), 0.85, 0.3, emission=(1.0, 0.55, 0.12), strength=0.5)
M_bronze = flat("dao_bronze", (0.08, 0.3, 0.24), 0.6, 0.45)
M_jade = flat("dao_jade_inlay", (0.3, 0.95, 0.85), 0.2, 0.3, emission=(0.2, 0.9, 1.0), strength=1.6)
M_yin = flat("dao_yin", (0.02, 0.07, 0.1), 0.0, 0.35)
M_yang = flat("dao_yang", (0.8, 0.85, 0.8), 0.0, 0.35)
M_pine = flat("dao_pine", (0.03, 0.2, 0.11), 0.0, 0.85)
M_peach = flat("dao_blossom", (1.0, 0.3, 0.45), 0.0, 0.85, emission=(1.0, 0.45, 0.6), strength=0.12)
M_veil = flat("fx_veil_dao", (0.6, 0.95, 1.0), 0.0, 1.0, emission=(0.3, 0.85, 1.0), strength=5.0)
M_paper = flat("dao_lantern", (1.0, 0.75, 0.4), 0.0, 0.6, emission=(1.0, 0.55, 0.2), strength=3.0)

static, props = [], []
S = static.append
OCT = math.pi / 8

# ---- summit: mossy plateau with sheer karst flanks dropping into the cloud sea
def ground_h(x, y):
    r = math.hypot(x, y)
    a = math.atan2(y, x)
    edge = 20.5 + 3.0 * fbm(math.cos(a) * 3, math.sin(a) * 3, 1.0, 3, 4.0) + (6.0 if y > 8 else 0.0) * min(1.0, (y - 8) / 6 if y > 8 else 0)
    k = max(0.0, min(1.0, (r - edge) / 10)); k = k * k * (3 - 2 * k)
    top = -0.1 + 0.25 * fbm(x, y, 0.2, 2, 1.0)
    return top * (1 - k) + (-70 + 10 * fbm(x, y, 0.08, 3, 2.0)) * k + 5 * fbm(x, y, 0.25, 2, 6.0) * k * (1 - k) * 4
ground = terrain("ground", 110, 120, ground_h, M_moss)

def karst(name, loc, r, h, seed, mat=M_rock, crown=True):
    rr = random.Random(seed)
    prof = [(r * 1.15, 0)]
    n = 9
    for i in range(1, n + 1):
        t = i / n
        prof.append((r * (1.05 - 0.45 * t ** 2) * rr.uniform(0.75, 1.15), h * t))
    prof.append((0.001, h * 1.03))
    ob = lathe(name, prof, 14, mat, smooth=70)
    roughen(ob, r * 0.32, 0.9 / r, seed, subdiv=1)
    place(ob, loc, (rr.uniform(-0.06, 0.06), rr.uniform(-0.06, 0.06), rr.uniform(0, TAU)))
    box_uv(ob)
    out = [ob]
    if crown:
        for i in range(rr.randint(2, 4)):
            a = rr.uniform(0, TAU); d = rr.uniform(0, r * 0.45); hh = rr.uniform(0.25, 0.5) * r + 3
            base = (loc[0] + d * math.cos(a), loc[1] + d * math.sin(a), loc[2] + h * rr.uniform(0.9, 0.99))
            tr, fo = leafy_tree("pine", base, hh, M_bark, M_pine, seed=seed * 7 + i, depth=3, blob=0.3, squash=0.32, spread=0.9,
                                lean=(rr.uniform(-0.5, 0.5), rr.uniform(-0.5, 0.5)))
            out += [tr, fo]
    return out
far = []
for i, (a_deg, r, rad, top) in enumerate([(20, 62, 9, 16), (52, 95, 14, 34), (85, 70, 10, 30), (118, 120, 18, 44), (150, 66, 8, 12), (185, 100, 13, 26),
                                          (215, 58, 7, 6), (250, 110, 16, 30), (285, 64, 8, 10), (318, 92, 12, 22), (345, 130, 20, 40), (100, 150, 22, 52),
                                          (65, 46, 5, 20), (128, 44, 5, 15)]):
    a = math.radians(a_deg)
    far += karst("karst", (r * math.cos(a), r * math.sin(a), -75), rad, 75 + top, i + 1)
props += far

# ---- octagonal terrace with bagua inlay
R = 16.4
AP = R * math.cos(OCT)
S(lathe("terrace", [(R + 0.6, -1.2), (R + 0.6, -0.3), (R + 0.2, -0.3), (R + 0.2, 0.0), (R, 0.0), (R, 0.15), (0.001, 0.15)], 8, M_stone, rot=OCT, cap=False))
ZI = 0.15
for r in (11.6, 11.3, 6.4, 3.25):
    S(ring("bagua_ring", r - 0.05, r + 0.05, ZI, ZI + 0.012, 96, M_jade))
TRI = ["111", "011", "101", "001", "110", "010", "100", "000"]
for k in range(8):
    a = k * math.pi / 4 + math.pi / 2
    for b in range(3):
        rr = 8.0 + b * 0.75
        cx, cy = rr * math.cos(a), rr * math.sin(a)
        segs = [(-1.25, 1.25)] if TRI[k][b] == "1" else [(-1.25, -0.28), (0.28, 1.25)]
        for u0, u1 in segs:
            p0 = (cx - math.sin(a) * u0, cy + math.cos(a) * u0); p1 = (cx - math.sin(a) * u1, cy + math.cos(a) * u1)
            S(strip("trigram", p0, p1, 0.36, ZI, M_jade, 0.02))
    S(strip("bagua_spoke", (3.3 * math.cos(a + OCT), 3.3 * math.sin(a + OCT)), (6.35 * math.cos(a + OCT), 6.35 * math.sin(a + OCT)), 0.06, ZI, M_jade))
# taijitu
def taiji_half(r, n=24):
    pts = [(r * math.cos(-math.pi / 2 + math.pi * i / n), r * math.sin(-math.pi / 2 + math.pi * i / n)) for i in range(n + 1)]
    pts += [(-r / 2 * math.sin(math.pi * i / n), r / 2 + r / 2 * math.cos(math.pi * i / n)) for i in range(1, n + 1)]
    pts += [(r / 2 * math.sin(math.pi * i / n), -r / 2 + r / 2 * math.cos(math.pi * i / n)) for i in range(1, n)]
    return pts
for k, m in enumerate((M_yang, M_yin)):
    t = extrude_outline("taiji", taiji_half(3.0), 0.03, m, rot=(math.pi / 2, 0, 0))
    place(t, (0, 0, ZI + 0.015), (0, 0, k * math.pi)); S(t)
S(disc("taiji_eye", 0.45, ZI + 0.05, 24, M_yin, (0, 1.5, 0), thickness=0.02))
S(disc("taiji_eye", 0.45, ZI + 0.05, 24, M_yang, (0, -1.5, 0), thickness=0.02))
man.anchor("sigil", 0, 0, ZI + 2.6, r=3.4, n=8)

# ---- balustrade on six sides (south = gate, north = hall)
for k in range(8):
    a = k * math.pi / 4
    if k in (2, 6):
        continue
    side = 2 * R * math.sin(OCT)
    tx, ty = -math.sin(a), math.cos(a)
    cx, cy = (AP - 0.5) * math.cos(a), (AP - 0.5) * math.sin(a)
    n = 6
    for i in range(n + 1):
        u = (i / n - 0.5) * (side - 1.6)
        S(lathe("bal_post", [(0.17, 0.15), (0.17, 1.0), (0.22, 1.05), (0.12, 1.12), (0.2, 1.3), (0.001, 1.42)], 4, M_block, (cx + tx * u, cy + ty * u, 0), rot=a + math.pi / 4))
    for z, hh in ((0.85, 0.12), (0.3, 0.1)):
        b = box("bal_rail", (side - 1.6, 0.14, hh), (cx, cy, z), M_block, 0.01, rot=(0, 0, a + math.pi / 2)); S(b)
    b = box("bal_panel", (side - 1.6, 0.07, 0.45), (cx, cy, 0.4), M_block, 0.0, rot=(0, 0, a + math.pi / 2)); S(b)

# ---- timber: column, hall, gate
def column(x, y, z, h, r=0.27):
    S(lathe("col_base", [(r * 1.7, z), (r * 1.8, z + 0.12), (r * 1.3, z + 0.25), (r * 1.3, z + 0.3)], 16, M_block, (x, y, 0)))
    S(lathe("col", [(r, z + 0.3), (r * 1.04, z + h * 0.4), (r * 0.92, z + h)], 16, M_red, (x, y, 0), cap=False))
def bracket(x, y, z, w=1.0):
    S(box("dougong", (w, w, 0.18), (x, y, z), M_gold, 0.02)); S(box("dougong2", (w * 1.5, w * 0.5, 0.16), (x, y, z + 0.18), M_roof, 0.02))
    S(box("dougong3", (w * 0.5, w * 1.5, 0.16), (x, y, z + 0.18), M_roof, 0.02))
def ridge(y, z, half, name="ridge"):
    S(box(name, (half * 2 + 0.6, 0.3, 0.45), (0, y, z), M_roof, 0.05))
    for sx in (-1, 1):
        S(lathe("ridge_finial", [(0.2, 0), (0.28, 0.2), (0.12, 0.4), (0.2, 0.75), (0.001, 1.1)], 10, M_gold, (sx * (half + 0.3), y, z + 0.3)))
HY = 22.0
S(box("hall_base", (17.0, 10.0, 1.3), (0, HY, -0.1), M_block, 0.05))
S(moulding("hall_base_cap", [(0, 0), (0.2, 0.06), (0.2, 0.16), (0, 0.16)], 8.5, 5.0, M_stone, (0, HY, 1.1)))
for i in range(6):
    S(box("hall_step", (6.0, 0.4, 0.2), (0, HY - 5.2 - (5 - i) * 0.4, 0.1 + i * 0.2), M_stone, 0.02))
ZB = 1.2
for x in (-6.5, -3.9, -1.6, 1.6, 3.9, 6.5):
    column(x, HY - 3.6, ZB, 4.6); bracket(x, HY - 3.6, ZB + 4.6, 0.7)
    column(x, HY + 3.4, ZB, 4.6)
S(box("hall_wall_n", (13.6, 0.4, 4.6), (0, HY + 3.4, ZB), M_white))
for sx in (-1, 1):
    S(box("hall_wall_side", (0.4, 4.6, 4.6), (sx * 6.5, HY + 1.1, ZB), M_white))
    S(box("hall_wall_front", (4.4, 0.3, 4.6), (sx * 4.3, HY - 1.2, ZB), M_white))
    S(box("hall_dado", (4.5, 0.36, 1.1), (sx * 4.3, HY - 1.2, ZB), M_red))
    S(box("hall_window", (2.2, 0.38, 1.9), (sx * 4.3, HY - 1.2, ZB + 1.7), M_wood, 0.02))
S(box("hall_lintel", (4.6, 0.5, 0.9), (0, HY - 1.2, ZB + 3.7), M_red))
props.append(veil_quad("veil", 4.0, 3.7, (0, HY - 1.4, ZB), M_veil))
man.anchor("veil", 0, HY - 1.0, ZB + 1.9)
S(box("hall_beam", (14.2, 7.9, 0.5), (0, HY - 0.1, ZB + 4.6 + 0.34), M_red, 0.03))
S(box("hall_beam_trim", (14.5, 8.2, 0.14), (0, HY - 0.1, ZB + 4.6 + 0.84), M_gold, 0.02))
r1 = cn_roof("hall_roof", 10.2, 7.0, 3.0, 5.4, 1.6, M_roof); place(r1, (0, HY - 0.1, ZB + 5.5)); S(r1)
S(box("hall_upper", (9.0, 4.6, 2.4), (0, HY - 0.1, ZB + 7.0), M_white))
S(box("hall_upper_band", (9.2, 4.8, 0.5), (0, HY - 0.1, ZB + 8.9), M_red))
r2 = cn_roof("hall_roof_upper", 7.4, 4.8, 3.0, 3.6, 1.3, M_roof); place(r2, (0, HY - 0.1, ZB + 9.4)); S(r2)
ridge(HY - 0.1, ZB + 12.3, 3.6)
S(box("plaque", (2.6, 0.12, 0.9), (0, HY - 3.75, ZB + 5.0), M_wood, 0.03)); S(box("plaque_face", (2.3, 0.14, 0.62), (0, HY - 3.78, ZB + 5.14), M_gold, 0.0))
man.anchor("sigil", 0, HY - 4.0, ZB + 8.2, r=1.5, n=8, vertical=True, yaw=0)
for x in (-5.2, -2.75, 2.75, 5.2):   # hanging lanterns under the eave
    S(tube("lantern_cord", [(x, HY - 4.6, ZB + 5.3), (x, HY - 4.6, ZB + 4.3)], 0.015, M_wood, 5))
    props.append(lathe("lantern", [(0.08, 0), (0.24, 0.1), (0.3, 0.35), (0.24, 0.6), (0.08, 0.7), (0.001, 0.7)], 12, M_paper, (x, HY - 4.6, ZB + 3.6)))
    man.flame(x, HY - 4.6, ZB + 3.85, 0.16, 0.7, (1.0, 0.6, 0.25), light=False)
man.flame(0, HY - 4.6, ZB + 3.2, 0.01, 1.5, (1.0, 0.7, 0.4), light=True)

GY = -(AP + 0.4)
for sx in (-1, 1):
    column(sx * 2.6, GY, 0.0, 5.6, 0.3); bracket(sx * 2.6, GY, 5.6, 0.7)
    column(sx * 5.0, GY, 0.0, 4.2, 0.24)
S(box("gate_beam", (11.2, 0.4, 0.5), (0, GY, 3.75), M_red, 0.03)); S(box("gate_beam2", (6.4, 0.45, 0.6), (0, GY, 4.9), M_red, 0.03))
S(box("gate_plaque", (2.2, 0.5, 0.75), (0, GY, 4.05), M_gold, 0.03))
g = cn_roof("gate_roof", 4.6, 1.5, 1.2, 3.2, 0.7, M_roof, 20, 8, 0.12); place(g, (0, GY, 5.95)); S(g)
ridge(GY, 7.1, 3.2)
for sx in (-1, 1):
    g2 = cn_roof("gate_roof_side", 1.9, 1.2, 0.8, 1.0, 0.5, M_roof, 12, 8, 0.1); place(g2, (sx * 4.6, GY, 4.35)); S(g2)
for i in range(5):
    S(box("gate_step", (7.0, 0.5, 0.25), (0, GY - 1.0 - i * 0.5, -0.25 - i * 0.25), M_stone, 0.02))

# ---- cover: bronze ding censer, stone lanterns, steles, scholar rocks
def ding(x, y, s=1.0):
    parts = [lathe("ding_bowl", [(0.001, 0.75 * s), (0.6 * s, 0.8 * s), (0.95 * s, 1.15 * s), (1.0 * s, 1.6 * s), (1.08 * s, 1.68 * s), (0.9 * s, 1.68 * s), (0.85 * s, 1.3 * s), (0.001, 1.2 * s)], 24, M_bronze)]
    for k in range(3):
        a = TAU * k / 3 + 0.5
        parts.append(lathe("ding_leg", [(0.16 * s, 0), (0.12 * s, 0.4 * s), (0.2 * s, 0.95 * s)], 8, M_bronze, (0.62 * s * math.cos(a), 0.62 * s * math.sin(a), 0)))
    for sx in (-1, 1):
        parts.append(box("ding_ear", (0.12 * s, 0.5 * s, 0.5 * s), (sx * 0.98 * s, 0, 1.6 * s), M_bronze, 0.02))
    ob = join(parts, "ding"); place(ob, (x, y, ZI))
    return ob
S(sq := lathe("ding_plinth", [(1.9, ZI), (1.9, ZI + 0.25), (1.6, ZI + 0.25), (1.6, ZI + 0.45)], 8, M_block, (0, 9.6, 0), rot=OCT))
S(ding(0, 9.6, 1.25)); 
man.flame(0, 9.6, ZI + 0.45 + 1.9, 0.5, 1.6, (0.45, 0.95, 1.0), light=True)
man.cover("ding_censer", 0, 9.6, 1.9, 2.6)
def stone_lantern(x, y):
    parts = [lathe("sl_base", [(0.6, 0), (0.6, 0.2), (0.45, 0.3), (0.2, 0.4), (0.2, 1.3), (0.5, 1.5), (0.5, 1.6)], 6, M_block),
             lathe("sl_box", [(0.42, 1.6), (0.42, 2.15)], 6, M_block),
             lathe("sl_light", [(0.44, 1.7), (0.44, 2.05)], 6, M_paper),
             lathe("sl_roof", [(0.85, 2.15), (0.7, 2.25), (0.25, 2.55), (0.12, 2.6), (0.2, 2.75), (0.001, 2.95)], 6, M_roof)]
    ob = join(parts, "stone_lantern"); place(ob, (x, y, ZI))
    man.flame(x, y, ZI + 1.9, 0.01, 0.9, (1.0, 0.7, 0.35), light=True)
    man.cover("stone_lantern", x, y, 0.9, 2.9)
    return ob
for x, y in ((-6.2, 5.6), (6.2, 5.6), (-6.2, -5.6), (6.2, -5.6)):
    S(stone_lantern(x, y))
def stele(x, y, rz):
    parts = [box("stele_base", (2.2, 1.2, 0.5), (0, 0, 0), M_block, 0.08), box("stele", (1.5, 0.4, 2.9), (0, 0, 0.5), M_stone, 0.06),
             box("stele_cap", (1.8, 0.6, 0.45), (0, 0, 3.4), M_block, 0.12)]
    for i in range(5):
        parts.append(box("stele_glyph", (0.5, 0.42, 0.3), (0, 0, 0.9 + i * 0.48), M_jade, 0.0, uv=False))
    ob = join(parts, "stele"); place(ob, (x, y, ZI), (0, 0, rz))
    man.cover("stele", x, y, 1.3, 3.8)
    return ob
S(stele(-10.6, 0.5, math.radians(80))); S(stele(10.6, -0.5, math.radians(-80)))
for i, (x, y, r, h) in enumerate(((-3.6, -10.2, 1.0, 3.2), (9.2, 8.2, 1.2, 4.2), (-9.6, 8.6, 0.9, 2.6))):
    k = karst("scholar_rock", (x, y, ZI - 0.2), r, h, 40 + i, crown=False)
    static.extend(k); man.cover("scholar_rock", x, y, r * 1.25, h)

# ---- pines, peach trees, floating plaustrite islets
for i, (x, y, h, kind) in enumerate(((-19.5, 6, 9, 0), (20, 3, 10, 0), (-17, -11, 8, 1), (17.5, -11.5, 8, 1), (-13, 19, 11, 0), (15, 19.5, 9, 1), (-21, -3, 6, 1), (9, -19.5, 7, 0))):
    if kind:
        tr, fo = leafy_tree("peach", (x, y, ground_h(x, y) - 0.3), h * 0.75, M_bark, M_peach, seed=60 + i, depth=4, blob=0.15)
    else:
        tr, fo = leafy_tree("pine", (x, y, ground_h(x, y) - 0.3), h, M_bark, M_pine, seed=60 + i, depth=4, blob=0.2, squash=0.3, spread=0.9,
                            lean=(rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4)))
    S(tr); props.append(fo)
def islet(x, y, z, r, seed):
    ob = lathe("islet", [(0.001, -r * 1.7), (r * 0.35, -r * 1.2), (r * 0.8, -r * 0.45), (r, -0.05 * r), (r * 0.92, 0.0), (0.001, 0.08 * r)], 12, M_rock, smooth=70)
    roughen(ob, r * 0.22, 1.2 / r, seed, subdiv=1); place(ob, (x, y, z)); box_uv(ob)
    cap = leaf_blob("islet_moss", (x, y, z + 0.05 * r), r * 0.85, M_pine, seed, 0.16)
    tr, fo = leafy_tree("pine", (x + r * 0.2, y, z), r * 1.6 + 2, M_bark, M_peach if seed % 2 else M_pine, seed=seed, depth=3, blob=0.24, squash=0.4, lean=(0.3, 0.2))
    props.extend([ob, cap, tr, fo])
    man.anchor("sigil", x, y, z - r * 1.9, r=r * 0.9, n=6)
for i, (x, y, z, r) in enumerate(((-27, 12, 7, 3.2), (29, 15, 11, 4.0), (-24, -18, 4, 2.4), (25, -14, 6, 2.8), (-9, 34, 17, 3.4), (12, 37, 21, 2.6))):
    islet(x, y, z, r, 80 + i)

man.anchor("shaft", 10, -4, 30, to=[0, 0.2, 0], r0=1.3, r1=4.4)
man.spawn(0, -6.5); man.spawn(0, 5.5)
arch = join(static, "architecture")
if "--nobake" not in sys.argv:
    bake_ao([arch, ground], ID, 2048, 40)
man.write()
export(ID)
