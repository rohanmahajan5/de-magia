"""Sculpt the adept fighter as signed distance fields and write one mesh per part.

Run with system python:  python3 character_sculpt.py [part ...]
Output: ../out/sculpt/<part>.npz (verts, faces), consumed by character_build.py.
All joint positions come from the rest pose of the Universal Animation Library rig
so the sculpt lines up with the skeleton it is later skinned to.
"""
import os, sys, time
import math
import numpy as np
from sdf import *

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'sculpt')
os.makedirs(OUT, exist_ok=True)

# --- rig landmarks (left side, +X) -------------------------------------------------
SHO = (0.192, 0.065, 1.441); ELB = (0.466, 0.070, 1.441); WRI = (0.739, 0.065, 1.441)
HIP = (0.089, 0.000, 0.932); KNE = (0.089, 0.001, 0.532); ANK = (0.089, 0.036, 0.104)
BALL = (0.089, -0.113, 0.015); TOE = (0.089, -0.2, 0.015)
FINGERS = {
    'index': [(0.8588, 0.0345, 1.4388), (0.8995, 0.0345, 1.4388), (0.9343, 0.0345, 1.4388), (0.9691, 0.0345, 1.4388)],
    'middle': [(0.8605, 0.0602, 1.4412), (0.9028, 0.0622, 1.4412), (0.9367, 0.0637, 1.4412), (0.9706, 0.0653, 1.4412)],
    'ring': [(0.858, 0.0825, 1.4409), (0.8973, 0.0839, 1.4409), (0.9282, 0.085, 1.4409), (0.9591, 0.0862, 1.4409)],
    'pinky': [(0.8466, 0.1062, 1.4392), (0.8868, 0.1089, 1.4392), (0.9144, 0.1108, 1.4392), (0.942, 0.1127, 1.4392)],
    'thumb': [(0.7662, 0.0318, 1.418), (0.8004, 0.0141, 1.3988), (0.8394, -0.0061, 1.3769), (0.8784, -0.0263, 1.355)],
}
FR = {'index': (0.0100, 0.0078), 'middle': (0.0104, 0.0080), 'ring': (0.0098, 0.0076), 'pinky': (0.0088, 0.0068), 'thumb': (0.0125, 0.0092)}


# --- body ---------------------------------------------------------------------------
def torso(P):
    Q = mirror(P)
    return union([
        ell(Q, (0, 0.022, 0.970), (0.153, 0.102, 0.118)),      # pelvis
        ell(Q, (0.072, 0.062, 0.945), (0.085, 0.078, 0.092)),  # glutes
        ell(Q, (0, 0.012, 1.140), (0.092, 0.072, 0.130)),      # waist
        ell(Q, (0, 0.018, 1.305), (0.134, 0.094, 0.150)),      # ribcage
        ell(Q, (0, 0.022, 1.405), (0.160, 0.098, 0.085)),      # upper chest / back
        ell(Q, (0.068, -0.064, 1.338), (0.060, 0.050, 0.054)), # bust
        cap(Q, (0.0, 0.03, 1.495), (0.165, 0.062, 1.452), 0.048, 0.050),  # trapezius / clavicle
    ], 0.035)


def neck(P):
    return cap(P, (0, 0.020, 1.455), (0, -0.002, 1.615), 0.050, 0.041)


def arm(P):
    Q = mirror(P)
    return union([
        ell(Q, (0.200, 0.066, 1.447), (0.066, 0.056, 0.056)),          # deltoid
        cap(Q, SHO, ELB, 0.046, 0.038),
        cap(Q, ELB, (0.56, 0.068, 1.441), 0.038, 0.039),
        cap(Q, (0.56, 0.068, 1.441), WRI, 0.039, 0.0245),
    ], 0.02)


