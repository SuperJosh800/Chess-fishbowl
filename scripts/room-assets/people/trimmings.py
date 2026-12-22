"""What a tailor sews onto the shells: lapels, collars, cuffs, pockets and buttons, built in the rest pose."""

import numpy as np

import human
from meshes import Surface, normals, quads
from pose import unit
from tailor import Cloth, line, smooth


def grid(p, closed=False, flip=False):
    """Points (rows, columns, 3) as a mesh."""
    r, c, _ = p.shape
    i, j = np.meshgrid(np.arange(r - 1), np.arange(c if closed else c - 1), indexing='ij')
    a, b = i * c + j, i * c + (j + 1) % c
    f = np.stack([a, b, b + c, a + c], -1).reshape(-1, 4)
    return p.reshape(-1, 3).copy(), f[:, ::-1] if flip else f


def join(parts):
    v, f, n = [], [], 0
    for a, b in parts:
        b = quads(b)
        v.append(a)
        f.append(np.where(b >= 0, b + n, -1))
        n += len(a)
    return np.vstack(v), np.vstack(f)


def mirror(part):
    v, f = part
    q = quads(f)
    t = q[:, 3] < 0
    g = q[:, ::-1].copy()
    g[t] = np.column_stack([q[t][:, [2, 1, 0]], np.full(t.sum(), -1)])
    return v * [-1, 1, 1], g


def outward(part, away):
    """Turns a part's faces so that they look away from a point."""
    v, f = part
    n = normals(v, f)
    if ((v - away) * n).sum() < 0:
        q = quads(f)
        t = q[:, 3] < 0
        g = q[:, ::-1].copy()
        g[t] = np.column_stack([q[t][:, [2, 1, 0]], np.full(t.sum(), -1)])
        return v, g
    return part


def disc(radius, height, holes=True, sides=16):
    """A button with a raised rim, facing +z."""
    rows = [(0.0, 0.55), (0.6, 0.58), (0.78, 0.95), (0.93, 0.95), (1.0, 0.0)]
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    p = np.array([[[max(r, 0.002) * radius * np.cos(t), max(r, 0.002) * radius * np.sin(t), h * height] for t in a] for r, h in rows])
    return grid(p, closed=True, flip=True)


def at(part, place, normal, up=(0, 1, 0)):
    z = unit(normal)
    x = unit(np.cross(up, z))
    return part[0] @ np.stack([x, np.cross(z, x), z]) + place, part[1]


def evened(p, rounds=14):
    """Smooths a line of points; its far end lies on the middle plane, where it meets its mirror image."""
    p = np.asarray(p, float).copy()
    for _ in range(rounds):
        q = np.vstack([p, p[-2] * [-1, 1, 1]])
        p[1:] = 0.5 * p[1:] + 0.25 * (q[:-2] + q[2:])
    p[-1, 0] = 0
    return p


