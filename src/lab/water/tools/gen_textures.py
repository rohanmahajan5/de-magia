"""Generates the in-house tileable water textures in public/water/.

Run from the repo root:  python3 src/lab/water/tools/gen_textures.py
Needs numpy + Pillow. Everything is spectral noise (random phases shaped by a
radial filter, inverse FFT), so every output tiles seamlessly.
"""
import numpy as np
from PIL import Image
from pathlib import Path

OUT = Path(__file__).resolve().parents[4] / "public" / "water"
N = 512


def spectral(seed, shape_fn):
    rng = np.random.default_rng(seed)
    fx = np.fft.fftfreq(N)[:, None] * N
    fy = np.fft.fftfreq(N)[None, :] * N
    f = np.sqrt(fx * fx + fy * fy)
    spec = shape_fn(f) * np.exp(2j * np.pi * rng.random((N, N)))
    spec[0, 0] = 0
    h = np.real(np.fft.ifft2(spec))
    return (h - h.min()) / (h.max() - h.min())


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return ((n * 0.5 + 0.5) * 255).astype(np.uint8)


def save(name, arr):
    Image.fromarray(arr).save(OUT / name, optimize=True)
    print("wrote", name)


# 1. Soft rolling ripples: energy concentrated around a band of wavelengths.
h = spectral(1, lambda f: np.exp(-((f - 7) / 5.0) ** 2) + 0.35 * np.exp(-((f - 22) / 10.0) ** 2))
save("inhouse_normal_soft.png", normal_from_height(h, 55))

# 2. Choppy small ripples for wind-roughened water and rivers.
h = spectral(2, lambda f: np.where(f > 3, np.maximum(f, 1) ** -1.2, 0) * np.exp(-(f / 70.0) ** 2))
save("inhouse_normal_choppy.png", normal_from_height(h, 110))

# 3. Foam / erosion noise: R = billowy cells, G = fine grain, B = stretched streaks (waterfalls).
a = spectral(3, lambda f: np.exp(-((f - 9) / 5.0) ** 2))
cells = 1.0 - np.abs(a * 2 - 1)            # ridged -> web-like foam cells
cells = (cells - cells.min()) / (cells.max() - cells.min())
fine = spectral(4, lambda f: np.exp(-((f - 40) / 22.0) ** 2))
rng = np.random.default_rng(5)
fx = np.fft.fftfreq(N)[:, None] * N
fy = np.fft.fftfreq(N)[None, :] * N
spec = np.exp(-(fx / 5.0) ** 2) * np.exp(-((np.abs(fy) - 26) / 16.0) ** 2) * np.exp(2j * np.pi * rng.random((N, N)))
streak = np.real(np.fft.ifft2(spec))
streak = (streak - streak.min()) / (streak.max() - streak.min())
save("inhouse_foam_noise.png", (np.stack([cells, fine, streak], -1) * 255).astype(np.uint8))
