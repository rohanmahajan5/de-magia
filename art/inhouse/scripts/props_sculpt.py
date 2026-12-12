"""Signed-distance sculpts for the props. Each asset is a list of parts; each part has one material
and a vertex-colour function. `python3 props_sculpt.py [asset ...]` meshes them to ../out/props/*.npz;
build_props.py (Blender) decimates, paints and exports GLBs.

Visual references (not committed): Elden Ring Carian Regal Scepter and Dark Moon Greatsword icons
(cold blue glintstone held in ornate silver/gold, moon motifs), Rennala's full moon, the Erdtree
spell sigil ring; Genshin Impact Liyue costume ornaments and architecture palette (vermilion,
teal tile, white stone, gold filigree, tassels)."""
import os, sys, time, math
import numpy as np
from sdf import cap, ell, box, smin, smax, union, rot, mesh, mirror

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'props')


def hexc(h):
    return np.array([(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)])


def sstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def mixc(a, b, t):
    t = np.clip(t, 0, 1)[:, None]; return a[None] * (1 - t) + b[None] * t


def flat(h):
    c = hexc(h); return lambda P: np.repeat(c[None], len(P), 0)


def torus(P, c, R, r, axis='y'):
    i = 'xyz'.index(axis); o = [j for j in range(3) if j != i]
    q = np.sqrt((P[:, o[0]] - c[o[0]]) ** 2 + (P[:, o[1]] - c[o[1]]) ** 2) - R
    return np.sqrt(q * q + (P[:, i] - c[i]) ** 2) - r


def octa(P, c, r):
    """Faceted crystal: scaled octahedron."""
    q = np.abs(P[:, 0] - c[0]) / r[0] + np.abs(P[:, 1] - c[1]) / r[1] + np.abs(P[:, 2] - c[2]) / r[2]
    return (q - 1) * min(r) * 0.577


def cyl(P, c, r, h, axis='z', k=0.0):
    i = 'xyz'.index(axis); o = [j for j in range(3) if j != i]
    q = np.sqrt((P[:, o[0]] - c[o[0]]) ** 2 + (P[:, o[1]] - c[o[1]]) ** 2) - r
    return smax(q, np.abs(P[:, i] - c[i]) - h, k) if k else np.maximum(q, np.abs(P[:, i] - c[i]) - h)


GOLD = 'e0b455'; CYAN = '7fe9ff'; CORAL = 'd9534f'; NAVY = '252f55'; TEAL = '36b6c6'; CREAM = 'f7f3ea'
ASSETS = {}


def asset(name):
    ASSETS[name] = []
    def add(part, mat, color, lo, hi, voxel, tris):
        def deco(fn):
            ASSETS[name].append(dict(name=f'{name}_{part}', fn=fn, mat=mat, color=color if callable(color) else flat(color),
                                     lo=lo, hi=hi, voxel=voxel, tris=tris))
            return fn
        return deco
    return add


def tassel(P, top, length, r=0.011):
    x, y, z = top
    d = cap(P, (x, y, z), (x, y, z - length), r * 0.75, r * 1.25)
    ang = np.arctan2(P[:, 1] - y, P[:, 0] - x)
    d = d + 0.0012 * np.cos(ang * 10) * np.clip((z - 0.012 - P[:, 2]) / 0.02, 0, 1)
    return smin(d, ell(P, (x, y, z), (r * 1.15, r * 1.15, r * 0.7)), 0.002)


# ------------------------------------------------------------------ Moonwater jian (ritual sword)
A = asset('sword')
BL0, BL1 = 0.150, 1.000


def blade_w(z):
    t = np.clip((z - BL0) / (BL1 - BL0), 0, 1)
    return 0.031 - 0.007 * t - 0.024 * np.clip((t - 0.86) / 0.14, 0, 1) ** 1.6


