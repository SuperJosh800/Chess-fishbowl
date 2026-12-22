"""Grows the wood: growth rings around a pith, fibres, pores and rays, sawn the way each part is sawn.

python wood.py OUT_DIR

All sheets repeat without a seam. Lengths are millimetres; colours are worked in linear light.
  end-box, end-ebony   cut across the grain; the pieces are "turned" out of these in the shader
  maple, walnut        board veneers, sawn along the grain
  mahogany             the table top
  fibre                fine relief shared by everything: tone, slope across, slope along
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image

rng = np.random.default_rng(20241212)


def noise(shape, size, grain, soft=2.0, seed=None):
    """Even random field of unit spread. `grain` is the size of a blotch in mm along each axis."""
    r = np.random.default_rng(seed) if seed is not None else rng
    fy = np.fft.fftfreq(shape[0], size[0] / shape[0]) * grain[0]
    fx = np.fft.rfftfreq(shape[1], size[1] / shape[1]) * grain[1]
    k = np.sqrt(fy[:, None] ** 2 + fx[None] ** 2)
    f = np.fft.rfft2(r.standard_normal(shape)) * np.exp(-((k * 1.2) ** soft))
    f[0, 0] = 0
    out = np.fft.irfft2(f, shape)
    return (out / out.std()).astype(np.float32)


def octaves(shape, size, grain, count, fall=0.5, shrink=0.5, seed=0):
    total = sum(fall**i * noise(shape, size, (grain[0] * shrink**i, grain[1] * shrink**i), seed=seed + i) for i in range(count))
    return total / total.std()


def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def linear(c):
    c = np.array([int(c[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    at = [s[0] for s in stops]
    return np.stack([np.interp(t, at, [linear(s[1])[k] for s in stops]) for k in range(3)], -1)


def save(rgb, path, quality=88, linear_light=True):
    if linear_light:
        rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.clip(rgb, 0, None) ** (1 / 2.4) - 0.055)
    # A little noise before rounding keeps dark tones free of steps.
    rgb = rgb * 255 + rng.uniform(-0.5, 0.5, rgb.shape[:2] + (1,))
    Image.fromarray(np.clip(np.round(rgb), 0, 255).astype(np.uint8)).save(path, quality=quality, method=6)
    print(path, Path(path).stat().st_size // 1024, 'kB', flush=True)


def rings(phase, late=0.78):
    """0 in early wood, rising to 1 in the late wood just before the next spring."""
    f = phase % 1
    return smooth(0.05, late, f) ** 1.6 * (1 - smooth(late + 0.06, 1.0, f))


def pores(shape, size, per_mm2, long, wide, where=None, seed=0):
    """Vessels: soft-edged dashes along axis 0. Returns depth 0..1."""
    r = np.random.default_rng(seed)
    out = np.zeros(shape, np.float32)
    sy, sx = shape[0] / size[0], shape[1] / size[1]
    count = int(per_mm2 * size[0] * size[1])
    py, px = r.uniform(0, shape[0], count), r.uniform(0, shape[1], count)
    if where is not None:
        keep = r.uniform(0, 1, count) < where[py.astype(int) % shape[0], px.astype(int) % shape[1]]
        py, px = py[keep], px[keep]
    for y, x in zip(py, px):
        l, w = r.uniform(*long) * sy / 2, r.uniform(*wide) * sx / 2
        ny, nx = int(l + 2), int(w + 2)
        dy, dx = np.arange(-ny, ny + 1), np.arange(-nx, nx + 1)
        fy = (dy - (y % 1)) / l
        fx = (dx - (x % 1)) / max(w, 0.6)
        d = np.clip(1 - np.abs(fy)[:, None] ** 4 - fx[None] ** 2, 0, 1) * min(1, w / 0.6)
        iy, ix = np.ix_((dy + int(y)) % shape[0], (dx + int(x)) % shape[1])
        out[iy, ix] = np.maximum(out[iy, ix], d)
    return out


def end_grain(px, size, count, wander, seed):
    """A patch of the trunk's cross-section. Rings run along axis 0 and wander; rays cross them."""
    shape, area = (px, px), (size, size)
    y, x = np.meshgrid(np.arange(px) / px, np.arange(px) / px, indexing='ij')
    bend = 0.9 * np.sin(2 * np.pi * (y + 0.1)) + 0.35 * np.sin(4 * np.pi * (y + 0.27))
    phase = x * count + wander * bend + 0.5 * wander * noise(shape, area, (size / 2.2, size / 4), seed=seed) * 0.5
    phase = phase + 0.07 * noise(shape, area, (3, 1), seed=seed + 1)
    cell = np.floor(phase).astype(int) % count
    vary = np.random.default_rng(seed).uniform(0, 1, count)
    return phase, vary[cell]


