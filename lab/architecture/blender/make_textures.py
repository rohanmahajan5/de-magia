"""Builds the in-house texture set for the architecture kit.

Usage: python3 make_textures.py <polyhaven_tex_dir> <fonts_dir> <out_dir>

Photo-scanned CC0 Poly Haven sets are flattened toward a hand-painted look
(high-frequency noise blended out, value range lifted, tinted per material).
Glyph bands and floor medallions are drawn from scratch.
"""
import math, os, sys
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont

SRC, FONTS, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)


def painted(name, src, tint=(1, 1, 1), lift=1.0, sat=1.0, blur=6, mix=0.55, size=1024):
    d = Image.open(f"{SRC}/{src}/Diffuse.jpg").convert("RGB").resize((size, size), Image.LANCZOS)
    soft = d.filter(ImageFilter.GaussianBlur(blur))
    d = Image.blend(d, soft, mix)
    d = ImageEnhance.Color(d).enhance(sat)
    r, g, b = d.split()
    r, g, b = (ch.point(lambda v, k=k: min(255, int(v * k * lift))) for ch, k in zip((r, g, b), tint))
    Image.merge("RGB", (r, g, b)).save(f"{OUT}/{name}_d.jpg", quality=84)
    Image.open(f"{SRC}/{src}/nor_gl.jpg").convert("RGB").resize((512, 512), Image.LANCZOS).save(f"{OUT}/{name}_n.jpg", quality=88)
    Image.open(f"{SRC}/{src}/arm.jpg").convert("RGB").resize((512, 512), Image.LANCZOS).save(f"{OUT}/{name}_r.jpg", quality=82)


painted("limestone", "white_sandstone_blocks_02", tint=(1.0, 0.97, 0.9), lift=1.12)
painted("marble", "marble_01", tint=(1.0, 0.99, 0.96), lift=1.05)
painted("paving", "stone_tiles_02", tint=(1.08, 1.0, 0.88), lift=1.3)
painted("redstone", "red_sandstone_wall", tint=(1.08, 0.9, 0.82), lift=1.15, sat=1.15)
painted("plaster", "white_plaster_02", tint=(1.1, 1.02, 0.86), lift=1.15)
painted("lacquer", "oak_wood_planks", tint=(1.2, 0.36, 0.3), lift=0.85, sat=1.0)
painted("timber", "oak_wood_planks", tint=(0.72, 0.6, 0.52), lift=0.9)
painted("rooftile_teal", "clay_roof_tiles_02", tint=(0.38, 1.05, 1.0), lift=1.25, sat=0.25)
painted("rooftile_amber", "clay_roof_tiles_02", tint=(1.1, 0.88, 0.6), lift=1.1, sat=0.75)
painted("mossy", "mossy_sandstone", lift=1.15, sat=1.1)


def font(name, size):
    return ImageFont.truetype(f"{FONTS}/{name}", size)


HEB = font("NotoSerifHebrew.ttf", 150)
DEV = font("NotoSansDevanagari.ttf", 130)
SYM = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 150)

HEBREW = "אבגדהוזחטיכלמנסעפצקרשת"
VARNAMALA = "ॐ अ आ इ ई उ ऊ ए ऐ ओ औ क ख ग घ च ज ट त द न प ब म य र ल व श स ह".split()
TRIGRAMS = "☰☱☲☳☴☵☶☷"


def glow(img, r=5):
    return ImageChops.lighter(img, img.filter(ImageFilter.GaussianBlur(r)).point(lambda v: int(v * 0.8)))


def band(name, glyphs, fnt, w=2048, h=256, repeat=1):
    img = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(img)
    seq = list(glyphs) * repeat
    step = w / len(seq)
    for i, g in enumerate(seq):
        dr.text((step * (i + 0.5), h / 2), g, font=fnt, fill=255, anchor="mm")
    dr.line([(0, 14), (w, 14)], fill=255, width=6)
    dr.line([(0, h - 14), (w, h - 14)], fill=255, width=6)
    glow(img).convert("RGB").save(f"{OUT}/{name}.jpg", quality=88)


band("band_hebrew", HEBREW, HEB)
band("band_varnamala", VARNAMALA[:22], DEV)
band("band_trigram", TRIGRAMS, SYM, repeat=2)


def stele(name, glyphs, fnt, cols, rows, rtl=False):
    w, h = 512, 1024
    img = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(img)
    f = fnt.font_variant(size=int(0.62 * w / cols))
    for i, g in enumerate(glyphs[: cols * rows]):
        c, r = i % cols, i // cols
        if rtl:
            c = cols - 1 - c
        dr.text((w * (c + 0.5) / cols, 70 + (h - 140) * (r + 0.5) / rows), g, font=f, fill=255, anchor="mm")
    dr.rounded_rectangle([18, 18, w - 18, h - 18], radius=40, outline=255, width=6)
    glow(img, 4).convert("RGB").save(f"{OUT}/{name}.jpg", quality=88)


stele("stele_hebrew", HEBREW, HEB, 3, 7, rtl=True)
stele("stele_varnamala", VARNAMALA, DEV, 3, 7)
stele("stele_trigram", TRIGRAMS, SYM, 2, 4)

S = 1024
C = S / 2


