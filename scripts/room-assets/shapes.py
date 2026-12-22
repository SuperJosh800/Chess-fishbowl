"""Joinery: sweeps, lofts and bevelled blocks, all y up and in metres, as plain arrays.

A shape is (vertices, normals, triangles). Rounded edges carry exact normals, flats stay flat.
"""

import numpy as np

from pieces import curve, normals_of, thin


def outline(width, depth, corner, step=10):
    """A rounded rectangle, anticlockwise seen from above: points and outward directions."""
    n = max(2, int(90 / step) + 1)
    pts, out = [], []
    for k, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for a in np.radians(np.linspace(k * 90, k * 90 + 90, n)):
            pts.append((sx * (width / 2 - corner) + np.cos(a) * corner, sz * (depth / 2 - corner) + np.sin(a) * corner))
            out.append((np.cos(a), np.sin(a)))
    return np.array(pts), np.array(out)


def sweep(width, depth, corner, profile, gap=0.00004, bend=16, step=10, cap=True):
    """Runs an edge profile round a rounded rectangle and closes the top.

    `profile` is (inset, height, fillet) from the bottom edge to the top edge, in millimetres.
    """
    p = curve([('p', -i, y, f) for i, y, f in profile])
    n = normals_of(p)
    p, n = thin(p, n, gap * 1000, bend)
    p = p / 1000
    ring, out = outline(width, depth, corner, step)
    m = len(ring)
    v, nn, f = [], [], []
    for (o, y), (no, ny) in zip(p, n):
        v.append(np.column_stack([ring[:, 0] + out[:, 0] * o, np.full(m, y), ring[:, 1] + out[:, 1] * o]))
        nn.append(np.column_stack([out[:, 0] * no, np.full(m, ny), out[:, 1] * no]))
    for i in range(len(p) - 1):
        for j in range(m):
            a, b, c, d = i * m + j, i * m + (j + 1) % m, (i + 1) * m + j, (i + 1) * m + (j + 1) % m
            f += [(a, c, b), (b, c, d)]
    v, nn = np.concatenate(v), np.concatenate(nn)
    if cap:
        at = len(v)
        top = v[-m:]
        v = np.vstack([v, top, [[0, top[0, 1], 0]]])
        nn = np.vstack([nn, np.tile([0, 1.0, 0], (m + 1, 1))])
        f += [(at + (j + 1) % m, at + j, at + m) for j in range(m)]
    f = np.array(f)
    nn = nn / np.maximum(np.linalg.norm(nn, axis=1), 1e-9)[:, None]
    return v, nn, facing(v, nn, f)


def facing(v, n, f):
    """Winds every triangle the way its normals point, and drops empty ones."""
    face = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    size = np.linalg.norm(face, axis=1)
    wrong = (face * n[f].sum(1)).sum(1) < 0
    f = np.where(wrong[:, None], f[:, ::-1], f)
    return f[size > 1e-12]


def block(x0, x1, y0, y1, z0, z1, bevel=0.002, sides='all'):
    """A box with chamfered, softly shaded edges. `sides` leaves out faces nobody sees, e.g. '-x'."""
    v, n, f = [], [], []
    lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float)
    b = min(bevel, *(0.49 * (hi - lo)))
    drop = set() if sides == 'all' else set(sides.split())
    def quad(ps, ns):
        at = len(v)
        v.extend(ps), n.extend(ns)
        f.extend([(at, at + 1, at + 2), (at, at + 2, at + 3)])
    E = np.eye(3)
    for a in range(3):
        for s in (-1, 1):
            if f"{'-' if s < 0 else '+'}{'xyz'[a]}" in drop:
                continue
            u, w = (a + 1) % 3, (a + 2) % 3
            ps = []
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3)
                p[a] = (hi if s > 0 else lo)[a]
                p[u] = hi[u] - b if i > 0 else lo[u] + b
                p[w] = hi[w] - b if j > 0 else lo[w] + b
                ps.append(p)
            quad(ps, [E[a] * s] * 4)
    # Edges: strips whose shading runs from one face to the next.
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3
        for i in (-1, 1):
            for j in (-1, 1):
                if f"{'-' if i < 0 else '+'}{'xyz'[u]}" in drop or f"{'-' if j < 0 else '+'}{'xyz'[w]}" in drop:
                    continue
                p = np.zeros((4, 3))
                p[:, a] = [lo[a] + b, hi[a] - b, hi[a] - b, lo[a] + b]
                eu, ew = (hi if i > 0 else lo)[u], (hi if j > 0 else lo)[w]
                p[:, u] = [eu, eu, eu - i * b, eu - i * b]
                p[:, w] = [ew - j * b, ew - j * b, ew, ew]
                quad(list(p), [E[u] * i, E[u] * i, E[w] * j, E[w] * j])
    for i in (-1, 1):
        for j in (-1, 1):
            for k in (-1, 1):
                if any(f"{'-' if s < 0 else '+'}{c}" in drop for s, c in zip((i, j, k), 'xyz')):
                    continue
                e = np.where([i > 0, j > 0, k > 0], hi, lo)
                s = np.array([i, j, k])
                at = len(v)
                for a in range(3):
                    p = e - s * b
                    p[a] = e[a]
                    v.append(p), n.append(E[a] * s[a])
                f.append((at, at + 1, at + 2))
    v, n, f = np.array(v), np.array(n, float), np.array(f)
    return v, n, facing(v, n, f)


def loft(sections, corner=0.3, step=15):
    """Square-ish rods: each section is (x, y, z, half width, half depth); the ends stay open."""
    v, n, f = [], [], []
    m = None
    for x, y, z, hw, hd in sections:
        ring, out = outline(2 * hw, 2 * hd, corner * min(hw, hd), step)
        m = len(ring)
        v.append(np.column_stack([ring[:, 0] + x, np.full(m, y), ring[:, 1] + z]))
        n.append(np.column_stack([out[:, 0], np.zeros(m), out[:, 1]]))
    for i in range(len(sections) - 1):
        for j in range(m):
            a, b, c, d = i * m + j, i * m + (j + 1) % m, (i + 1) * m + j, (i + 1) * m + (j + 1) % m
            f += [(a, c, b), (b, c, d)]
    v, n, f = np.concatenate(v), np.concatenate(n), np.array(f)
    return v, n, facing(v, n, f)


def turned(profile, around=32, gap=0.02, bend=20):
    """A lathe shape from (radius, height, fillet) in millimetres."""
    from pieces import lathe

    p = curve([('p', *q) if len(q) < 5 else ('c', *q) for q in profile])
    v, n, f = lathe(*thin(p, normals_of(p), gap, bend), around)
    return v / 1000, n, f


def move(shape, x=0, y=0, z=0, turn=0.0, tip=0.0, roll=0.0):
    """Turns about y, tips about x, rolls about z (degrees), then moves."""
    v, n, f = shape
    def r(a, i, j):
        m = np.eye(3)
        c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
        m[i, i] = m[j, j] = c
        m[i, j], m[j, i] = -s, s
        return m
    m = r(-turn, 0, 2) @ r(tip, 1, 2) @ r(roll, 0, 1)
    return v @ m.T + [x, y, z], n @ m.T, f


def join(shapes):
    v, n, f, at = [], [], [], 0
    for a, b, c in shapes:
        v.append(a), n.append(b), f.append(np.asarray(c) + at)
        at += len(a)
    return np.concatenate(v), np.concatenate(n), np.concatenate(f)