def boxwood(px=1024, size=40.0):
    phase, vary = end_grain(px, size, 34, 2.6, 5)
    shape, area = (px, px), (size, size)
    ring = rings(phase, 0.8) * (0.35 + 0.65 * vary)
    ray = noise(shape, area, (0.10, 3.0), seed=9)
    fine = noise(shape, area, (0.09, 0.09), seed=10)
    cloud = noise(shape, area, (7, 9), seed=11)
    mid = noise(shape, area, (0.5, 0.7), seed=12)
    dots = pores(shape, area, 9, (0.05, 0.08), (0.05, 0.08), seed=13)
    t = 0.30 + 0.30 * ring + 0.045 * ray + 0.05 * fine + 0.085 * cloud + 0.05 * mid + 0.16 * dots
    return ramp(t, [(0, '#f0d7a3'), (0.3, '#e6c78d'), (0.6, '#d3aa6b'), (1, '#a97843')])


def ebony(px=1024, size=40.0):
    phase, vary = end_grain(px, size, 17, 1.7, 21)
    shape, area = (px, px), (size, size)
    ring = rings(phase, 0.7) * vary**2
    ray = noise(shape, area, (0.1, 3.0), seed=24)
    fine = noise(shape, area, (0.08, 0.08), seed=25)
    cloud = noise(shape, area, (6, 5), seed=26)
    mid = noise(shape, area, (0.6, 0.5), seed=27)
    dots = pores(shape, area, 6, (0.07, 0.13), (0.07, 0.13), seed=28)
    t = 0.24 + 0.42 * ring + 0.03 * ray + 0.05 * fine + 0.10 * cloud + 0.05 * mid + 0.22 * dots
    return ramp(t, [(0, '#1d1512'), (0.3, '#2a1e19'), (0.6, '#412d23'), (1, '#62432f')])


def sawn(shape, size, *, spacing, depth, bow, wave, seed, straight=0.0):
    """Ring number at each point of a board sawn along the grain (axis 0), `depth` mm from the pith."""
    y, x = np.meshgrid(np.arange(shape[0]) / shape[0], np.arange(shape[1]) / shape[1], indexing='ij')
    drift = bow * np.sin(2 * np.pi * (y + 0.13)) + 0.45 * bow * np.sin(4 * np.pi * (y + 0.4))
    w = depth + drift + wave * noise(shape, size, (size[0] / 3.5, size[1] / 5), seed=seed)
    # Two pith lines per sheet keep it repeating: each gives a run of cathedral arches.
    v = np.sin(2 * np.pi * x) * size[1] / (2 * np.pi)
    r = np.sqrt(v**2 * (1 - straight) + w**2) + straight * (x * size[1])
    r = r + 0.25 * noise(shape, size, (40, 2.2), seed=seed + 1) + 0.10 * noise(shape, size, (9, 0.8), seed=seed + 2)
    # Good years and bad years.
    years = np.random.default_rng(seed).uniform(0.55, 1.45, 400) * spacing
    if straight:
        # The same run of years must return after one sheet.
        run = years[: max(3, round(straight * size[1] / spacing))]
        years, r = run * straight * size[1] / run.sum(), r % (straight * size[1])
    years = np.cumsum(years)
    n = np.minimum(np.searchsorted(years, r), len(years) - 1)
    low = np.concatenate([[0], years])[n]
    vary = np.random.default_rng(seed + 3).uniform(0, 1, 401)[n]
    return (r - low) / (years[n] - low), vary


