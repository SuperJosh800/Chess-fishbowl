"""Grows hair as thin cards that carry painted strands: scalp, brows, lashes and beard."""

import numpy as np

import human
from meshes import Surface
from pose import unit
from tailor import smooth

STRIPS = 8  # strips of strands side by side in the picture; see strands()


def strands(size=(1024, 512), seed=3):
    """The picture on the cards: strips of strands, root at the bottom. Channels: colour variation, alpha."""
    rng = np.random.default_rng(seed)
    w, h = size
    over = 4
    strip = w // STRIPS
    out = np.zeros((h, w, 2), np.float32)
    # From a full lock to a few loose hairs; the last two are for lashes and short beard.
    counts = [46, 40, 32, 26, 18, 10, 9, 20]
    y = np.linspace(0, 1, h)
    for k, count in enumerate(counts):
        tint = np.full((h, strip * over), 0.5, np.float32)
        alpha = np.zeros((h, strip * over), np.float32)
        x = np.arange(strip * over)
        for i in range(count):
            fine = k < 6
            root = rng.uniform(0.06, 0.94) if k != 6 else (i + 0.5) / count
            lean = rng.normal(0, 0.05 if fine else 0.03 if k == 6 else 0.16)
            wave = rng.uniform(0.0, 0.025) * np.sin(y * rng.uniform(2, 7) + rng.uniform(0, 6))
            gather = (0.5 - root) * (0.35 * y**1.5 if fine else 0)
            tip = rng.uniform(0.62, 1.02) if fine else rng.uniform(0.75, 1.0) if k == 6 else rng.uniform(0.35, 1.0)
            start = rng.uniform(0, 0.4 if k == 7 else 0.12 if fine else 0)
            middle = (root + lean * y + wave + gather) * strip * over
            thick = (2.3 if fine else 5.5 if k == 6 else 3.6) * over / 2 * np.clip((tip - y) / (0.35 if fine else 0.8), 0, 1) ** 0.6 * (1.0 if k != 6 else 0.8)
            middle = np.clip(middle, 3 * over, (strip - 3) * over)
            thick = np.where(y < start, 0, thick)
            shade = np.clip(rng.normal(0.5, 0.17), 0.1, 0.95)
            d = np.abs(x[None] - middle[:, None])
            a = np.clip(thick[:, None] - d + 0.5, 0, 1)
            round_ = 1 - 0.35 * np.clip(d / np.maximum(thick[:, None], 0.5), 0, 1) ** 2
            tint = tint * (1 - a) + shade * round_ * a
            alpha = np.maximum(alpha, a)
        if k < 4:
            # A ground of shadowed hair behind the lock, so that it does not look combed bare.
            base = (smooth(0.62, 0.22, y) * smooth(0.02, 0.16, y))[:, None] * np.clip(1 - (np.abs(x / (strip * over) - 0.5) / 0.44) ** 6, 0, 1) * (0.75 - 0.12 * k)
            tint = np.where(alpha > 0.02, tint, 0.22)
            alpha = np.maximum(alpha, base)
        out[:, k * strip : (k + 1) * strip, 0] = tint.reshape(h, strip, over).mean(2)
        out[:, k * strip : (k + 1) * strip, 1] = alpha.reshape(h, strip, over).mean(2)
    return out[::-1]


class Grower:
    """Collects cards. Every card is a ribbon of `rows` cross-lines along a path."""

    def __init__(self):
        self.v, self.n, self.t, self.uv, self.c, self.f, self.tag = [], [], [], [], [], [], []
        self.count = 0

    def card(self, path, side, normal, width, strip, shade, tag, tip=0.35, reach=1.0):
        """`path` (rows, 3), `side` and `normal` unit vectors per row, `width` in metres, `shade` 0..1 per row."""
        r = len(path)
        t = np.gradient(path, axis=0)
        t /= np.maximum(np.linalg.norm(t, axis=1), 1e-9)[:, None]
        k = np.linspace(0, 1, r)
        w = width * (1 - (1 - tip) * k**2.2) / 2
        u0, u1 = (strip + 0.02) / STRIPS, (strip + 0.98) / STRIPS
        for s, u in ((-1, u0), (1, u1)):
            self.v.append(path + side * (s * w)[:, None])
            self.n.append(normal)
            self.t.append(t)
            self.uv.append(np.column_stack([np.full(r, u), 0.004 + 0.992 * k * reach]))
            self.c.append(shade)
            self.tag.append(np.full(r, tag))
        a = self.count + np.arange(r - 1)
        self.f.append(np.concatenate([np.column_stack([a, a + r, a + r + 1]), np.column_stack([a, a + r + 1, a + 1])]))
        self.count += 2 * r

    def done(self):
        return {'v': np.vstack(self.v), 'n': np.vstack(self.n), 't': np.vstack(self.t), 'uv': np.vstack(self.uv), 'c': np.vstack(self.c), 'tag': np.concatenate(self.tag), 'f': np.vstack(self.f)}