def hand(P):
    Q = mirror(P)
    palm = box(Q, (0.800, 0.070, 1.4395), (0.060, 0.046, 0.0125), 0.0125)
    thenar = ell(Q, (0.775, 0.036, 1.428), (0.030, 0.020, 0.016))
    d = smin(palm, thenar, 0.012)
    d = smin(d, cap(Q, (0.72, 0.066, 1.441), (0.76, 0.067, 1.440), 0.0255, 0.024), 0.02)
    for name, pts in FINGERS.items():
        r0, r1 = FR[name]
        base = (pts[0][0] - 0.022, pts[0][1], pts[0][2]) if name != 'thumb' else (0.752, 0.042, 1.428)
        f = cap(Q, base, pts[0], r0 * 1.05, r0)
        for i in range(3):
            ra = r0 + (r1 - r0) * i / 3; rb = r0 + (r1 - r0) * (i + 1) / 3
            f = np.minimum(f, cap(Q, pts[i], pts[i + 1] if i < 2 else tuple(np.array(pts[3]) - 0.006 * (np.array(pts[3]) - np.array(pts[2])) / np.linalg.norm(np.array(pts[3]) - np.array(pts[2]))), ra, rb))
            # slight knuckle swelling
            f = smin(f, ell(Q, pts[i], (ra * 1.12,) * 3), 0.003)
        d = smin(d, f, 0.006)
    return d


def leg(P):
    Q = mirror(P)
    return union([
        cap(Q, (0.090, 0.004, 0.925), (0.089, 0.0, 0.56), 0.082, 0.052),
        ell(Q, (0.089, -0.012, 0.535), (0.050, 0.052, 0.060)),          # knee
        cap(Q, KNE, ANK, 0.052, 0.034),
        ell(Q, (0.089, 0.036, 0.385), (0.046, 0.050, 0.115)),          # calf
        cap(Q, (0.089, 0.040, 0.075), (0.089, -0.105, 0.040), 0.040, 0.036),
        cap(Q, (0.089, -0.105, 0.036), (0.089, -0.185, 0.028), 0.038, 0.028),
    ], 0.025)


def body(P):
    d = smin(torso(P), neck(P), 0.03)
    d = smin(d, arm(P), 0.03)
    d = smin(d, leg(P), 0.04)
    return smin(d, hand(P), 0.012)


# --- head ---------------------------------------------------------------------------
def head(P):
    Q = mirror(P)
    cran = ell(Q, (0, 0.014, 1.733), (0.0880, 0.1010, 0.0990))
    mask = cap(Q, (0, -0.019, 1.694), (0, -0.0580, 1.6240), 0.0725, 0.0240)       # face wedge down to the chin
    jaw = cap(Q, (0.054, 0.004, 1.664), (0.016, -0.050, 1.6270), 0.0270, 0.0170)   # jaw line
    d = smin(cran, smin(mask, jaw, 0.02), 0.045)
    # eye area: shallow, almost flat sockets for painted eyes
    d = smax(d, -ell(Q, (0.0400, -0.0965, 1.694), (0.0310, 0.0105, 0.0215)), 0.014)
    # nose: small bridge and tip
    d = smin(d, cap(Q, (0, -0.0850, 1.699), (0, -0.0950, 1.6725), 0.0036, 0.0046), 0.010)
    d = smax(d, -ell(Q, (0.0, -0.0990, 1.6610), (0.020, 0.012, 0.0060)), 0.007)    # under the nose
    # mouth: soft lips with a fine crease, mostly carried by the painted texture
    d = smin(d, ell(Q, (0, -0.0800, 1.6400), (0.0130, 0.0050, 0.0040)), 0.008)
    # ears
    E = rot(Q, (0.083, 0.02, 1.69), 'z', 0.30)
    ear = ell(E, (0.0865, 0.024, 1.692), (0.0085, 0.0185, 0.0310))
    ear = smax(ear, -ell(E, (0.0945, 0.020, 1.694), (0.0065, 0.0105, 0.0190)), 0.006)
    d = smin(d, ear, 0.007)
    return d


def skin_head(P):
    d = smin(head(P), neck(P), 0.012)
    return smin(d, torso(P), 0.03)


PARTS = {}
AUX = {}      # named sub-fields of the last evaluated part, read by the painter