@A('blade', 'steel', lambda P: mixc(hexc('dff3ff'), hexc('8fc7ee'), 1 - np.abs(P[:, 0]) / 0.03), (-0.045, -0.014, 0.12), (0.045, 0.014, 1.01), 0.0011, 5000)
def sw_blade(P):
    z = P[:, 2]; w = blade_w(z)
    d = (np.abs(P[:, 0]) / np.maximum(w, 1e-4) + np.abs(P[:, 1]) / 0.0058 - 1) * 0.0052
    d = np.maximum(d, np.abs(z - (BL0 + BL1) / 2 + 0.01) - (BL1 - BL0) / 2 - 0.01)
    # fuller: a shallow channel that holds the glowing rune strip
    f = box(P, (0, 0, 0.50), (0.0050, 0.02, 0.33), 0.002)
    return np.maximum(d, -np.maximum(f, 0.0036 - np.abs(P[:, 1])))


@A('runes', 'gem', CYAN, (-0.012, -0.012, 0.15), (0.012, 0.012, 0.86), 0.0008, 1600)
def sw_runes(P):
    z = P[:, 2]
    strip = box(P, (0, 0, 0.50), (0.0018, 0.0042, 0.325), 0.0008)
    # rune ticks: short cross bars at uneven spacing, with a few diamonds
    zz = (z - 0.19) / 0.052; k = np.floor(zz); f = zz - k
    wdt = 0.0042 * (0.45 + 0.55 * np.abs(np.sin(k * 2.4 + 0.7)))
    ticks = np.maximum(np.maximum(np.abs(f - 0.5) * 0.052 + np.abs(P[:, 0]) * 0.6 - wdt * 0.6, np.abs(P[:, 1]) - 0.0042), np.abs(z - 0.50) - 0.32)
    return np.minimum(strip, ticks)


@A('guard', 'gold', GOLD, (-0.11, -0.03, 0.06), (0.11, 0.03, 0.26), 0.0011, 3500)
def sw_guard(P):
    # crescent moon cradling the blade, horns up
    r1 = np.sqrt(P[:, 0] ** 2 + (P[:, 2] - 0.168) ** 2)
    r2 = np.sqrt(P[:, 0] ** 2 + (P[:, 2] - 0.214) ** 2)
    th = 0.0125 * (1 - 0.55 * sstep(np.abs(P[:, 0]), 0.02, 0.09))
    cres = smax(smax(r1 - 0.088, -(r2 - 0.080), 0.003), np.abs(P[:, 1]) - th, 0.004)
    collar = box(P, (0, 0, 0.142), (0.036, 0.0115, 0.016), 0.006)
    d = smin(cres, collar, 0.006)
    d = np.maximum(d, -octa(P, (0, 0, 0.118), (0.0135, 0.03, 0.019)))       # socket for the gem
    for s in (-1, 1):                                                        # small balls on the horn tips
        d = smin(d, ell(P, (s * 0.0855, 0, 0.2085), (0.006, 0.006, 0.006)), 0.002)
    return d


@A('gem', 'gem', CYAN, (-0.02, -0.03, 0.09), (0.02, 0.03, 0.15), 0.0008, 200)
def sw_gem(P):
    return octa(P, (0, 0, 0.118), (0.0125, 0.0165, 0.018))


@A('grip', 'matte', lambda P: mixc(hexc(NAVY), hexc('3b4c8a'), 0.5 + 0.5 * np.cos((P[:, 2] + 0.35 * np.arctan2(P[:, 1], P[:, 0]) / 6.283 * 0.022) * 6.283 / 0.022)), (-0.03, -0.03, -0.02), (0.03, 0.03, 0.14), 0.0009, 1500)
def sw_grip(P):
    z = P[:, 2]; ang = np.arctan2(P[:, 1], P[:, 0])
    r = 0.0135 + 0.0015 * np.cos((z - 0.06) / 0.07 * np.pi) + 0.0009 * np.cos((z / 0.022 + ang / 6.283) * 6.283)
    q = np.sqrt((P[:, 0] / 1.15) ** 2 + P[:, 1] ** 2) - r
    return smax(q, np.abs(z - 0.062) - 0.068, 0.002)