class Scalp:
    def __init__(self, v, rig, look, painter=None):
        b = human.base()
        q = b['quads'][b['group'] == 0]
        w = b['w'][:, human.ID['head']]
        c = v[q].mean(1)
        e = rig.rest('eyeL')
        # The skull without its ears, so that hair walks past them.
        keep = (w[q].mean(1) > 0.5) & (c[:, 1] > e[1] - 0.17)
        self.head = Surface(v, q[keep])
        self.v, self.rig, self.look, self.e = v, rig, look, e
        self.q = q[keep]

    def rig_only(self):
        class P:
            pass

        p = P()
        p.rig = self.rig
        p.m = {'lips': []}
        return p

    def roots(self, field, count, rng, weight=None):
        """Random places on the head where `field(points) > 0`, spread evenly."""
        from meshes import triangles

        t = triangles(self.q)
        a, b, c = self.v[t[:, 0]], self.v[t[:, 1]], self.v[t[:, 2]]
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        pick = rng.choice(len(t), count * 14, p=area / area.sum())
        r = np.sqrt(rng.random(len(pick)))[:, None]
        s = rng.random(len(pick))[:, None]
        p = a[pick] * (1 - r) + b[pick] * r * (1 - s) + c[pick] * r * s
        k = field(p)
        ok = k > (rng.random(len(p)) if weight else 0)
        p = p[ok]
        # Keep the ones furthest from those already kept.
        from scipy.spatial import cKDTree

        gap = np.sqrt(area.sum() * ok.mean() / max(count, 1)) * 0.66
        tree = cKDTree(p)
        dead = np.zeros(len(p), bool)
        out = []
        for i in range(len(p)):
            if dead[i]:
                continue
            out.append(i)
            dead[tree.query_ball_point(p[i], gap)] = True
            if len(out) >= count:
                break
        return p[out]

    def grow(self, grower, roots, style, rng, rows=7, wide=1.0, tag=0, on=None):
        """Lets a card creep over the scalp from every root, following the style's flow at its height."""
        on = on or self.head
        for p in roots:
            q = p - [0, self.e[1], self.e[2]]
            s = style(q, rng)
            if s is None:
                continue
            length, lift, width = s['length'], s['height'], s['width'] * wide
            layer = rng.random() ** 0.8
            top = lift * (0.25 + 0.75 * layer)
            steps = rows * 2 - 1
            at, line, norm = p.copy(), [], []
            way = None
            for k in range(steps):
                c, n, _ = on.nearest(at[None])
                c, n = c[0], n[0]
                flow = style(c - [0, self.e[1], self.e[2]], rng, True)
                flow = flow - n * (flow @ n)
                flow = unit(flow)
                way = flow if way is None else unit(way * 0.45 + flow * 0.55)
                u = k / (steps - 1)
                rise = smooth(0, 0.42, u) * (1 - s.get('fall', 0.25) * smooth(0.55, 1, u))
                line.append(c + n * (0.0012 + top * rise))
                norm.append(n)
                spread = 1 + 0.6 * top * rise / 0.07
                at = c + way * length / (steps - 1) / spread
            line, norm = np.array(line), np.array(norm)
            wander = rng.normal(0, 1, 3) * s.get('loose', 0.0015)
            line = line + np.outer(np.linspace(0, 1, steps) ** 2, wander)
            line, norm = line[::2], norm[::2]
            t = np.gradient(line, axis=0)
            t /= np.linalg.norm(t, axis=1)[:, None]
            side = np.cross(norm, t)
            side /= np.linalg.norm(side, axis=1)[:, None]
            tilt = rng.normal(0, s.get('tilt', 0.4))
            up = np.cross(t, side)
            side = side * np.cos(tilt) + up * np.sin(tilt)
            u = np.linspace(0, 1, rows)
            open_ = np.clip(0.25 + 0.75 * layer, 0, 1) * (0.45 + 0.55 * smooth(0, 0.5, u))
            tone = np.full(rows, np.clip(rng.normal(0.5, 0.16), 0, 1))
            strip = s.get('strip', [0, 1, 2, 3, 4, 5])
            edge = np.clip(layer * len(strip) * 0.8 + rng.normal(0, 0.9), 0, len(strip) - 1)
            good = unit(norm.mean(0))
            shade_n = norm * 0.75 + np.cross(t, side) * np.sign((np.cross(t, side) @ good))[:, None] * 0.25 + t * 0.12
            shade_n /= np.linalg.norm(shade_n, axis=1)[:, None]
            grower.card(line, side, shade_n, width, strip[int(edge)], np.column_stack([open_, tone]), tag, s.get('tip', 0.4))