def part(name, lo, hi, voxel):
    def deco(fn):
        PARTS[name] = (fn, lo, hi, voxel)
        return fn
    return deco


@part('head', (-0.2, -0.16, 1.24), (0.2, 0.16, 1.86), 0.002)
def p_head(P):
    z = P[:, 2]
    cut = np.minimum(1.335 - z, np.maximum(np.maximum(1.27 - z, np.abs(P[:, 0]) - 0.05), P[:, 1] + 0.01))
    cut = np.maximum(cut, np.minimum(np.abs(P[:, 0]) - 0.085, 1.475 - z))   # keep shoulders under the bodice
    return smax(skin_head(P), cut, 0.0)


@part('body_ref', (-1.0, -0.26, -0.01), (1.0, 0.2, 1.62), 0.005)
def p_body(P):
    return body(P)


# --- clothing ---------------------------------------------------------------------
# Design reference: Genshin Impact Liyue adepti turnarounds (Xianyun, Shenhe, Keqing):
# fitted bodice, bare shoulders, detached bell sleeves, short skirt with long gradient
# coat-tails, dark leggings, gold filigree, a glowing gem at the hip.

def rnd_slab(d, P, z0, z1, k=0.004):
    return smax(d, np.abs(P[:, 2] - (z0 + z1) / 2) - (z1 - z0) / 2, k)


def r2(P, cx, cz):
    return np.sqrt((P[:, 0] - cx) ** 2 + (P[:, 2] - cz) ** 2)


@part('arms', (0.17, -0.07, 1.33), (0.99, 0.16, 1.53), 0.0016)
def p_arms(P):     # left arm + hand; mirrored in Blender
    d = smin(hand(P), arm(P), 0.012)
    return smax(d, 0.232 - P[:, 0], 0.0)


def cap_sleeve(P):
    return cap(mirror(P), (0.14, 0.058, 1.455), (0.240, 0.066, 1.446), 0.060, 0.0555)


@part('bodice', (-0.30, -0.18, 1.0), (0.30, 0.17, 1.60), 0.0022)
def p_bodice(P):
    Q = mirror(P); z = P[:, 2]
    base = smin(torso(P), neck(P), 0.02)
    d = smin(base - 0.007, cap_sleeve(P), 0.02)
    d = smax(d, Q[:, 0] - 0.243, 0.004)
    d = rnd_slab(d, P, 1.02, 1.575, 0.004)
    # mandarin collar: open notch at the throat
    d = smax(d, -cap(P, (0, -0.10, 1.60), (0, -0.045, 1.535), 0.016, 0.006), 0.004)
    kq = np.abs(P[:, 0]) / 0.036 + np.abs(z - 1.432) / 0.082
    key = np.maximum((kq - 1) * 0.03, P[:, 1] + 0.02)
    d = smax(d, -key, 0.003)
    # hollow cap sleeves so the arm passes through
    d = smax(d, -cap(Q, (0.17, 0.064, 1.446), (0.30, 0.066, 1.446), 0.0485, 0.0485), 0.003)
    # gold trim: sleeve bands, collar rim, centre placket, under-bust seam
    shell = np.abs(smin(base - 0.007, cap_sleeve(P), 0.02)) - 0.0045
    trim = smax(shell, np.abs(Q[:, 0] - 0.232) - 0.009, 0.003)
    trim = smin(trim, smax(shell, np.abs(z - 1.562) - 0.008, 0.003), 0.002)
    plk = smax(shell, np.abs(P[:, 0]) - 0.0085, 0.003)
    plk = smax(plk, P[:, 1], 0.0)
    plk = rnd_slab(plk, P, 1.03, 1.535, 0.003)
    trim = smin(trim, plk, 0.002)
    seam = smax(shell, np.abs(z - (1.262 + 0.035 * np.cos(np.clip(Q[:, 0] / 0.14, 0, 1) * np.pi * 0.9))) - 0.005, 0.003)
    seam = smax(seam, P[:, 1] - 0.03, 0.01)
    trim = smin(trim, seam, 0.002)
    trim = smax(trim, -cap(P, (0, -0.10, 1.60), (0, -0.045, 1.535), 0.016, 0.006), 0.002)
    rim = np.maximum(np.maximum(shell, np.abs(kq - 1) * 0.03 - 0.0034), P[:, 1] + 0.02)
    trim = np.minimum(np.maximum(trim, -(key - 0.002)), rim)
    lace = None
    for zc in (1.405, 1.435, 1.465):
        for sgn in (-1, 1):
            b = np.sqrt((z - zc - sgn * 0.55 * P[:, 0]) ** 2 * 0.77 + (base - 0.0045) ** 2) - 0.0022
            lace = b if lace is None else np.minimum(lace, b)
    lace = np.maximum(lace, key + 0.001)
    trim = np.minimum(trim, lace)
    AUX['trim'] = trim
    return smin(d, trim, 0.002)


