"""Builds the hero GLBs.  blender -b -P build_heroes.py -- <repo root> [hero ...] [--preview dir]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import herokit as hk
from herokit import smoothstep, mix, band, J
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
ROOT = argv[0]
PREVIEW = argv[argv.index('--preview') + 1] if '--preview' in argv else None
WANT = [a for a in argv[1:] if not a.startswith('--') and a != PREVIEW]

GOLD = np.array([0.93, 0.70, 0.27])
GOLD_D = np.array([0.72, 0.47, 0.15])


def gold_col(n):
    """Painted gold with a little streaking so flat bands do not read as plastic."""
    return mix(GOLD_D, GOLD, 0.55 + 0.45 * np.sin(n * 900.0) * np.sin(n * 2300.0 + 1.3))


def over(base, col, a):
    return base * (1 - a[..., None]) + np.asarray(col) * a[..., None]


def mats_common():
    return {
        'gold': hk.make_mat('H_gold', (0.93, 0.68, 0.25), metallic=1.0, rough=0.32),
        'gem': hk.make_mat('H_gem', (0.85, 0.08, 0.12), metallic=0.0, rough=0.08, emission=(0.25, 0.01, 0.02)),
    }


# ============================================================================== hero A: Oracle
def build_oracle(out):
    IVORY = np.array([0.97, 0.94, 0.87]); IVORY_D = np.array([0.88, 0.83, 0.74])
    CRIM = np.array([0.74, 0.11, 0.15]); CRIM_D = np.array([0.52, 0.06, 0.11])
    PLUM = np.array([0.20, 0.13, 0.20])
    b = hk.load_base(TMPGLB('public/styles/character/vita.glb'))
    hk.clean_skin(b)
    hk.tint_images('Hair', (0.30, 0.20, 0.25))
    M = mats_common()
    hip = J(b, 'C_Hips')[2]; uc = J(b, 'C_UpperChest')[2]; knee = J(b, 'L_LowerLeg')[2]; neck = J(b, 'C_Neck')[2]
    legx = abs(J(b, 'L_LowerLeg')[0])

    # ---- skin pieces
    def f_bodice(co, R, b):
        x, y, z = co.T; ax = np.abs(x)
        front = uc + 0.012 - 0.034 * np.exp(-(ax / 0.03) ** 2) - 0.02 * smoothstep(0.07, 0.12, ax)
        back = uc - 0.045
        top = back + (front - back) * smoothstep(-0.04, 0.03, y)
        cut_f = hip - 0.135 + 1.3 * np.maximum(ax - 0.03, 0)
        cut_b = hip - 0.135 + 0.9 * np.maximum(ax - 0.04, 0)
        cut = cut_b + (cut_f - cut_b) * smoothstep(-0.02, 0.02, y)
        return np.minimum(np.minimum(top - z, z - cut), (0.3 - R['arm']) * 0.1)

    def f_stock(co, R, b):
        x, y, z = co.T
        top = knee + 0.235 + 0.35 * (np.abs(x) - legx)
        return np.minimum(top - z, (R['leg'] - 0.5) * 0.1)

    def f_boot(co, R, b):
        x, y, z = co.T
        top = knee + 0.045 + 0.03 * smoothstep(-0.02, 0.05, y)
        return np.minimum(top - z, (R['leg'] - 0.5) * 0.1)

    zs = hip + 0.125

    def f_sash(co, R, b):
        z = co[:, 2]
        return np.minimum(0.052 - np.abs(z - zs), (0.3 - R['arm']) * 0.1)

    zc = neck + 0.022

    def f_choker(co, R, b):
        z = co[:, 2]
        return np.minimum(0.012 - np.abs(z - zc - 0.25 * co[:, 1] * 0), (0.2 - R['arm']) * 0.1)

    tight_mat = hk.make_mat('H_tight')  # image assigned after painting
    bodice = hk.skin_piece(b, 'bodice', f_bodice, 0.0035, tight_mat, layer=0)
    stock = hk.skin_piece(b, 'stockings', f_stock, 0.002, tight_mat, layer=0)
    boots = hk.skin_piece(b, 'boots', f_boot, 0.007, tight_mat, layer=1)
    sash = hk.skin_piece(b, 'sash', f_sash, 0.008, tight_mat, layer=1, hide=False)
    choker = hk.skin_piece(b, 'choker', f_choker, 0.003, tight_mat, layer=0, hide=False)

    def sh_bodice(P, f):
        x, y, z = P.T
        col = mix(IVORY, IVORY_D, hk.damask(x, z, 0.045) * 0.55) * hk.weave(x, z)[:, None]
        halfw = 0.016 + 0.2 * (z - (hip + 0.02)) * (z > hip + 0.02)
        halfw = np.minimum(halfw, 0.07)
        inp = (y > 0.0) & (z > hip - 0.02)
        d = np.abs(x) - halfw
        pan = (1 - smoothstep(-0.001, 0.001, d)) * inp
        pc = mix(CRIM, CRIM_D, hk.damask(x, z, 0.03) * 0.6)
        col = over(col, pc, pan)
        lace = band(((z / 0.026) % 1.0), 0.42, 0.58, 0.02) * (np.abs(x) < halfw * 0.7) * inp
        g = np.maximum.reduce([band(f, -1, 0.010), band(d, -0.0045, 0.0) * inp, lace * 0.9, band(d, 0.004, 0.0055) * inp])
        col = over(col, gold_col(x + z), g)
        col = over(col, CRIM, band(f, 0.0125, 0.0155) * (1 - g))
        return np.concatenate([col, np.ones((len(x), 1))], 1), g

    def sh_stock(P, f):
        x, y, z = P.T
        col = np.tile(PLUM, (len(x), 1)) * (0.85 + 0.3 * smoothstep(0.1, 0.8, z))[:, None]
        ang = np.arctan2(y + 0.005, np.abs(x) - legx)
        sc = 0.012 + 0.006 * np.abs(np.sin(ang * 7))
        g = np.maximum(band(f, -1, sc), band(f, sc + 0.004, sc + 0.0055))
        g = np.maximum(g, band(np.abs(np.abs(x) - legx), -1, 0.0012) * (y < -0.02) * 0.8)
        col = over(col, gold_col(x * 3 + z), g)
        return np.concatenate([col, np.ones((len(x), 1))], 1), g

    def sh_boot(P, f):
        x, y, z = P.T
        col = mix(IVORY, IVORY_D, smoothstep(0.25, 0.0, z)) * hk.weave(x * 2, z * 2)[:, None]
        g = np.maximum.reduce([band(f, -1, 0.016), band(f, 0.022, 0.024), band(z, 0.035, 0.041),
                               band(np.abs(np.abs(x) - legx), -1, 0.004) * (y > 0.0) * (z > 0.12)])
        col = over(col, CRIM, band(f, 0.016, 0.022))
        col = over(col, gold_col(x + z * 2), g)
        col = over(col, CRIM_D * 0.6, band(z, -1, 0.012))
        return np.concatenate([col, np.ones((len(x), 1))], 1), g

    def sh_sash(P, f):
        x, y, z = P.T
        ang = np.arctan2(x, y)
        col = mix(CRIM, CRIM_D, hk.damask(ang * 0.11, z, 0.035) * 0.7)
        g = np.maximum.reduce([band(f, -1, 0.007), band(f, 0.011, 0.0125)])
        col = over(col, gold_col(ang + z), g)
        return np.concatenate([col, np.ones((len(x), 1))], 1), g

    def sh_choker(P, f):
        x, y, z = P.T
        g = 1 - band(f, 0.004, 0.02)
        col = over(np.tile(CRIM, (len(x), 1)), gold_col(x * 5), g)
        return np.concatenate([col, np.ones((len(x), 1))], 1), g

    img, orm = hk.paint_skin_pieces('oracle_tight', [(bodice, sh_bodice), (stock, sh_stock), (boots, sh_boot),
                                                      (sash, sh_sash), (choker, sh_choker)], layers=2, res=2048)
    set_tex(tight_mat, img, orm)
    hk.trim(b, 'bodice_trim', bodice, M['gold'], 0.0032)
    hk.trim(b, 'stock_trim', stock, M['gold'], 0.0028, where=lambda p: p[2] > 0.3)
    hk.trim(b, 'boot_trim', boots, M['gold'], 0.006, where=lambda p: p[2] > 0.3, flat=1.0)
    hk.trim(b, 'sash_trim', sash, M['gold'], 0.0045)
    hk.trim(b, 'choker_trim', choker, M['gold'], 0.002)

    # ---- panels
    at = hk.Atlas('oracle_cloth', 2048, 1000)
    cy = 0.004
    env = hk.body_env(b, hip - 0.19, hip + 0.07, 0.03, 0, cy)
    ztop = hip + 0.075

    def p_lining(X, Y, w, h):
        return np.tile(CRIM * 0.92, (*X.shape, 1))
    lin_uv = at.alloc(0.04, 0.04, p_lining)
    lin_uv = (lin_uv[0] + lin_uv[2] * 0.3, lin_uv[1] + lin_uv[3] * 0.3, lin_uv[2] * 0.4, lin_uv[3] * 0.4)

    def border(X, Y, w, h, col, d, s, wide=0.05):
        """Gold piping, crimson band with gold vine, gold line; d = distance from edge, s = along."""
        col = over(col, mix(CRIM, CRIM_D, 0.3 + 0.3 * np.sin(s * 300)), band(d, 0.010, wide))
        vine = hk.scroll(s, d - (0.010 + wide) / 2, 0.075, (wide - 0.010) * 0.26, 0.0022)
        g = np.maximum.reduce([band(d, -1, 0.010), band(d, wide, wide + 0.004), vine * band(d, 0.012, wide - 0.002),
                               band(d, wide + 0.009, wide + 0.0105)])
        return over(col, gold_col(s + d), g), g

    def p_coat(X, Y, w, h):
        col = mix(IVORY, IVORY_D, hk.damask(X, Y, 0.075) * 0.5) * hk.weave(X, Y)[..., None]
        col = mix(col, col * np.array([1.0, 0.80, 0.78]), smoothstep(0.45, 1.0, Y / h) * 0.75)
        d = np.minimum.reduce([X, w - X, h - Y])
        s = np.where((h - Y) < np.minimum(X, w - X), X, Y)
        col, g = border(X, Y, w, h, col, d, s, 0.06)
        # back emblem
        ex, ey = X - w / 2, Y - h * 0.42
        r = np.hypot(ex, ey)
        em = np.maximum.reduce([hk.rosette(ex, ey, 0.085, 8), band(r, 0.10, 0.106), band(r, 0.115, 0.118),
                                hk.rosette(ex, ey - 0.17, 0.035, 4), hk.rosette(ex, ey + 0.17, 0.035, 4)])
        col = over(col, gold_col(ex + ey), em)
        return col, np.maximum(g, em)

    def p_under(X, Y, w, h):
        col = mix(CRIM, CRIM_D, 0.5 + 0.5 * np.sin(X / w * 2 * math.pi * 18))
        g = np.maximum(band(h - Y, -1, 0.008), band(h - Y, 0.014, 0.0165))
        return over(col, gold_col(X), g), g

    def p_tabard(X, Y, w, h):
        col = mix(CRIM, CRIM_D, hk.damask(X, Y, 0.04) * 0.6)
        d = np.minimum.reduce([X, w - X, h - Y])
        cx_ = X - w / 2
        em = np.maximum.reduce([hk.rosette(cx_, Y - h * 0.3, 0.036, 8), hk.rosette(cx_, Y - h * 0.3 - 0.075, 0.018, 4),
                                hk.rosette(cx_, Y - h * 0.3 + 0.075, 0.018, 4), band(np.abs(cx_), -1, 0.0015) * (Y > h * 0.3 + 0.1) * (Y < h * 0.85)])
        g = np.maximum.reduce([band(d, -1, 0.008), band(d, 0.013, 0.015), em])
        return over(col, gold_col(X + Y), g), g

    def p_sleeve(X, Y, w, h):
        col = mix(IVORY, IVORY_D, hk.damask(X, Y, 0.06) * 0.5) * hk.weave(X, Y)[..., None]
        col = mix(col, col * np.array([1.0, 0.80, 0.78]), smoothstep(0.5, 1.0, Y / h) * 0.6)
        col, g = border(X, Y, w, h, col, h - Y, X, 0.05)
        col = over(col, CRIM, band(Y, -1, 0.03))
        g2 = np.maximum(band(Y, -1, 0.007), band(Y, 0.023, 0.03))
        col = over(col, gold_col(X), g2)
        return col, np.maximum(g, g2)

    def p_ribbon(X, Y, w, h):
        col = np.tile(CRIM, (*X.shape, 1))
        g = np.maximum(band(np.minimum(X, w - X), -1, 0.006), band(h - Y, -1, 0.02))
        return over(col, gold_col(Y), g), g

    r_coat = at.alloc(1.25, 0.86, p_coat)
    r_tab = at.alloc(0.15, 0.6, p_tabard)
    r_rib = at.alloc(0.07, 0.62, p_ribbon)
    r_slv = at.alloc(0.62, 0.42, p_sleeve)
    r_under = at.alloc(1.2, 0.25, p_under)
    cimg, corm = at.material()
    cloth = hk.make_mat('H_cloth', img=cimg, orm=corm)
    lining = cloth

    def pol(theta, r, z):
        return (-r * math.sin(theta), cy + r * math.cos(theta), z)

    def s_coat(u, v):
        th0 = math.radians(40 + 16 * v)
        th = th0 + u * (2 * math.pi - 2 * th0)
        L = 0.60 + 0.26 * math.sin(math.pi * u) ** 0.8
        z = ztop - L * v
        r = env(th, ztop) + 0.016 + (0.09 + 0.10 * math.sin(math.pi * u)) * v ** 1.1 + 0.016 * v * math.sin(th * 9)
        if z > hip - 0.19:
            r = max(r, env(th, z) + 0.018)
        vv = min(1.0, (ztop - z) / 0.25)
        r = max(r, env(th, ztop) + 0.022 + 0.062 * vv + 0.02 * max(0.0, (ztop - z - 0.25)))
        return pol(th, r, z)

    def s_under(u, v):
        th = 2 * math.pi * u
        z = ztop - 0.005 - 0.25 * v
        r = env(th, ztop) + 0.006 + 0.05 * v + 0.006 * v * math.sin(th * 18)
        r = max(r, env(th, max(z, hip - 0.19)) + 0.008)
        return pol(th, r, z)

    def s_tabard(u, v):
        L = 0.60 - 0.07 * abs(2 * u - 1)
        z = ztop - 0.01 - L * v
        x = (u - 0.5) * 0.11 * (1 + 0.35 * v)
        th = math.atan2(-x, 0.1)
        r0 = env(th, max(z, hip - 0.19)) if z > hip - 0.19 else env(th, hip - 0.19) * (1 - 0.35 * min(1, (hip - 0.19 - z) / 0.2))
        y = cy + max(r0, 0.0) * math.cos(th) + 0.024 + 0.035 * v
        return (x, y, z)

    coat = hk.panel(b, 'coat', s_coat, cloth, r_coat, 44, 14, chains=list(np.linspace(0.02, 0.98, 11)), group='skirt',
                    segs=4, lining=lining, lining_uv=lin_uv)
    hk.panel_trim(b, 'coat_trim', coat, M['gold'], 0.0055)
    under = hk.panel(b, 'underskirt', s_under, cloth, r_under, 48, 5, chains=list(np.arange(8) / 8), group='mini',
                     segs=2, closed=True, lining=lining, lining_uv=lin_uv)
    tab = hk.panel(b, 'tabard', s_tabard, cloth, r_tab, 6, 12, chains=[0.5], group='tabard', segs=4, lining=lining, lining_uv=lin_uv)
    hk.panel_trim(b, 'tabard_trim', tab, M['gold'], 0.004)

    # ribbons from a bow at the back of the sash
    yb = cy - env(math.pi, zs) - 0.02
    for sgn, tag in ((-1, 'L'), (1, 'R')):
        def s_rib(u, v, sgn=sgn):
            x = sgn * (0.012 + 0.11 * v ** 0.8) + (u - 0.5) * 0.06
            return (x, yb - 0.02 - 0.16 * v ** 0.7, zs - 0.01 - 0.6 * v)
        hk.panel(b, 'ribbon' + tag, s_rib, cloth, r_rib, 2, 10, chains=[0.5], group='ribbon', attach='J_Bip_C_Spine', segs=5,
                 lining=lining, lining_uv=r_rib, flip=sgn > 0)

    # bell sleeves, detached below the shoulder
    for sgn, tag in ((-1, 'L'), (1, 'R')):
        sh = J(b, tag + '_UpperArm'); el = J(b, tag + '_LowerArm'); wr = J(b, tag + '_Hand')
        x0 = sh[0] + sgn * 0.085; x1 = wr[0] + sgn * 0.035
        za = el[2]
        spr = hk.add_chain(b, f'S_sleeve_{tag}', [(wr[0] - sgn * 0.03, 0, za - 0.07 - 0.11 * k) for k in range(4)], f'J_Bip_{tag}_LowerArm')

        def geom(u, v):
            x = x0 + (x1 - x0) * v
            a = 2 * math.pi * u
            r_up = 0.046 + 0.022 * v
            r_dn = 0.05 + 0.25 * v ** 1.7
            ry = 0.05 + 0.085 * v ** 1.3
            c = math.cos(a)
            z = za + (r_up * c if c > 0 else r_dn * c * (1 + 0.06 * math.sin(a * 6) * v))
            return (x, ry * math.sin(a) * sgn * -1, z)

        def wfn(u, v, p, sgn=sgn, tag=tag, spr=spr, el=el, za=za):
            t = smoothstep(-0.05, 0.05, (p[0] - el[0]) * sgn)
            depth = za - p[2]
            ws = float(smoothstep(0.06, 0.2, depth))
            w = {f'J_Bip_{tag}_UpperArm': (1 - t) * (1 - ws), f'J_Bip_{tag}_LowerArm': t * (1 - ws)}
            s = (depth - 0.07) / 0.11 - 0.5
            lo = math.floor(s); tv = s - lo
            for k, wv in ((lo, 1 - tv), (lo + 1, tv)):
                k = max(0, min(k, 2))
                w[spr[k]] = w.get(spr[k], 0) + ws * wv
            return w
        slv = hk.panel(b, 'sleeve' + tag, geom, cloth, r_slv, 24, 10, closed=True, weight_fn=wfn, lining=lining, lining_uv=lin_uv, flip=True)
        hk.panel_trim(b, f'sleeve{tag}_trim', slv, M['gold'], 0.0045, sides='bt')

    # ---- ornaments
    yf = cy + env(0, zs) + 0.012
    disc = hk.lathe([(0.0, 0.012), (0.03, 0.012), (0.04, 0.006), (0.043, 0.0), (0.0, 0.0)], 20)
    gem = hk.lathe([(0.0, 0.026), (0.012, 0.022), (0.02, 0.012), (0.0, 0.012)], 8)
    rot = Matrix.Rotation(-math.pi / 2, 4, 'X')
    hk.prop(b, 'buckle', [(*disc, M['gold'], Matrix.Translation((0, yf, zs)) @ rot), (*gem, M['gem'], Matrix.Translation((0, yf, zs)) @ rot)], 'J_Bip_C_Spine')
    yn = 0.062
    gem2 = hk.lathe([(0.0, 0.012), (0.007, 0.009), (0.011, 0.0), (0.0, 0.0)], 6)
    hk.prop(b, 'choker_gem', [(*gem2, M['gem'], Matrix.Translation((0, yn - 0.012, zc - 0.004)) @ rot)], 'J_Bip_C_Neck')
    # bow knot
    knot = hk.lathe([(0.0, 0.03), (0.018, 0.026), (0.026, 0.012), (0.018, -0.002), (0.0, -0.006)], 10)
    loop = hk.lathe([(0.0, 0.012), (0.03, 0.01), (0.045, 0.0), (0.03, -0.01), (0.0, -0.012)], 12)
    rb = Matrix.Rotation(math.pi / 2, 4, 'X')
    silk = hk.make_mat('H_silk', (0.62, 0.07, 0.11), rough=0.5)
    parts = [(*knot, M['gold'], Matrix.Translation((0, yb + 0.004, zs)) @ rb)]
    for sgn in (-1, 1):
        mtx = Matrix.Translation((sgn * 0.05, yb - 0.004, zs + 0.012)) @ Matrix.Rotation(sgn * -0.5, 4, 'Y') @ rb @ Matrix.Diagonal((1.25, 0.75, 1.0, 1))
        parts.append((*loop, silk, mtx))
    hk.prop(b, 'bow', parts, 'J_Bip_C_Spine')

    hk.finish_body(b)
    hk.export(b, out)
    return b

# ============================================================================== hero B: Duskdancer
def build_dancer(out):
    INK = np.array([0.085, 0.085, 0.20]); INK_L = np.array([0.16, 0.17, 0.36])
    TEAL = np.array([0.08, 0.60, 0.62]); TEAL_D = np.array([0.04, 0.36, 0.42])
    b = hk.load_base(TMPGLB('public/styles/character/vita.glb'))
    hk.clean_skin(b)
    M = mats_common()
    M['gem'] = hk.make_mat('H_gem', (0.10, 0.85, 0.80), rough=0.08, emission=(0.02, 0.35, 0.33))
    hip = J(b, 'C_Hips')[2]; uc = J(b, 'C_UpperChest')[2]; knee = J(b, 'L_LowerLeg')[2]; neck = J(b, 'C_Neck')[2]
    legx = abs(J(b, 'L_LowerLeg')[0])
    xs = abs(J(b, 'L_UpperArm')[0]); xe = abs(J(b, 'L_LowerArm')[0]); xw = abs(J(b, 'L_Hand')[0])

    def f_top(co, R, b):
        x, y, z = co.T; ax = np.abs(x)
        # halter: front rises to the neck, bare shoulders and back
        front = uc + 0.005 + 0.16 * np.exp(-(ax / 0.045) ** 2) - 0.02 * smoothstep(0.07, 0.11, ax)
        back = uc - 0.075
        top = back + (front - back) * smoothstep(-0.035, 0.02, y)
        bot = uc - 0.118 - 0.035 * np.exp(-(ax / 0.03) ** 2) * (y > 0)
        return np.minimum(np.minimum(top - z, z - bot), (0.3 - R['arm']) * 0.1)

    def f_brief(co, R, b):
        x, y, z = co.T; ax = np.abs(x)
        top = hip + 0.045 - 0.03 * np.exp(-(ax / 0.05) ** 2) * (y > 0)
        cut_f = hip - 0.135 + 1.25 * np.maximum(ax - 0.03, 0)
        cut_b = hip - 0.135 + 0.8 * np.maximum(ax - 0.04, 0)
        cut = cut_b + (cut_f - cut_b) * smoothstep(-0.02, 0.02, y)
        return np.minimum(np.minimum(top - z, z - cut), (0.3 - R['arm']) * 0.1)

    def f_boot(co, R, b):
        x, y, z = co.T
        top = knee + 0.20 + 0.5 * (np.abs(x) - legx)
        return np.minimum(top - z, (R['leg'] - 0.5) * 0.1)

    def f_glove(co, R, b):
        ax = np.abs(co[:, 0])
        return np.minimum(np.minimum(ax - (xs + 0.115), (xw + 0.035) - ax), (R['arm'] - 0.5) * 0.1)

    def f_armlet(co, R, b):
        ax = np.abs(co[:, 0])
        return np.minimum(0.013 - np.abs(ax - (xs + 0.085)), (R['arm'] - 0.5) * 0.1)

    zc = neck + 0.02

    def f_choker(co, R, b):
        return np.minimum(0.014 - np.abs(co[:, 2] - zc), (0.2 - R['arm']) * 0.1)

    tight = hk.make_mat('H_tight')
    top = hk.skin_piece(b, 'top', f_top, 0.0035, tight, layer=0)
    brief = hk.skin_piece(b, 'brief', f_brief, 0.003, tight, layer=0)
    boots = hk.skin_piece(b, 'boots', f_boot, 0.005, tight, layer=0)
    glove = hk.skin_piece(b, 'gloves', f_glove, 0.003, tight, layer=0)
    armlet = hk.skin_piece(b, 'armlets', f_armlet, 0.006, tight, layer=1, hide=False)
    choker = hk.skin_piece(b, 'choker', f_choker, 0.004, tight, layer=1, hide=False)

    def ink(x, z, cell=0.035):
        return mix(INK, INK_L, hk.damask(x, z, cell) * 0.55)

    def rgba(col):
        return np.concatenate([col, np.ones((len(col), 1))], 1)

    def sh_top(P, f):
        x, y, z = P.T
        col = ink(x, z)
        dia = np.abs(x) / 0.022 + np.abs(z - (uc - 0.045)) / 0.035
        key = band(dia, -1, 1.0, 0.03) * (y > 0)
        col = over(col, mix(TEAL, TEAL_D, hk.damask(x, z, 0.02)), key)
        g = np.maximum.reduce([band(f, -1, 0.006), band(f, 0.010, 0.0115), band(dia, 1.0, 1.22, 0.03) * (y > 0),
                               band(np.abs(x), -1, 0.0016) * (y > 0) * (z > uc + 0.0)])
        return rgba(over(col, gold_col(x + z), g)), g

    def sh_brief(P, f):
        x, y, z = P.T
        col = ink(x, z)
        g = np.maximum(band(f, -1, 0.005), band(f, 0.009, 0.0102))
        return rgba(over(col, gold_col(x + z), g)), g

    def sh_boot(P, f):
        x, y, z = P.T
        col = mix(INK * 0.8, INK_L, smoothstep(0.0, 0.8, z))
        ang = np.arctan2(y + 0.005, np.abs(x) - legx)
        sc = 0.014 + 0.008 * np.abs(np.sin(ang * 5))
        col = over(col, TEAL, band(f, sc, sc + 0.012))
        kn = np.hypot(np.abs(x) - legx, (z - knee - 0.01) * 0.8)
        g = np.maximum.reduce([band(f, -1, sc), band(f, sc + 0.012, sc + 0.0145), band(kn, 0.026, 0.031) * (y > 0),
                               hk.rosette(np.abs(x) - legx, (z - knee - 0.01) * 0.8, 0.017, 4) * (y > 0),
                               band(z, 0.075, 0.081), band(z, 0.115, 0.119),
                               band(np.abs(np.abs(x) - legx), -1, 0.0014) * (y < -0.01) * (z > 0.13)])
        col = over(col, gold_col(x * 3 + z), g)
        col = over(col, INK * 0.5, band(z, -1, 0.048))
        return rgba(col), g

    def sh_glove(P, f):
        x, y, z = P.T; ax = np.abs(x)
        col = mix(INK, INK_L, smoothstep(xs + 0.1, xw, ax) * 0.6)
        sc = 0.012 + 0.008 * np.abs(np.sin(np.arctan2(z - J(b, 'L_Hand')[2], y) * 3))
        d0 = ax - (xs + 0.115)
        col = over(col, TEAL, band(d0, sc, sc + 0.01))
        g = np.maximum.reduce([band(d0, -1, sc), band(d0, sc + 0.01, sc + 0.012), band((xw + 0.035) - ax, -1, 0.006),
                               band(np.abs(ax - (xw - 0.02)), -1, 0.004)])
        return rgba(over(col, gold_col(x * 2), g)), g

    def sh_gold(P, f):
        x, y, z = P.T
        g = 1 - band(f, 0.0045, 0.0075) * 0.9
        col = over(np.tile(TEAL, (len(x), 1)), gold_col(x * 5 + z * 5), g)
        return rgba(col), g

    img, orm = hk.paint_skin_pieces('dancer_tight', [(top, sh_top), (brief, sh_brief), (boots, sh_boot), (glove, sh_glove),
                                                      (armlet, sh_gold), (choker, sh_gold)], layers=2, res=2048)
    set_tex(tight, img, orm)
    hk.trim(b, 'top_trim', top, M['gold'], 0.003)
    hk.trim(b, 'brief_trim', brief, M['gold'], 0.0028)
    hk.trim(b, 'boot_trim', boots, M['gold'], 0.004, where=lambda p: p[2] > 0.3)
    hk.trim(b, 'glove_trim', glove, M['gold'], 0.003)
    hk.trim(b, 'armlet_trim', armlet, M['gold'], 0.003)
    hk.trim(b, 'choker_trim', choker, M['gold'], 0.0025)

    # ---- panels
    at = hk.Atlas('dancer_cloth', 2048, 1000)
    cy = 0.004
    env = hk.body_env(b, hip - 0.19, hip + 0.06, 0.03, 0, cy)

    def p_lining(X, Y, w, h):
        return np.tile(TEAL * 0.9, (*X.shape, 1))
    lin_uv = at.alloc(0.04, 0.04, p_lining)
    lin_uv = (lin_uv[0] + lin_uv[2] * 0.3, lin_uv[1] + lin_uv[3] * 0.3, lin_uv[2] * 0.4, lin_uv[3] * 0.4)

    def p_skirt(X, Y, w, h):
        col = mix(INK, INK_L, hk.damask(X, Y, 0.07) * 0.6)
        col = mix(col, TEAL_D, smoothstep(0.55, 1.0, Y / h) * 0.55)
        d = np.minimum.reduce([X, w - X, h - Y])
        s = np.where((h - Y) < np.minimum(X, w - X), X, Y)
        wide = 0.055
        col = over(col, mix(TEAL, TEAL_D, 0.5 + 0.5 * np.sin(s * 260)), band(d, 0.010, wide))
        zig = np.abs(((s / 0.05) % 1.0) - 0.5) * 2
        vine = band(np.abs(d - (0.016 + (wide - 0.022) * zig)), -1, 0.0022)
        # scattered stars
        cx_ = (X % 0.14) - 0.07; cy_ = ((Y + 0.07 * (np.floor(X / 0.14) % 2)) % 0.14) - 0.07
        stars = hk.rosette(cx_, cy_, 0.011, 4) * (d > wide + 0.03) * smoothstep(0.15, 0.5, Y / h)
        g = np.maximum.reduce([band(d, -1, 0.010), band(d, wide, wide + 0.004), vine * band(d, 0.012, wide - 0.002),
                               band(d, wide + 0.009, wide + 0.0105), stars])
        col = over(col, gold_col(s + d), g)
        col = over(col, mix(INK_L, INK, 0.5), band(Y, -1, 0.0))
        return col, g

    def p_tabard(X, Y, w, h):
        col = mix(TEAL, TEAL_D, hk.damask(X, Y, 0.04) * 0.7)
        d = np.minimum.reduce([X, w - X, h - Y])
        cx_ = X - w / 2
        em = np.maximum.reduce([hk.rosette(cx_, Y - h * 0.62, 0.03, 8), band(np.hypot(cx_, Y - h * 0.62), 0.036, 0.039),
                                hk.rosette(cx_, Y - h * 0.62 + 0.07, 0.014, 4), hk.rosette(cx_, Y - h * 0.62 - 0.07, 0.014, 4),
                                band(np.abs(cx_), -1, 0.0014) * (Y < h * 0.62 - 0.1) * (Y > 0.03)])
        g = np.maximum.reduce([band(d, -1, 0.007), band(d, 0.012, 0.014), em])
        return over(col, gold_col(X + Y), g), g

    def p_veil(X, Y, w, h):
        col = mix(TEAL, TEAL_D, Y / h)
        col = mix(col, INK_L, smoothstep(0.6, 1.0, Y / h) * 0.7)
        d = np.minimum.reduce([X, w - X, h - Y])
        g = np.maximum.reduce([band(d, -1, 0.005), hk.rosette(X - w / 2, (Y % 0.12) - 0.06, 0.012, 4) * (Y > 0.1)])
        return over(col, gold_col(Y), g), g

    def p_belt(X, Y, w, h):
        col = mix(TEAL, TEAL_D, hk.damask(X, Y, 0.03) * 0.7)
        d = np.minimum(Y, h - Y)
        g = np.maximum.reduce([band(d, -1, 0.006), band(d, 0.010, 0.0115), hk.rosette((X % 0.06) - 0.03, Y - h / 2, 0.011, 4)])
        return over(col, gold_col(X), g), g

    r_skirt = at.alloc(1.05, 0.92, p_skirt)
    r_tab = at.alloc(0.14, 0.62, p_tabard)
    r_veil = at.alloc(0.13, 0.75, p_veil)
    r_belt = at.alloc(0.95, 0.07, p_belt)
    cimg, corm = at.material()
    cloth = hk.make_mat('H_cloth', img=cimg, orm=corm)

    def pol(theta, r, z):
        return (-r * math.sin(theta), cy + r * math.cos(theta), z)

    def ztop_at(th):   # belt line dips towards the character's left hip
        return hip + 0.03 + 0.03 * math.cos(th - math.radians(250))

    def s_skirt(u, v):
        # asymmetric wrap: open over the right leg, longest at the back left
        th0, th1 = math.radians(62 + 14 * v), math.radians(382 - 30 * v)
        th = th0 + u * (th1 - th0)
        L = 0.30 + 0.60 * math.sin(math.pi * min(1.0, u * 1.15)) ** 0.9 * (0.55 + 0.45 * u)
        zt = ztop_at(th)
        z = zt - L * v
        r = env(th, zt) + 0.012 + (0.07 + 0.10 * math.sin(math.pi * u)) * v ** 1.1 + 0.018 * v * math.sin(th * 8)
        if z > hip - 0.19:
            r = max(r, env(th, z) + 0.014)
        return pol(th, r, z)

    def s_belt(u, v):
        th = 2 * math.pi * u
        z = ztop_at(th) + 0.028 - 0.06 * v
        return pol(th, env(th, min(z, hip + 0.06)) + 0.019 + 0.004 * math.sin(math.pi * v), z)

    def s_tabard(u, v):
        L = 0.56 - 0.09 * abs(2 * u - 1)
        z = hip + 0.03 - L * v
        x = (u - 0.5) * 0.10 * (1 + 0.3 * v)
        th = math.atan2(-x, 0.1)
        zz = max(z, hip - 0.19)
        r0 = env(th, zz) * (1 - 0.35 * min(1, max(0.0, hip - 0.19 - z) / 0.2))
        return (x, cy + r0 * math.cos(th) + 0.012 + 0.04 * v, z)

    skirt = hk.panel(b, 'skirt', s_skirt, cloth, r_skirt, 40, 14, chains=list(np.linspace(0.03, 0.97, 10)), group='skirt',
                     segs=4, lining=cloth, lining_uv=lin_uv)
    hk.panel_trim(b, 'skirt_trim', skirt, M['gold'], 0.005)
    tab = hk.panel(b, 'tabard', s_tabard, cloth, r_tab, 6, 12, chains=[0.5], group='tabard', segs=4, lining=cloth, lining_uv=lin_uv)
    hk.panel_trim(b, 'tabard_trim', tab, M['gold'], 0.004)
    belt = hk.panel(b, 'belt', s_belt, cloth, r_belt, 48, 2, closed=True,
                    weight_fn=lambda u, v, p: {'J_Bip_C_Hips': 0.8, 'J_Bip_C_Spine': 0.2})
    hk.panel_trim(b, 'belt_trim', belt, M['gold'], 0.004, sides='bt')

    # dancer veils hanging from the armlets
    az = J(b, 'L_UpperArm')[2]
    for sgn, tag in ((-1, 'L'), (1, 'R')):
        xa = sgn * (xs + 0.085)

        def s_veil(u, v, xa=xa, sgn=sgn):
            return (xa + (u - 0.5) * 0.07 * (1 + 0.6 * v * (1 - v) * 2), -0.045 - 0.05 * v ** 0.7, az - 0.03 - 0.72 * v)
        hk.panel(b, 'veil' + tag, s_veil, cloth, r_veil, 3, 12, chains=[0.5], group='veil', attach=f'J_Bip_{tag}_UpperArm', segs=6,
                 lining=cloth, lining_uv=r_veil, flip=True)

    # ---- ornaments
    rot = Matrix.Rotation(-math.pi / 2, 4, 'X')
    zb = ztop_at(0.0); yf = cy + env(0, zb) + 0.022
    disc = hk.lathe([(0.0, 0.010), (0.024, 0.010), (0.034, 0.005), (0.036, 0.0), (0.0, 0.0)], 6)
    gem = hk.lathe([(0.0, 0.022), (0.010, 0.018), (0.017, 0.010), (0.0, 0.010)], 6)
    hk.prop(b, 'buckle', [(*disc, M['gold'], Matrix.Translation((0, yf, zb)) @ rot), (*gem, M['gem'], Matrix.Translation((0, yf, zb)) @ rot)], 'J_Bip_C_Hips')
    gem2 = hk.lathe([(0.0, 0.012), (0.007, 0.009), (0.011, 0.0), (0.0, 0.0)], 6)
    ny = b.co[(np.abs(b.co[:, 2] - zc) < 0.012) & (np.abs(b.co[:, 0]) < 0.02)][:, 1].max()
    hk.prop(b, 'choker_gem', [(*gem2, M['gem'], Matrix.Translation((0, ny + 0.004, zc - 0.006)) @ rot)], 'J_Bip_C_Neck')

    hk.finish_body(b)
    hk.export(b, out)
    return b


def set_tex(mat, img, orm):
    nt = mat.node_tree; p = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
    nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(t.outputs['Alpha'], p.inputs['Alpha'])
    t2 = nt.nodes.new('ShaderNodeTexImage'); t2.image = orm
    s = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(t2.outputs['Color'], s.inputs['Color'])
    nt.links.new(s.outputs['Green'], p.inputs['Roughness'])
    nt.links.new(s.outputs['Blue'], p.inputs['Metallic'])


def TMPGLB(rel):
    import shutil
    dst = os.path.join(hk.TMP, os.path.basename(rel).rsplit('.', 1)[0] + '.glb')
    shutil.copy(os.path.join(ROOT, rel), dst)
    return dst


HEROES = {'oracle': build_oracle, 'dancer': build_dancer}
os.makedirs(os.path.join(ROOT, 'public/hero'), exist_ok=True)
for name in (WANT or HEROES):
    b = HEROES[name](os.path.join(ROOT, f'public/hero/{name}.glb'))
    if PREVIEW:
        hk.preview(os.path.join(PREVIEW, name))
