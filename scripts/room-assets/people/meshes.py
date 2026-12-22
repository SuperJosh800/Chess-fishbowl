"""Mesh tools: smooth subdivision that carries any data along, clean cuts, offsets and relaxing."""

import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree


def edges_of(f):
    """Unique edges, and for every face corner the edge that starts there. Faces are quads; -1 marks a triangle."""
    n = np.where(f >= 0, 1, 0).sum(1)
    a, b, face = [], [], []
    for k in range(4):
        ok = k < n
        nxt = np.where(k + 1 < n, k + 1, 0)
        a.append(np.where(ok, f[:, k], -1))
        b.append(np.where(ok, f[np.arange(len(f)), nxt], -1))
    a, b = np.stack(a, 1), np.stack(b, 1)
    lo, hi = np.minimum(a, b), np.maximum(a, b)
    ok = a >= 0
    keys = np.stack([lo[ok], hi[ok]], 1)
    e, inv = np.unique(keys, axis=0, return_inverse=True)
    corner = np.full(f.shape, -1)
    corner[ok] = inv.ravel()
    return e, corner


def quads(f):
    f = np.asarray(f)
    return f if f.shape[1] == 4 else np.column_stack([f, np.full(len(f), -1)])


def subdivide(f, n, hard=None):
    """One Catmull-Clark step. Returns the matrix that makes the new points from the old, and the new quads."""
    f = quads(f)
    count = (f >= 0).sum(1)
    e, corner = edges_of(f)
    ne, nf = len(e), len(f)
    ok = f >= 0
    face_of = np.repeat(np.arange(nf)[:, None], 4, 1)[ok]
    F = sp.csr_matrix((1 / count[face_of], (face_of, f[ok])), (nf, n))
    use = np.bincount(corner[ok], minlength=ne)
    border = use != 2
    mid = sp.csr_matrix((np.full(2 * ne, 0.5), (np.repeat(np.arange(ne), 2), e.ravel())), (ne, n))
    ef = sp.csr_matrix((np.ones(ok.sum()), (corner[ok], face_of)), (ne, nf))
    inner = sp.diags(np.where(border, 0, 1.0))
    E = sp.diags(np.where(border, 1.0, 0.5)) @ mid + inner @ (ef @ F) * 0.25
    # Old points.
    valence = np.bincount(e.ravel(), minlength=n).astype(float)
    on_border = np.zeros(n, bool)
    on_border[e[border].ravel()] = True
    vf = sp.csr_matrix((np.ones(ok.sum()), (f[ok], face_of)), (n, nf))
    ve = sp.csr_matrix((np.ones(2 * ne), (e.ravel(), np.repeat(np.arange(ne), 2))), (n, ne))
    k = np.maximum(valence, 1)
    inside = sp.diags(1 / k**2) @ (vf @ F) + sp.diags(2 / k**2) @ (ve @ mid) + sp.diags((k - 3) / k)
    vb = sp.csr_matrix((np.ones(2 * border.sum()), (e[border].ravel(), e[border][:, ::-1].ravel())), (n, n))
    nb = np.maximum(np.asarray(vb.sum(1)).ravel(), 1)
    rim = sp.diags(0.25 / nb) @ vb + sp.identity(n) * 0.75
    b = sp.diags(on_border.astype(float))
    V = (sp.identity(n) - b) @ inside + b @ rim
    alone = valence == 0
    if alone.any():
        V = sp.diags(np.where(alone, 0, 1.0)) @ V + sp.diags(alone.astype(float))
    out = []
    for c in range(4):
        prev = np.where(c > 0, c - 1, count - 1)
        rows = np.nonzero(c < count)[0]
        out.append(np.column_stack([f[rows, c], n + corner[rows, c], n + ne + rows, n + corner[rows, prev[rows]]]))
    order = np.argsort(np.concatenate([np.nonzero(c < count)[0] * 4 + c for c in range(4)]))
    return sp.vstack([V, E, F]).tocsr(), np.concatenate(out)[order]