@part('brooch', (-0.05, -0.16, 1.44), (0.05, -0.02, 1.56), 0.001)
def p_brooch(P):
    c = (0.0, -0.064, 1.516)
    R = rot(P, c, 'x', 0.25)
    q = np.abs(R[:, 0] - c[0]) / 0.014 + np.abs(R[:, 2] - c[2]) / 0.021
    gem = smax((q - 1) * 0.011, np.abs(R[:, 1] - c[1] + 0.004 * (1 - np.clip(q, 0, 1))) - 0.0045, 0.002)
    q2 = np.abs(R[:, 0] - c[0]) / 0.019 + np.abs(R[:, 2] - c[2]) / 0.027
    frame = smax(np.abs(q2 - 1) * 0.012 - 0.0022, np.abs(R[:, 1] - c[1]) - 0.0035, 0.0015)
    AUX['gem'] = gem
    return np.minimum(gem, frame)


def skirt_field(P):
    z = P[:, 2]
    t = np.clip((1.09 - z) / 0.30, 0, 1.6)
    ang = np.arctan2(P[:, 0], -(P[:, 1] - 0.02))
    pleat = 0.006 * t * np.cos(ang * 14)
    rx = 0.136 + 0.105 * t ** 0.6 + pleat; ry = 0.108 + 0.098 * t ** 0.6 + pleat
    cy = 0.018 + 0.008 * t
    return (np.sqrt((P[:, 0] / rx) ** 2 + ((P[:, 1] - cy) / ry) ** 2) - 1.0) * np.minimum(rx, ry), ang


@part('skirt', (-0.30, -0.26, 0.70), (0.30, 0.27, 1.12), 0.0022)
def p_skirt(P):
    z = P[:, 2]
    sk, ang = skirt_field(P)
    slit = np.exp(-((ang + 0.75) / 0.42) ** 2)
    hem = 0.760 + 0.035 * np.cos(ang) - 0.012 * np.cos(ang * 14) + 0.245 * slit      # scalloped, cut high over one thigh
    d = np.abs(sk + 0.004) - 0.004
    d = smax(d, hem - z, 0.003)
    d = smax(d, z - 1.085, 0.003)
    band = smax(np.abs(sk + 0.002) - 0.0062, np.abs(z - hem - 0.016) - 0.008, 0.003)
    AUX['band'] = band
    return smin(d, band, 0.002)


TAILS = [  # (x at root, x at tip, length, max half width, root angle offset, name)
    (0.000, 0.000, 0.80, 0.085, 'tail_c'),
    (0.105, 0.210, 0.66, 0.070, 'tail_l'),
    (-0.105, -0.210, 0.66, 0.070, 'tail_r'),
]