@A('pommel', 'gold', GOLD, (-0.05, -0.02, -0.09), (0.05, 0.02, 0.02), 0.0009, 1500)
def sw_pommel(P):
    d = smin(cyl(P, (0, 0, -0.004), 0.0175, 0.007, 'z', 0.003), torus(P, (0, 0, -0.040), 0.0215, 0.0058, 'y'), 0.004)
    return d


@A('tassel', 'matte', lambda P: mixc(hexc(CORAL), hexc('f2a65a'), sstep(-P[:, 2], 0.20, 0.31)), (-0.05, -0.04, -0.33), (0.05, 0.04, -0.04), 0.0011, 1500)
def sw_tassel(P):
    z = P[:, 2]
    cord = np.sqrt((P[:, 0] - 0.012 * np.sin((z + 0.06) * 30)) ** 2 + P[:, 1] ** 2) - 0.0026
    cord = np.maximum(cord, np.abs(z + 0.115) - 0.055)
    d = smin(cord, tassel(P, (0.004, 0, -0.175), 0.14, 0.012), 0.004)
    return smin(d, ell(P, (0.006, 0, -0.158), (0.0085, 0.0085, 0.0085)), 0.003)


# ------------------------------------------------------------------ Glintstone focus staff
A = asset('staff')


@A('shaft', 'matte', lambda P: mixc(hexc('f7f3ea'), hexc('bfe6ea'), sstep(P[:, 2], 0.2, 1.3)), (-0.03, -0.03, -0.01), (0.03, 0.03, 1.36), 0.0012, 1500)
def st_shaft(P):
    z = P[:, 2]
    r = 0.0125 + 0.0025 * sstep(z, 0.9, 1.33) + 0.002 * sstep(0.08 - z, 0, 0.08)
    return smax(np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2) - r, np.abs(z - 0.67) - 0.67, 0.003)


@A('fittings', 'gold', GOLD, (-0.24, -0.06, -0.03), (0.24, 0.06, 1.86), 0.0016, 9000)
def st_fit(P):
    z = P[:, 2]; rr = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    d = cap(P, (0, 0, 0.0), (0, 0, -0.02), 0.017, 0.004)                         # ferrule
    for zc, h in ((0.07, 0.012), (0.48, 0.008), (0.52, 0.008), (0.98, 0.008), (1.02, 0.008), (1.30, 0.02)):
        d = np.minimum(d, smax(rr - 0.0185 - 0.002 * (zc > 1.2), np.abs(z - zc) - h, 0.003))
    # head: lotus cup, then two crescent arms that sweep up around the crystal (ref: Carian Regal Scepter cage)
    cup = smax(ell(P, (0, 0, 1.375), (0.045, 0.045, 0.05)), -ell(P, (0, 0, 1.405), (0.036, 0.036, 0.045)), 0.004)
    ang = np.arctan2(P[:, 1], P[:, 0])
    cup = cup + 0.004 * np.cos(ang * 8) * sstep(z, 1.36, 1.42)
    d = smin(d, cup, 0.008)
    X = np.abs(P[:, 0])
    c = (0.0, 1.560)
    r1 = np.sqrt((X - 0.0) ** 2 + (z - c[1]) ** 2)
    r2 = np.sqrt((X + 0.055) ** 2 + (z - c[1] - 0.045) ** 2)
    th = 0.0105 * (1 - 0.75 * sstep(z, 1.50, 1.78))
    arms = smax(smax(r1 - 0.185, -(r2 - 0.205), 0.004), np.abs(P[:, 1]) - th, 0.004)
    arms = np.maximum(arms, 1.385 - z)
    d = smin(d, arms, 0.012)
    # inner filigree curls
    for s in (-1, 1):
        d = smin(d, torus(P, (s * 0.118, 0, 1.47), 0.026, 0.0042, 'y'), 0.004)
        d = smin(d, ell(P, (s * 0.118, 0, 1.47), (0.007, 0.007, 0.007)), 0.002)
        d = smin(d, cap(P, (s * 0.02, 0, 1.40), (s * 0.095, 0, 1.455), 0.006, 0.004), 0.005)
    # crown point above the crystal with a small moon disc
    d = smin(d, torus(P, (0, 0, 1.785), 0.030, 0.0045, 'y'), 0.004)
    return d