def halve(f, n):
    """Splits faces like `subdivide`, but leaves the surface as it is: for texture coordinates."""
    f = quads(f)
    count = (f >= 0).sum(1)
    e, _ = edges_of(f)
    ok = f >= 0
    face_of = np.repeat(np.arange(len(f))[:, None], 4, 1)[ok]
    F = sp.csr_matrix((1 / count[face_of], (face_of, f[ok])), (len(f), n))
    mid = sp.csr_matrix((np.full(2 * len(e), 0.5), (np.repeat(np.arange(len(e)), 2), e.ravel())), (len(e), n))
    return sp.vstack([sp.identity(n), mid, F]).tocsr(), subdivide(f, n)[1]


def triangles(f):
    f = quads(f)
    t = f[:, :3]
    q = f[f[:, 3] >= 0]
    return np.concatenate([t, q[:, [0, 2, 3]]])


def split(v, f):
    """Quads to triangles along the shorter diagonal."""
    f = quads(f)
    q = f[f[:, 3] >= 0]
    ac = np.linalg.norm(v[q[:, 0]] - v[q[:, 2]], axis=1)
    bd = np.linalg.norm(v[q[:, 1]] - v[q[:, 3]], axis=1)
    s, t = q[ac <= bd], q[ac > bd]
    return np.concatenate([f[f[:, 3] < 0][:, :3], s[:, [0, 1, 2]], s[:, [0, 2, 3]], t[:, [0, 1, 3]], t[:, [1, 2, 3]]])


def normals(v, f):
    t = triangles(f)
    c = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, t[:, k], c)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def compact(f, *data):
    """Drops points no face uses."""
    f = quads(f)
    used = np.unique(f[f >= 0])
    remap = np.full(max(used.max() + 1, f.max() + 1), -1)
    remap[used] = np.arange(len(used))
    out = np.where(f >= 0, remap[f], -1)
    return (out, used, *(d[used] for d in data))


def neighbours(f, n):
    e, _ = edges_of(quads(f))
    a = sp.csr_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n))
    return sp.diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a


def border_of(f):
    f = quads(f)
    e, corner = edges_of(f)
    return e[np.bincount(corner[f >= 0], minlength=len(e)) == 1]


def loops(edges):
    """Chains border edges into ordered loops or lines."""
    near = {}
    for a, b in edges.tolist():
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    out = []
    left = set(near)
    starts = [k for k, x in near.items() if len(x) == 1]
    while left:
        at = next((s for s in starts if s in left), None)
        if at is None:
            at = min(left)
        line = [at]
        left.discard(at)
        while True:
            nxt = [x for x in near[line[-1]] if x in left]
            if not nxt:
                break
            line.append(nxt[0])
            left.discard(nxt[0])
        out.append(np.array(line))
    return out


def cut(v, f, field, *data, relax=3):
    """Keeps the side where `field(points) >= 0`. Points near the line slide onto it, so the edge is clean."""
    f = quads(f)
    x = v.copy()
    e, _ = edges_of(f)
    s = field(x)
    cross = e[(s[e[:, 0]] >= 0) != (s[e[:, 1]] >= 0)]
    # The nearer end of each crossed edge moves to the crossing.
    t = s[cross[:, 0]] / (s[cross[:, 0]] - s[cross[:, 1]])
    pick = np.where(t < 0.5, cross[:, 0], cross[:, 1])
    where = x[cross[:, 0]] + (x[cross[:, 1]] - x[cross[:, 0]]) * t[:, None]
    total, count = np.zeros_like(x), np.zeros(len(x))
    np.add.at(total, pick, where)
    np.add.at(count, pick, 1)
    moved = count > 0
    x[moved] = total[moved] / count[moved][:, None]
    s[moved] = 0
    # Quads that the line crosses from corner to corner become triangles.
    keep = []
    sq = np.where(f >= 0, s[f], 0)
    bad = (sq < 0).any(1)
    keep.append(f[~bad])
    for q in f[bad & (sq > 0).any(1)]:
        for tri in ((q[0], q[1], q[2]), (q[0], q[2], q[3]), (q[0], q[1], q[3]), (q[1], q[2], q[3])) if q[3] >= 0 else ():
            if (s[list(tri)] >= 0).all():
                keep.append(np.array([[*tri, -1]]))
                break
    out, used, *rest = compact(np.concatenate(keep), x, moved, *data)
    x, on = rest[0], rest[1]
    if relax:
        a = neighbours(out, len(x))
        rim = np.unique(border_of(out))
        free = np.ones(len(x), bool)
        free[rim] = False
        close = (a @ on.astype(float) > 0) & free
        for _ in range(relax):
            x[close] += 0.5 * ((a @ x) - x)[close]
    return (x, out, used, *rest[2:])