def tail_field(P, x0, x1, L, wmax):
    z = P[:, 2]
    t = np.clip((1.075 - z) / L, 0, 1)
    cx = x0 + (x1 - x0) * t ** 1.3
    side = abs(x0) / 0.105
    cyv = (0.090 - 0.035 * side) + (0.16 - 0.05 * side) * t ** 1.5      # sweeps out behind
    w = wmax * np.maximum(np.sin(np.clip(t * 1.08, 0, 1) ** 0.75 * np.pi), 0) ** 0.8 * (1 - 0.25 * t) + 0.012 * (t < 0.999)
    u = (P[:, 0] - cx)
    bow = 0.018 * (u / (w + 1e-4)) ** 2                                   # cupped cross-section
    q = np.stack([np.abs(u) - w, np.abs(P[:, 1] - cyv + bow) - 0.0026], 1)
    d = np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - 0.0022
    # raised mid rib like a feather shaft
    d = smin(d, np.sqrt(u ** 2 + (P[:, 1] - cyv) ** 2) - 0.0045 * (1 - 0.6 * t), 0.004)
    AUX['tail'] = (np.abs(u) / (w + 1e-4), t)
    return smax(d, np.abs(z - (1.075 - L / 2)) - L / 2, 0.003)


for _x0, _x1, _L, _w, _n in TAILS:
    def _mk(x0=_x0, x1=_x1, L=_L, w=_w):
        return lambda P: tail_field(P, x0, x1, L, w)
    lo = (min(_x0, _x1) - 0.11, 0.02, 1.075 - _L - 0.01); hi = (max(_x0, _x1) + 0.11, 0.33, 1.09)
    PARTS[_n] = (_mk(), lo, hi, 0.002)


@part('sash', (-0.3, -0.22, 0.62), (0.3, 0.2, 1.2), 0.0022)
def p_sash(P):
    z = P[:, 2]
    base = torso(P)
    band = smax(base - 0.0165, np.abs(z - 1.085) - 0.045, 0.010)
    band = smax(band, -(base - 0.004), 0.003)
    cord = smax(np.abs(base - 0.0185) - 0.0045, np.abs(z - 1.085) - 0.0045, 0.003)
    cord2 = smax(np.abs(base - 0.0175) - 0.003, np.abs(np.abs(z - 1.085) - 0.036) - 0.003, 0.002)
    AUX['cord'] = smin(cord, cord2, 0.001)
    d = smin(band, smin(cord, cord2, 0.001), 0.002)
    # bow knot at the back that the coat-tails hang from
    for sx in (-1, 1):
        B = rot(P, (0, 0.105, 1.085), 'y', sx * 0.35)
        d = smin(d, ell(B, (sx * 0.055, 0.108, 1.085), (0.050, 0.014, 0.026)), 0.006)
    d = smin(d, ell(P, (0, 0.112, 1.085), (0.018, 0.016, 0.022)), 0.006)
    return d


@part('charm', (0.02, -0.2, 0.74), (0.2, 0.0, 1.12), 0.0012)
def p_charm(P):     # hip charm: knot, glintstone gem in a gold cage, tassel
    z = P[:, 2]
    x0, y0 = 0.098, -0.103
    sway = lambda zz: (x0 + 0.03 * (1.08 - zz), y0 - 0.055 * np.maximum(1.08 - zz, 0) ** 0.8)
    cx, cy = sway(z)
    cord = np.sqrt((P[:, 0] - cx) ** 2 + (P[:, 1] - cy) ** 2) - 0.0022
    cord = smax(cord, np.abs(z - 1.0) - 0.085, 0.002)
    d = cord
    for zz, r in ((1.075, 0.0085), (0.985, 0.0065), (0.915, 0.0065)):
        d = smin(d, ell(P, (*sway(np.float32(zz)), zz), (r * 1.25, r, r)), 0.003)
    gx, gy = sway(np.float32(0.95)); c = (float(gx), float(gy), 0.95)
    q = np.sqrt((P[:, 0] - c[0]) ** 2 + (P[:, 1] - c[1]) ** 2) / 0.0135 + np.abs(z - c[2]) / 0.026
    gem = (q - 1) * 0.011
    # cage: two rings around the gem
    for ax in ('x', 'y'):
        rr = np.sqrt((P[:, 2] - c[2]) ** 2 * 0.36 + ((P[:, 0] - c[0]) if ax == 'x' else (P[:, 1] - c[1])) ** 2)
        oth = (P[:, 1] - c[1]) if ax == 'x' else (P[:, 0] - c[0])
        d = np.minimum(d, np.sqrt((rr - 0.0152) ** 2 + oth ** 2) - 0.0017)
    tx, ty = sway(np.float32(0.84))
    tassel = cap(P, (float(sway(np.float32(0.905))[0]), float(sway(np.float32(0.905))[1]), 0.905), (float(tx) + 0.004, float(ty) - 0.008, 0.775), 0.0085, 0.0135)
    ang = np.arctan2(P[:, 1] - float(ty), P[:, 0] - float(tx))
    tassel = tassel + 0.0012 * np.cos(ang * 9) * np.clip((0.9 - z) / 0.03, 0, 1)
    d = smin(d, tassel, 0.003)
    d = smin(d, ell(P, (float(sway(np.float32(0.905))[0]), float(sway(np.float32(0.905))[1]), 0.903), (0.0105, 0.0105, 0.006)), 0.002)
    return d, gem


