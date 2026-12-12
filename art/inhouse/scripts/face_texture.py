"""Paints the face texture (eyes, brows, lips, blush) for the fighter. Planar front projection:
u = (x + 0.1) / 0.2, v = (z - 1.58) / 0.2 in sculpt space. Reference for the eye construction:
Genshin Impact character turnarounds (heavy upper lash, tall gradient iris, small mouth, soft blush)."""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S = 4096; OUTS = 1024
SKIN = (243, 214, 198)
K = S / 0.2


EC = None; ES = 1.0      # optional scale about a centre, used to size the eyes


def px(x, z):
    if EC:
        x = EC[0] + (x - EC[0]) * ES; z = EC[1] + (z - EC[1]) * ES
    return ((x + 0.1) * K, (1.78 - z) * K)


def ell(d, x, z, w, h, **kw):
    cx, cy = px(x, z)
    w *= ES if EC else 1; h *= ES if EC else 1
    d.ellipse([cx - w * K / 2, cy - h * K / 2, cx + w * K / 2, cy + h * K / 2], **kw)


def mask_ell(x, z, w, h):
    m = Image.new('L', (S, S), 0); ell(ImageDraw.Draw(m), x, z, w, h, fill=255); return m


img = Image.new('RGB', (S, S), SKIN)
# soft shading: blush, under-brow warmth, lip tint
soft = Image.new('RGB', (S, S), SKIN); sd = ImageDraw.Draw(soft)
for s in (-1, 1):
    ell(sd, s * 0.052, 1.662, 0.030, 0.012, fill=(248, 180, 176))
    ell(sd, s * 0.040, 1.712, 0.056, 0.022, fill=(236, 196, 184))
ell(sd, 0, 1.6375, 0.016, 0.007, fill=(226, 120, 128))
ell(sd, 0, 1.667, 0.008, 0.005, fill=(232, 186, 172))
soft = soft.filter(ImageFilter.GaussianBlur(S * 0.012))
img = Image.blend(img, soft, 0.75)
d = ImageDraw.Draw(img)