def lashes(grower, v, rig, rng, scale=1.0, rows=4):
    """Lashes along MakeHuman's lash strips: a fan of narrow cards that curl away from the lid."""
    b = human.base()
    for side, name in (('l', 'eyeL'), ('r', 'eyeR')):
        e = rig.rest(name)
        for k, reach, up in ((2, 0.0068, 1), (1, 0.0038, -1)):
            q = b['quads'][b['group'] == b['groups'].index(f'helper-{side}-eyelashes-{k}')]
            ids = np.unique(q)
            r = np.linalg.norm(v[ids] - e, axis=1)
            near = ids[r < np.percentile(r, 45)]
            p = v[near]
            order = np.argsort(p[:, 0])
            p = p[order]
            x = p[:, 0]
            keep = np.r_[True, np.diff(x) > 0.0004]
            p = p[keep]
            s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
            count = int(15 * scale)
            for i in range(count):
                t = (i + 0.5) / count * s[-1]
                c = np.array([np.interp(t, s, p[:, a]) for a in range(3)])
                c2 = np.array([np.interp(t + 0.0006, s, p[:, a]) for a in range(3)])
                along = unit(c2 - c)
                out = unit(c - e)
                out = unit(out + [0.35 * np.sign(e[0]) * (np.abs(c[0]) - np.abs(e[0])) / 0.012, 0.05 * up, 0.5])
                k_ = np.linspace(0, 1, rows)
                size = reach * rng.uniform(0.8, 1.1) * (0.65 + 0.35 * np.sin(np.pi * (i + 0.5) / count))
                line = c + np.outer(k_, out) * size + np.outer(k_**2, [0, up * size * (0.55 if up > 0 else 0.4), 0]) - out * 0.0004
                grower.card(line, np.tile(along, (rows, 1)), np.tile(out, (rows, 1)), 0.0031, 6, np.tile([0.8, 0.35], (rows, 1)), 1 if up > 0 else 2, 1.0)


def brow(grower, scalp, area, rng, count, flow, length, width):
    """Short hairs of a brow, or of a beard: they lie close to the skin."""
    p = scalp.roots(lambda x: area(x), count, rng, True)
    for q in p:
        c, n, _ = scalp.head.nearest(q[None])
        n = n[0]
        d = flow(q - [0, scalp.e[1], scalp.e[2]], rng)
        d = unit(d - n * (d @ n))
        k = np.linspace(0, 1, 3)
        size = length * rng.uniform(0.7, 1.25)
        line = q + np.outer(k, d) * size + np.outer(np.sin(k * 2.2), n) * size * 0.22 + n * 0.0002
        side = np.tile(np.cross(n, d), (3, 1))
        yield line, side, n, size


STYLES = {}


def style(name):
    def keep(f):
        STYLES[name] = f
        return f

    return keep


def _turn(q):
    return np.degrees(np.arctan2(abs(q[0]), q[2] + 0.085))


def _burn(q, turn):
    """1 in front of the ear, where hair is short and sparse."""
    return smooth(0.012, -0.004, q[1]) * smooth(76, 68, turn)


