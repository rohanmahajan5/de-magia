"""Generates the heightmaps + splat maps used by lab/terrain (in-house, numpy).

    pip install numpy scipy numba pillow
    python3 src/lab/terrain/tools/gen_heightmaps.py

Outputs to public/terrain/height/:
  <name>_h.png      height, 16 bit packed into R (high byte) and G (low byte)
  <name>_splat.png  RGB = weights of layers 1..3, layer 0 = 1 - (r+g+b)
  <name>.json       min/max height in metres, world size, path points
"""
import json, os
import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import splprep, splev
from numba import njit
from PIL import Image

N = 512
S = 400.0  # world size in metres
CELL = S / (N - 1)
OUT = os.path.join(os.path.dirname(__file__), '../../../../public/terrain/height')
os.makedirs(OUT, exist_ok=True)

ys, xs = np.mgrid[0:N, 0:N]
WX = (xs / (N - 1) - 0.5) * S
WZ = (ys / (N - 1) - 0.5) * S


def vnoise(seed, cells):
    g = np.random.default_rng(seed).random((cells + 4, cells + 4))
    c = np.linspace(1, cells + 1, N)
    yy, xx = np.meshgrid(c, c, indexing='ij')
    return ndi.map_coordinates(g, [yy, xx], order=3, mode='reflect')


def fbm(seed, cells=3, octaves=6, gain=0.5, ridged=False):
    out = np.zeros((N, N)); amp = 1.0; tot = 0.0
    for o in range(octaves):
        n = vnoise(seed + o * 17, cells * 2 ** o)
        if ridged:
            n = 1.0 - np.abs(n * 2 - 1)
            n = n * n
        out += n * amp; tot += amp; amp *= gain
    out /= tot
    return (out - out.min()) / (out.max() - out.min())


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def slope_deg(h):
    gy, gx = np.gradient(h, CELL)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


@njit(cache=True)
def _erode(h, drops, seed, inertia=0.05, capacity=4.0, min_slope=0.01,
          erode_speed=0.3, deposit_speed=0.3, evaporate=0.02, gravity=4.0,
          max_life=60, radius=3):
    """Droplet hydraulic erosion (Hans Beyer 2015 / Sebastian Lague's port)."""
    n = h.shape[0]
    np.random.seed(seed)
    # brush weights
    for _ in range(drops):
        px = np.random.random() * (n - 3) + 1
        py = np.random.random() * (n - 3) + 1
        dx = 0.0; dy = 0.0; speed = 1.0; water = 1.0; sed = 0.0
        for _life in range(max_life):
            ix = int(px); iy = int(py)
            fx = px - ix; fy = py - iy
            h00 = h[iy, ix]; h10 = h[iy, ix + 1]; h01 = h[iy + 1, ix]; h11 = h[iy + 1, ix + 1]
            gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy
            gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx
            hh = h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy
            dx = dx * inertia - gx * (1 - inertia)
            dy = dy * inertia - gy * (1 - inertia)
            l = np.sqrt(dx * dx + dy * dy)
            if l < 1e-8:
                break
            dx /= l; dy /= l
            px += dx; py += dy
            if px < radius + 1 or px >= n - radius - 2 or py < radius + 1 or py >= n - radius - 2:
                break
            jx = int(px); jy = int(py); gx2 = px - jx; gy2 = py - jy
            nh = (h[jy, jx] * (1 - gx2) * (1 - gy2) + h[jy, jx + 1] * gx2 * (1 - gy2)
                  + h[jy + 1, jx] * (1 - gx2) * gy2 + h[jy + 1, jx + 1] * gx2 * gy2)
            dh = nh - hh
            cap = max(-dh, min_slope) * speed * water * capacity
            if sed > cap or dh > 0:
                dep = min(dh, sed) if dh > 0 else (sed - cap) * deposit_speed
                sed -= dep
                h[iy, ix] += dep * (1 - fx) * (1 - fy)
                h[iy, ix + 1] += dep * fx * (1 - fy)
                h[iy + 1, ix] += dep * (1 - fx) * fy
                h[iy + 1, ix + 1] += dep * fx * fy
            else:
                amt = min((cap - sed) * erode_speed, -dh)
                wsum = 0.0
                for oy in range(-radius, radius + 1):
                    for ox in range(-radius, radius + 1):
                        d = np.sqrt(ox * ox + oy * oy)
                        if d < radius:
                            wsum += radius - d
                for oy in range(-radius, radius + 1):
                    for ox in range(-radius, radius + 1):
                        d = np.sqrt(ox * ox + oy * oy)
                        if d < radius:
                            h[iy + oy, ix + ox] -= amt * (radius - d) / wsum
                sed += amt
            speed = np.sqrt(max(speed * speed + dh * -gravity, 0.0))
            water *= (1 - evaporate)
    return h


