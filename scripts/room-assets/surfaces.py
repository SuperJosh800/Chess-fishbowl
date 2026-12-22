"""Fine relief for cloth, carpet and leather. Each repeats without a seam.

python surfaces.py OUT_DIR    red is tone, green and blue are the slope along u and v.
"""

import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter

from wood import noise, save, smooth


def sheet(tone, height, strength):
    du = np.roll(height, -1, 1) - np.roll(height, 1, 1)
    dv = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    return np.stack([np.clip(tone, 0, 1), 0.5 + strength * du, 0.5 + strength * dv], -1)


def weave(px=1024, threads=64):
    """A twill of slightly uneven wool threads. 64 threads each way."""
    y, x = np.meshgrid(np.arange(px) / px * threads, np.arange(px) / px * threads, indexing='ij')
    wob = 0.16 * noise((px, px), (threads, threads), (6, 6), seed=1), 0.16 * noise((px, px), (threads, threads), (6, 6), seed=2)
    x, y = x + wob[0], y + wob[1]
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    over = ((i + j) % 4) < 2
    fx, fy = x - i - 0.5, y - j - 0.5
    warp = np.sqrt(np.clip(1 - (fx * 2.1) ** 2, 0, 1)) * (1 - 0.35 * np.abs(fy * 2) ** 2)
    weft = np.sqrt(np.clip(1 - (fy * 2.1) ** 2, 0, 1)) * (1 - 0.35 * np.abs(fx * 2) ** 2)
    height = np.where(over, warp, weft)
    fuzz = noise((px, px), (threads, threads), (0.35, 0.35), seed=3)
    r = np.random.default_rng(4)
    tint = np.where(over, r.normal(0, 1, threads + 2)[i % threads], r.normal(0, 1, threads + 2)[j % threads])
    height = gaussian_filter(height, 1.0, mode='wrap') + 0.10 * fuzz
    return sheet(0.42 + 0.34 * height + 0.05 * tint + 0.05 * fuzz, height, 0.55)


def carpet(px=1024, tufts=72):
    """Cut pile in rows, each tuft its own height, shade and lean."""
    from scipy.spatial import cKDTree

    r = np.random.default_rng(5)
    gy, gx = np.meshgrid(np.arange(tufts), np.arange(tufts), indexing='ij')
    at = np.stack([(gx + (gy % 2) * 0.5 + 0.5 + r.normal(0, 0.13, gx.shape)), gy + 0.5 + r.normal(0, 0.13, gx.shape)], -1).reshape(-1, 2) % tufts
    y, x = np.meshgrid((np.arange(px) + 0.5) / px * tufts, (np.arange(px) + 0.5) / px * tufts, indexing='ij')
    d, i = cKDTree(at, boxsize=tufts).query(np.stack([x, y], -1).reshape(-1, 2), workers=-1)
    d, i = d.reshape(px, px), i.reshape(px, px)
    tall = r.normal(0, 1, len(at))[i]
    shade = r.normal(0, 1, len(at))[i]
    fuzz = noise((px, px), (tufts, tufts), (0.28, 0.28), seed=6)
    height = np.clip(1 - (d / 0.62) ** 2, 0, 1) ** 0.6 + 0.13 * tall + 0.16 * fuzz
    height = gaussian_filter(height, 0.8, mode='wrap')
    return sheet(0.30 + 0.38 * height + 0.045 * shade, height, 0.5)


def leather(px=1024, cells=62):
    """Full-grain hide: pebbles of uneven size between fine creases."""
    from scipy.spatial import cKDTree

    r = np.random.default_rng(7)
    at = r.uniform(0, cells, (int(cells * cells * 1.5), 2))
    for _ in range(3):
        # Push points apart a little so that no cell is tiny.
        t = cKDTree(at, boxsize=cells)
        d, i = t.query(at, k=2)
        at = (at + (((at - at[i[:, 1]] + cells / 2) % cells) - cells / 2) * np.clip(0.75 - d[:, 1:], 0, 1) * 0.6) % cells
    y, x = np.meshgrid((np.arange(px) + 0.5) / px * cells, (np.arange(px) + 0.5) / px * cells, indexing='ij')
    x = (x + 0.12 * noise((px, px), (cells, cells), (1.2, 1.2), seed=8)) % cells
    y = (y + 0.12 * noise((px, px), (cells, cells), (1.2, 1.2), seed=9)) % cells
    d, _ = cKDTree(at, boxsize=cells).query(np.stack([x, y], -1).reshape(-1, 2), k=2, workers=-1)
    gap = (d[:, 1] - d[:, 0]).reshape(px, px)
    height = smooth(0.0, 0.34, gap) * 0.8 + 0.25 * smooth(0, 1.0, gap)
    creases = np.abs(noise((px, px), (cells, cells), (9, 9), seed=10))
    height = gaussian_filter(height, 1.0, mode='wrap') - 0.35 * np.exp(-((creases / 0.045) ** 2)) + 0.03 * noise((px, px), (cells, cells), (0.2, 0.2), seed=11)
    return sheet(0.35 + 0.4 * height, height, 0.42)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    save(weave(), out / 'weave.webp', 82, False)
    save(carpet(), out / 'carpet.webp', 82, False)
    save(leather(), out / 'leather.webp', 82, False)
