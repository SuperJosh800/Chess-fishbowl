"""Cuts a suit to a person's measure: jacket, shirt and trousers as shells around the body in its rest pose."""

import numpy as np

import human
from meshes import Surface, compact, cut, edges_of, loops, border_of, neighbours, normals, quads, subdivide, taut
from pose import unit


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def line(points):
    """A smooth curve y -> value through points (y, value)."""
    from scipy.interpolate import PchipInterpolator

    p = np.array(sorted(points))
    c = PchipInterpolator(p[:, 0], p[:, 1])
    return lambda y: c(np.clip(y, p[0, 0], p[-1, 0]))


class Cloth:
    """A garment part: points in the rest pose, faces, and skin weights."""

    def __init__(self, v, f, w):
        self.v, self.f, self.w = v, quads(f), w

    def cut(self, field, relax=3):
        self.v, self.f, _, self.w = cut(self.v, self.f, field, self.w, relax=relax)
        return self


class Tailor:
    def __init__(self, v, rig):
        b = human.base()
        self.rig = rig
        self.y = {k: rig.rest(k)[1] for k in ('hips', 'thighL', 'chest', 'neck', 'head', 'upperL')}
        tights = b['quads'][b['group'] == b['groups'].index('helper-tights')]
        f, used = compact(tights)
        self.skin = v[used], f, b['w'][used]
        self.form = Surface(self.skin[0], f)
        self.body = Surface(v[: human.BODY], b['quads'][b['group'] == 0])
        self.skin_body = v[: human.BODY]
        self.scale = np.ptp(v[: human.BODY, 1]) / 1.68

    def shell(self, levels=2):
        v, f, w = self.skin
        for _ in range(levels):
            m, f = subdivide(f, len(v))
            v, w = m @ v, m @ w
        return Cloth(v, f, w)

    # Where things are on this body, in its rest pose.
    @property
    def button(self):
        return self.y['thighL'] + 0.165 * self.scale

    @property
    def hem(self):
        return self.y['thighL'] - 0.035 * self.scale

    def neck_axis(self):
        return self.rig.rest('neck'), unit(self.rig.rest('head') - self.rig.rest('neck'))

    def around_neck(self, p):
        """Distance from the middle line of the neck, and height along it."""
        o, d = self.neck_axis()
        o = o + np.array([0, 0, 0.004])
        h = (p - o) @ d
        return np.linalg.norm(p - o - np.outer(h, d), axis=1), h

    def collar_seam(self, p, radius, height):
        """Negative inside a ring round the root of the neck."""
        r, h = self.around_neck(p)
        a, b = r - radius, height - h
        return np.maximum(a, b) + 0.25 * np.maximum(0, 0.02 - np.abs(a - b))

    def along_arm(self, p, side):
        """Distance along the forearm past the elbow (negative above it), as a share of its length."""
        a, b = self.rig.rest(f'fore{side}'), self.rig.rest(f'hand{side}')
        return (p - a) @ (b - a) / ((b - a) @ (b - a))

    def jacket(self, levels=2):
        c = self.shell(levels)
        s = self.scale
        arm = lambda p: np.abs(p[:, 0]) > 0.24 * s
        c.cut(lambda p: np.where(arm(p), 1, p[:, 1] - self.hem))
        sleeve = 0.955
        c.cut(lambda p: np.where(arm(p), sleeve - np.where(p[:, 0] > 0, self.along_arm(p, 'L'), self.along_arm(p, 'R')), 1))
        # The neckline, then the opening down to the button and the rounded fronts below it.
        c.cut(lambda p: self.collar_seam(p, 0.079 * s, -0.012))
        yb = self.button
        edge = line([(self.hem - 0.02, 0.075 * s), (self.hem + 0.018, 0.045 * s), (self.hem + 0.06, 0.016 * s), (yb - 0.05, 0.002), (yb, 0.0), (yb + 0.02, 0.0045 * s), (yb + 0.12, 0.027 * s), (yb + 0.25, 0.054 * s), (self.y['neck'] - 0.03, 0.078 * s), (self.y['neck'] + 0.05, 0.08 * s)])
        self.edge = edge
        front = lambda p: np.where((p[:, 2] > 0.02) & ~arm(p), np.abs(p[:, 0]) - edge(p[:, 1]), 1)
        c.cut(front)
        # Room to move: snug at the chest and shoulders, straight sides, easy sleeves.
        body = self.form
        ax = np.abs(c.v[:, 0])
        share = np.where(c.v[:, 0] > 0, self.along_arm(c.v, 'L'), self.along_arm(c.v, 'R'))
        in_arm = c.w[:, [human.ID[f'{b}{k}'] for b in ('upper', 'upperTwist', 'fore', 'foreTwist') for k in 'LR']].sum(1)
        ease = 0.010 + 0.005 * smooth(1.25 * s, 1.0 * s, c.v[:, 1]) * (1 - in_arm)
        ease = ease + in_arm * (0.007 + 0.004 * smooth(-0.6, 0.1, share) - 0.003 * smooth(0.5, 1.0, share))
        ease = ease + 0.008 * smooth(self.y['hips'] + 0.1, self.y['hips'], c.v[:, 1]) * (1 - in_arm)
        c.v = taut(c.v, c.f, body, ease, 160, 0.5)
        # A little padding squares the shoulders.
        top = smooth(0.09 * s, 0.17 * s, ax) * smooth(0.245 * s, 0.195 * s, ax) * smooth(self.y['upperL'] - 0.03, self.y['upperL'] + 0.05, c.v[:, 1])
        c.v[:, 1] += 0.009 * top
        c.v[:, 0] += np.sign(c.v[:, 0]) * 0.006 * top
        # Part the fronts below the button.
        c.v, c.f, c.w = self.part(c.v, c.f, c.w, yb - 0.004)
        return c

    def part(self, v, f, w, below):
        """Splits the middle line of the front below a height, so that the two halves can move apart."""
        mid = (np.abs(v[:, 0]) < 1e-5) & (v[:, 1] < below) & (v[:, 2] > 0)
        right = np.zeros(len(f), bool)
        c = np.where(f >= 0, v[f][..., 0], 0).sum(1)
        right = c < 0
        ids = np.nonzero(mid)[0]
        new = np.full(len(v), -1)
        new[ids] = len(v) + np.arange(len(ids))
        g = f.copy()
        swap = right[:, None] & (g >= 0) & (new[np.maximum(g, 0)] >= 0)
        g[swap] = new[g[swap]]
        return np.vstack([v, v[ids]]), g, np.vstack([w, w[ids]])

    def shirt(self):
        """The part of the shirt that shows: the front, inside the jacket's opening, unbuttoned at the throat."""
        c = self.shell()
        s, ny = self.scale, self.y['neck']
        self.button, self.hem
        c.cut(lambda p: 0.105 * s - np.abs(p[:, 0]))
        c.cut(lambda p: p[:, 2] - 0.0)
        c.cut(lambda p: p[:, 1] - (self.button - 0.07))
        c.cut(lambda p: self.collar_seam(p, 0.058 * s, -0.03))
        # Open to the second button.
        c.cut(lambda p: np.where(p[:, 2] > 0.02, np.maximum(np.abs(p[:, 0]) - 0.8 * (p[:, 1] - (ny - 0.092 * s)), (ny - 0.092 * s) - p[:, 1]), 1))
        c.v = taut(c.v, c.f, self.form, 0.0045, 120, 0.5)
        return c

    def trousers(self, levels=1):
        """Straight-legged trousers; the jacket hides their top."""
        c = self.shell(levels)
        s = self.scale
        c.cut(lambda p: np.where(np.abs(p[:, 0]) > 0.24 * s, -1, self.y['hips'] + 0.075 - p[:, 1]))
        ankle = self.rig.rest('footL')[1]
        c.cut(lambda p: p[:, 1] - (ankle - 0.022))
        knee = self.rig.rest('shinL')[1]
        ease = 0.007 + 0.012 * smooth(self.y['thighL'], knee, c.v[:, 1]) + 0.004 * smooth(knee, ankle, c.v[:, 1])
        c.v = taut(c.v, c.f, self.form, ease, 90, 0.5)
        return c

    def shoe(self, side, soles=False):
        """A plain leather shoe built round the foot: smooth sections from heel to toe over a flat sole."""
        b = human.base()
        w = b['w'][: human.BODY, human.ID[f'foot{side}']]
        v = self.skin_body[w > 0.6]
        k = 1 if side == 'L' else -1
        ankle = self.rig.rest(f'foot{side}')
        heel = v[np.argmin(v[:, 2])]
        toe = v[np.argmax(v[:, 2])]
        ahead = unit((toe - heel) * [1, 0, 1] - [k * 0.004, 0, 0])
        across = np.array([ahead[2], 0, -ahead[0]])
        o = np.array([ankle[0], 0, ankle[2]])
        a, x, y = (v - o) @ ahead, (v - o) @ across, v[:, 1]
        lo, hi = a.min() - 0.006, a.max() + 0.024
        t = np.concatenate([[0], np.sin(np.linspace(0.12, np.pi / 2, 9)) * 0.12, np.linspace(0.16, 0.84, 16), 1 - np.cos(np.linspace(0.3, np.pi / 2, 9))[::1] * 0.13, [1]])
        t = np.unique(np.clip(t, 0, 1))
        at = lo + (hi - lo) * t
        left, right, top = [], [], []
        for q in at:
            m = np.abs(a - np.clip(q, a.min() + 0.012, a.max() - 0.012)) < 0.014
            left.append(x[m].min() - 0.004)
            right.append(x[m].max() + 0.004)
            top.append(np.percentile(y[m], 98))
        from scipy.ndimage import gaussian_filter1d as soft

        left, right, top = (soft(np.array(q), 1.6, mode='nearest') for q in (left, right, top))
        end = np.sqrt(np.clip(1 - ((t - 0.13) / 0.13) ** 2, 0.0, 1)) * (t < 0.13) + (t >= 0.13) * (t <= 0.8) + (t > 0.8) * np.sqrt(np.clip(1 - np.maximum((t - 0.8) / 0.2, 0) ** 2.4, 0.0, 1))
        end = np.maximum(end, 0.03)
        mid, half = (left + right) / 2, (right - left) / 2 * end
        high = np.minimum(top + 0.006, 0.105) * (0.55 + 0.45 * end) + 0.012
        high = np.where(t > 0.62, np.maximum(high, 0.045 * end + 0.02), high)
        if soles:
            rows = []
            lift = 0.012 * smooth(0.8, 1.0, t)
            for h, grow in ((0.027, 0.0), (0.027, 0.0035), (0.004, 0.0035), (0.0, 0.002)):
                rows.append((h, grow))
            ring = lambda h, grow: np.vstack([np.column_stack([at, mid - half - grow, h + lift]), np.column_stack([at, mid + half + grow, h + lift])[::-1]])
            p = np.array([ring(h, g) for h, g in rows])
            arch = smooth(0.30, 0.34, t) * smooth(0.52, 0.42, t)
            p[2:, :, 2] += 0.014 * np.r_[arch, arch[::-1]]
            u = 'sole'
        else:
            q = np.linspace(-1, 1, 15)
            p = []
            for i in range(len(at)):
                across_ = np.sign(q) * np.abs(q) ** 0.85
                h = 0.02 + 0.012 * smooth(0.8, 1.0, t[i]) + (high[i] - 0.02) * np.clip(1 - np.abs(q) ** (2.6 if t[i] < 0.7 else 2.2), 0, 1) ** 0.62
                p.append(np.column_stack([np.full(15, at[i]), mid[i] + across_ * half[i], h]))
            p = np.array(p)
        world = o + p[..., :1] * ahead + p[..., 1:2] * across + p[..., 2:3] * [0, 1, 0]
        return world
