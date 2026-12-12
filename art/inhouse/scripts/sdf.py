"""Tiny numpy signed-distance-field sculpting kit used by the in-house art scripts.

Shapes are functions of an (N,3) float32 array of points (metres, Blender axes:
+X character left, -Y front, +Z up) returning signed distance. Meshes are
extracted with marching cubes.
"""
import numpy as np


F = np.float32


def v(*a):
    return np.array(a, dtype=F)


def cap(P, a, b, ra, rb=None):
    """Exact round cone from a (radius ra) to b (radius rb); a capsule when rb is omitted."""
    rb = ra if rb is None else rb
    a = v(*a); b = v(*b)
    ba = b - a
    h = float(np.linalg.norm(ba))
    ax = ba / h
    pa = P - a
    y = pa @ ax
    x = np.sqrt(np.maximum(np.einsum('ij,ij->i', pa, pa) - y * y, 0))
    s = float(np.clip((ra - rb) / h, -0.999, 0.999))
    c = float(np.sqrt(1 - s * s))
    k = -s * x + c * y
    d = np.where(k < 0, np.sqrt(x * x + y * y) - ra,
                 np.where(k > c * h, np.sqrt(x * x + (y - h) ** 2) - rb, x * c + y * s - ra))
    return d.astype(F)


def ell(P, c, r):
    c = v(*c); r = v(*r)
    q = (P - c) / r
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / r, axis=1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def box(P, c, h, r=0.0):
    q = np.abs(P - v(*c)) - v(*h) + r
    return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - r


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def union(ds, k):
    d = ds[0]
    for e in ds[1:]:
        d = smin(d, e, k)
    return d


def mirror(P):
    Q = P.copy()
    Q[:, 0] = np.abs(Q[:, 0])
    return Q


def rot(P, c, axis, ang):
    """Rotate points about centre c (inverse transform for rotating a shape)."""
    c = v(*c)
    ca, sa = np.cos(-ang), np.sin(-ang)
    Q = P - c
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
    R = Q.copy()
    R[:, i] = ca * Q[:, i] - sa * Q[:, j]
    R[:, j] = sa * Q[:, i] + ca * Q[:, j]
    return R + c


def mesh(fn, lo, hi, voxel, chunk=4_000_000):
    lo = np.array(lo, dtype=np.float64); hi = np.array(hi, dtype=np.float64)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    xs = [lo[i] + voxel * np.arange(n[i]) for i in range(3)]
    D = np.empty(n, dtype=F)
    per = max(1, chunk // (n[1] * n[2]))
    yy, zz = np.meshgrid(xs[1], xs[2], indexing='ij')
    for s in range(0, n[0], per):
        e = min(n[0], s + per)
        P = np.empty((e - s, n[1], n[2], 3), dtype=F)
        P[..., 0] = xs[0][s:e, None, None]
        P[..., 1] = yy[None]
        P[..., 2] = zz[None]
        D[s:e] = fn(P.reshape(-1, 3)).reshape(e - s, n[1], n[2])
    D[0] = np.maximum(D[0], voxel); D[-1] = np.maximum(D[-1], voxel)
    D[:, 0] = np.maximum(D[:, 0], voxel); D[:, -1] = np.maximum(D[:, -1], voxel)
    D[:, :, 0] = np.maximum(D[:, :, 0], voxel); D[:, :, -1] = np.maximum(D[:, :, -1], voxel)
    from skimage import measure
    verts, faces, _, _ = measure.marching_cubes(D, 0.0, spacing=(voxel,) * 3)
    verts = verts + lo
    return verts.astype(F), faces[:, ::-1].astype(np.int32)