@style('ding')
def _ding(q, rng, flow=False):
    """Short, brushed forward from the crown, with a light fringe."""
    whorl = np.array([-0.012, 0.088, -0.118])
    a = _turn(q)
    if flow:
        away = q - whorl
        away = away / (np.linalg.norm(away) + 1e-6)
        front = smooth(0.02, 0.07, q[1]) * smooth(-0.14, -0.05, q[2])
        d = away + front * np.array([-0.25, -0.1, 0.9]) + (1 - front) * np.array([0, -1.2, 0.10])
        return d
    top = smooth(0.012, 0.06, q[1])
    fringe = smooth(48, 25, a) * smooth(0.035, 0.05, q[1])
    side = 1 - top
    nape = smooth(-0.01, -0.05, q[1])
    burn = _burn(q, a)
    front = fringe * smooth(-0.02, 0.02, q[2])
    return {
        'length': (0.042 * top + 0.020 * side - 0.006 * front - 0.009 * nape - 0.011 * burn) * rng.uniform(0.82 - 0.2 * front, 1.12 + 0.06 * front),
        'height': 0.015 * top + 0.0035 * side - 0.005 * fringe - 0.002 * nape - 0.0012 * burn,
        'width': 0.0090 * top + 0.0072 * side - 0.0030 * front - 0.003 * burn,
        'loose': 0.003 * top + 0.001 + 0.002 * front,
        'fall': 0.25 + 0.4 * fringe,
        'tip': 0.45 - 0.2 * front,
        'strip': [4, 5, 5] if burn > 0.4 else [3, 4, 4, 5, 5] if front > 0.4 else [0, 1, 2, 3, 4, 5] if top > 0.5 else [2, 3, 4, 4, 5],
    }


@style('gukesh')
def _gukesh(q, rng, flow=False):
    """Thick, parted on his left and combed across and back."""
    a = _turn(q)
    part = 0.034
    if flow:
        # At the forehead it is lifted off the face from the root.
        top = np.maximum(smooth(0.03, 0.07, q[1]), smooth(0.030, 0.042, q[1]) * smooth(-0.03, 0.01, q[2]))
        side = 1.0 if q[0] > part else -1.0
        back = smooth(-0.03, -0.12, q[2])
        across = np.array([side * (0.35 if side > 0 else 1.0), 0.0, 0.0])
        d = top * (across + [0, 0.1, -0.75 * smooth(-0.02, 0.03, q[2]) - 0.05 - 0.9 * back]) + (1 - top) * np.array([0, -1.0, -0.45])
        return d + back * np.array([0, -0.9, -0.1])
    front = smooth(0.030, 0.042, q[1]) * smooth(-0.03, 0.01, q[2])
    top = np.maximum(smooth(0.022, 0.066, q[1]), 0.8 * front)
    side = 1 - top
    nape = smooth(-0.01, -0.05, q[1])
    burn = _burn(q, a)
    seam = smooth(0.004, 0.012, abs(q[0] - part)) if q[2] > -0.11 else 1
    return {
        'length': (0.064 * top + 0.024 * side - 0.010 * nape - 0.013 * burn) * rng.uniform(0.82, 1.12),
        'height': (0.025 * top * (0.62 + 0.38 * seam) + 0.0045 * side - 0.003 * nape - 0.002 * burn) * (1 - 0.35 * smooth(0.0, 0.03, q[0] - part)) * (1 - 0.25 * front),
        'width': 0.0100 * top + 0.0078 * side - 0.0035 * burn - 0.002 * front,
        'loose': 0.0030 * top + 0.0012,
        'fall': 0.18,
        'tip': 0.45,
        'strip': [4, 5, 5] if burn > 0.4 else [2, 3, 4, 5] if front > 0.6 else [0, 1, 2, 3, 4, 5] if top > 0.5 else [2, 3, 4, 4, 5],
    }


@style('arbiter1')
def _cropped(q, rng, flow=False):
    """Short and grey, brushed back."""
    if flow:
        top = smooth(0.03, 0.08, q[1])
        return top * np.array([0.25 * np.sign(q[0]), 0.1, -1.0]) + (1 - top) * np.array([0, -1.0, -0.5])
    top = smooth(0.02, 0.06, q[1])
    return {'length': (0.030 * top + 0.015 * (1 - top)) * rng.uniform(0.85, 1.1), 'height': 0.010 * top + 0.0035 * (1 - top), 'width': 0.009, 'loose': 0.0015, 'fall': 0.3, 'tip': 0.5}


KNOT = np.array([0, 0.012, -0.135])  # where long hair is tied, from the eyes