class Trimmer:
    def __init__(self, tailor, shell):
        self.t, self.shell = tailor, shell
        self.on = Surface(shell.v, shell.f)
        self.s = tailor.scale
        self.mid = np.array([0, shell.v[:, 1].mean(), 0])

    def front(self, x, y, lift=0.0):
        """Point of the shell's front below (x, y), looking from the front."""
        from mathutils import Vector

        x, y, lift = np.broadcast_arrays(np.asarray(x, float), y, lift)
        out = np.empty((*x.shape, 3))
        for i in np.ndindex(x.shape):
            hit, _, k, _ = self.on.tree.ray_cast(Vector((x[i], y[i], 1.0)), Vector((0, 0, -1)))
            if hit is None:
                c, _, k, _ = self.on.tree.find_nearest(Vector((x[i], y[i], 0.13)))
                hit = Vector((x[i], y[i], c.z))
                n = self.on.n[self.on.t[k]].mean(0)
            else:
                n = self.on.n[self.on.t[k]].mean(0)
            out[i] = np.array(hit) + unit(n) * lift[i]
        return out

    def off(self, p, gap):
        """Pushes points out until they clear the shell."""
        shape = p.shape
        q = p.reshape(-1, 3).copy()
        g = np.broadcast_to(gap, shape[:-1]).ravel()
        for _ in range(3):
            near, out, d = self.on.nearest(q)
            # Only where there is cloth close by; past its edge there is nothing to lie on.
            low = (d < g) & (np.linalg.norm(q - near, axis=1) < 0.014)
            q[low] += out[low] * (g - d)[low][:, None]
        return q.reshape(shape)

    def lapel(self):
        """The turned-back front, left side: from the button up to the gorge seam."""
        s, t = self.s, self.t
        yb, ny = t.button, t.y['neck']
        self.seam = S, T = np.array([0.0745 * s, ny - 0.062 * s]), np.array([0.131 * s, ny - 0.114 * s])
        rows = np.concatenate([np.linspace(yb + 0.004, T[1], 34), np.linspace(T[1], S[1], 12)[1:]])
        edge = t.edge(rows)
        up = np.clip((rows - yb) / (T[1] - yb), 0, 1)
        width = np.where(rows <= T[1], (T[0] - t.edge(T[1])) * (up**0.82 + 0.05 * np.sin(np.pi * up) ** 2), S[0] + (T[0] - S[0]) * (S[1] - rows) / (S[1] - T[1]) - edge)
        across = np.array([0, 0.0, 0.03, 0.09, 0.2, 0.34, 0.5, 0.66, 0.8, 0.91, 0.975, 1.0, 1.0])
        roll = 0.0055 - 0.002 * up
        # Under the edge, round the roll, flat on the chest, and down at the outer edge.
        lift = np.stack([np.full(len(rows), -0.002), roll * 0.5, roll * 1.25, roll * 1.5, roll * 1.2, 0.0045 + 0 * up, 0.004 + 0 * up, 0.004 + 0 * up, 0.004 + 0 * up, 0.0042 + 0 * up, 0.004 + 0 * up, 0.0026 + 0 * up, 0.0002 + 0 * up], 1)
        x = edge[:, None] + across * np.maximum(width, 0.0004)[:, None]
        x[:, 1] -= roll * 0.55
        x[:, 2] -= roll * 0.3
        # The part that rolls round the edge has no cloth behind it: measure at the edge, then step aside.
        safe = np.maximum(x, edge[:, None] + 0.0015)
        p = self.front(safe, np.broadcast_to(rows[:, None], x.shape), lift)
        p[..., 0] += x - safe
        return outward(grid(p), self.mid)

    def leaf(self, columns, inner, fold, outer, gap, thick, notch=None, rows=11, stand=4, bulge=0.004):
        """A collar on the wearer's left half, from the front to the middle of the back.

        inner, fold and outer are points per column: the hidden foot of the stand, the fold at the top, the free edge.
        """
        inner, fold, outer = (evened(c) for c in (inner, fold, outer))
        out = []
        for i in range(columns):
            a = [inner[i] + (fold[i] - inner[i]) * k for k in np.linspace(0, 1, stand, endpoint=False)]
            path = [fold[i], outer[i]] if notch is None or notch[i] is None else [fold[i], notch[i], outer[i]]
            seg = np.array(path)
            length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(seg, axis=0), axis=1))]
            u = np.linspace(0, 1, rows) ** 0.9 * length[-1]
            b = np.column_stack([np.interp(u, length, seg[:, k]) for k in range(3)])
            out.append(np.vstack([a, b, b[-1:]]))
        p = np.array(out)
        k = np.linspace(0, 1, rows)
        g = np.r_[np.full(stand, -1.0), gap + thick + bulge * np.sin(np.pi * np.clip(k * 1.4, 0, 1)) * 0.5, gap - 0.0005]
        g[stand] = -1
        p[:, stand:] = self.off(p[:, stand:], np.broadcast_to(g[stand:], p[:, stand:].shape[:2]))
        # Even out what clearing the cloth below has dented, along the collar's length.
        keep = 1 if notch is None else 5
        for _ in range(10):
            q = np.concatenate([p, p[-2:-1] * [-1, 1, 1]])
            p[keep:] = 0.5 * p[keep:] + 0.25 * (q[keep - 1 : -2] + q[keep + 1 :])
        p[-1, :, 0] = 0
        # Round the fold.
        for _ in range(2):
            m = p[:, stand - 1 : stand + 2].copy()
            p[:, stand] = 0.5 * m[:, 1] + 0.25 * (m[:, 0] + m[:, 2])
        return p

    def ring(self, angle, height, gap):
        """Point beside the neck: angle from the front, height along its middle line, distance off the skin."""
        o, d = self.t.neck_axis()
        side = np.array([1.0, 0, 0])
        ahead = unit(np.cross(side, d))
        way = side * np.sin(angle) + ahead * np.cos(angle)
        base = o + d * height
        hit = self.t.body.tree.ray_cast((base + way * 0.2).tolist(), (-way).tolist(), 0.2)[0]
        r = 0.055 if hit is None else (np.array(hit) - base) @ way
        return base + way * (r + gap)

    def collar(self):
        """The jacket's collar: rises behind the neck, folds over, and meets the lapel in a notch."""
        s = self.s
        S, T = self.seam
        g = S + (T - S) * 0.44
        corner = g + np.array([0.0235, 0.027]) * s
        n = 34
        u = np.linspace(0, 1, n)
        front = self.front(np.array([S[0] - 0.001, g[0], corner[0]]), np.array([S[1] - 0.001, g[1], corner[1]]), 0.0045)
        inner, fold, outer, notch = [], [], [], []
        for i, k in enumerate(u):
            a = 0.62 + (np.pi - 0.62) * k
            e = smooth(0, 0.42, k)
            h = 0.012 + 0.024 * smooth(0.05, 0.75, k)
            top = self.ring(a, h * s, 0.0165)
            f = front[0] * (1 - e) + top * e
            fold.append(f)
            inner.append(f + [0, -0.02, 0] + 0.002 * unit(f - self.t.rig.rest('neck')))
            far = f + unit((top - self.t.rig.rest('neck')) * [1, 0, 1]) * 0.045 * s - [0, (0.026 + 0.022 * smooth(0.35, 0.9, k)) * s, 0]
            near, out_, _ = self.on.nearest(far[None])
            c = smooth(0, 0.34, k)
            q = front[2] * (1 - c) + (near[0] + out_[0] * 0.003) * c
            outer.append(q)
            m = max(0, 1 - i / 4)
            notch.append(front[1] * m + (f + (q - f) * 0.5) * (1 - m) if m > 0 else None)
        p = self.leaf(n, np.array(inner), np.array(fold), np.array(outer), 0.0008, 0.0042, notch)
        return outward(self.close(p), self.mid)

    def shirt_collar(self):
        """An open shirt collar: a band round the neck whose leaves fall over it, points spread on the chest."""
        s, t = self.s, self.t
        ny = t.y['neck']
        tip = np.array([0.053 * s, ny - 0.098 * s])
        base = np.array([0.0175 * s, ny - 0.052 * s])
        n = 34
        front = self.front(np.array([base[0], tip[0]]), np.array([base[1], tip[1]]), np.array([0.005, 0.0035]))
        inner, fold, outer = [], [], []
        for k in np.linspace(0, 1, n):
            a = 0.36 + (np.pi - 0.36) * k
            h = (0.006 + 0.046 * smooth(0, 0.7, k)) * s
            e = smooth(-0.05, 0.42, k)
            f = front[0] * (1 - e) + self.ring(a, h, 0.0065) * e
            f = f 
            fold.append(f)
            low = self.ring(a, h - 0.036 * s, 0.0045)
            inner.append((f + [0.002, -0.02, -0.004]) * (1 - e) + low * e)
            way = unit((f - t.rig.rest('neck')) * [1, 0, 1])
            far = f + way * 0.012 * s - np.array([0, 0.046 * s, 0])
            c = smooth(0, 0.32, k)
            side = tip + (np.array([0.092 * s, ny - 0.03 * s]) - tip) * smooth(0, 0.3, k)
            q = self.front(side[0], side[1], 0.004) * (1 - c) + far * c
            outer.append(q)
        p = self.leaf(n, np.array(inner), np.array(fold), np.array(outer), 0.0012, 0.0016, None, 11, 5, 0.006)
        return outward(self.close(p), self.mid)

    def placket(self):
        """The strip down the shirt front that carries the buttons."""
        s, t = self.s, self.t
        y = np.linspace(t.button - 0.05, t.y['neck'] - 0.075 * s, 30)
        x = np.array([-0.0155, -0.0155, -0.0135, 0, 0.0135, 0.0155, 0.0155]) * s
        lift = np.array([0, 0.0012, 0.0016, 0.0017, 0.0016, 0.0012, 0])
        gx, gy = np.meshgrid(x, y)
        return outward(grid(self.front(gx, gy, np.broadcast_to(lift, gx.shape))), self.mid)

    def cuff(self, side):
        """The shirt cuff: a stiff tube round the wrist that shows a finger's breadth beyond the sleeve."""
        rig = self.t.rig
        a, b = rig.rest(f'fore{side}'), rig.rest(f'hand{side}')
        d = unit(b - a)
        x = unit(np.cross(d, [0, 1.0, 0]))
        y = np.cross(d, x)
        ring = np.linspace(0, 2 * np.pi, 40, endpoint=False)
        rows = []
        for share, gap in ((0.8, 0.005), (0.88, 0.0055), (0.95, 0.0055), (1.0, 0.0055), (1.018, 0.0056), (1.0235, 0.0052), (1.0245, 0.0044), (1.0235, 0.0036), (1.015, 0.0032), (0.98, 0.003), (0.92, 0.002)):
            base = a + (b - a) * share
            row = []
            for q in ring:
                way = x * np.cos(q) + y * np.sin(q)
                hit = self.t.body.tree.ray_cast((base + way * 0.12).tolist(), (-way).tolist(), 0.12)[0]
                row.append(0.027 if hit is None else (np.array(hit) - base) @ way)
            r = np.array(row)
            r = np.fft.irfft(np.fft.rfft(r) * (np.arange(21) < 4), 40)
            rows.append([base + (x * np.cos(q) + y * np.sin(q)) * (m + gap) for q, m in zip(ring, r)])
        v, f = grid(np.array(rows), closed=True)
        n = normals(v, f)[:40]
        if ((v[:40] - v[:40].mean(0)) * n).sum() < 0:
            f = f[:, ::-1]
        return v, f

    def close(self, p, end=0.0):
        """Joins a left half to its mirror image at the middle of the back, and turns the front edge in."""
        q = p.copy()
        q[-1, :, 0] = 0
        edge = q[:1] - 0.0035 * normals(*grid(q))[: q.shape[1]][None]
        q = np.vstack([edge, q])
        whole = np.vstack([q, (q[:-1] * [-1, 1, 1])[::-1]])
        return grid(whole)

    def pocket(self, x, y, w, h, tilt=0.0, lift=0.003):
        """A flap or welt lying on the cloth."""
        a = np.linspace(-0.5, 0.5, 9)
        b = np.linspace(-0.5, 0.5, 5)
        gx = np.r_[a[0], a, a[-1]]
        gy = np.r_[b[0], b, b[-1]]
        px, py = np.meshgrid(gx * w, gy * h)
        up = np.full(px.shape, lift)
        up[0] = up[-1] = 0
        up[:, 0] = up[:, -1] = 0
        c, k = np.cos(tilt), np.sin(tilt)
        p = np.stack([x + px * c - py * k, y + px * k + py * c, np.zeros_like(px)], -1)
        # From the side as well as the front: start outside and fall onto the nearest cloth.
        base = self.front(p[..., 0], p[..., 1])
        return outward(grid(self.off(base, up) if lift else base), self.mid)

    def button(self, x, y, radius, lift=0.002):
        p = self.front(np.array(x), np.array(y), 0.0)
        _, n, _ = self.on.nearest(p[None])
        return at(disc(radius, 0.0032), p + n[0] * lift, n[0])

    def sleeve_buttons(self, side, count=3):
        rig = self.t.rig
        a, b = rig.rest(f'fore{side}'), rig.rest(f'hand{side}')
        d = unit(b - a)
        k = 1 if side == 'L' else -1
        # The outside back seam: away from the thumb.
        thumb = rig.rest(f'f{side}00') - b
        away = -unit(thumb - d * (thumb @ d))
        back = np.cross(d, away) * k
        way = unit(away * 0.75 + back * 0.65)
        out = []
        for i in range(count):
            p = a + (b - a) * (0.925 - i * 0.062) + way * 0.06
            hit = self.on.tree.ray_cast(p.tolist(), (-way).tolist())
            if hit[0] is None:
                continue
            n = self.on.n[self.on.t[hit[2]]].mean(0)
            out.append(at(disc(0.0068, 0.0028, sides=14), np.array(hit[0]) + unit(n) * 0.0008, n, d))
        return join(out)