@A('crystal', 'gem', CYAN, (-0.07, -0.07, 1.42), (0.07, 0.07, 1.74), 0.0014, 500)
def st_crystal(P):
    d = octa(P, (0, 0, 1.575), (0.046, 0.046, 0.125))
    R = rot(P, (0, 0, 1.52), 'y', 0.5); d = np.minimum(d, octa(R, (0.0, 0, 1.52), (0.022, 0.022, 0.085)))
    R = rot(P, (0, 0, 1.52), 'y', -0.45); d = np.minimum(d, octa(R, (0.0, 0, 1.52), (0.02, 0.02, 0.075)))
    return d


@A('ring', 'gem', 'bfe9ff', (-0.12, -0.12, 1.53), (0.12, 0.12, 1.62), 0.0012, 900)
def st_ring(P):
    R = rot(P, (0, 0, 1.575), 'x', 0.35)
    q = np.sqrt(R[:, 0] ** 2 + R[:, 1] ** 2)
    ang = np.arctan2(R[:, 1], R[:, 0])
    d = np.sqrt((q - 0.098) ** 2 + (R[:, 2] - 1.575) ** 2) - 0.0026
    return np.maximum(d, 0.012 - np.abs(np.sin(ang * 3)) * 0.2)           # broken sigil ring: six arcs


@A('tassel', 'matte', lambda P: mixc(hexc(CORAL), hexc('f2a65a'), sstep(1.2 - P[:, 2], 0.0, 0.14)), (0.0, -0.04, 1.04), (0.09, 0.04, 1.32), 0.0012, 1200)
def st_tassel(P):
    z = P[:, 2]
    cord = np.sqrt((P[:, 0] - 0.022 - 0.02 * sstep(1.30 - z, 0, 0.05)) ** 2 + P[:, 1] ** 2) - 0.0026
    cord = np.maximum(cord, np.abs(z - 1.25) - 0.05)
    return smin(cord, tassel(P, (0.042, 0, 1.205), 0.13, 0.011), 0.004)


# ------------------------------------------------------------------ Jade bi talisman
A = asset('talisman')


def jade_col(P):
    r = np.sqrt(P[:, 0] ** 2 + P[:, 2] ** 2)
    return mixc(hexc('c9f2dc'), hexc('3fb58e'), sstep(r, 0.018, 0.052) * 0.85 + 0.15 * np.sin(P[:, 0] * 90 + P[:, 2] * 60) ** 2)


@A('disc', 'jade', jade_col, (-0.065, -0.012, -0.065), (0.065, 0.012, 0.065), 0.0007, 6000)
def ta_disc(P):
    r = np.sqrt(P[:, 0] ** 2 + P[:, 2] ** 2); ang = np.arctan2(P[:, 2], P[:, 0])
    th = 0.0042 + 0.0012 * np.cos(np.clip((r - 0.036) / 0.018, -1, 1) * np.pi / 2)
    d = smax(smax(r - 0.054, 0.0175 - r, 0.002), np.abs(P[:, 1]) - th, 0.002)
    # engraving: two ring grooves and the eight trigrams (three bars each, some broken)
    g = np.minimum(np.abs(r - 0.0235), np.abs(r - 0.049)) - 0.0007
    k = np.round(ang / (np.pi / 4)); a = ang - k * (np.pi / 4)
    u = r * np.sin(a); rr = r * np.cos(a); ki = (k.astype(int) % 8)
    TRI = np.array([0b111, 0b110, 0b101, 0b100, 0b011, 0b010, 0b001, 0b000])
    for j, rc in enumerate((0.0295, 0.0355, 0.0415)):
        solid = ((TRI[ki] >> j) & 1) == 1
        bar = np.maximum(np.abs(rr - rc) - 0.0011, np.abs(u) - 0.0080)
        bar = np.where(solid, bar, np.maximum(bar, 0.0016 - np.abs(u)))
        g = np.minimum(g, bar)
    g = np.maximum(g, 0.0030 - np.abs(P[:, 1]))
    return np.maximum(d, -g)


