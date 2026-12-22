"""Shapes drawn as 2D curves and carved into volumes. Everything is in millimetres."""

import numpy as np
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def ramp(lo, hi, v):
    return smooth((v - lo) / (hi - lo))


def smax(a, b, k):
    """The larger of two, with the join rounded over about k."""
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    return -smax(-a, -b, k)


def spline(points, closed=False, step=0.02):
    """A centripetal Catmull-Rom curve. A point given as (x, y, 1) is a sharp corner."""
    pts = np.array([p[:2] for p in points], float)
    sharp = [len(p) > 2 for p in points]
    n = len(pts)
    out = []
    for i in range(n if closed else n - 1):
        a, b = pts[i], pts[(i + 1) % n]
        before = pts[i - 1] if (closed or i > 0) and not sharp[i] else 2 * a - b
        after = pts[(i + 2) % n] if (closed or i + 2 < n) and not sharp[(i + 1) % n] else 2 * b - a
        t = [0.0]
        for p, q in ((before, a), (a, b), (b, after)):
            t.append(t[-1] + max(np.hypot(*(q - p)), 1e-6) ** 0.5)
        u = np.linspace(t[1], t[2], max(2, int(np.hypot(*(b - a)) / step)), endpoint=False)[:, None]
        p = [before, a, b, after]
        mix = lambda x, y, t0, t1: ((t1 - u) * x + (u - t0) * y) / (t1 - t0)
        a1, a2, a3 = mix(p[0], p[1], t[0], t[1]), mix(p[1], p[2], t[1], t[2]), mix(p[2], p[3], t[2], t[3])
        b1, b2 = mix(a1, a2, t[0], t[2]), mix(a2, a3, t[1], t[3])
        out.append(mix(b1, b2, t[1], t[2]))
    if not closed:
        out.append(pts[-1:])
    return np.concatenate(out)


class Sheet:
    """A drawing board seen from the side: x along, y up, one value per point of a fine grid."""

    def __init__(self, x0, x1, y0, y1, step):
        self.xs = np.arange(x0, x1 + step / 2, step)
        self.ys = np.arange(y0, y1 + step / 2, step)
        self.x, self.y = np.meshgrid(self.xs, self.ys, indexing='ij')
        self.at = np.stack([self.x.ravel(), self.y.ravel()], 1)

    def line(self, curve):
        """Distance to a curve, how far along it the nearest point is, and which side we are on (+ = left)."""
        d, i = cKDTree(curve).query(self.at, workers=-1)
        run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(curve, axis=0).T))])
        a = np.clip(i, 1, len(curve) - 2)
        way = curve[a + 1] - curve[a - 1]
        off = self.at - curve[i]
        side = np.sign(way[:, 0] * off[:, 1] - way[:, 1] * off[:, 0])
        shape = self.x.shape
        return d.reshape(shape), run[i].reshape(shape), side.reshape(shape)

    def inside(self, curve):
        """Signed distance to a closed curve, positive inside."""
        d, _ = cKDTree(curve).query(self.at, workers=-1)
        d = d.reshape(self.x.shape)
        # Even-odd crossings, one scan line at a time.
        c = np.vstack([curve, curve[:1]])
        hits = np.zeros(self.x.shape, bool)
        for (ax, ay), (bx, by) in zip(c[:-1], c[1:]):
            if ay == by:
                continue
            j0, j1 = np.searchsorted(self.ys, [min(ay, by), max(ay, by)])
            if j0 == j1:
                continue
            cross = ax + (self.ys[j0:j1] - ay) / (by - ay) * (bx - ax)
            hits[:, j0:j1] ^= self.xs[:, None] < cross[None]
        return np.where(hits, d, -d)

    def ellipse(self, at, radii, turn=0.0):
        """Roughly the distance from the rim of an ellipse, negative inside, and the local axes."""
        c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
        dx, dy = self.x - at[0], self.y - at[1]
        u, v = dx * c + dy * s, -dx * s + dy * c
        k = np.sqrt((u / radii[0]) ** 2 + (v / radii[1]) ** 2)
        return (k - 1) * min(radii), u, v


def to_distance(field, step):
    """Turns any field that is negative inside into something close to a distance near its surface."""
    g = np.gradient(field, step)
    size = np.sqrt(g[0] ** 2 + g[1] ** 2 + g[2] ** 2)
    return field / np.maximum(size, 0.05)


def surface(field, origin, step):
    v, f, _, _ = marching_cubes(field.astype(np.float32), 0.0, spacing=(step,) * 3)
    return v + np.array(origin), f