def medallion_pair(name, draw_fn, stone=(214, 204, 184), line=(120, 104, 84), gold=(212, 170, 80)):
    """Albedo (carved stone + gilt lines) and emissive (glowing lines) for a floor disc."""
    mask = Image.new("L", (S, S), 0)
    draw_fn(ImageDraw.Draw(mask))
    base = Image.new("RGB", (S, S), stone)
    noise = Image.effect_noise((S, S), 18).filter(ImageFilter.GaussianBlur(3)).convert("RGB")
    base = Image.blend(base, noise, 0.12)
    carved = Image.composite(Image.new("RGB", (S, S), line), base, mask.filter(ImageFilter.GaussianBlur(5)))
    gilt = Image.composite(Image.new("RGB", (S, S), gold), carved, mask)
    gilt.save(f"{OUT}/{name}_d.jpg", quality=86)
    glow(mask, 7).convert("RGB").save(f"{OUT}/{name}_e.jpg", quality=86)


def ring(dr, r, w=6):
    dr.ellipse([C - r, C - r, C + r, C + r], outline=255, width=w)


def pol(r, a):
    return (C + r * math.cos(a), C - r * math.sin(a))


def tree_of_life(dr):
    ring(dr, 500, 10); ring(dr, 470, 4)
    u = 118
    pos = {1: (0, 3), 2: (1, 2.4), 3: (-1, 2.4), 4: (1, 1), 5: (-1, 1), 6: (0, 0.3), 7: (1, -1), 8: (-1, -1), 9: (0, -1.7), 10: (0, -3)}
    P = {k: (C + x * 1.35 * u, C - y * u) for k, (x, y) in pos.items()}
    paths = [(1, 2), (1, 3), (1, 6), (2, 3), (2, 6), (2, 4), (3, 6), (3, 5), (4, 5), (4, 6), (4, 7), (5, 6), (5, 8),
             (6, 7), (6, 8), (6, 9), (7, 8), (7, 9), (7, 10), (8, 9), (8, 10), (9, 10)]
    for a, b in paths:
        dr.line([P[a], P[b]], fill=255, width=9)
    for p in P.values():
        dr.ellipse([p[0] - 44, p[1] - 44, p[0] + 44, p[1] + 44], fill=0, outline=255, width=9)
        dr.ellipse([p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14], fill=255)
    f = HEB.font_variant(size=44)
    for i, ch in enumerate(HEBREW):
        dr.text(pol(435, math.pi / 2 - i * 2 * math.pi / 22), ch, font=f, fill=255, anchor="mm")


def yantra(dr):
    ring(dr, 500, 10)
    for n, r0, r1 in ((16, 400, 480), (8, 320, 398)):
        for i in range(n):
            a = i * 2 * math.pi / n
            da = math.pi / n
            pts = [pol(r0, a - da), pol((r0 + r1) / 2, a - da * 0.55), pol(r1, a), pol((r0 + r1) / 2, a + da * 0.55), pol(r0, a + da)]
            dr.line(pts, fill=255, width=6, joint="curve")
    ring(dr, 400, 6); ring(dr, 320, 6)
    for k, (r, up) in enumerate([(300, 1), (300, -1), (235, 1), (235, -1), (170, 1), (170, -1), (105, 1), (105, -1), (60, -1)]):
        off = math.pi / 2 * up
        pts = [pol(r, off + j * 2 * math.pi / 3) for j in range(3)]
        dr.polygon(pts, outline=255, width=6)
    dr.ellipse([C - 12, C - 12, C + 12, C + 12], fill=255)


def bagua(dr):
    ring(dr, 500, 10); ring(dr, 300, 6)
    oct_pts = [pol(480, math.pi / 8 + i * math.pi / 4) for i in range(8)]
    dr.polygon(oct_pts, outline=255, width=6)
    tri = ["111", "110", "101", "100", "011", "010", "001", "000"]
    order = [0, 1, 2, 3, 7, 6, 5, 4]  # Fuxi (earlier heaven) arrangement
    for i, k in enumerate(order):
        a = math.pi / 2 - i * math.pi / 4
        t = (-math.sin(a), -math.cos(a))
        for j, bit in enumerate(tri[k]):
            r = 340 + j * 38
            cx, cy = pol(r, a)
            segs = [(-70, 70)] if bit == "1" else [(-70, -14), (14, 70)]
            for s0, s1 in segs:
                dr.line([(cx + t[0] * s0, cy + t[1] * s0), (cx + t[0] * s1, cy + t[1] * s1)], fill=255, width=20)
    R = 230
    dr.ellipse([C - R, C - R, C + R, C + R], outline=255, width=8)
    dr.pieslice([C - R, C - R, C + R, C + R], 90, 270, fill=255)
    dr.ellipse([C - R / 2, C - R, C + R / 2, C], fill=255)
    dr.ellipse([C - R / 2, C, C + R / 2, C + R], fill=0)
    dr.ellipse([C - 26, C - R / 2 - 26, C + 26, C - R / 2 + 26], fill=0)
    dr.ellipse([C - 26, C + R / 2 - 26, C + 26, C + R / 2 + 26], fill=255)
    dr.ellipse([C - R, C - R, C + R, C + R], outline=255, width=8)


medallion_pair("medallion_tree", tree_of_life)
medallion_pair("medallion_yantra", yantra, stone=(226, 190, 160), line=(140, 80, 60))
medallion_pair("medallion_bagua", bagua, stone=(206, 208, 200), line=(70, 90, 90))
print("textures written to", OUT)