@A('mount', 'gold', GOLD, (-0.065, -0.014, -0.07), (0.065, 0.014, 0.10), 0.0008, 3000)
def ta_mount(P):
    d = torus(P, (0, 0, 0), 0.0555, 0.0026, 'y')
    d = np.minimum(d, torus(P, (0, 0, 0), 0.0165, 0.0020, 'y'))
    d = smin(d, box(P, (0, 0, 0.060), (0.0075, 0.0045, 0.006), 0.002), 0.002)
    d = smin(d, torus(P, (0, 0, 0.074), 0.0085, 0.0020, 'x'), 0.002)
    d = smin(d, box(P, (0, 0, -0.060), (0.006, 0.004, 0.005), 0.002), 0.002)
    return d


@A('core', 'gem', CYAN, (-0.02, -0.02, -0.02), (0.02, 0.02, 0.02), 0.0006, 200)
def ta_core(P):
    return octa(P, (0, 0, 0), (0.0105, 0.0085, 0.0125))


@A('cord', 'matte', lambda P: mixc(hexc(CORAL), hexc('f2a65a'), sstep(-P[:, 2], 0.14, 0.24)), (-0.05, -0.02, -0.26), (0.05, 0.02, 0.19), 0.0009, 3500)
def ta_cord(P):
    z = P[:, 2]
    up = np.maximum(np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2) - 0.0020, np.abs(z - 0.130) - 0.05)
    # pan-chang style knot: a diamond lattice of loops
    K = rot(P, (0, 0, 0.115), 'y', np.pi / 4)
    knot = None
    for i in (-1, 0, 1):
        a = torus(K, (i * 0.0085, 0, 0.115), 0.0, 0.0, 'y')      # placeholder to keep shapes simple
        b1 = box(K, (i * 0.0085, 0, 0.115), (0.0022, 0.0024, 0.0145), 0.002)
        b2 = box(K, (0, 0.0012, 0.115 + i * 0.0085), (0.0145, 0.0024, 0.0022), 0.002)
        c = np.minimum(b1, b2); knot = c if knot is None else np.minimum(knot, c)
    for s in (-1, 1):
        knot = np.minimum(knot, torus(P, (s * 0.024, 0, 0.115), 0.0075, 0.0020, 'y'))
    d = np.minimum(up, knot)
    d = np.minimum(d, np.maximum(np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2) - 0.0020, np.abs(z + 0.085) - 0.022))
    d = smin(d, ell(P, (0, 0, -0.098), (0.0075, 0.0075, 0.0075)), 0.002)
    return smin(d, tassel(P, (0, 0, -0.112), 0.125, 0.0105), 0.003)


# ------------------------------------------------------------------ Moon gate (paifang shrine gate)
A = asset('gate')
PX = 1.45        # pillar x


def stone_col(P):
    n = np.sin(P[:, 0] * 37.0) * np.sin(P[:, 1] * 41.0 + 1.3) * np.sin(P[:, 2] * 43.0 + 0.5)
    return mixc(hexc('eef0ec'), hexc('b9c6cc'), 0.35 + 0.35 * n + 0.3 * sstep(0.25 - P[:, 2], 0, 0.25))