@style('arbiter2')
def _tied(q, rng, flow=False):
    """Long hair drawn back into a knot."""
    if flow:
        return (KNOT - q) / np.linalg.norm(KNOT - q) + np.array([0, 0.25 * smooth(0.02, -0.03, q[2]) * smooth(0.0, 0.06, q[1]), 0])
    far = np.linalg.norm(KNOT - q)
    return {'length': np.clip(far * 0.75, 0.02, 0.085), 'height': 0.008, 'width': 0.012, 'loose': 0.0008, 'fall': 0.35, 'tip': 0.6, 'strip': [0, 1, 1, 2, 3]}


def _coil(q, rng, flow=False):
    p = q - KNOT - [0, 0, -0.022]
    if flow:
        return np.cross([0.25, 0.3, 1.0], p) / 0.03 + p * 0
    return {'length': 0.05, 'height': 0.005, 'width': 0.013, 'loose': 0.001, 'fall': 0.6, 'tip': 0.6, 'strip': [0, 1, 1, 2]}


def grow(name, v, rig, look, detail=1.0, seed=5):
    """All the hair of a head as one mesh. `detail` thins it out and widens the cards to match."""
    rng = np.random.default_rng(seed)
    s = Scalp(v, rig, look)
    g = Grower()
    fake = s.rig_only()
    wide = detail**-0.42
    rows = 7 if detail > 0.7 else 5 if detail > 0.3 else 4
    hairs = s.roots(lambda p: look['hairline'](p, fake) - 0.001, int(look.get('cards', 1900) * detail), rng)
    s.grow(g, hairs, STYLES[look.get('style', name)], rng, rows, wide)
    if look.get('bun'):
        a, b_ = np.meshgrid(np.linspace(0.02, np.pi - 0.02, 14), np.linspace(0, 2 * np.pi, 25)[:-1], indexing='ij')
        ball = np.stack([np.sin(a) * np.cos(b_) * 0.034, np.cos(a) * 0.031, np.sin(a) * np.sin(b_) * 0.026], -1).reshape(-1, 3) + KNOT + [0, s.e[1], s.e[2] - 0.022]
        i, j = np.meshgrid(np.arange(13), np.arange(24), indexing='ij')
        f = np.stack([i * 24 + j, i * 24 + (j + 1) % 24, (i + 1) * 24 + (j + 1) % 24, (i + 1) * 24 + j], -1).reshape(-1, 4)
        knot = Surface(ball, f)
        s.grow(g, ball[rng.choice(len(ball), int(240 * detail))], _coil, rng, rows, wide, 0, knot)
    if detail > 0.3:
        lashes(g, v, rig, rng, 1 if detail > 0.7 else 0.6)
        area = lambda p: look['brow_area'](p, fake)

        def sweep(q, rng):
            x = np.sign(q[0])
            t = np.clip((abs(q[0]) - 0.011) / 0.04, 0, 1)
            return np.array([x * (0.35 + 0.9 * smooth(0, 0.3, t)), 0.95 * (1 - smooth(0, 0.45, t)) - 0.25 * smooth(0.5, 1, t), 0]) + rng.normal(0, 0.13, 3)

        for line, side, n, size in brow(g, s, area, rng, int(850 * detail), sweep, 0.0080, 0):
            g.card(line, side, np.tile(n, (3, 1)), 0.0034 * wide, 7, np.tile([0.85, rng.uniform(0.3, 0.6)], (3, 1)), 3, 0.7)
        if look.get('beard'):
            from scipy.spatial import cKDTree

            from skin import lips

            red = v[lips() > 0.5]
            red = cKDTree(red)
            area2 = lambda p: look['beard_area'](p, fake) * smooth(0.004, 0.007, red.query(p)[0])
            down = lambda q, rng: np.array([np.sign(q[0]) * (0.55 if q[1] > -0.078 and abs(q[0]) < 0.03 else 0.05), -1.0, 0.25]) + rng.normal(0, 0.22, 3)
            for line, side, n, size in brow(g, s, area2, rng, int(look['beard'] * detail), down, 0.0048, 0):
                g.card(line, side, np.tile(n, (3, 1)), 0.0046 * wide, 7, np.tile([0.75, rng.uniform(0.3, 0.7)], (3, 1)), 4, 0.8)
    return g.done()