def erode(h, drops, seed, scale=60.0, **kw):
    # the droplet model is tuned for heights in 0..1, so erode in normalised units
    return _erode(h / scale, drops, seed, **kw) * scale


def path_mask(points, width, soft):
    """points: list of (x, z) world metres. Returns 0..1 mask and dense samples."""
    p = np.array(points, dtype=float)
    tck, _ = splprep([p[:, 0], p[:, 1]], s=0, k=min(3, len(p) - 1))
    u = np.linspace(0, 1, 3000)
    sx, sz = splev(u, tck)
    m = np.ones((N, N), bool)
    ix = np.clip(np.round((np.array(sx) / S + 0.5) * (N - 1)).astype(int), 0, N - 1)
    iz = np.clip(np.round((np.array(sz) / S + 0.5) * (N - 1)).astype(int), 0, N - 1)
    m[iz, ix] = False
    d = ndi.distance_transform_edt(m) * CELL
    return 1 - smoothstep(width, width + soft, d), list(zip(sx[::60], sz[::60]))


def carve_path(h, mask, sink=0.25):
    flat = ndi.gaussian_filter(h, 5)
    return h * (1 - mask) + (flat - sink) * mask


def save(name, h, layers, extra=None):
    """layers: 4 weight maps (layer 0..3); normalised here."""
    w = np.clip(np.stack(layers, -1), 0, None)
    w /= np.maximum(w.sum(-1, keepdims=True), 1e-6)
    lo, hi = float(h.min()), float(h.max())
    q = np.round((h - lo) / (hi - lo) * 65535).astype(np.uint16)
    img = np.zeros((N, N, 3), np.uint8)
    img[..., 0] = q >> 8; img[..., 1] = q & 255
    Image.fromarray(img).save(os.path.join(OUT, f'{name}_h.png'), optimize=True)
    Image.fromarray(np.round(w[..., 1:4] * 255).astype(np.uint8)).save(
        os.path.join(OUT, f'{name}_splat.png'), optimize=True)
    meta = {'size': S, 'res': N, 'min': lo, 'max': hi}
    meta.update(extra or {})
    json.dump(meta, open(os.path.join(OUT, f'{name}.json'), 'w'), indent=1)
    print(name, 'height range %.1f..%.1f m' % (lo, hi))


def meadow():
    """Ref: Genshin Windrise / Starfell Valley. Soft rolling grass, mesa rim, sandy path, pond."""
    hills = 26 * fbm(1, 2, 5, 0.45) + 3 * fbm(5, 8, 3)
    # irregular mesa rim: noise-warped distance, broken into separate tables of different heights
    r = np.hypot(WX * 0.9, WZ * 1.1) + 110 * (fbm(9, 2, 4, 0.5) - 0.5)
    rim = smoothstep(128, 139, r)
    inner = smoothstep(0.6, 0.66, fbm(13, 3, 3)) * smoothstep(150, 60, r) * smoothstep(30, 60, r)  # free-standing tables
    table = np.maximum(rim, inner * 0.55)
    level = np.round(fbm(11, 3, 2) * 4) / 4
    mesa = table * (26 + 30 * level) + 2.5 * fbm(12, 10, 3) * table
    h = hills * (1 - np.clip(table, 0, 1) * 0.75) + mesa
    # valley mouth toward +x
    gap = np.exp(-((WZ - 20) / 34) ** 2) * smoothstep(40, 120, WX)
    h = h * (1 - gap) + (hills * 0.6 + 4) * gap
    # pond
    pond = np.exp(-(((WX + 62) / 34) ** 2 + ((WZ - 58) / 26) ** 2))
    h = h * (1 - np.clip(pond * 1.6, 0, 1)) + (12 - 9 * pond) * np.clip(pond * 1.6, 0, 1)
    h0 = h.copy()
    h = erode(h.copy(), 60000, 3, radius=4)
    h = ndi.gaussian_filter(h, 0.8)
    pts = [(190, 22), (130, 18), (80, -10), (30, -30), (-20, -18), (-60, 8), (-100, -30), (-128, -70)]
    pm, samples = path_mask(pts, 1.6, 2.2)
    br, _ = path_mask([(30, -30), (20, 20), (-14, 52)], 1.1, 1.8)
    pm = np.maximum(pm, br)
    h = carve_path(h, pm)
    sl = slope_deg(h)
    water = 7.6
    shore = smoothstep(water + 1.6, water + 0.2, h) * (pond > 0.05)
    yellow = smoothstep(0.52, 0.7, fbm(21, 5, 4)) * 0.85
    gravel = smoothstep(24, 36, sl) * 0.9 + smoothstep(0.4, 1.5, h0 - h) * 0.5
    sand = np.clip(pm + shore, 0, 1)
    grass = np.clip(1 - yellow - gravel, 0, 1) * (1 - sand)
    save('meadow', h, [grass, yellow * (1 - sand), sand * 1.0, gravel * (1 - sand)],
         {'water': water, 'path': samples})