@A('base', 'stone', stone_col, (-2.5, -1.15, -0.02), (2.5, 1.15, 0.86), 0.011, 5000)
def ga_base(P):
    Q = mirror(P)
    d = box(P, (0, 0, 0.06), (2.35, 1.0, 0.06), 0.012)
    d = np.minimum(d, box(P, (0, 0, 0.17), (2.05, 0.74, 0.06), 0.012))
    # carved step edge line
    d = np.maximum(d, -box(P, (0, -1.0, 0.06), (2.2, 0.012, 0.012), 0.0))
    pl = box(Q, (PX, 0, 0.45), (0.27, 0.27, 0.23), 0.03)
    pl = np.maximum(pl, -box(Q, (PX, 0, 0.45), (0.19, 0.4, 0.14), 0.02) - 0.0) if False else pl
    for ax in (0, 1):      # recessed panels on the plinth faces
        h = (0.185, 0.30, 0.135) if ax else (0.30, 0.185, 0.135)
        pl = np.maximum(pl, -(box(Q, (PX, 0, 0.45), h, 0.02)) + 0.0) if False else np.maximum(pl, -np.maximum(box(Q, (PX, 0, 0.45), h, 0.02), 0.255 - np.maximum(np.abs(Q[:, 0] - PX), np.abs(Q[:, 1]))))
    cap_ = box(Q, (PX, 0, 0.70), (0.30, 0.30, 0.035), 0.02)
    return union([d, pl, cap_], 0.0) if False else np.minimum(np.minimum(d, pl), cap_)


@A('pillars', 'lacquer', lambda P: mixc(hexc('c8362f'), hexc('e2574a'), sstep(P[:, 2], 0.7, 3.4)), (-1.75, -0.3, 0.70), (1.75, 0.3, 3.75), 0.008, 3500)
def ga_pillars(P):
    Q = mirror(P); z = P[:, 2]
    r = 0.165 - 0.02 * sstep(z, 0.8, 3.6)
    d = np.maximum(np.sqrt((Q[:, 0] - PX) ** 2 + Q[:, 1] ** 2) - r, np.abs(z - 2.2) - 1.48)
    return d


@A('beams', 'lacquer', lambda P: mixc(hexc('2e9fb2'), hexc('1d6f8c'), sstep(np.abs(P[:, 0]), 0.3, 1.9)), (-2.05, -0.3, 2.55), (2.05, 0.3, 3.8), 0.008, 4500)
def ga_beams(P):
    Q = mirror(P)
    lower = box(P, (0, 0, 2.80), (1.85, 0.11, 0.115), 0.02)
    upper = box(P, (0, 0, 3.42), (1.98, 0.13, 0.13), 0.02)
    # upturned beam ends
    lower = np.minimum(lower, cap(Q, (1.8, 0, 2.80), (2.0, 0, 2.88), 0.09, 0.05))
    struts = np.minimum(box(Q, (0.55, 0, 3.11), (0.05, 0.07, 0.20), 0.01), box(Q, (1.05, 0, 3.11), (0.05, 0.07, 0.20), 0.01))
    # corner brackets under the lower beam
    br = np.maximum(box(Q, (PX - 0.33, 0, 2.55), (0.20, 0.05, 0.17), 0.01), -(np.sqrt((Q[:, 0] - PX + 0.56) ** 2 + (P[:, 2] - 2.36) ** 2) - 0.27))
    return np.minimum(np.minimum(lower, upper), np.minimum(struts, br))


@A('trim', 'gold', GOLD, (-2.2, -0.36, 0.72), (2.2, 0.36, 4.75), 0.008, 9000)
def ga_trim(P):
    Q = mirror(P); z = P[:, 2]
    rr = np.sqrt((Q[:, 0] - PX) ** 2 + Q[:, 1] ** 2)
    d = np.maximum(rr - 0.195, np.abs(z - 0.79) - 0.05)                          # pillar foot collar
    d = np.minimum(d, np.maximum(rr - 0.175, np.abs(z - 2.52) - 0.03))
    d = np.minimum(d, np.maximum(rr - 0.185, np.abs(z - 3.64) - 0.045))           # capital
    # plaque frame on the struts between the beams
    fr = np.maximum(box(P, (0, 0, 3.11), (0.40, 0.085, 0.185), 0.015), -box(P, (0, 0, 3.11), (0.345, 0.2, 0.135), 0.01))
    d = np.minimum(d, fr)
    # beam end caps and studs
    d = np.minimum(d, box(Q, (1.975, 0, 3.42), (0.02, 0.15, 0.15), 0.01))
    for xs in (0.25, 0.75, 1.20, 1.70):
        d = np.minimum(d, ell(Q, (xs, 0, 2.80), (0.045, 0.125, 0.045)))
    # crescent moon on the ridge (ref: Carian moon motifs)
    r1 = np.sqrt(P[:, 0] ** 2 + (z - 4.42) ** 2); r2 = np.sqrt(P[:, 0] ** 2 + (z - 4.50) ** 2)
    moon = smax(smax(r1 - 0.20, -(r2 - 0.185), 0.006), np.abs(P[:, 1]) - 0.028, 0.01)
    moon = smin(moon, cap(P, (0, 0, 4.14), (0, 0, 4.24), 0.05, 0.025), 0.02)
    d = np.minimum(d, moon)
    # ridge end finials
    d = np.minimum(d, ell(rot(Q, (2.08, 0, 4.36), 'y', -0.6), (2.08, 0, 4.36), (0.16, 0.035, 0.05)))
    return d