def maple(px=2048, size=300.0):
    shape, area = (px, px), (size, size)
    f, vary = sawn(shape, area, spacing=3.1, depth=70, bow=5, wave=1.5, seed=40, straight=0.62)
    ring = rings(f, 0.9) * (0.3 + 0.7 * vary)
    fibre = noise(shape, area, (14, 0.28), seed=44)
    fine = noise(shape, area, (5, 0.16), seed=45)
    cloud = noise(shape, area, (90, 26), seed=46)
    curl = noise(shape, area, (5.5, 30), seed=47) * smooth(0.2, 1.6, noise(shape, area, (80, 70), seed=48))
    fleck = pores(shape, area, 0.5, (0.9, 2.2), (0.15, 0.3), seed=49)
    t = 0.30 + 0.21 * ring + 0.045 * fibre + 0.035 * fine + 0.06 * cloud + 0.035 * curl + 0.12 * fleck
    return ramp(t, [(0, '#f1dcb4'), (0.3, '#e6cb9a'), (0.6, '#d6b17a'), (1, '#b48550')])


def walnut(px=2048, size=300.0):
    shape, area = (px, px), (size, size)
    f, vary = sawn(shape, area, spacing=3.6, depth=60, bow=6, wave=1.7, seed=60, straight=0.4)
    ring = rings(f, 0.82) * (0.25 + 0.75 * vary)
    fibre = noise(shape, area, (16, 0.35), seed=64)
    fine = noise(shape, area, (6, 0.18), seed=65)
    cloud = noise(shape, area, (120, 20), seed=66)
    curl = noise(shape, area, (7, 26), seed=67)
    early = 0.35 + 0.65 * smooth(0.45, 0.05, f)
    vessels = pores(shape, area, 0.75, (1.6, 6.5), (0.14, 0.3), early, seed=69)
    t = 0.40 + 0.26 * ring + 0.07 * fibre + 0.05 * fine + 0.11 * cloud + 0.025 * curl + 0.30 * vessels
    return ramp(t, [(0, '#8c674b'), (0.3, '#6f4f3a'), (0.6, '#513729'), (1, '#2a1b14')])


def mahogany(px=2048, size=1200.0):
    shape, area = (px, px), (size, size)
    f, vary = sawn(shape, area, spacing=9, depth=60, bow=16, wave=9, seed=80, straight=0.55)
    ring = rings(f, 0.8) * (0.2 + 0.8 * vary)
    fibre = noise(shape, area, (60, 1.6), seed=84)
    fine = noise(shape, area, (30, 1.2), seed=85)
    cloud = noise(shape, area, (380, 70), seed=86)
    # Interlocked grain: broad ribbons that trade places along the board.
    ribbon = noise(shape, area, (300, 17), seed=87)
    vessels = pores(shape, area, 0.05, (8, 22), (1.0, 1.5), seed=88)
    t = 0.42 + 0.13 * ring + 0.055 * fibre + 0.045 * fine + 0.075 * cloud + 0.085 * ribbon + 0.10 * vessels
    return ramp(t, [(0, '#8f5d3f'), (0.3, '#764830'), (0.6, '#583322'), (1, '#321b12')])


def fibre(px=1024, size=40.0):
    """Tone in red; the slope of the surface across and along the grain in green and blue."""
    shape, area = (px, px), (size, size)
    lines = noise(shape, area, (7, 0.11), seed=101) + 0.6 * noise(shape, area, (18, 0.3), seed=102)
    fuzz = noise(shape, area, (0.5, 0.08), seed=103)
    vessels = pores(shape, area, 0.5, (1.5, 6), (0.10, 0.2), seed=104) + 0.6 * pores(shape, area, 2.2, (0.5, 2), (0.05, 0.1), seed=105)
    tone = 0.62 + 0.075 * lines + 0.03 * fuzz - 0.42 * np.clip(vessels, 0, 1)
    height = 0.25 * lines + 0.1 * fuzz - 1.6 * np.clip(vessels, 0, 1)
    across = np.roll(height, -1, 1) - np.roll(height, 1, 1)
    along = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    return np.stack([tone, 0.5 + 0.16 * across, 0.5 + 0.16 * along], -1)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
    for name, make in (('end-box', boxwood), ('end-ebony', ebony), ('maple', maple), ('walnut', walnut), ('mahogany', mahogany)):
        if not only or name in only:
            save(make(), out / f'{name}.webp', 86)
    if not only or 'fibre' in only:
        save(fibre(), out / 'fibre.webp', 90, False)