def plateau(raw_only=False):
    """Ref: Elden Ring Altus Plateau / Limgrave. Stepped rock shelves, a ravine, eroded gullies."""
    base = fbm(40, 1, 5, 0.42, ridged=True) * 0.5 + fbm(41, 2, 5, 0.45) * 0.5
    base = (base - base.min()) / (base.max() - base.min())
    steps = 4
    t = base * steps
    ter = (np.floor(t) + smoothstep(0.62, 0.95, t - np.floor(t))) / steps
    h = (ter * 0.8 + base * 0.2) * 78
    # winding ravine
    rm, _ = path_mask([(-200, -80), (-130, -30), (-70, -64), (-10, -20), (60, -70), (120, -48), (200, -90)], 5, 11)
    h = h * (1 - rm) + (h.min() - 6 + 3 * fbm(44, 12, 3)) * rm
    raw = h.copy()
    pts = [(-190, 120), (-120, 96), (-60, 110), (0, 70), (50, 86), (110, 60), (190, 80)]
    pm, samples = path_mask(pts, 1.8, 2.5)
    # raw (un-eroded) version kept for the before/after exhibit; same trail, so erosion is the only difference
    z = np.zeros_like(h)
    save('plateau_raw', carve_path(raw, pm, 0.2), [z + 1, z, z, z])
    h = erode(h.copy(), 110000, 7, radius=3)
    print('  cells eroded > 8 m:', int((raw - h > 8).sum()))
    h = np.maximum(h, raw - 8)  # droplets occasionally dig runaway pits at cliff feet
    h = ndi.gaussian_filter(h, 0.6)
    h = carve_path(h, pm, 0.2)
    sl = slope_deg(h)
    d = raw - h
    eroded = smoothstep(1.0, 3.0, d)            # gullies -> bare rock/gravel
    deposit = smoothstep(0.8, 2.5, -d)          # sediment fans -> gravel
    rock = np.clip(smoothstep(20, 32, sl) + eroded * 0.7, 0, 1)
    gravel = np.clip(pm + deposit * 0.8 + rm * 0.6, 0, 1)
    green = smoothstep(0.5, 0.72, fbm(51, 4, 4)) * 0.8
    leaves = np.clip(1 - green, 0, 1)
    rest = np.clip(1 - rock - gravel, 0, 1)
    save('plateau', h, [leaves * rest, green * rest, gravel, rock * (1 - gravel)], {'path': samples})


def karst():
    """Ref: Genshin Jueyun Karst / Huaguang Stone Forest. Misty valley floor; pillars are Blender meshes."""
    r = np.hypot(WX, WZ)
    h = 2 + 26 * smoothstep(70, 200, r + 40 * (fbm(60, 3, 3) - 0.5)) + 7 * fbm(61, 4, 5)
    rv, _ = path_mask([(-200, 60), (-140, 10), (-60, 34), (-10, -16), (40, 30), (120, -30), (200, 10)], 6, 18)
    h = h * (1 - rv) + 0.5 * rv
    h = erode(h.copy(), 60000, 5, radius=4)
    h = ndi.gaussian_filter(h, 1.0)
    pts = [(-150, -120), (-90, -70), (-40, -50), (0, -62), (50, -40), (100, -66), (150, -110)]
    pm, samples = path_mask(pts, 1.4, 2.0)
    h = carve_path(h, pm, 0.2)
    sl = slope_deg(h)
    water = 2.4
    sand = np.clip(pm + smoothstep(water + 2.2, water + 0.3, h), 0, 1)
    gravel = smoothstep(22, 34, sl)
    dry = smoothstep(0.5, 0.72, fbm(71, 5, 4)) * 0.8
    rest = np.clip(1 - sand - gravel, 0, 1)
    save('karst', h, [(1 - dry) * rest, dry * rest, sand, gravel * (1 - sand)], {'water': water, 'path': samples})


if __name__ == '__main__':
    meadow(); plateau(); karst()
