#!/usr/bin/env python3
"""Generates every texture under public/vfx/ (noise, flipbooks, sigils, glyph atlases).

Usage: python3 src/lab/vfx/tools/gen_assets.py [--fonts DIR]
Needs numpy + Pillow (with raqm for Devanagari shaping). Fonts (Noto Serif Hebrew /
Devanagari / SC, OFL) are only read at bake time; they are not shipped.
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'public', 'vfx')
FONTS = sys.argv[sys.argv.index('--fonts') + 1] if '--fonts' in sys.argv else os.path.expanduser('~/vfx-work/fonts')
os.makedirs(OUT, exist_ok=True)


# ---------------------------------------------------------------- noise
def fade(t):
    return t * t * t * (t * (t * 6 - 15) + 10)


def perlin2(size, period, rng):
    ang = rng.uniform(0, 2 * math.pi, (period, period))
    gx, gy = np.cos(ang), np.sin(ang)
    c = np.arange(size) / size * period
    x, y = np.meshgrid(c, c)
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi
    u, v = fade(xf), fade(yf)

    def dot(ix, iy, dx, dy):
        ix %= period; iy %= period
        return gx[iy, ix] * dx + gy[iy, ix] * dy

    n00 = dot(xi, yi, xf, yf); n10 = dot(xi + 1, yi, xf - 1, yf)
    n01 = dot(xi, yi + 1, xf, yf - 1); n11 = dot(xi + 1, yi + 1, xf - 1, yf - 1)
    return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v


def fbm2(size, period, octaves, rng, ridged=False):
    out = np.zeros((size, size)); amp = 1.0; tot = 0
    for o in range(octaves):
        n = perlin2(size, period * 2 ** o, rng)
        if ridged:
            n = 1 - np.abs(n) * 2.2
            n = np.clip(n, 0, 1) ** 2
        out += n * amp; tot += amp; amp *= 0.5
    return out / tot


_LAT = {}


def _lattice(period, seed):
    key = (period, seed)
    if key not in _LAT:
        px, py, pz = period
        g = np.random.default_rng(seed).normal(size=(pz, py, px, 3)).astype(np.float32)
        g /= np.linalg.norm(g, axis=-1, keepdims=True)
        _LAT[key] = g
    return _LAT[key]


def perlin3(x, y, z, period, rng_seed):
    """x,y,z arrays (same shape) in lattice units; period = (px,py,pz)."""
    px, py, pz = period
    g = _lattice(period, rng_seed)
    xi, yi, zi = np.floor(x).astype(int), np.floor(y).astype(int), np.floor(z).astype(int)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = fade(xf), fade(yf), fade(zf)
    out = 0
    for dz in (0, 1):
        for dy in (0, 1):
            for dx in (0, 1):
                gg = g[(zi + dz) % pz, (yi + dy) % py, (xi + dx) % px]
                d = gg[..., 0] * (xf - dx) + gg[..., 1] * (yf - dy) + gg[..., 2] * (zf - dz)
                wx = u if dx else 1 - u; wy = v if dy else 1 - v; wz = w if dz else 1 - w
                out = out + d * wx * wy * wz
    return out


def fbm3(x, y, z, period, octaves, seed):
    out = 0; amp = 1.0; tot = 0
    for o in range(octaves):
        f = 2 ** o
        out = out + perlin3(x * f, y * f, z * f, tuple(p * f for p in period), seed + o) * amp
        tot += amp; amp *= 0.5
    return out / tot


def worley(size, cells, rng):
    pts = rng.uniform(0, 1, (cells, cells, 2))
    c = (np.arange(size) + 0.5) / size * cells
    x, y = np.meshgrid(c, c)
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    best = np.full((size, size), 9.0)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = xi + dx, yi + dy
            p = pts[cy % cells, cx % cells]
            d = np.hypot(cx + p[..., 0] - x, cy + p[..., 1] - y)
            best = np.minimum(best, d)
    return best


def norm01(a):
    return (a - a.min()) / (a.max() - a.min())


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def gen_noise():
    rng = np.random.default_rng(7)
    S = 512
    r = norm01(fbm2(S, 4, 6, rng))                       # soft cloud fbm
    w = worley(S, 8, rng) * 0.65 + worley(S, 16, rng) * 0.35
    g = 1 - norm01(w)                                     # cellular (bright cell centres)
    b = norm01(fbm2(S, 4, 5, rng, ridged=True))           # ridged veins
    Image.fromarray(np.dstack([to8(r), to8(g), to8(b)]), 'RGB').save(os.path.join(OUT, 'noise.png'), optimize=True)


# ---------------------------------------------------------------- flipbooks
def gen_burst():
    """8x8 explosion flipbook. R = density, G = heat, B = soft outer glow."""
    C, N = 128, 8
    sheet = np.zeros((C * N, C * N, 3), np.uint8)
    c = (np.arange(C) + 0.5) / C * 2 - 1
    x, y = np.meshgrid(c, c)
    r = np.hypot(x, y); a = np.arctan2(y, x)
    for f in range(N * N):
        t = f / (N * N - 1)
        grow = 1 - (1 - t) ** 3
        R = 0.3 + 0.6 * grow
        # sample noise in a frame that expands with the fireball, plus upward drift
        k = 1.0 / (0.55 + 0.75 * grow)
        z = np.full_like(x, t * 2.2)
        n1 = fbm3(x * k * 2.2 + 8, y * k * 2.2 + 8, z, (16, 16, 16), 4, 11)
        n2 = fbm3(x * k * 5.0 + 20, y * k * 5.0 + 20, z * 1.5 + 5, (16, 16, 16), 3, 31)
        d = r + n1 * 0.55 * (0.35 + 0.65 * grow)
        body = smooth(R, R - 0.3, d)
        erode = smooth(t * 1.25 - 0.3, t * 1.25 + 0.2, n2 * 1.6 + 0.5 + np.clip(1 - r / max(R, 1e-3), 0, 1) * (0.9 - 0.5 * t))
        dens = body * erode * smooth(1.0, 0.86, r)
        dens *= smooth(1.0, 0.8, t) if t > 0.8 else 1.0
        heat = np.clip(1 - d / R, 0, 1) ** 0.8 * (1 - t) ** 1.6 * 1.5 + (n2 + 0.3) * (1 - t) ** 3
        heat = np.clip(heat, 0, 1) * dens
        glow = np.exp(-(r / (R * 0.9)) ** 2 * 2.0) * (1 - t) ** 2
        cy, cx = divmod(f, N)
        sheet[cy * C:(cy + 1) * C, cx * C:(cx + 1) * C] = np.dstack([to8(dens), to8(heat), to8(glow)])
    Image.fromarray(sheet, 'RGB').save(os.path.join(OUT, 'flipbook_burst.png'), optimize=True)


def gen_wisp():
    """8x8 looping smoke/mist puff. R = density, G = inner detail, B = edge light."""
    C, N = 128, 8
    sheet = np.zeros((C * N, C * N, 3), np.uint8)
    c = (np.arange(C) + 0.5) / C * 2 - 1
    x, y = np.meshgrid(c, c)
    r = np.hypot(x, y)
    for f in range(N * N):
        z = np.full_like(x, f / (N * N) * 4.0)   # period 4 on z -> seamless loop
        wx = fbm3(x * 1.5 + 3, y * 1.5 + 3, z, (16, 16, 4), 3, 71)
        wy = fbm3(x * 1.5 + 9, y * 1.5 + 9, z, (16, 16, 4), 3, 91)
        n = fbm3((x + wx * 0.6) * 2.0 + 16, (y + wy * 0.6) * 2.0 + 16, z, (16, 16, 4), 5, 51)
        fall = smooth(1.0, 0.15, r + wx * 0.35)
        dens = smooth(-0.12, 0.38, n + fall * 0.55 - 0.3) * fall
        detail = smooth(-0.1, 0.5, n) * dens
        gy = np.gradient(dens, axis=0)
        edge = np.clip(-gy * 14, 0, 1) * dens
        cy, cx = divmod(f, N)
        sheet[cy * C:(cy + 1) * C, cx * C:(cx + 1) * C] = np.dstack([to8(dens), to8(detail), to8(edge)])
    Image.fromarray(sheet, 'RGB').save(os.path.join(OUT, 'flipbook_wisp.png'), optimize=True)


# ---------------------------------------------------------------- vector helpers
def font(name, px):
    path = {
        'he': os.path.join(FONTS, 'NotoSerifHebrew-Regular.ttf'),
        'dv': os.path.join(FONTS, 'NotoSerifDevanagari-Regular.ttf'),
        'zh': os.path.join(FONTS, 'NotoSerifSC-Regular.otf'),
    }[name]
    return ImageFont.truetype(path, int(px), layout_engine=ImageFont.Layout.RAQM)


class Layer:
    def __init__(self, size, ss=2):
        self.n = size * ss; self.size = size
        self.im = Image.new('L', (self.n, self.n), 0)
        self.d = ImageDraw.Draw(self.im)

    def px(self, x, y):
        return ((x * 0.5 + 0.5) * self.n, (0.5 - y * 0.5) * self.n)

    def w(self, u):
        return max(1, int(round(u * 0.5 * self.n)))

    def line(self, pts, w=0.008, closed=False):
        p = [self.px(*q) for q in pts]
        if closed: p = p + [p[0]]
        self.d.line(p, fill=255, width=self.w(w), joint='curve')
        rr = self.w(w) / 2
        for q in p:
            self.d.ellipse([q[0] - rr, q[1] - rr, q[0] + rr, q[1] + rr], fill=255)

    def circle(self, x, y, r, w=0.008, fill=None):
        cx, cy = self.px(x, y); R = r * 0.5 * self.n
        self.d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=255 if w else None, width=self.w(w) if w else 0, fill=fill)

    def arc(self, x, y, r, a0, a1, w=0.008):
        n = max(8, int(abs(a1 - a0) * 40))
        self.line([(x + r * math.cos(a0 + (a1 - a0) * i / n), y + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)], w)

    def poly(self, pts, fill=255):
        self.d.polygon([self.px(*q) for q in pts], fill=fill)

    def glyph(self, x, y, ch, fnt, size, rot=0.0):
        """size in unit coords (cap height-ish), rot in radians (ccw)."""
        f = font(fnt, size * 0.5 * self.n)
        bb = f.getbbox(ch)
        gw, gh = bb[2] - bb[0], bb[3] - bb[1]
        pad = 8
        g = Image.new('L', (gw + pad * 2, gh + pad * 2), 0)
        ImageDraw.Draw(g).text((pad - bb[0], pad - bb[1]), ch, font=f, fill=255)
        if rot:
            g = g.rotate(math.degrees(rot), resample=Image.BICUBIC, expand=True)
        cx, cy = self.px(x, y)
        box = (int(cx - g.width / 2), int(cy - g.height / 2))
        region = self.im.crop((box[0], box[1], box[0] + g.width, box[1] + g.height))
        self.im.paste(ImageChops.lighter(region, g), box)

    def ring_text(self, chars, r, fnt, size, a0=math.pi / 2, cw=True):
        n = len(chars)
        for i, ch in enumerate(chars):
            a = a0 + (-1 if cw else 1) * 2 * math.pi * i / n
            self.glyph(r * math.cos(a), r * math.sin(a), ch, fnt, size, rot=a - math.pi / 2)

    def done(self):
        return self.im.resize((self.size, self.size), Image.LANCZOS)


def regular(n, r, a0=math.pi / 2, cx=0, cy=0):
    return [(cx + r * math.cos(a0 + 2 * math.pi * i / n), cy + r * math.sin(a0 + 2 * math.pi * i / n)) for i in range(n)]


def trigram(L, x, y, bits, size, rot):
    """bits: 3 booleans bottom->top (True = solid yang line). Drawn radially: bottom faces centre."""
    ca, sa = math.cos(rot), math.sin(rot)

    def tf(u, v):
        return (x + u * ca - v * sa, y + u * sa + v * ca)
    for i, solid in enumerate(bits):
        v = (i - 1) * size * 0.42
        if solid:
            L.line([tf(-size * 0.5, v), tf(size * 0.5, v)], w=size * 0.17)
        else:
            L.line([tf(-size * 0.5, v), tf(-size * 0.09, v)], w=size * 0.17)
            L.line([tf(size * 0.09, v), tf(size * 0.5, v)], w=size * 0.17)


HEBREW = 'אבגדהוזחטיכלמנסעפצקרשת'
BIJA = ['ॐ', 'लं', 'वं', 'रं', 'यं', 'हं', 'ह्रीं', 'श्रीं', 'क्लीं', 'ऐं', 'दुं', 'गं', 'क्रीं', 'हूं', 'स्त्रीं', 'फट्']
BRANCHES = '子丑寅卯辰巳午未申酉戌亥'
# Later Heaven (King Wen) arrangement, clockwise from south (top): Li, Kun, Dui, Qian, Kan, Gen, Zhen, Xun
TRIGRAMS = [(1, 0, 1), (0, 0, 0), (1, 1, 0), (1, 1, 1), (0, 1, 0), (0, 0, 1), (1, 0, 0), (0, 1, 1)]


def sigil_kabbalah(S):
    o, m, i = Layer(S), Layer(S), Layer(S)
    o.circle(0, 0, 0.97, 0.012); o.circle(0, 0, 0.80, 0.008); o.circle(0, 0, 0.775, 0.004)
    o.ring_text(HEBREW, 0.885, 'he', 0.115)
    for k in range(22):
        a = math.pi / 2 + 2 * math.pi * (k + 0.5) / 22
        o.circle(0.885 * math.cos(a), 0.885 * math.sin(a), 0.008, 0, fill=255)
    # hexagram + inner ring
    m.line(regular(3, 0.76), 0.010, closed=True); m.line(regular(3, 0.76, -math.pi / 2), 0.010, closed=True)
    m.line(regular(3, 0.70), 0.004, closed=True); m.line(regular(3, 0.70, -math.pi / 2), 0.004, closed=True)
    m.circle(0, 0, 0.44, 0.006)
    for p in regular(6, 0.76): m.circle(p[0], p[1], 0.03, 0.006, fill=0)
    for p in regular(6, 0.76, 0): m.circle(p[0], p[1], 0.012, 0, fill=255)
    for k in range(72):
        a = 2 * math.pi * k / 72; r0 = 0.44; r1 = 0.455 if k % 6 else 0.475
        m.line([(r0 * math.cos(a), r0 * math.sin(a)), (r1 * math.cos(a), r1 * math.sin(a))], 0.004)
    # Tree of Life
    sx, sy = 0.19, 0.115
    P = {'K': (0, 3), 'C': (1, 2.3), 'B': (-1, 2.3), 'H': (1, 0.9), 'G': (-1, 0.9), 'T': (0, 0.2),
         'N': (1, -0.9), 'O': (-1, -0.9), 'Y': (0, -1.7), 'M': (0, -3)}
    P = {k: (v[0] * sx, v[1] * sy) for k, v in P.items()}
    paths = ['KC', 'KB', 'KT', 'CB', 'CH', 'CT', 'BG', 'BT', 'HG', 'HT', 'HN', 'GT', 'GO', 'TN', 'TO', 'TY',
             'NO', 'NY', 'NM', 'OY', 'OM', 'YM']
    for a, b in paths:
        i.line([P[a], P[b]], 0.007)
    for k, p in P.items():
        i.circle(p[0], p[1], 0.05, 0, fill=0); i.circle(p[0], p[1], 0.05, 0.008); i.circle(p[0], p[1], 0.017, 0, fill=255)
    return o.done(), m.done(), i.done()


def lotus(L, n, r0, r1, w=0.007, a0=0.0):
    for k in range(n):
        a = a0 + 2 * math.pi * k / n; h = math.pi / n
        tip = (r1 * math.cos(a), r1 * math.sin(a))
        for s in (-1, 1):
            pts = []
            for j in range(13):
                t = j / 12
                ang = a + s * h * (1 - t) ** 1.0
                rad = r0 + (r1 - r0) * math.sin(t * math.pi / 2) ** 1.25
                pts.append((rad * math.cos(ang), rad * math.sin(ang)))
            pts[-1] = tip
            L.line(pts, w)


def sigil_vedic(S):
    o, m, i = Layer(S), Layer(S), Layer(S)
    # bhupura: square with four T-gates
    for k, w in ((1.0, 0.012), (0.955, 0.005)):
        q, g1, g2, h1, h2 = 0.84 * k, 0.12 * k, 0.26 * k, 0.06 * k, 0.13 * k
        side = [(-q, q), (-g1, q), (-g1, q + h1), (-g2, q + h1), (-g2, q + h2), (g2, q + h2), (g2, q + h1), (g1, q + h1), (g1, q)]
        sq = []
        for n in range(4):
            for x, y in side:
                for _ in range(n):
                    x, y = y, -x
                sq.append((x, y))
        o.line(sq, w, closed=True)
    o.circle(0, 0, 0.80, 0.009); o.circle(0, 0, 0.775, 0.004); o.circle(0, 0, 0.665, 0.004)
    o.ring_text(BIJA, 0.72, 'dv', 0.1)
    # lotus rings
    m.circle(0, 0, 0.655, 0.006)
    lotus(m, 16, 0.53, 0.65, 0.006)
    m.circle(0, 0, 0.53, 0.006)
    lotus(m, 8, 0.405, 0.525, 0.007, a0=math.pi / 8)
    m.circle(0, 0, 0.405, 0.008)
    # Sri Yantra-style nine interlocking triangles
    R = 0.395

    def tri(apex, base, hw, w):
        if hw is None: hw = math.sqrt(max(0, 1 - base * base))
        i.line([(0, apex * R), (-hw * R, base * R), (hw * R, base * R)], w, closed=True)
    for apex, base, hw in ((1.0, -0.46, None), (0.60, -0.66, 0.60), (0.36, -0.22, 0.42), (0.17, -0.12, 0.2)):
        tri(apex, base, hw, 0.006)
    for apex, base, hw in ((-1.0, 0.40, None), (-0.56, 0.68, 0.56), (-0.36, 0.26, 0.47), (-0.22, 0.12, 0.26), (-0.10, 0.045, 0.1)):
        tri(apex, base, hw, 0.006)
    i.circle(0, 0, 0.012, 0, fill=255)
    return o.done(), m.done(), i.done()


def sigil_daoist(S):
    o, m, i = Layer(S), Layer(S), Layer(S)
    o.circle(0, 0, 0.97, 0.012); o.circle(0, 0, 0.945, 0.004)
    for k, bits in enumerate(TRIGRAMS):
        a = math.pi / 2 - 2 * math.pi * k / 8
        trigram(o, 0.84 * math.cos(a), 0.84 * math.sin(a), bits, 0.17, a - math.pi / 2)
    o.line(regular(8, 0.735 / math.cos(math.pi / 8), math.pi / 8), 0.008, closed=True)
    for k in range(8):
        a = math.pi / 8 + 2 * math.pi * k / 8
        o.line([(0.735 / math.cos(math.pi / 8) * math.cos(a), 0.735 / math.cos(math.pi / 8) * math.sin(a)), (0.965 * math.cos(a), 0.965 * math.sin(a))], 0.004)
    # mid: earthly branches ring + five phases star
    m.circle(0, 0, 0.72, 0.006); m.circle(0, 0, 0.575, 0.006)
    m.ring_text(BRANCHES, 0.648, 'zh', 0.085)
    for k in range(12):
        a = math.pi / 2 + 2 * math.pi * (k + 0.5) / 12
        m.line([(0.575 * math.cos(a), 0.575 * math.sin(a)), (0.72 * math.cos(a), 0.72 * math.sin(a))], 0.004)
    pent = regular(5, 0.50)
    m.line([pent[k * 2 % 5] for k in range(5)], 0.006, closed=True)     # ke (overcoming) cycle star
    m.arc(0, 0, 0.50, 0, 2 * math.pi, 0.004)                               # sheng (generating) cycle
    for p, ch in zip(pent, '火土金水木'):
        m.circle(p[0], p[1], 0.062, 0, fill=0); m.circle(p[0], p[1], 0.062, 0.006)
        m.glyph(p[0], p[1], ch, 'zh', 0.07)
    # inner: taijitu
    R = 0.27
    i.circle(0, 0, R, 0.010)
    pts = [(R * math.cos(a), R * math.sin(a)) for a in np.linspace(math.pi / 2, 3 * math.pi / 2, 60)]
    pts += [(R / 2 * math.cos(a), -R / 2 + R / 2 * math.sin(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, 40)]
    pts += [(-R / 2 * math.cos(a), R / 2 + R / 2 * math.sin(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, 40)]
    i.poly(pts)
    i.circle(0, R / 2, R * 0.16, 0, fill=0); i.circle(0, -R / 2, R * 0.16, 0, fill=255)
    return o.done(), m.done(), i.done()


def gen_sigils():
    S = 2048
    for name, fn in (('kabbalah', sigil_kabbalah), ('vedic', sigil_vedic), ('daoist', sigil_daoist)):
        Image.merge('RGB', fn(S)).save(os.path.join(OUT, f'sigil_{name}.png'), optimize=True)


def gen_glyphs():
    C, N = 128, 4
    sets = {
        'kabbalah': [('he', c) for c in 'אבגדהוזחטילמנעשת'],
        'vedic': [('dv', c) for c in BIJA],
        'daoist': [('tri', b) for b in TRIGRAMS] + [('zh', c) for c in '道氣神精火水雷風'],
    }
    for name, items in sets.items():
        sheet = Image.new('L', (C * N, C * N), 0)
        for k, (kind, v) in enumerate(items):
            L = Layer(C, ss=4)
            if kind == 'tri':
                trigram(L, 0, 0, v, 1.1, 0)
            else:
                L.glyph(0, 0.0, v, kind, {'he': 1.15, 'dv': 0.8, 'zh': 1.2}[kind])
            cy, cx = divmod(k, N)
            sheet.paste(L.done(), (cx * C, cy * C))
        sheet.save(os.path.join(OUT, f'glyphs_{name}.png'), optimize=True)


if __name__ == '__main__':
    gen_noise(); print('noise')
    gen_burst(); print('burst')
    gen_wisp(); print('wisp')
    gen_sigils(); print('sigils')
    gen_glyphs(); print('glyphs')
