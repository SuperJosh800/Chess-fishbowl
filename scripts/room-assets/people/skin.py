"""The skin that shows: head, neck and hands, cut from the body, with room for detail where the eye goes."""

import numpy as np

import human
from meshes import compact, edges_of, halve, normals, subdivide
from tailor import smooth

HAND_BOX = (0.005, 0.375, 0.07, 0.445)
ARM_BOX = (0.385, 0.465, 0.2, 0.445)
MOUTH_BOX = (0.385, 0.465, 0.07, 0.19)
EYE_BOX = (0.385, 0.465, 0.005, 0.06)
NECK_BOX = (0.475, 0.995, 0.01, 0.445)
HEAD_BOX = (0.004, 0.996, 0.455, 0.996)


def _stretch(density, lo=0.0, hi=1.0):
    x = np.linspace(lo, hi, 2001)
    c = np.concatenate([[0], np.cumsum((density(x)[1:] + density(x)[:-1]) / 2)])
    c /= c[-1]
    return lambda t: np.interp(t, x, c)


def _fit(uv, box, target):
    x0, x1, y0, y1 = box
    u0, u1, v0, v1 = target
    return np.column_stack([u0 + (uv[:, 0] - x0) / (x1 - x0) * (u1 - u0), v0 + (uv[:, 1] - y0) / (y1 - y0) * (v1 - v0)])


# Along the face from crown to chin, and from ear to ear: most of the picture goes to eyes, nose and mouth.
_down = _stretch(lambda t: 0.3 + 1.5 * np.exp(-(((t - 0.68) / 0.2) ** 2)))
_across = lambda t: np.sign(t) * 2.4 * np.abs(t) / (1 + 1.4 * np.abs(t))


def atlas(uv, kind):
    """Our own place in the picture for MakeHuman's texture coordinates, by the part of the body."""
    if kind == 'head':
        p = np.clip((uv[:, 1] - 0.4836) / 0.34, -1, 1)
        q = np.clip((uv[:, 0] - 0.636) / 0.362, 0, 1)
        return _fit(np.column_stack([_across(p), _down(q)]), (-1, 1, 0, 1), (HEAD_BOX[0], HEAD_BOX[1], HEAD_BOX[3], HEAD_BOX[2]))
    x, y = uv[:, 0] * 1400, (1 - uv[:, 1]) * 1400
    if kind == 'hand':
        x = np.where(x > 787, 1576 - x, x)
        return _fit(np.column_stack([x, y]), (500, 781, 1118, 1392), HAND_BOX)
    if kind == 'arm':
        x = np.where(x > 700, 1065 - x, x)
        return _fit(np.column_stack([x, y]), (5, 125, 190, 300), ARM_BOX)
    if kind == 'mouth':
        return _fit(np.column_stack([x, y]), (1052, 1302, 1200, 1390), MOUTH_BOX)
    if kind == 'eye':
        x = np.where(x > 113, 226 - x, x)
        return _fit(np.column_stack([x, y]), (8, 113, 505, 640), EYE_BOX)
    return _fit(np.column_stack([x, y]), (365, 700, 30, 310), NECK_BOX)


class Skin:
    def __init__(self, v, rig, tailor):
        b = human.base()
        body = np.nonzero(b['group'] == 0)[0]
        q, uvq = b['quads'][body], b['uvq'][body]
        x, y = b['uv'][uvq].mean(1).T
        x, y = x * 1400, (1 - y) * 1400
        w = b['w']
        c = v[q].mean(1)
        ny = rig.rest('neck')[1]
        fore = np.maximum(tailor.along_arm(c, 'L') * (c[:, 0] > 0), tailor.along_arm(c, 'R') * (c[:, 0] < 0))
        kind = np.full(len(q), '', dtype=object)
        kind[(x > 880) & (y > 240) & (y < 1200)] = 'head'
        kind[(x > 495) & (x < 1080) & (y > 1110)] = 'hand'
        heads = w[q][..., human.ID['head']].mean(1) > 0.5
        kind[(x > 1050) & (y > 1200) & heads] = 'mouth'
        # The hollows behind the lids: only their fronts ever show, in the corners of the eyes.
        kind[(x < 220) & (y > 500) & (y < 645) & heads] = 'eye'
        torso = (y < 320) & (x > 365) & (x < 700)
        kind[torso & (c[:, 1] > ny - 0.11) & (np.abs(c[:, 0]) < 0.085)] = 'neck'
        kind[((x < 125) | (x > 940)) & (y < 320) & (y > 185) & (fore > 0.72) & (np.abs(c[:, 0]) > 0.25)] = 'arm'
        keep = kind != ''
        f, uf, kind = q[keep], uvq[keep], kind[keep]
        # One copy of each texture point per part.
        uv = np.zeros((0, 2))
        out = np.empty_like(uf)
        for k in ('head', 'hand', 'neck', 'arm', 'mouth', 'eye'):
            m = kind == k
            ids, inv = np.unique(uf[m], return_inverse=True)
            out[m] = inv.reshape(-1, 4) + len(uv)
            uv = np.vstack([uv, atlas(b['uv'][ids], k)])
        f, used = compact(f)
        self.used, self.f0 = used, f
        s1, f1 = subdivide(f, len(used))
        u1, uf1 = halve(out, len(uv))
        self.lift = s1
        self.rest = s1 @ v[used]
        self.w = np.asarray(s1 @ w[used])
        self.f, self.uvf, self.uv = f1, uf1, u1 @ uv
        self.kind = np.repeat(kind, 4)
        self.n = normals(self.rest, f1)

    def carry(self, offsets):
        """Offsets given for every point of the whole body, at the finer points of the skin."""
        return self.lift @ offsets[self.used]

    def corners(self):
        """Points split where the picture has a seam: (point, texture point) pairs and faces between them."""
        pairs, inv = np.unique(np.stack([self.f.ravel(), self.uvf.ravel()], 1), axis=0, return_inverse=True)
        return pairs, inv.reshape(-1, 4)


def loop_from(f, a, b):
    """Follows a line of edges through four-way points until it closes."""
    near, faces = {}, {}
    for k, q in enumerate(f.tolist()):
        for c in range(4):
            near.setdefault(q[c], set()).update((q[c - 1], q[(c + 1) % 4]))
            faces.setdefault(q[c], []).append(q)
    out = [a, b]
    while len(out) < 400:
        p, c = out[-2:]
        beside = {w for q in faces[c] if p in q for w in q}
        ahead = [w for w in near[c] if w not in beside]
        if len(near[c]) != 4 or len(ahead) != 1:
            return out
        if ahead[0] == a:
            return out
        out.append(ahead[0])
    return out


def lips():
    """0..1 on the red of the lips, for every point of the base body. The rings of points round the mouth are MakeHuman's."""
    b = human.base()
    q = b['quads'][b['group'] == 0]
    v = b['v']
    m = np.zeros(len(v))
    near = {}
    for a in q.tolist():
        for c in range(4):
            near.setdefault(a[c], set()).update((a[c - 1], a[(c + 1) % 4]))
    for a in (466, 467, 509, 468, 474):
        side = max((w for w in near[a] if v[w, 0] > 1e-4), key=lambda w: v[w, 0] - abs(v[w, 1] - v[a, 1]) * 3)
        m[loop_from(q, a, side)] = 1
    return m