@part('gem', (0.02, -0.2, 0.9), (0.2, 0.0, 1.0), 0.001)
def p_gem(P):
    return p_charm(P)[1]


PARTS['charm'] = (lambda P: p_charm(P)[0],) + PARTS['charm'][1:]


@part('leggings', (-0.26, -0.2, 0.08), (0.26, 0.2, 1.08), 0.008)   # coarse uniform grid: kept undecimated so painted bands stay crisp
def p_leggings(P):
    d = smin(leg(P), torso(P), 0.04) - 0.003
    d = smax(d, P[:, 2] - 1.05, 0.004)
    return smax(d, 0.10 - P[:, 2], 0.004)


def sleeve_field(P):
    Q = mirror(P)
    t = np.clip((Q[:, 0] - 0.325) / 0.40, 0, 1)
    cz = 1.443 - 0.040 * t ** 1.6           # hangs lower toward the cuff
    r = 0.0500 + 0.050 * t ** 1.5
    rz = r * (1 + 0.35 * t)                 # taller than wide: a hanging bell
    return (np.sqrt(((Q[:, 1] - 0.067) / r) ** 2 + ((Q[:, 2] - cz) / rz) ** 2) - 1) * r, t, Q


@part('sleeves', (-0.76, -0.07, 1.25), (0.76, 0.20, 1.58), 0.0022)
def p_sleeves(P):
    f, t, Q = sleeve_field(P)
    d = np.abs(f + 0.0035) - 0.0035
    x1 = 0.725 - 0.03 * np.cos(np.arctan2(Q[:, 2] - 1.42, Q[:, 1] - 0.067) * 1.0 - 1.57)   # cuff slanted: longer underneath
    d = smax(d, Q[:, 0] - x1, 0.003)
    d = smax(d, 0.325 - Q[:, 0], 0.003)
    top = smax(np.abs(f) - 0.006, np.abs(Q[:, 0] - 0.337) - 0.012, 0.003)     # gold arm band
    # close the sleeve onto the arm at the band so it reads as worn, not floating
    armd = cap(Q, SHO, ELB, 0.046, 0.038)
    plug = smax(smax(f, -(armd - 0.001), 0.002), np.abs(Q[:, 0] - 0.337) - 0.010, 0.003)
    cuff = smax(np.abs(f + 0.001) - 0.0058, np.abs(Q[:, 0] - x1 + 0.014) - 0.007, 0.003)
    AUX['gold'] = np.minimum(top, cuff); AUX['t'] = t
    return union([d, top, plug, cuff], 0.002)


