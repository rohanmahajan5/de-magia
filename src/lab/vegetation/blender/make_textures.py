"""In-house foliage textures, drawn procedurally with Pillow.
Run: python3 src/lab/vegetation/blender/make_textures.py   (writes public/vegetation/textures/)"""
import math, random, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

OUT = os.path.join(os.path.dirname(__file__), '../../../../public/vegetation/textures')
os.makedirs(OUT, exist_ok=True)
S = 1024  # supersampled, saved at 512


def leaf_poly(cx, cy, ang, length, width, pointed=0.5, n=18):
    pts = []
    for i in range(n + 1):
        t = i / n
        w = width * math.sin(math.pi * t ** (1.0 - 0.45 * pointed)) * (1 - pointed * 0.35 * t)
        pts.append((t * length, w))
    for i in range(n, -1, -1):
        t = i / n
        w = width * math.sin(math.pi * t ** (1.0 - 0.45 * pointed)) * (1 - pointed * 0.35 * t)
        pts.append((t * length, -w))
    ca, sa = math.cos(ang), math.sin(ang)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]


def cluster(name, seed, count, lmin, lmax, wratio, pointed, spread=1.0, rings=3):
    rnd = random.Random(seed)
    col = Image.new('L', (S, S), 0)
    alpha = Image.new('L', (S, S), 0)
    leaves = []
    for r in range(rings):
        k = max(3, int(count * (r + 1) / sum(range(1, rings + 1))))
        for i in range(k):
            ang = (i + rnd.random() * 0.7) / k * math.tau + r * 0.4
            dist = S * 0.07 * r * spread + rnd.uniform(0, S * 0.03)
            length = S * rnd.uniform(lmin, lmax) * (1 - 0.12 * r)
            leaves.append((r, ang, dist, length))
    # outer (far) leaves first and darker, inner ones on top and lighter
    leaves.sort(key=lambda l: -l[0])
    for r, ang, dist, length in leaves:
        cx = S / 2 + math.cos(ang) * dist
        cy = S / 2 + math.sin(ang) * dist
        a2 = ang + rnd.uniform(-0.35, 0.35)
        poly = leaf_poly(cx, cy, a2, length, length * wratio, pointed)
        shade = int(150 + 85 * (1 - r / max(1, rings - 1)) * rnd.uniform(0.75, 1.0) + rnd.uniform(-12, 12))
        d = ImageDraw.Draw(col)
        d.polygon(poly, fill=max(90, min(255, shade)))
        # midrib, slightly darker: gives the hand-painted read at close range
        d.line([(cx, cy), (cx + math.cos(a2) * length * 0.9, cy + math.sin(a2) * length * 0.9)],
               fill=max(70, shade - 38), width=max(2, S // 256))
        ImageDraw.Draw(alpha).polygon(poly, fill=255)
    col = col.filter(ImageFilter.GaussianBlur(1.2))
    # dilate colour under the alpha edge so mip-mapping does not pull in black
    dil = col
    for _ in range(6):
        dil = ImageChops.lighter(dil, dil.filter(ImageFilter.MaxFilter(9)))
    col = Image.composite(col, dil, alpha)
    img = Image.merge('RGBA', (col, col, col, alpha.filter(ImageFilter.GaussianBlur(1.0))))
    img.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, name))


def pine_branch(name, seed):
    rnd = random.Random(seed)
    col = Image.new('L', (S, S), 0)
    alpha = Image.new('L', (S, S), 0)
    dc, da = ImageDraw.Draw(col), ImageDraw.Draw(alpha)
    # branch runs bottom (v=0, attached) to top; needles fan out and droop
    for i in range(46):
        t = i / 45
        y = S * (0.99 - 0.80 * t)
        half = S * 0.46 * (1 - t) ** 0.7 + S * 0.03
        for side in (-1, 1):
            for j in range(3):
                l = half * rnd.uniform(0.6, 1.0)
                droop = rnd.uniform(0.25, 0.6)
                x2 = S / 2 + side * l
                y2 = y - l * droop
                w = int(S * 0.012 * rnd.uniform(0.8, 1.5))
                shade = int(rnd.uniform(140, 250))
                dc.line([(S / 2, y), (x2, y2)], fill=shade, width=w)
                da.line([(S / 2, y), (x2, y2)], fill=255, width=w)
    dc.line([(S / 2, S), (S / 2, S * 0.05)], fill=110, width=S // 60)
    da.line([(S / 2, S), (S / 2, S * 0.05)], fill=255, width=S // 60)
    dil = col
    for _ in range(6):
        dil = ImageChops.lighter(dil, dil.filter(ImageFilter.MaxFilter(9)))
    col = Image.composite(col, dil, alpha)
    Image.merge('RGBA', (col, col, col, alpha)).resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, name))


def bark(name, seed):
    rnd = random.Random(seed)
    T = 512
    img = Image.new('L', (T, T), 150)
    d = ImageDraw.Draw(img)
    for i in range(420):
        x = rnd.uniform(0, T)
        y = rnd.uniform(0, T)
        l = rnd.uniform(30, 150)
        w = rnd.choice([2, 3, 4, 6, 9])
        shade = int(rnd.gauss(150, 34))
        for ox in (-T, 0, T):
            for oy in (-T, 0, T):  # wrap so the texture tiles
                d.line([(x + ox, y + oy), (x + ox + rnd.uniform(-6, 6), y + oy + l)], fill=max(60, min(235, shade)), width=w)
    img = img.filter(ImageFilter.GaussianBlur(1.1))
    Image.merge('RGB', (img, img, img)).save(os.path.join(OUT, name))


cluster('leaf_puff.png', 1, 15, 0.36, 0.47, 0.30, 0.25, rings=3)
cluster('leaf_broad.png', 2, 9, 0.40, 0.49, 0.20, 0.9, spread=0.6, rings=2)
cluster('leaf_blossom.png', 3, 12, 0.20, 0.30, 0.42, 0.0, spread=1.6, rings=3)
pine_branch('pine_branch.png', 4)
bark('bark.png', 5)
print('textures written to', os.path.abspath(OUT))