def roof_z(P):
    X = np.abs(P[:, 0]); Y = np.abs(P[:, 1])
    return 4.12 - 0.50 * np.clip(Y / 0.80, 0, 1.2) ** 0.62 + 0.42 * np.clip(X / 2.25, 0, 1.2) ** 3.2 + 0.10 * np.clip(Y / 0.8, 0, 1) ** 3


@A('roof', 'tile', lambda P: mixc(hexc('2aa9a7'), hexc('176f86'), 0.5 + 0.5 * np.cos(P[:, 0] * 2 * np.pi / 0.115)) * (0.75 + 0.25 * sstep(np.abs(P[:, 1]), 0.0, 0.8))[:, None],
   (-2.45, -0.92, 3.55), (2.45, 0.92, 4.75), 0.009, 16000)
def ga_roof(P):
    X = np.abs(P[:, 0]); Y = np.abs(P[:, 1]); z = P[:, 2]
    zr = roof_z(P)
    tiles = 0.016 * np.cos(P[:, 0] * 2 * np.pi / 0.115)
    d = (np.abs(z - zr - tiles * (Y > 0.05)) - 0.035) * 0.75
    d = smax(d, X - 2.3, 0.02); d = smax(d, Y - 0.82, 0.02)
    # eave board under the tiles
    eave = np.maximum(np.maximum(np.abs(z - zr + 0.06) - 0.03, np.abs(Y - 0.78) - 0.035), X - 2.26) * 0.8
    return np.minimum(d, eave)


@A('ridge', 'lacquer', 'f7f3ea', (-2.4, -0.2, 3.95), (2.4, 0.2, 4.75), 0.008, 2500)
def ga_ridge(P):
    X = np.abs(P[:, 0]); z = P[:, 2]
    zc = 4.15 + 0.42 * np.clip(X / 2.25, 0, 1.2) ** 3.2
    d = (np.sqrt((z - zc) ** 2 * 0.7 + P[:, 1] ** 2) - 0.062) * 0.8
    return smax(d, X - 2.28, 0.03)


@A('plaque', 'matte', NAVY, (-0.4, -0.1, 2.9), (0.4, 0.1, 3.32), 0.006, 300)
def ga_plaque(P):
    return box(P, (0, 0, 3.11), (0.35, 0.05, 0.14), 0.01)


@A('glyph', 'gem', CYAN, (-0.3, -0.09, 2.95), (0.3, 0.09, 3.27), 0.003, 1800)
def ga_glyph(P):
    # an original seal: moon over water (crescent above three wave bars), both faces of the plaque
    z = P[:, 2]; x = P[:, 0]
    r1 = np.sqrt(x ** 2 + (z - 3.150) ** 2); r2 = np.sqrt((x - 0.022) ** 2 + (z - 3.168) ** 2)
    g = np.maximum(r1 - 0.060, -(r2 - 0.052))
    for i, w in enumerate((0.20, 0.15, 0.10)):
        g = np.minimum(g, np.maximum(np.abs(z - (3.060 - i * 0.026) - 0.006 * np.sin(x * 60)) - 0.0065, np.abs(x) - w))
    g = np.minimum(g, np.maximum(np.abs(np.abs(x) - 0.27) - 0.008, np.abs(z - 3.11) - 0.09))
    return np.maximum(g, np.abs(np.abs(P[:, 1]) - 0.052) - 0.006)