for s in (-1, 1):
    ex, ez = s * 0.0400, 1.6920
    EC = (ex, ez); ES = 1.30
    # almond eye opening = intersection of two big ellipses
    m = ImageChops.multiply(mask_ell(ex, ez - 0.0075, 0.037, 0.034), mask_ell(ex + s * 0.001, ez + 0.0085, 0.040, 0.036))
    eye = Image.new('RGB', (S, S), (250, 248, 250)); ed = ImageDraw.Draw(eye)
    # shadow cast by the upper lid on the sclera
    ell(ed, ex, ez + 0.012, 0.05, 0.022, fill=(196, 196, 214))
    # iris: vertical gradient, dark rim
    ix, iz, iw, ih = ex - s * 0.001, ez + 0.0005, 0.0185, 0.0225
    ell(ed, ix, iz, iw, ih, fill=(22, 62, 92))
    grad = Image.new('RGB', (S, S)); gd = ImageDraw.Draw(grad)
    y0 = px(0, iz + ih / 2)[1]; y1 = px(0, iz - ih / 2)[1]
    for y in range(int(y0), int(y1) + 1):
        t = (y - y0) / (y1 - y0)
        c0, c1, c2 = (24, 86, 128), (40, 168, 190), (150, 240, 226)
        c = [int(c0[i] + (c1[i] - c0[i]) * t * 2) if t < 0.5 else int(c1[i] + (c2[i] - c1[i]) * (t - 0.5) * 2) for i in range(3)]
        gd.line([(0, y), (S, y)], fill=tuple(c))
    eye.paste(grad, mask=mask_ell(ix, iz, iw - 0.0022, ih - 0.0022))
    ed = ImageDraw.Draw(eye)
    ell(ed, ix, iz + 0.0015, 0.0075, 0.0105, fill=(14, 30, 52))                  # pupil
    ell(ed, ix, iz - 0.0068, 0.0085, 0.0035, fill=(214, 255, 244))               # lower glint
    ell(ed, ix - 0.0042, iz + 0.0062, 0.0058, 0.0050, fill=(255, 255, 255))      # key highlight (same side on both eyes)
    ell(ed, ix + 0.0040, iz - 0.0030, 0.0022, 0.0022, fill=(255, 255, 255))
    eye = eye.filter(ImageFilter.GaussianBlur(S * 0.0006))
    img.paste(eye, mask=m.filter(ImageFilter.GaussianBlur(S * 0.0004)))
    d = ImageDraw.Draw(img)
    LASH = (58, 46, 66)
    # upper lash: thick arc with an outer flick
    import math
    pts_o, pts_i = [], []
    for i in range(41):
        t = i / 40
        a = math.radians(200 - 220 * t) if s > 0 else math.radians(-20 + 220 * t)
        a = math.radians(205 - 230 * t)
        x = ex + s * (-0.0195 * math.cos(math.radians(180 * t)))        # inner -> outer
        zc = ez + 0.0020 + 0.0105 * math.sin(math.radians(180 * t)) ** 0.8 - 0.003 * t
        th = 0.0012 + 0.0030 * math.sin(math.radians(180 * min(1, t * 1.15))) ** 0.7 + 0.0014 * t
        pts_o.append(px(x, zc + th)); pts_i.append(px(x, zc))
    d.polygon(pts_o + pts_i[::-1], fill=LASH)
    xo = ex + s * 0.0195
    d.polygon([px(xo - s * 0.004, ez + 0.0015), px(xo + s * 0.0065, ez + 0.0060), px(xo - s * 0.001, ez - 0.0035)], fill=LASH)
    # lower lash: thin partial line
    lw = int(S * 0.0030)
    d.line([px(ex + s * (-0.006 + 0.022 * i / 12), ez - 0.0118 + 0.0045 * (i / 12) ** 2) for i in range(13)], fill=(150, 104, 104), width=lw)
    # lid crease and brow
    d.line([px(ex + s * (-0.015 + 0.031 * i / 12), ez + 0.0180 + 0.0030 * math.sin(math.pi * i / 12)) for i in range(13)], fill=(206, 160, 150), width=lw)
    brow_o = [px(ex + s * (-0.021 + 0.043 * i / 16), ez + 0.0275 + 0.0048 * math.sin(math.pi * (i / 16) ** 0.8) - 0.004 * (i / 16) ** 2 + 0.0011 * math.sin(math.pi * i / 16) + 0.0007) for i in range(17)]
    brow_i = [px(ex + s * (-0.021 + 0.043 * i / 16), ez + 0.0275 + 0.0048 * math.sin(math.pi * (i / 16) ** 0.8) - 0.004 * (i / 16) ** 2 - 0.0011 * math.sin(math.pi * i / 16)) for i in range(17)]
    d.polygon(brow_o + brow_i[::-1], fill=(150, 156, 178))

EC = None
d.ellipse([px(-0.0335, 1.668)[0] - S * 0.0028, px(0, 1.668)[1] - S * 0.0028, px(-0.0335, 1.668)[0] + S * 0.0028, px(0, 1.668)[1] + S * 0.0028], fill=(96, 62, 70))   # beauty mark
# mouth: fine line with a slight smile, small lower-lip accent
d.line([px(-0.0105 + 0.021 * i / 14, 1.6382 + 0.0016 * (abs(i / 7 - 1)) ** 2) for i in range(15)], fill=(170, 86, 96), width=int(S * 0.0024))
d.line([px(-0.004 + 0.008 * i / 6, 1.6305) for i in range(7)], fill=(222, 150, 150), width=int(S * 0.0018))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'face.png')
img.resize((OUTS, OUTS), Image.LANCZOS).save(out)
print(out)
