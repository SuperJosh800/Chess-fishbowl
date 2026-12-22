"""Paints skin: colour, fine relief and sheen, worked out from the place on the face or hand behind every pixel."""

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

import human
from skin import lips
from tailor import smooth

SIZE = 2048


def raster(uv, tris, values, size):
    """Spreads per-corner values over the picture. `values` maps a name to (points, columns); tris index both."""
    keys = list(values)
    stack = np.concatenate([values[k] for k in keys], 1).astype(np.float32)
    out = np.zeros((size, size, stack.shape[1]), np.float32)
    hit = np.zeros((size, size), bool)
    p = np.column_stack([uv[:, 0] * size, (1 - uv[:, 1]) * size]) - 0.5
    for t in tris:
        a, b, c = p[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        x, y = np.meshgrid(np.arange(max(x0, 0), min(x1 + 1, size)), np.arange(max(y0, 0), min(y1 + 1, size)))
        w1 = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area
        w2 = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area
        w0 = 1 - w1 - w2
        ok = (w0 >= -1e-3) & (w1 >= -1e-3) & (w2 >= -1e-3)
        if ok.any():
            w = np.stack([w0[ok], w1[ok], w2[ok]], 1)
            out[y[ok], x[ok]] = w @ stack[t]
            hit[y[ok], x[ok]] = True
    split = np.cumsum([values[k].shape[1] for k in keys])[:-1]
    return dict(zip(keys, np.split(out, split, 2))), hit


def _hash(i, seed):
    n = i[..., 0] * 374761393 + i[..., 1] * 668265263 + i[..., 2] * 1274126177 + seed * 974711
    n = (n ^ (n >> 13)) * 1274126177
    return ((n ^ (n >> 16)) & 0xFFFFFF) / 0xFFFFFF


def noise(p, scale, seed=0):
    """Smooth random values, -1..1, in space; `scale` is the size of a blob in metres."""
    q = p / scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in range(8):
        d = np.array([c & 1, (c >> 1) & 1, c >> 2])
        out = out + _hash(i + d, seed) * np.prod(np.where(d, f, 1 - f), -1)
    return out * 2 - 1


def clouds(p, scale, octaves=3, seed=0):
    return sum(noise(p, scale / 2**k, seed + k) / 2**k for k in range(octaves)) / (2 - 2 ** (1 - octaves))


def near_line(p, points):
    """Distance to a line through points."""
    points = np.asarray(points)
    d = np.full(len(p), 9.0)
    for a, b in zip(points[:-1], points[1:]):
        ab = b - a
        t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        d = np.minimum(d, np.linalg.norm(p - a - t[:, None] * ab, axis=1))
    return d


def linear(c):
    c = np.asarray(c, float) / 255
    return np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def encoded(c):
    c = np.clip(c, 0, 1)
    return np.where(c < 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


class Painter:
    def __init__(self, v, rig, skin, look, size=SIZE, seed=1):
        from meshes import triangles

        self.v, self.rig, self.skin, self.look, self.size = v, rig, skin, look, size
        base = human.base()
        field = lambda name: np.linalg.norm(human.target(name), axis=1)
        full = lambda *names: sum(field(n) / field(n).max() for n in names)
        both = lambda name: full(name.replace('*', 'l'), name.replace('*', 'r'))
        # Soft masks from the shapes that move each part of the face.
        self.masks = {
            'lips': lips(),
            'nose': np.clip(full('nose/nose-point-width-incr') + 0.6 * full('nose/nose-nostrils-width-incr'), 0, 1),
            'cheek': np.clip(both('cheek/*-cheek-volume-incr') * 0.6 + both('cheek/*-cheek-bones-incr') * 0.6, 0, 1),
            'ear': np.clip(both('ears/*-ear-scale-incr'), 0, 1),
            'bag': np.clip(both('eyes/*-eye-bag-incr'), 0, 1),
            'lid': np.clip(both('eyes/*-eye-height2-incr') + both('eyes/*-eye-eyefold-up'), 0, 1),
            'laugh': np.clip(full('mouth/mouth-laugh-lines-in'), 0, 1),
            'chin': np.clip(full('chin/chin-prominent-incr'), 0, 1),
        }
        pairs, cf = skin.corners()
        tris = triangles(cf)
        kinds = {'head': 0, 'neck': 1, 'hand': 2, 'arm': 3, 'mouth': 4, 'eye': 5}
        part = np.zeros(len(skin.rest))
        for k, i in kinds.items():
            part[np.unique(skin.f[skin.kind == k])] = i
        data = {'p': skin.rest[pairs[:, 0]], 'n': skin.n[pairs[:, 0]], 'part': part[pairs[:, 0]][:, None], 'side': np.sign(skin.rest[pairs[:, 0], :1])}
        for k, m in self.masks.items():
            data[k] = skin.carry(m[:, None])[pairs[:, 0]]
        # Mirrored parts are painted from the left side only.
        x = skin.rest[pairs[:, 0], 0]
        mirrored = np.isin(part[pairs[:, 0]], (2, 3, 5))
        tris = tris[~(mirrored[tris].all(1) & (x[tris].mean(1) < 0))]
        layers, self.hit = raster(skin.uv[pairs[:, 1]], tris, data, size)
        self.at = np.nonzero(self.hit)
        self.p = layers['p'][self.at].astype(float)
        self.n = layers['n'][self.at].astype(float)
        self.part = np.round(layers['part'][self.at][:, 0]).astype(int)
        self.m = {k: layers[k][self.at][:, 0].astype(float) for k in self.masks}
        self.grid = layers['p']
        # Millimetres per pixel each way, for turning relief into slopes.
        self.eyes = [rig.rest('eyeL'), rig.rest('eyeR')]
        self.rng = np.random.default_rng(seed)
        self.seed = seed

    def picture(self, values):
        """Pixels back into a picture, with the colours spread past the edges of each part."""
        values = np.asarray(values, np.float32)
        out = np.zeros((self.size, self.size, values.shape[1]), np.float32)
        out[self.at] = values
        i = ndimage.distance_transform_edt(~self.hit, return_distances=False, return_indices=True)
        return out[i[0], i[1]]

    def lid_line(self):
        """Points along the edge of the upper and lower lids, from MakeHuman's lash strips."""
        b = human.base()
        lines = []
        for side, e in zip('lr', self.eyes):
            for k in (1, 2):
                q = b['quads'][b['group'] == b['groups'].index(f'helper-{side}-eyelashes-{k}')]
                edge = np.unique(np.sort(np.concatenate([q[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0)
                far = np.linalg.norm(self.v[edge] - e, axis=2).max(1)
                edge = edge[far < np.percentile(far, 30)]
                a, c = self.v[edge[:, 0]], self.v[edge[:, 1]]
                lines += [a + (c - a) * t for t in np.linspace(0, 1, 8)]
        return np.vstack(lines)

    def hairline(self, p):
        """Positive under the hair, in metres from its edge."""
        return self.look['hairline'](p, self)

    def paint(self):
        p, n, m, look = self.p, self.n, self.m, self.look
        face = self.part <= 1
        hand = (self.part == 2) | (self.part == 3)
        eye = self.eyes[0]
        ax = np.abs(p[:, 0])
        # Colour: a base tone moved by melanin (darker, browner) and blood (redder).
        tone = np.tile(linear(look['skin']), (len(p), 1))
        blood = 0.10 * clouds(p, 0.03, 4, 3) + 0.05 * clouds(p, 0.004, 2, 9)
        brown = 0.10 * clouds(p, 0.045, 4, 21) + 0.06 * clouds(p, 0.0022, 2, 31)
        cheeks = np.exp(-(((ax - 0.043) / 0.021) ** 2 + ((p[:, 1] - eye[1] + 0.036) / 0.02) ** 2)) * face * smooth(0.03, 0.09, p[:, 2])
        blood += face * (0.42 * m['nose'] + 0.5 * m['ear'] + 0.16 * m['chin'] + 0.12 * m['laugh']) + 0.4 * cheeks
        # Round the eyes the skin is thin and dark; the forehead is paler.
        socket = np.min([np.linalg.norm((p - e - [0, 0, 0.012]) * [1, 1.35, 0.7], axis=1) for e in self.eyes], 0)
        around = face * smooth(0.027, 0.012, socket)
        brown += look['circles'] * around + 0.25 * m['bag'] * face * look['circles']
        blood += 0.25 * around
        brown -= face * 0.08 * smooth(eye[1] + 0.02, eye[1] + 0.05, p[:, 1])
        brown += face * 0.10 * smooth(eye[1] - 0.085, eye[1] - 0.12, p[:, 1])
        # Knuckles and fingertips.
        tips = 0
        if hand.any():
            names = [f'fL{f}{i}' for f in range(5) for i in range(3)]
            joints = np.array([self.rig.rest(k) for k in names])
            ends = np.array([self.rig.tips[f'L{f}'] for f in range(5)])
            d = np.min([np.linalg.norm(p - j, axis=1) for j in joints[3:]], 0)
            back = self.back_of_hand()
            blood += hand * (0.35 * smooth(0.013, 0.006, d) * smooth(-0.2, 0.5, back) + 0.12 * smooth(0.0, -0.6, back))
            brown += hand * (0.28 * smooth(0.012, 0.005, d) * smooth(0, 0.6, back) - 0.30 * smooth(0.1, -0.5, back) * look['palm'])
            tip = np.min([np.linalg.norm(p - e, axis=1) for e in ends], 0)
            blood += hand * 0.35 * smooth(0.016, 0.004, tip) * smooth(0.3, -0.4, back)
            tips = tip
        red = np.array([0.02, -0.34, -0.30]) * look['blush']
        dark = np.array([-0.42, -0.52, -0.57])
        c = tone * np.exp(np.outer(blood, red) + np.outer(brown, dark))
        # A shadow of beard under the skin, even on a shaven face.
        beard = look['beard_area'](p, self) * face
        speck = self.dots(0.00052, 0.00017)
        shade = np.minimum(beard * look['stubble'] * (0.45 + 0.55 * speck), 1)
        c = c * (1 - shade[:, None] * np.array([0.62, 0.55, 0.46]))
        # Lips.
        l = smooth(0.2, 0.85, m['lips'] + 0.10 * clouds(p, 0.003, 2, 77)) * face
        lip = linear(look['lips']) * (1 + 0.10 * clouds(p, 0.0035, 2, 81))[:, None]
        c = c * (1 - 0.72 * l)[:, None] + lip * (0.72 * l)[:, None]
        # Where the lips meet, the nostrils, the edges of the lids and their inner corners.
        mouth = self.mouth_line()
        crease = smooth(0.0022, 0.0002, near_line(p, mouth)) * face
        c *= 1 - 0.55 * crease[:, None]
        lids = cKDTree(self.lid_line()).query(p)[0]
        lash = smooth(0.0030, 0.0008, lids) * face
        c *= 1 - lash[:, None] * np.array([0.62, 0.70, 0.72])
        for e in self.eyes:
            inner = np.linalg.norm(p - e - [-np.sign(e[0]) * 0.0135, -0.0015, 0.0085], axis=1)
            k = smooth(0.0042, 0.0016, inner)[:, None]
            c = c * (1 - 0.6 * k) + np.array([0.55, 0.20, 0.17]) * tone / tone.max(1, keepdims=True) * 0.6 * k
        nostril = face * smooth(-0.35, -0.9, n[:, 1]) * m['nose']
        c *= 1 - 0.25 * nostril[:, None]
        # MakeHuman's nostrils are shallow: the dark inside is painted. Its rings of points gather in the middle of each.
        hole = self.v[7141:7159].mean(0)
        d = (np.column_stack([ax, p[:, 1:]]) - hole) @ np.array([[0.92, 0.0, 0.38], [0.0, 1.0, 0.0], [-0.38, 0.0, 0.92]])
        hollow = smooth(1.25, 0.6, np.sqrt((d[:, 0] / 0.0034) ** 2 + (d[:, 1] / 0.005) ** 2 + (d[:, 2] / 0.0060) ** 2)) * face
        c *= 1 - hollow[:, None] * np.array([0.90, 0.95, 0.95])
        # Brows and scalp are shaded under the hair that grows there.
        brow = look['brow_area'](p, self) * face
        c = c * (1 - 0.74 * brow[:, None]) + linear(look['hair']) * 0.74 * brow[:, None]
        scalp = smooth(-0.003, 0.016, self.hairline(p) + 0.003 * clouds(p, 0.004, 2, 91)) * (self.part == 0)
        c = c * (1 - 0.95 * scalp[:, None]) + linear(look['hair']) * 0.3 * scalp[:, None]
        # Nails.
        nail = self.nails() * hand
        c = c * (1 - 0.6 * nail[:, None]) + np.minimum(tone * [1.12, 0.92, 0.88], 0.9) * 0.6 * nail[:, None]
        mouth_in = self.part == 4
        c[mouth_in] = [0.10, 0.02, 0.018]
        c[self.part == 5] = np.array([0.50, 0.17, 0.14]) * tone[self.part == 5] / tone.max()
        # Moles and freckles, a few.
        for q, r, k in self.spots():
            s = smooth(r, r * 0.35, np.linalg.norm(p - q, axis=1))[:, None]
            c *= 1 - s * k * np.array([0.6, 0.75, 0.8])

        # Relief in metres.
        pores = self.pores()
        h = -pores * (0.00013 * (1 - l) * face * (1 + 0.7 * m['nose']) + 0.00006 * hand)
        h += face * 0.000040 * clouds(p, 0.0016, 2, 5) + hand * 0.00003 * clouds(p, 0.0014, 2, 6)
        h += l * 0.00010 * np.abs(noise(p * [1, 0.18, 0.18], 0.0011, 12)) * -1
        h += face * 0.00016 * clouds(p, 0.012, 2, 15)
        h += -0.00010 * beard * look['stubble'] * speck
        fore = face * smooth(eye[1] + 0.026, eye[1] + 0.036, p[:, 1]) * smooth(0.05, 0.02, ax)
        y = p[:, 1] + 0.004 * clouds(p, 0.03, 2, 40)
        for k in range(3):
            h -= fore * look['lines'] * 0.00012 * np.exp(-(((y - eye[1] - 0.038 - 0.011 * k) / 0.0009) ** 2))
        h += hand * self.creases()
        h += nail * 0.0002
        rough = 0.455 + 0.05 * clouds(p, 0.01, 2, 60) + 0.06 * pores
        t = face * np.exp(-((ax / 0.026) ** 2)) * smooth(eye[1] - 0.02, eye[1] + 0.01, p[:, 1]) + 0.9 * m['nose'] * face
        rough -= 0.10 * np.clip(t, 0, 1) + 0.13 * l + 0.16 * nail + 0.18 * lash - 0.06 * hand
        rough += (0.75 - rough) * scalp
        thin = np.clip(0.25 + 0.6 * m['ear'] + 0.35 * m['nose'] + 0.2 * l + hand * 0.12, 0, 1)
        return c, h, np.clip(rough, 0.22, 1), thin

    def mouth_line(self):
        """Points where the lips meet."""
        lo = np.linalg.norm(human.target('mouth/mouth-lowerlip-volume-incr'), axis=1)
        b = human.base()
        out = []
        from skin import loop_from

        q = b['quads'][b['group'] == 0]
        near = {}
        for a in q.tolist():
            for c in range(4):
                near.setdefault(a[c], set()).update((a[c - 1], a[(c + 1) % 4]))
        a = 474
        side = max((w for w in near[a] if b['v'][w, 0] > 1e-4), key=lambda w: b['v'][w, 0] - abs(b['v'][w, 1] - b['v'][a, 1]) * 3)
        ring = np.array(loop_from(q, a, side))
        x = self.v[ring]
        order = np.linspace(x[:, 0].min(), x[:, 0].max(), 24)
        for k in order:
            i = np.argsort(np.abs(x[:, 0] - k))[:4]
            out.append(x[i].mean(0))
        return np.array(out)

    def back_of_hand(self):
        """1 on the back of the hand, -1 on the palm."""
        r = self.rig
        along = r.rest('fL20') - r.rest('handL')
        across = r.rest('fL10') - r.rest('fL40')
        up = np.cross(along, across)
        return self.n @ (up / np.linalg.norm(up)) * (-1 if self.look.get('flip') else 1)

    def nails(self):
        out = np.zeros(len(self.p))
        for f in range(5):
            a, b = self.rig.rest(f'fL{f}2'), self.rig.tips[f'L{f}']
            d = (b - a) / np.linalg.norm(b - a)
            t = (self.p - a) @ d / np.linalg.norm(b - a)
            up = self.finger_up(f)
            side = np.cross(d, up)
            x = (self.p - a) @ side
            r = np.linalg.norm(self.p - a - np.outer((self.p - a) @ d, d), axis=1)
            w = 0.0062 if f == 0 else 0.0046
            box = np.maximum(np.abs(t - 0.86) / 0.36, np.abs(x) / w)
            e = (np.abs((t - 0.86) / 0.36) ** 3 + np.abs(x / w) ** 3) ** (1 / 3)
            out = np.maximum(out, smooth(1.0, 0.86, e) * smooth(0.35, 0.6, self.n @ up) * (r < 0.02))
        return out

    def finger_up(self, f):
        r = self.rig
        a, b, c = r.rest(f'fL{f}0'), r.rest(f'fL{f}1'), r.rest(f'fL{f}2')
        along = r.rest('fL20') - r.rest('handL')
        across = r.rest('fL10') - r.rest('fL40')
        d = self.rig.tips[f'L{f}'] - c
        if f == 0:
            # The thumb's nail faces away from the fingers.
            up = -(r.rest('fL10') + r.rest('fL11')) / 2 + (b + c) / 2
            hand = np.cross(along, across)
            up = up / np.linalg.norm(up) + 0.55 * hand / np.linalg.norm(hand)
        else:
            up = np.cross(along, across)
        up = up - d * (up @ d) / (d @ d)
        return up / np.linalg.norm(up)

    def creases(self):
        """Folds across the finger joints and lines in the palm."""
        h = np.zeros(len(self.p))
        for f in range(5):
            for i in range(1, 3):
                a, b = self.rig.rest(f'fL{f}{i}'), self.rig.rest(f'fL{f}{i - 1}')
                d = (a - b) / np.linalg.norm(a - b)
                t = (self.p - a) @ d + 0.0009 * noise(self.p, 0.004, 70 + f)
                r = np.linalg.norm(self.p - a - np.outer((self.p - a) @ d, d), axis=1)
                on = smooth(0.014, 0.009, r) * smooth(0.007, 0.002, np.abs(t))
                h -= on * 0.00022 * np.abs(np.sin(t / 0.0021 * np.pi)) ** 0.6
        h += 0.00025 * clouds(self.p, 0.009, 2, 44) * smooth(0.2, 0.8, self.back_of_hand())
        return h

    def spots(self):
        eye = self.eyes[0]
        out = []
        for k in range(self.look['spots']):
            i = self.rng.integers(len(self.p))
            if self.part[i] <= 1 and self.p[i, 2] > 0.05:
                out.append((self.p[i], self.rng.uniform(0.0006, 0.0014), self.rng.uniform(0.15, 0.5)))
        return out

    def pores(self):
        """1 in the middle of a pore, 0 between them."""
        i = self.rng.choice(len(self.p), min(len(self.p), 400000), replace=False)
        q = self.p[i]
        # Thin the points out to a natural spacing.
        cell = np.floor((q + 5) / np.where(self.part[i] >= 2, 0.0012, 0.00085)[:, None]).astype(np.int64)
        _, first = np.unique(cell, axis=0, return_index=True)
        q = q[first]
        d, _ = cKDTree(q).query(self.p, 1, workers=-1)
        return np.exp(-((d / 0.00026) ** 2))

    def dots(self, spacing, radius):
        """Cut hairs showing at the skin."""
        i = self.rng.choice(len(self.p), min(len(self.p), 900000), replace=False)
        q = self.p[i]
        _, first = np.unique(np.floor((q + 5) / spacing).astype(np.int64), axis=0, return_index=True)
        d, _ = cKDTree(q[first]).query(self.p, 1, workers=-1)
        return np.exp(-((d / radius) ** 2))

    def slopes(self, h):
        """Relief as a normal map."""
        img = np.zeros((self.size, self.size), np.float64)
        img[self.at] = h
        i = ndimage.distance_transform_edt(~self.hit, return_distances=False, return_indices=True)
        img = img[i[0], i[1]]
        g = self.grid.astype(float)
        px = np.linalg.norm(np.gradient(g, axis=1), axis=2)
        py = np.linalg.norm(np.gradient(g, axis=0), axis=2)
        inside = ndimage.binary_erosion(self.hit, iterations=2)
        med = np.median(px[inside])
        px = np.where(inside, np.clip(px, med * 0.05, med * 20), med)
        py = np.where(inside, np.clip(py, med * 0.05, med * 20), med)
        px, py = ndimage.uniform_filter(px, 5), ndimage.uniform_filter(py, 5)
        dx, dy = np.gradient(img, axis=1) / px, np.gradient(img, axis=0) / py
        dx, dy = np.where(inside, dx, 0), np.where(inside, dy, 0)
        nrm = np.dstack([-dx, dy, np.ones_like(dx)])
        nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
        return nrm * 0.5 + 0.5