@A('lantern', 'gold', GOLD, (-0.25, -0.25, 1.75), (0.25, 0.25, 2.72), 0.005, 5000)
def ga_lantern(P):
    z = P[:, 2]; rr = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2); ang = np.arctan2(P[:, 1], P[:, 0])
    d = np.maximum(rr - 0.012, np.abs(z - 2.58) - 0.11)                      # chain rod
    d = smin(d, smax(ell(P, (0, 0, 2.44), (0.16, 0.16, 0.06)), 2.43 - z, 0.01), 0.01)   # cap
    d = np.minimum(d, smax(ell(P, (0, 0, 2.02), (0.13, 0.13, 0.05)), z - 2.03, 0.01))    # foot
    # six ribs of the cage
    cage = np.abs(np.sqrt((rr / 0.165) ** 2 + ((z - 2.23) / 0.24) ** 2) - 1) * 0.165 - 0.011
    cage = np.maximum(cage, np.abs(np.sin(ang * 3)) * rr - 0.016)
    d = np.minimum(d, np.maximum(cage, np.abs(z - 2.23) - 0.22))
    d = np.minimum(d, torus(P, (0, 0, 2.23), 0.166, 0.010, 'z'))
    return np.minimum(d, tassel(P, (0, 0, 1.97), 0.17, 0.022))


@A('crystal', 'gem', CYAN, (-0.13, -0.13, 2.03), (0.13, 0.13, 2.43), 0.004, 300)
def ga_crystal(P):
    return octa(P, (0, 0, 2.23), (0.085, 0.085, 0.17))


@A('sigil', 'gem', 'bfe9ff', (-1.2, -0.03, 0.9), (1.2, 0.03, 2.5), 0.004, 5000)
def ga_sigil(P):
    # spell sigil standing in the gateway (ref: Elden Ring sorcery/Erdtree sigil rings): concentric rings,
    # a hexagram, tick marks
    x = P[:, 0]; z = P[:, 2] - 1.48; r = np.sqrt(x * x + z * z); ang = np.arctan2(z, x)
    g = np.minimum(np.abs(r - 0.95), np.abs(r - 0.86)) - 0.011
    g = np.minimum(g, np.abs(r - 0.42) - 0.009)
    for a0 in (np.pi / 2, -np.pi / 2):                     # two triangles inscribed in the 0.86 ring
        k = np.round((ang - a0) / (2 * np.pi / 3)); a = ang - a0 - k * (2 * np.pi / 3)
        g = np.minimum(g, np.maximum(np.abs(r * np.cos(a) - 0.43) - 0.008, r - 0.86))
    k = np.round(ang / (np.pi / 12)); a = ang - k * (np.pi / 12)
    g = np.minimum(g, np.maximum(np.maximum(np.abs(r * np.sin(a)) - 0.007, np.abs(r - 0.905) - 0.03), -1))
    cres = np.maximum(r - 0.20, -(np.sqrt((x - 0.07) ** 2 + (z - 0.05) ** 2) - 0.18))
    g = np.minimum(g, cres)
    return np.maximum(g, np.abs(P[:, 1]) - 0.006)


def main():
    os.makedirs(OUT, exist_ok=True)
    for an in sys.argv[1:] or list(ASSETS):
        for p in ASSETS[an]:
            t = time.time()
            V, Fc = mesh(p['fn'], p['lo'], p['hi'], p['voxel'])
            np.savez(os.path.join(OUT, p['name'] + '.npz'), verts=V, faces=Fc)
            print(f"{p['name']}: {len(V)} verts {len(Fc)} tris {time.time() - t:.1f}s", flush=True)


if __name__ == '__main__':
    main()