@part('shoes', (-0.2, -0.27, -0.005), (0.2, 0.14, 0.24), 0.002)
def p_shoes(P):
    Q = mirror(P); z = P[:, 2]
    ankle = cap(Q, (0.089, 0.030, 0.20), ANK, 0.043, 0.040)
    foot = union([
        cap(Q, (0.089, 0.040, 0.066), (0.089, -0.105, 0.044), 0.043, 0.039),
        cap(Q, (0.089, -0.105, 0.042), (0.089, -0.196, 0.034), 0.040, 0.024),
        cap(Q, (0.089, -0.196, 0.034), (0.089, -0.232, 0.052), 0.020, 0.008),   # upturned pointed toe
    ], 0.018)
    body_ = smin(ankle, foot, 0.025)
    d = smax(body_, z - 0.185, 0.004)
    d = smax(d, 0.010 - z, 0.003)
    sole = smax(body_ - 0.004, np.abs(z - 0.009) - 0.009, 0.004)
    sole = smax(sole, Q[:, 1] - 0.085 + 0 * z, 0.004)
    d = smin(d, sole, 0.002)
    sh = np.abs(body_) - 0.0048
    g1 = smax(sh, np.abs(z - 0.170 + 0.25 * (Q[:, 1] - 0.03)) - 0.013, 0.003)                       # ankle cuff
    g2 = smax(sh, np.abs(Q[:, 1] + 0.165) - 0.03 + 0.4 * np.abs(Q[:, 0] - 0.089), 0.003)          # toe cap chevron
    d = smin(d, np.minimum(g1, g2), 0.002)
    # little wing ornament on the outer ankle
    W = rot(Q, (0.132, 0.045, 0.15), 'x', -0.6)
    wing = ell(W, (0.133, 0.075, 0.150), (0.0045, 0.048, 0.016))
    wing = smin(wing, ell(rot(Q, (0.132, 0.045, 0.15), 'x', -0.95), (0.133, 0.066, 0.150), (0.0045, 0.036, 0.012)), 0.004)
    AUX['gold'] = np.minimum(np.minimum(g1, g2), wing); AUX['sole'] = sole
    return smin(d, wing, 0.004)



# --- hair -------------------------------------------------------------------------
# Reference: Shenhe / Keqing turnarounds: a smooth cap with a side part, pointed bang
# locks that overlap the brow, long face-framing side locks, a waist-length tapering
# back fall, and one gold hairpin.