class Surface:
    """Nearest point and side of a closed mesh, for keeping cloth off it."""

    def __init__(self, v, f):
        from mathutils.bvhtree import BVHTree

        self.t = triangles(f)
        self.v = v
        self.n = normals(v, f)
        self.tree = BVHTree.FromPolygons(v.tolist(), self.t.tolist())

    def nearest(self, p):
        """Closest points, smooth outward directions there, and signed distances."""
        at, out, d = np.empty_like(p), np.empty_like(p), np.empty(len(p))
        for i, q in enumerate(p.tolist()):
            c, _, k, _ = self.tree.find_nearest(q)
            at[i] = c
            a, b, e = self.v[self.t[k]]
            w = barycentric(at[i], a, b, e)
            n = w @ self.n[self.t[k]]
            out[i] = n / max(np.linalg.norm(n), 1e-9)
            gap = p[i] - at[i]
            d[i] = gap @ out[i]
        return at, out, d

    def place(self, p):
        """The triangle and weights nearest each point: how to carry points along when the mesh moves."""
        tri, w = np.empty(len(p), int), np.empty((len(p), 3))
        for i, q in enumerate(p.tolist()):
            c, _, k, _ = self.tree.find_nearest(q)
            tri[i] = k
            w[i] = barycentric(np.array(c), *self.v[self.t[k]])
        return self.t[tri], w


def barycentric(p, a, b, c):
    u, v, w = b - a, c - a, p - a
    d00, d01, d11, d20, d21 = u @ u, u @ v, v @ v, w @ u, w @ v
    k = d00 * d11 - d01 * d01
    if abs(k) < 1e-18:
        return np.array([1.0, 0, 0])
    y, z = (d11 * d20 - d01 * d21) / k, (d00 * d21 - d01 * d20) / k
    r = np.clip([1 - y - z, y, z], 0, 1)
    return r / r.sum()


def taut(v, f, body, gap, rounds=40, pull=0.5, hold=None):
    """Stretches a skin over a body: smooths it, but never closer than `gap` (one number or one per point)."""
    a = neighbours(f, len(v))
    rim = np.unique(border_of(f))
    x = v.copy()
    gap = np.broadcast_to(gap, len(v))
    for i in range(rounds):
        s = a @ x
        s[rim] = x[rim]
        x = x + pull * (s - x)
        if hold is not None:
            x = np.where(hold[:, None], v, x)
        if i % 3 == 2 or i == rounds - 1:
            at, out, d = body.nearest(x)
            low = d < gap
            x[low] += out[low] * (gap - d)[low][:, None]
    return x


def spread(points, values, at, k=4):
    """Values at new places, from the nearest known ones."""
    d, i = cKDTree(points).query(at, k)
    w = 1 / np.maximum(d, 1e-6) ** 2
    w /= w.sum(1, keepdims=True)
    return np.einsum('nk,nk...->n...', w, values[i])