class Wrap:
    """Carries sewn-on parts along when the cloth under them moves, turning them with it."""

    def __init__(self, base, f, points, near=10):
        from scipy.spatial import cKDTree
        from meshes import neighbours

        self.base = base
        tree = cKDTree(base)
        d, self.i = tree.query(points, near)
        w = np.exp(-((d / (d[:, 3:4] + 0.004)) ** 2))
        self.w = w / w.sum(1, keepdims=True)
        self.points = points
        a = neighbours(f, len(base))
        self.a = ((a > 0).astype(float) @ (a > 0).astype(float) > 0).astype(float).tocsr()
        self.count = np.asarray(self.a.sum(1)).ravel()

    def turns(self, x):
        """Best turn of the cloth around every point."""
        p, q, a, c = self.base, x, self.a, self.count[:, None, None]
        cp, cq = (a @ p) / self.count[:, None], (a @ q) / self.count[:, None]
        pq = np.einsum('ni,nj->nij', p, q).reshape(len(p), 9)
        m = (a @ pq).reshape(-1, 3, 3) / c - np.einsum('ni,nj->nij', cp, cq)
        u, _, vt = np.linalg.svd(m)
        d = np.sign(np.linalg.det(np.einsum('nij,njk->nik', u, vt)))
        u[:, :, 2] *= d[:, None]
        return np.einsum('nij,njk->nik', u, vt).transpose(0, 2, 1)

    def __call__(self, x):
        r = self.turns(x)
        away = self.points[:, None] - self.base[self.i]
        moved = x[self.i] + np.einsum('nkij,nkj->nki', r[self.i], away)
        return (moved * self.w[..., None]).sum(1)
