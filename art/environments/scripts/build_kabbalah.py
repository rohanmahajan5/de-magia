"""Heikhal of the Ten Emanations: sunlit ruined Kabbalistic sanctuary. blender -b --python build_kabbalah.py"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

ID = "kabbalah"
reset()
rng = random.Random(7)
man = Manifest(ID, "Heikhal of the Ten Emanations")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"

# ---- materials
# Palette from references: Genshin Favonius Cathedral (cream stone, teal shadow, gilt), Elden Ring Raya Lucaria
# glintstone blue and Erdtree gold. Pale warm limestone, lapis floor, gilded inlay, living golden trees.
M_floor = pbr("kab_floor", "large_floor_tiles_02", 3.0, recolor=dict(sat=0.9, bright=1.1, tint=(0.5, 0.85, 1.15)))
M_wall = pbr("kab_wall", "white_sandstone_blocks_02", 3.2, recolor=dict(sat=1.15, bright=1.2, tint=(1.05, 1.0, 0.9)))
M_dress = pbr("kab_dressed", "marble_01", 2.6, recolor=dict(sat=0.8, bright=1.15, tint=(1.04, 1.0, 0.93)))
M_dark = pbr("kab_granite", "granite_tile", 2.0, recolor=dict(bright=1.0, tint=(0.6, 0.75, 1.2)))
M_ground = pbr("kab_ground", "aerial_grass_rock", 9.0, recolor=dict(sat=1.5, bright=1.2, tint=(0.72, 1.1, 0.7)))
M_bark = pbr("kab_bark", "pine_bark", 1.2, recolor=dict(sat=0.8, bright=1.1, tint=(1.1, 0.95, 0.85)))
M_leaf = flat("kab_leaf", (1.0, 0.6, 0.1), 0.0, 0.85, emission=(1.0, 0.5, 0.08), strength=0.12)
M_gold = flat("kab_gold_inlay", (1.0, 0.76, 0.3), 1.0, 0.25, emission=(1.0, 0.62, 0.18), strength=2.0)
M_bronze = flat("kab_bronze", (1.0, 0.62, 0.22), 0.85, 0.38)
M_veil = flat("fx_veil_kab", (0.75, 0.9, 1.0), 0.0, 1.0, emission=(0.45, 0.75, 1.0), strength=5.0)

static = []   # baked architecture
props = []    # unbaked instances
S = static.append

# ---- terrain
def ground_h(x, y):
    r = math.hypot(x, y)
    h = fbm(x, y, 0.03, 4, 3.0) * 2.2 + fbm(x, y, 0.11, 3, 9.0) * 0.5
    far = max(0.0, min(1.0, (r - 30) / 60))
    h += far * far * (7 + 9 * fbm(x, y, 0.012, 3, 21.0))
    k = max(0.0, min(1.0, (r - 18.5) / 9))
    k = k * k * (3 - 2 * k)
    return -0.62 * (1 - k) + (h - 0.3) * k
ground = terrain("ground", 260, 130, ground_h, M_ground)

# ---- plinth with two steps
S(lathe("plinth", [(17.6, -0.9), (17.6, -0.4), (16.9, -0.4), (16.9, -0.2), (16.2, -0.2), (16.2, 0.0)], 96, M_floor))

# ---- Tree of Life inlay
SEF = {"Keter": (0, 10), "Chokmah": (4.2, 7.8), "Binah": (-4.2, 7.8), "Chesed": (4.2, 3.2), "Gevurah": (-4.2, 3.2),
       "Tiferet": (0, 1.0), "Netzach": (4.2, -3.4), "Hod": (-4.2, -3.4), "Yesod": (0, -5.8), "Malkuth": (0, -10)}
LET = {"Keter": "כ", "Chokmah": "ח", "Binah": "ב", "Chesed": "ח", "Gevurah": "ג", "Tiferet": "ת", "Netzach": "נ",
       "Hod": "ה", "Yesod": "י", "Malkuth": "מ"}
PATHS = "Keter-Chokmah Keter-Binah Keter-Tiferet Chokmah-Binah Chokmah-Chesed Chokmah-Tiferet Binah-Gevurah " \
        "Binah-Tiferet Chesed-Gevurah Chesed-Tiferet Chesed-Netzach Gevurah-Tiferet Gevurah-Hod Tiferet-Netzach " \
        "Tiferet-Hod Tiferet-Yesod Netzach-Hod Netzach-Yesod Netzach-Malkuth Hod-Yesod Hod-Malkuth Yesod-Malkuth".split()
RS = 1.0
for nm, (x, y) in SEF.items():
    S(ring("sef_ring", RS - 0.1, RS + 0.02, 0.0, 0.014, 48, M_gold, loc=(x, y, 0)))
    S(ring("sef_ring2", RS - 0.32, RS - 0.27, 0.0, 0.012, 48, M_gold, loc=(x, y, 0)))
    S(lathe("sef_disc", [(RS - 0.1, 0.0), (RS - 0.1, 0.008)], 48, M_dark, loc=(x, y, 0)))
    S(text("sef_let", LET[nm], FONT, 0.8, 0.007, M_gold, loc=(x, y, 0.012), rot=(0, 0, math.pi)))
for p in PATHS:
    a, b = p.split("-")
    A, B = Vector(SEF[a]), Vector(SEF[b])
    d = (B - A).normalized()
    n = Vector((-d.y, d.x))
    for off in (-0.16, 0.16):
        S(strip("path", A + d * (RS + 0.02) + n * off, B - d * (RS + 0.02) + n * off, 0.05, 0.0, M_gold))
# outer letter band
S(ring("band_in", 11.75, 11.85, 0.0, 0.013, 128, M_gold))
S(ring("band_out", 13.0, 13.1, 0.0, 0.013, 128, M_gold))
for i, ch in enumerate("אבגדהוזחטיכלמנסעפצקרשת"):
    a = math.pi / 2 - TAU * (i + 0.5) / 22
    S(text("letter", ch, FONT, 0.85, 0.007, M_gold, loc=(12.42 * math.cos(a), 12.42 * math.sin(a), 0.012),
           rot=(0, 0, a + math.pi / 2)))

# ---- colonnade
R_COL = 14.4
H_SHAFT = 6.2
def column(x, y, broken_at=None, seed=0):
    parts = [box("col_plinth", (1.5, 1.5, 0.45), (0, 0, 0), M_dress, 0.03)]
    base = [(0.72, 0.45), (0.74, 0.5), (0.72, 0.58), (0.62, 0.62), (0.66, 0.68), (0.66, 0.74), (0.58, 0.8)]
    shaft = [(0.56 - 0.07 * (i / 14) ** 1.5, 0.8 + H_SHAFT * i / 14) for i in range(15)]
    top = 0.8 + H_SHAFT
    cap = [(0.5, top), (0.56, top + 0.06), (0.52, top + 0.12), (0.55, top + 0.2), (0.78, top + 0.5),
           (0.84, top + 0.58), (0.8, top + 0.62)]
    parts.append(lathe("col_shaft", base + shaft + cap, 48, M_dress, flutes=12, flute_depth=0.085,
                       flute_z=(1.0, top - 0.15)))
    parts.append(box("col_abacus", (1.72, 1.72, 0.26), (0, 0, top + 0.62), M_dress, 0.03))
    ob = join(parts, "column")
    if broken_at:
        cut = breaker((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), broken_at + 5.6), 6.0, seed, 0.12)
        boolean(ob, cut)
    place(ob, (x, y, 0), (0, 0, math.atan2(y, x)))
    box_uv_keep = None
    return ob
COL_TOP = 0.8 + H_SHAFT + 0.88
angles = [math.radians(15 + 30 * k) for k in range(12)]
broken = {1: 3.4, 4: 2.2, 8: 4.6, 10: 1.6}
for k, a in enumerate(angles):
    S(column(R_COL * math.cos(a), R_COL * math.sin(a), broken.get(k), k))
# entablature arcs between standing neighbours
for k in range(12):
    k2 = (k + 1) % 12
    if k in broken or k2 in broken:
        continue
    a0, a1 = angles[k] - 0.06, angles[k] + math.radians(30) + 0.06
    S(ring("architrave", R_COL - 0.62, R_COL + 0.62, COL_TOP, COL_TOP + 0.7, 10, M_dress, a0, a1))
    S(ring("frieze", R_COL - 0.55, R_COL + 0.55, COL_TOP + 0.7, COL_TOP + 1.25, 10, M_wall, a0, a1))
    S(ring("cornice", R_COL - 0.85, R_COL + 0.85, COL_TOP + 1.25, COL_TOP + 1.5, 10, M_dress, a0, a1))
    # hanging lamp anchor mid-span
    am = (a0 + a1) / 2
    man.anchor("lamp", (R_COL - 0.0) * math.cos(am), (R_COL) * math.sin(am), COL_TOP, angle=am)
# fallen drums (cover)
def drum(loc, rot, length=1.5):
    d = lathe("drum", [(0.54, 0), (0.54, length)], 48, M_dress, flutes=12, flute_depth=0.085, flute_z=(-1, 99))
    roughen(d, 0.012, 2.0)
    place(d, loc, rot)
    return d
for (x, y, rz, L) in [(-7.6, -1.4, 0.4, 1.9), (-6.3, -2.6, 1.3, 1.3), (7.2, 5.6, 2.2, 2.1), (8.6, 4.4, -0.5, 1.2),
                      (10.5, -9.0, 1.0, 1.6), (-11.2, 8.2, 0.2, 1.7)]:
    S(drum((x, y, 0.54), (math.pi / 2, 0, rz), L))
S(drum((-7.0, -2.0, 1.02), (math.pi / 2 + 0.05, 0, 0.9), 1.2))
man.cover("fallen_drums_w", -7.0, -2.0, 1.5, 1.5)
man.cover("fallen_drums_e", 7.8, 5.1, 1.5, 1.1)

# ---- Ark apse (north)
AY = 17.2
apse = extrude_outline("apse", arch_outline(13.0, 11.0, 4.6, 4.2, "pointed", 24, top=ruin_top(13.0, 11.6, 2, 0.35, floor=9.0)), 1.6, M_wall, (0, AY, -0.4))
S(apse)
S(extrude_outline("apse_trim", arch_outline(5.6, 9.6, 4.6, 4.2, "pointed", 24), 1.9, M_dress, (0, AY, -0.4)))
S(box("apse_back", (6.0, 0.5, 9.5), (0, AY + 1.4, -0.4), M_wall))
props.append(veil_quad("veil", 4.5, 8.2, (0, AY + 0.6, 0.4), M_veil))
for sx in (-1, 1):
    S(box("buttress", (1.7, 2.6, 9.0), (sx * 6.2, AY - 0.2, -0.4), M_wall, 0.04))
    S(moulding("buttress_cap", [(0, 0), (0.22, 0.12), (0.22, 0.3), (0, 0.42)], 0.85, 1.3, M_dress, (sx * 6.2, AY - 0.2, 8.6)))
# hexagram above the arch
for k in range(6):
    a0 = TAU * k / 6 + math.pi / 2
    a1 = a0 + TAU / 3
    r = 0.85
    p0 = (r * math.cos(a0), r * math.sin(a0)); p1 = (r * math.cos(a1), r * math.sin(a1))
    s = strip("hex", p0, p1, 0.07, 0.0, M_gold, 0.05)
    place(s, (0, AY - 0.98, 9.3), (math.pi / 2, 0, 0))
    S(s)
hr = ring("hex_ring", 1.0, 1.08, 0, 0.05, 48, M_gold)
place(hr, (0, AY - 0.98, 9.3), (math.pi / 2, 0, 0)); S(hr)
# stairs to the ark
for i in range(4):
    S(box("ark_step", (7.5 - i * 0.5, 2.4 - i * 0.5, 0.2), (0, AY - 1.9 + i * 0.25, i * 0.2), M_dress, 0.02))
man.anchor("veil", 0, AY + 1.0, 4.4)

# Jachin and Boaz
def bronze_pillar(x, y):
    prof = [(0.85, 0), (0.85, 0.25), (0.7, 0.3), (0.7, 0.42), (0.6, 0.5)]
    prof += [(0.6 - 0.04 * (i / 8), 0.5 + 5.3 * i / 8) for i in range(1, 9)]
    prof += [(0.66, 5.86), (0.6, 5.94), (0.72, 6.1), (0.92, 6.45), (0.98, 6.85), (0.86, 7.2), (0.62, 7.4),
             (0.7, 7.5), (0.5, 7.62), (0.3, 7.7), (0.0, 7.74)]
    p = lathe("bronze_pillar", prof, 40, M_bronze, loc=(x, y, 0), cap=False)
    parts = [p]
    for j in range(16):  # pomegranate row
        a = TAU * j / 16
        parts.append(lathe("pom", [(0.0, -0.1), (0.07, -0.07), (0.1, 0.0), (0.07, 0.08), (0.03, 0.11), (0.05, 0.14)], 10,
                           M_gold, loc=(x + 0.93 * math.cos(a), y + 0.93 * math.sin(a), 6.2), cap=False))
    return join(parts, "bronze_pillar")
for sx, nm in ((-1, "boaz"), (1, "jachin")):
    S(bronze_pillar(sx * 3.9, 12.3))
    man.cover(nm, sx * 3.9, 12.3, 0.9, 7.7)

# Menorah
def menorah(x, y, z):
    parts = [lathe("men_base", [(0.75, 0), (0.75, 0.08), (0.55, 0.14), (0.3, 0.3), (0.16, 0.42), (0.2, 0.5), (0.1, 0.58),
                                (0.075, 1.0), (0.13, 1.06), (0.075, 1.12), (0.07, 2.6)], 24, M_bronze)]
    top = 2.72
    for i, r in enumerate((0.42, 0.84, 1.26)):
        zc = 2.3 - 0.0 * i
        pts = [(r * math.cos(math.pi + math.pi * t / 20), 0, top - r + r * 0 + (-r * math.sin(math.pi * t / 20)) + r)
               for t in range(21)]
        # semicircle hanging from the cup line down to the stem
        pts = [(r * math.cos(math.pi * t / 20), 0, top - 0.12 - r * math.sin(math.pi * t / 20)) for t in range(21)]
        parts.append(tube("men_arm", pts, 0.05, M_bronze, 10))
    for cx in (-1.26, -0.84, -0.42, 0, 0.42, 0.84, 1.26):
        parts.append(lathe("men_cup", [(0.05, top - 0.14), (0.07, top - 0.08), (0.13, top), (0.11, top + 0.02), (0.04, top - 0.03)],
                           14, M_bronze, loc=(cx, 0, 0), cap=False))
        man.flame(x + cx, y, z + top + 0.14, 0.26, 1.0, light=(cx == 0))
    ob = join(parts, "menorah")
    place(ob, (x, y, z))
    return ob
S(menorah(0, AY - 2.6, 0.6))

# ---- altars (cover)
def altar(x, y, rz):
    parts = [box("altar_body", (2.4, 1.3, 1.0), (0, 0, 0.12), M_dress, 0.03),
             moulding("altar_base", [(0.0, 0), (0.16, 0), (0.16, 0.1), (0.05, 0.2), (0, 0.2)], 1.2, 0.65, M_dress),
             moulding("altar_top", [(0, 0), (0.06, 0.05), (0.18, 0.1), (0.18, 0.22), (0, 0.22)], 1.2, 0.65, M_dress, (0, 0, 1.08))]
    for hx in (-0.9, 0, 0.9):
        parts.append(box("altar_panel", (0.62, 1.36, 0.6), (hx, 0, 0.32), M_dark, 0.02))
    ob = join(parts, "altar")
    roughen(ob, 0.006, 1.5)
    place(ob, (x, y, 0), (0, 0, rz))
    box_uv(ob)
    return ob
for (x, y, rz, nm) in [(8.6, -5.2, 0.5, "altar_e"), (-9.2, 5.6, 0.45, "altar_w")]:
    S(altar(x, y, rz))
    man.cover(nm, x, y, 1.35, 1.3)
    man.anchor("candles", x, y, 1.3, angle=rz)

# ---- broken interior screen wall with an arch (cover)
scr = extrude_outline("screen_wall", arch_outline(6.4, 5.2, 2.0, 2.3, "pointed", 16, top=ruin_top(6.4, 5.4, 11, 0.5, floor=4.2)), 0.9, M_wall)
place(scr, (-8.0, -8.6, 0), (0, 0, math.radians(-42)))
box_uv(scr); S(scr)
man.cover("screen_wall_a", -9.4, -7.3, 1.3, 3.0)
man.cover("screen_wall_b", -6.6, -9.9, 1.3, 3.0)

# ---- guardian statues at the south entry
stat = ph_model("gothic_statue", decimate=0.5, scale=1.5)
retexture(stat, M_dress)
for sx in (-1, 1):
    S(box("pedestal", (2.6, 2.6, 1.0), (sx * 5.2, -12.6, 0), M_dress, 0.04))
    S(moulding("ped_cap", [(0, 0), (0.14, 0.06), (0.14, 0.18), (0, 0.18)], 1.3, 1.3, M_dress, (sx * 5.2, -12.6, 0.9)))
    s = inst(stat, (sx * 5.2, -12.6, 1.08), math.pi + sx * 0.25)
    s.data = s.data.copy(); apply_xf(s); box_uv(s); S(s)
    man.cover("statue_" + ("w" if sx < 0 else "e"), sx * 5.2, -12.6, 1.6, 3.6)

# ---- ruined outer enclosure
R_WALL = 22.5
for k in range(12):
    a = math.radians(30 * k)
    if k in (9,):  # south gap = entrance
        continue
    h = [8.5, 7.2, 9.0, 8.0, 6.6, 8.6, 7.4, 6.6, 8.2, 0, 7.5, 8.8][k]
    w = 2 * R_WALL * math.tan(math.radians(15)) + 0.9
    top = ruin_top(w, h, k, 0.75 if k in (1, 4, 7) else 0.3, side=(1 if k % 2 else -1) if k in (1, 4, 7) else 0, floor=min(h, 6.4))
    seg = extrude_outline("outer_wall", arch_outline(w, h, 3.0, 3.6, "pointed", 16, top=top), 1.5, M_wall)
    place(seg, (R_WALL * math.cos(a), R_WALL * math.sin(a), -0.6), (0, 0, a + math.pi / 2))
    box_uv(seg); S(seg)
    S(box("wall_pier", (1.9, 1.9, h * 0.8), (R_WALL / math.cos(math.radians(15)) * math.cos(a + math.radians(15)),
                                              R_WALL / math.cos(math.radians(15)) * math.sin(a + math.radians(15)), -0.6),
          M_wall, 0.05, rot=(0, 0, a + math.radians(15))))

# rubble blocks
for i in range(46):
    a = rng.uniform(0, TAU); r = rng.uniform(15.5, 21.0) if i > 10 else rng.uniform(9.5, 13.5)
    s = rng.uniform(0.3, 0.9)
    b = box("rubble", (s * rng.uniform(0.8, 1.8), s, s * rng.uniform(0.5, 1.0)), (r * math.cos(a), r * math.sin(a), 0.0 if r < 16 else -0.6),
            rng.choice((M_wall, M_dress)), 0.03, rot=(rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 3)))
    roughen(b, 0.03, 2.0, i); S(b)

# ---- golden trees (minor-Erdtree gold canopy, Genshin-style chunky foliage)
for i, (x, y, h) in enumerate([(-27, 9, 13), (26, -12, 14), (19, 27, 12), (-17, -27, 15), (30, 12, 11), (-31, -8, 12), (12, -33, 11),
                               (-22, 22, 10), (24, -24, 10)]):
    tr, fo = leafy_tree("gold_tree", (x, y, ground_h(x, y) - 0.3), h, M_bark, M_leaf, seed=i + 3, depth=4, blob=0.13,
                        lean=(rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2)))
    S(tr); props.append(fo)
    man.anchor("tree", x, y, ground_h(x, y) + h * 0.7, radius=h * 0.45)

# ---- Poly Haven rocks, cliffs, lamps, candles
boul = [ph_model("boulder_01", 0.15), ph_model("rock_07", 0.4, 6.0)]
for i in range(12):
    a = rng.uniform(0, TAU); r = rng.uniform(19, 34)
    x, y = r * math.cos(a), r * math.sin(a)
    s = rng.uniform(0.6, 1.8)
    props.append(inst(rng.choice(boul), (x, y, ground_h(x, y) - 0.15 * s), rng.uniform(0, TAU), s))
lamp = ph_model("lantern_chandelier_01", scale=1.5)
for an in man.d["anchors"].get("lamp", []):
    x, z, y = an["p"][0], an["p"][1], -an["p"][2]
    drop = 2.3
    S(tube("lamp_chain", [(x, y, z), (x, y, z - drop)], 0.018, M_bronze, 5))
    bb_h = lamp.dimensions.z
    props.append(inst(lamp, (x, y, z - drop - bb_h), an["angle"]))
    man.flame(x, y, z - drop - bb_h * 0.55, 0.3, 1.3, light=True)
cand = ph_model("brass_candleholders", 0.6, scale=1.4)
for an in man.d["anchors"].get("candles", []):
    x, z, y = an["p"][0], an["p"][1], -an["p"][2]
    props.append(inst(cand, (x, y, z), an["angle"]))
    man.flame(x, y, z + 1.25, 0.2, 0.8, light=True)

man.spawn(0, -7.5); man.spawn(0, 7.5)
man.anchor("shaft", -7, 2, 30, to=[0, 0, 0], r0=1.2, r1=4.2)
man.anchor("shaft", -5, AY - 4, 28, to=[0, 1.5, -(AY - 1.5)], r0=0.8, r1=2.6)
man.anchor("sigil", 0, AY - 1.0, 9.3, r=1.55, n=6, vertical=True, yaw=0)
man.anchor("sigil", 0, 0, 0.06, r=2.4, n=6)
man.d["sun"] = {"dir": [-0.45, 0.62, -0.64]}

arch = join(static, "architecture")
if "--nobake" not in sys.argv:
    bake_ao([arch, ground], ID, 2048, 40)
man.write()
if "--preview" in sys.argv:
    hd = "kloppenheim_06_puresky"
    preview(os.path.expanduser("~/work/kab_1.png"), (6, -24, 7), (0, 6, 3), hd, strength=1.2, samples=8)
export(ID)