def resample(pts, radii, n=4):
    """Catmull-Rom subdivide a polyline so chained round cones read as one smooth lock."""
    p = np.array(pts, float); r = np.array(radii, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); r = np.concatenate([[r[0]], r, [r[-1]]])
    P2, R2 = [], []
    for i in range(1, len(p) - 2):
        for j in range(n):
            t = j / n
            a = 0.5 * ((2 * p[i]) + (-p[i - 1] + p[i + 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t
                       + (-p[i - 1] + 3 * p[i] - 3 * p[i + 1] + p[i + 2]) * t ** 3)
            P2.append(tuple(a)); R2.append(float(r[i] + (r[i + 1] - r[i]) * t))
    P2.append(tuple(p[-2])); R2.append(float(r[-2]))
    return P2, R2


def chain(P, pts, radii, k=0.004):
    pts, radii = resample(pts, radii)
    d = None
    for i in range(len(pts) - 1):
        c = cap(P, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = c if d is None else smin(d, c, k)
    return d


def hair_locks():
    L = []
    c0 = np.array([0.0, 0.014])
    # bangs: (angle at root, angle at tip, tip height, root radius)
    for a0, a1, zt, r in ((-62, -74, 1.660, 0.024), (-40, -52, 1.692, 0.024), (-20, -30, 1.708, 0.023), (-2, -10, 1.700, 0.024),
                          (16, 6, 1.712, 0.022), (34, 44, 1.700, 0.024), (56, 70, 1.672, 0.024)):
        pts = []; rr = []
        for t, R, z in ((0, 0.050, 1.826), (0.35, 0.088, 1.795), (0.7, 0.101, 1.752), (1, 0.1005, zt)):
            a = math.radians(a0 + (a1 - a0) * t ** 1.5)
            pts.append((c0[0] + R * math.sin(a), c0[1] - R * math.cos(a), z))
            rr.append(r * (1 - 0.86 * t ** 1.4))
        L.append((pts, rr))
    # face-framing side locks down to the collarbone
    for sx in (-1, 1):
        L.append(([(sx * 0.080, -0.030, 1.770), (sx * 0.097, -0.046, 1.690), (sx * 0.094, -0.052, 1.590), (sx * 0.100, -0.060, 1.490), (sx * 0.092, -0.078, 1.405)],
                  [0.026, 0.021, 0.017, 0.012, 0.003]))
        L.append(([(sx * 0.094, 0.000, 1.760), (sx * 0.106, -0.012, 1.660), (sx * 0.112, -0.004, 1.560), (sx * 0.118, -0.012, 1.500)],
                  [0.026, 0.022, 0.015, 0.003]))
    return L


LOCKS = hair_locks()


@part('hair', (-0.24, -0.16, 0.96), (0.24, 0.30, 1.90), 0.0022)
def p_hair(P):
    z = P[:, 2]
    capd = ell(P, (0, 0.024, 1.745), (0.1010, 0.1120, 0.1050))
    capd = smax(capd, -ell(P, (0, -0.125, 1.668), (0.088, 0.085, 0.092)), 0.012)     # open the face
    capd = smax(capd, 1.62 - z - 0.5 * (P[:, 1] - 0.02), 0.02)                         # nape line
    # side part groove running back from the forehead
    capd = smax(capd, -cap(P, (0.022, -0.08, 1.852), (0.030, 0.06, 1.850), 0.004, 0.003), 0.006)
    d = capd
    for pts, rr in LOCKS:
        d = smin(d, chain(P, pts, rr), 0.007)
    # back fall: wide at the shoulders, tapering to a point at the hips
    t = np.clip((1.74 - z) / 0.74, 0, 1)
    cy = 0.075 + 0.060 * np.sin(t * np.pi * 0.55) + 0.02 * t
    w = 0.108 * (1 - t) ** 0.55 * (0.55 + 0.45 * np.clip(t / 0.25, 0, 1)) + 0.002
    th = 0.040 * (1 - t) ** 0.6 + 0.004
    ang = P[:, 0] / (w + 1e-4)
    groove = 0.0035 * np.cos(ang * 9.0 + 4 * t) * np.clip(t / 0.15, 0, 1) * (1 - t)
    fall = (np.sqrt((P[:, 0] / w) ** 2 + ((P[:, 1] - cy) / th) ** 2) - 1) * np.minimum(w, th) + groove
    fall = smax(fall, np.abs(z - 1.37) - 0.375, 0.01)
    d = smin(d, fall, 0.02)
    # half-up bun
    d = smin(d, ell(P, (0, 0.105, 1.812), (0.040, 0.036, 0.034)), 0.012)
    # keep hair off the scalp/skin and bodice
    d = smax(d, -(skin_head(P) - 0.0025), 0.003)
    return d


@part('hairpin', (-0.2, 0.0, 1.72), (0.2, 0.22, 1.95), 0.0012)
def p_hairpin(P):
    a, b = (-0.105, 0.118, 1.790), (0.100, 0.096, 1.842)
    d = cap(P, a, b, 0.0032, 0.0022)
    # crescent finial: Carian moon motif (ref: Rennala's full moon / Dark Moon)
    c = (-0.118, 0.120, 1.787)
    R = rot(P, c, 'y', 0.25)
    rxz = np.sqrt((R[:, 0] - c[0]) ** 2 + (R[:, 2] - c[2]) ** 2)
    disc = smax(rxz - 0.024, np.abs(R[:, 1] - c[1]) - 0.0028, 0.002)
    bite = np.sqrt((R[:, 0] - c[0] + 0.011) ** 2 + (R[:, 2] - c[2] - 0.006) ** 2) - 0.0195
    d = smin(d, smax(disc, -bite, 0.0015), 0.002)
    d = smin(d, ell(P, b, (0.006, 0.006, 0.006)), 0.002)
    return d


def main():
    names = sys.argv[1:] or list(PARTS)
    for n in names:
        fn, lo, hi, vox = PARTS[n]
        t = time.time()
        V, Fc = mesh(fn, lo, hi, vox)
        np.savez(os.path.join(OUT, n + '.npz'), verts=V, faces=Fc)
        print(f'{n}: {len(V)} verts {len(Fc)} tris {time.time() - t:.1f}s', flush=True)


if __name__ == '__main__':
    main()
