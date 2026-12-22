"""Turns and carves the six chessmen and writes them, at three levels of detail, to a .glb.

Run with Blender's Python module:  python pieces.py OUT.glb  (see README.md)
Outlines are (radius, height, fillet) in millimetres. Every corner has a fillet, however small, because
the thin bright line along a turned edge is most of what makes wood look turned.
"""

import sys

import bpy
import numpy as np
from mathutils import Vector
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import map_coordinates

import knight
from sculpt import Sheet, smax, smin, smooth, surface

FELT = 0.7


def curve(parts):
    """('p', r, y, fillet) for a corner, ('c', r1, y1, r2, y2, r, y) for a bezier from the last point.

    Returns points sampled closely, from the axis at the bottom to the axis at the top.
    """
    out = []
    corners = []

    def flush():
        """Lays down the straight run collected so far, with its corners rounded."""
        if len(corners) < 2:
            return
        out.append(np.array([corners[0][:2]], float))
        for i in range(1, len(corners) - 1):
            a, b, c = (np.array(p[:2], float) for p in corners[i - 1 : i + 2])
            f = corners[i][2]
            u, v = (a - b) / np.linalg.norm(a - b), (c - b) / np.linalg.norm(c - b)
            half = np.arccos(np.clip(u @ v, -1, 1)) / 2
            if f <= 0 or half > 1.56:
                out.append(b[None])
                continue
            t = min(f / np.tan(half), 0.49 * np.linalg.norm(a - b), 0.49 * np.linalg.norm(c - b))
            f = t * np.tan(half)
            mid = b + (u + v) / np.linalg.norm(u + v) * f / np.sin(half)
            p, q = b + u * t - mid, b + v * t - mid
            total = np.arccos(np.clip(p @ q / f**2, -1, 1))
            n = max(3, int(total / 0.04))
            w = np.linspace(0, 1, n)[:, None]
            out.append(mid + (np.sin((1 - w) * total) * p + np.sin(w * total) * q) / np.sin(total))
        out.append(np.array([corners[-1][:2]], float))

    for kind, *n in parts:
        if kind == 'p':
            corners.append((n[0], n[1], n[2] if len(n) > 2 else 0))
        else:
            flush()
            a = np.array(corners[-1][:2], float)
            b, c, d = np.array(n, float).reshape(3, 2)
            t = np.linspace(0, 1, 120)[:, None]
            out.append((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t**3 * d)
            corners[:] = [(*d, 0)]
    flush()
    p = np.concatenate(out)
    keep = np.concatenate([[True], np.hypot(*np.diff(p, axis=0).T) > 1e-4])
    return p[keep]


def foot(r, stem, rise, waist=0.0):
    """Felt, a heavy plinth, a hollow, a full round and a long sweep up into the stem."""
    return [
        ('p', 0, FELT),
        ('p', r - 0.75, FELT, 0.12),
        ('p', r, FELT + 0.75, 0.3),
        ('p', r + 0.05, 4.5, 0.55),
        ('p', r - 1.15, 5.15, 0.3),
        ('p', r - 1.5, 5.85, 0.22),
        ('p', r - 0.95, 6.3, 0.4),
        ('p', r - 0.85, 7.9, 1.1),
        ('p', r - 2.9, 9.35, 0.6),
        ('p', r - 3.4, 9.75, 0.2),
        ('p', r - 3.45, 10.35, 0.12),
        ('c', r - 6.6, 11.4, stem + 1.5 + waist, 14.6, stem, rise),
    ]


def rings(r, y, stem, top):
    """The collar that marks a Staunton piece: a thin disc between two finer beads."""
    return [
        ('p', stem + 0.85, y + 0.35, 0.25),
        ('p', stem + 0.95, y + 1.0, 0.18),
        ('p', stem + 0.55, y + 1.25, 0.1),
        ('p', r - 1.0, y + 1.75, 0.35),
        ('p', r, y + 2.35, 0.32),
        ('p', r - 0.15, y + 2.95, 0.3),
        ('p', top + 1.5, y + 3.75, 0.3),
        ('p', top + 1.55, y + 4.55, 0.35),
        ('p', top + 0.55, y + 4.95, 0.12),
        ('p', top + 0.5, y + 5.45, 0.1),
    ]


KING = [
    *foot(19, 5.5, 31),
    ('c', 5.0, 38, 4.9, 44, 5.5, 49.4),
    *rings(11.2, 49.4, 5.5, 5.4),
    ('c', 6.6, 60.5, 8.3, 68.5, 10.7, 75.2),
    ('p', 11.15, 76.4, 0.45),
    ('p', 10.7, 77.4, 0.35),
    ('p', 9.4, 77.55, 0.2),
    ('p', 9.1, 78.0, 0.15),
    ('c', 8.2, 80.7, 5.6, 81.9, 3.5, 82.2),
    ('p', 3.2, 82.35, 0.15),
    ('p', 3.35, 83.0, 0.3),
    ('p', 2.7, 83.6, 0.25),
    ('p', 0, 83.65),
]
QUEEN = [
    *foot(18.2, 5.2, 29),
    ('c', 4.7, 35.5, 4.6, 41.5, 5.2, 46.6),
    *rings(10.5, 46.6, 5.2, 5.1),
    ('c', 6.0, 57.5, 6.9, 66.5, 11.0, 75.6),
    ('p', 11.75, 77.2, 0.5),
    ('p', 11.5, 78.4, 0.4),
    ('p', 9.6, 78.0, 0.35),
    ('p', 7.9, 76.4, 0.5),
    ('p', 7.0, 76.6, 0.3),
    ('c', 6.3, 79.4, 4.4, 81.2, 2.35, 81.9),
    ('p', 1.75, 82.3, 0.25),
    ('c', 4.6, 82.6, 4.1, 88.0, 0, 88.0),
]
ROOK = [
    *foot(16.5, 7.3, 28),
    ('c', 6.9, 33, 7.0, 38.5, 7.9, 42.4),
    ('p', 9.0, 43.0, 0.3),
    ('p', 9.1, 43.7, 0.2),
    ('p', 8.6, 43.95, 0.1),
    ('p', 11.0, 44.4, 0.3),
    ('p', 11.7, 45.0, 0.3),
    ('p', 11.5, 45.65, 0.3),
    ('p', 10.15, 46.2, 0.15),
    ('c', 10.3, 48.4, 11.7, 49.6, 12.1, 51.4),
    ('p', 12.45, 52.6, 0.4),
    ('p', 12.45, 60, 0.5),
    ('p', 8.95, 60, 0.5),
    ('p', 8.7, 53.9, 0.5),
    ('p', 6.4, 53.3, 0.5),
    ('c', 4, 53.7, 2, 54, 0, 54),
]
BISHOP = [
    *foot(16.5, 4.6, 27),
    ('c', 4.15, 32, 4.0, 36, 4.6, 40.4),
    *rings(9.4, 40.4, 4.6, 4.5),
    ('c', 7.4, 47.2, 9.35, 50.4, 9.35, 54.7),
    ('c', 9.35, 60.2, 5.4, 66.4, 2.5, 69.6),
    ('p', 1.75, 70.4, 0.25),
    ('c', 4.4, 70.7, 3.9, 76.0, 0, 76.0),
]
PAWN = [
    *foot(14.8, 4.1, 22.5),
    ('c', 3.75, 25.5, 3.75, 28, 4.35, 30.3),
    ('p', 5.1, 30.65, 0.22),
    ('p', 5.2, 31.2, 0.16),
    ('p', 4.9, 31.4, 0.1),
    ('p', 7.6, 31.95, 0.3),
    ('p', 8.7, 32.55, 0.3),
    ('p', 8.5, 33.15, 0.3),
    ('p', 6.0, 33.95, 0.25),
    ('p', 5.2, 34.4, 0.2),
    ('c', 11.9, 37.4, 11.0, 50.0, 0, 50.0),
]
KNIGHT = [*foot(16.5, 5, 20)[:-1], ('p', 13.0, 10.45, 0.05), ('p', 0, 10.45)]


def normals_of(p):
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    return np.stack([t[:, 1], -t[:, 0]], 1)


def thin(p, n, gap, bend):
    """Drops points that change neither the outline by `gap` nor the shading by `bend` degrees."""
    keep = [0]
    limit = np.cos(np.radians(bend))
    i = 0
    while i < len(p) - 1:
        j = i + 1
        while j + 1 < len(p):
            a, b = p[i], p[j + 1]
            way = (b - a) / max(np.linalg.norm(b - a), 1e-9)
            off = np.abs((p[i + 1 : j + 1, 0] - a[0]) * way[1] - (p[i + 1 : j + 1, 1] - a[1]) * way[0]).max()
            if off > gap or n[i] @ n[j + 1] < limit:
                break
            j += 1
        keep.append(j)
        i = j
    return p[keep], n[keep]


def lathe(p, n, around):
    """Vertices, normals and triangles of a turned shape, y up."""
    a = np.linspace(0, 2 * np.pi, around + 1)[:-1]
    c, s = np.cos(a), np.sin(a)
    v = np.stack([p[:, :1] * c, np.repeat(p[:, 1:], around, 1), p[:, :1] * s], -1).reshape(-1, 3)
    m = np.stack([n[:, :1] * c, np.repeat(n[:, 1:], around, 1), n[:, :1] * s], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(len(p) - 1), np.arange(around), indexing='ij')
    q = (j + 1) % around
    a0, a1, b0, b1 = i * around + j, i * around + q, (i + 1) * around + j, (i + 1) * around + q
    f = np.concatenate([np.stack([a0, b0, a1], -1).reshape(-1, 3), np.stack([a1, b0, b1], -1).reshape(-1, 3)])
    area = np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1)
    return v, m, f[area > 1e-7]


def revolve(profile, step, y0, y1, r1):
    """The turned shape as a volume: a distance at every point of a block."""
    s = Sheet(0, r1 * 1.5, y0 - 2, y1 + 2, 0.05)
    closed = np.vstack([profile, [[-3, profile[-1, 1]], [-3, profile[0, 1]], profile[0]]])
    run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
    at = np.arange(0, run[-1], 0.01)
    flat = -s.inside(np.stack([np.interp(at, run, closed[:, 0]), np.interp(at, run, closed[:, 1])], 1))
    xs, ys = np.arange(-r1, r1 + step / 2, step), np.arange(y0, y1 + step / 2, step)
    X, Y, Z = np.meshgrid(xs, ys, xs, indexing='ij', sparse=True)
    R = np.sqrt(X**2 + Z**2)
    at = [np.broadcast_to(R / 0.05, (len(xs), len(ys), len(xs))), np.broadcast_to((Y - s.ys[0]) / 0.05, (len(xs), len(ys), len(xs)))]
    return map_coordinates(flat, at, order=1, mode='nearest').astype(np.float32), X, Y, Z, (xs[0], ys[0], xs[0])


def king_top(step):
    """Cross pattee: four arms that widen outwards, all edges chamfered."""
    xs, ys, zs = np.arange(-3, 3, step), np.arange(82.6, 96, step), np.arange(-6.5, 6.5, step)
    X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij', sparse=True)
    a, v = np.abs(Z), Y - 89.6
    # Each arm is bounded by two arcs.
    up = np.maximum(a - (1.05 + 0.055 * v**2), np.maximum(v - 5.4, -v))
    side = np.maximum(np.abs(v) - (1.05 + 0.06 * a**2), a - 5.0)
    down = np.maximum(a - (1.05 + 0.05 * np.maximum(-v, 0) ** 2), np.maximum(v, -v - 6.6))
    flat = np.minimum(np.minimum(up, side), down) * 0.92
    d = smax(flat, np.abs(X) - 1.45, 0.12)
    d = smax(d, (flat + np.abs(X) - 1.05) * 0.7071, 0.14)
    d = d.astype(np.float32)
    return d, d, (xs[0], ys[0], zs[0]), 82.7


def queen_top(profile, step):
    d, X, Y, Z, at = revolve(profile, step, 51.4, 82.6, 13)
    # The coronet: eight clean scoops across the rim leave eight points.
    cut = np.full(d.shape, 99.0, np.float32)
    for i in range(4):
        a = np.pi * (i + 0.5) / 4
        across = X * -np.sin(a) + Z * np.cos(a)
        ahead = np.abs(X * np.cos(a) + Z * np.sin(a))
        scoop = np.sqrt(across**2 + (Y - 79.4 - 0.12 * (ahead - 11)) ** 2) - 4.0
        cut = np.minimum(cut, np.maximum(scoop, 8.3 - ahead))
    d = smax(d, -cut, 0.28)
    return d, np.maximum(d, np.maximum(51.9 - Y, Y - 82.2)), at, 51.9


def rook_top(profile, step):
    d, X, Y, Z, at = revolve(profile, step, 45.4, 60.8, 13.4)
    gap = np.full(d.shape, 99.0, np.float32)
    for i in range(3):
        a = np.pi * (i + 0.5) / 3
        gap = np.minimum(gap, np.maximum(np.abs(X * -np.sin(a) + Z * np.cos(a)) - 1.55, 55.2 - Y))
    gap = np.maximum(gap, 7.6 - np.sqrt(X**2 + Z**2))
    d = smax(d, -gap, 0.3)
    return d, np.maximum(d, 46.05 - Y), at, 46.05


def bishop_top(profile, step):
    d, X, Y, Z, at = revolve(profile, step, 45.2, 71.6, 10)
    # One saw cut, slanting down from the front, with a level floor.
    c, s = np.cos(np.radians(33)), np.sin(np.radians(33))
    u, v = X * c + (Y - 60.6) * -s, X * s + (Y - 60.6) * c
    along = X * s + (Y - 60.6) * c
    across = X * c - (Y - 60.6) * s
    slot = smax(np.abs(across - 3.0) - 0.72, -along - 4.6, 0.2)
    d = smax(d, -slot, 0.24)
    return d, np.maximum(d, np.maximum(45.7 - Y, Y - 70.35)), at, 45.7


def blender_mesh(name, v, f):
    m = bpy.data.meshes.new(name)
    m.vertices.add(len(v))
    m.vertices.foreach_set('co', np.asarray(v, 'f').ravel())
    m.loops.add(f.size)
    m.loops.foreach_set('vertex_index', np.asarray(f, 'i').ravel())
    m.polygons.add(len(f))
    m.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype='i'))
    m.update()
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    return o


def arrays(o):
    m = o.data
    v = np.empty(len(m.vertices) * 3, 'f')
    m.vertices.foreach_get('co', v)
    m.calc_loop_triangles()
    f = np.empty(len(m.loop_triangles) * 3, 'i')
    m.loop_triangles.foreach_get('vertices', f)
    return v.reshape(-1, 3).astype(float), f.reshape(-1, 3)


def reduce(v, f, triangles):
    """Blender's edge collapse, which spends triangles where the shape bends."""
    o = blender_mesh('tmp', v, f)
    mod = o.modifiers.new('d', 'DECIMATE')
    mod.ratio = min(1, triangles / len(f))
    done = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    v2, f2 = arrays(done)
    m = o.data
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(m)
    return v2, f2


def field_normals(v, d, origin, step):
    """Shading read from the volume itself, so that a light mesh still shades like the full one."""
    g = np.gradient(d, step)
    at = ((v - np.array(origin)) / step).T
    n = np.stack([map_coordinates(c, at, order=1, mode='nearest') for c in g], 1)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]


def flatten(v, n, f):
    """Leans the shading towards the larger faces, which keeps broad flats flat between narrow bevels."""
    face = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    unit = face / np.maximum(np.linalg.norm(face, axis=1), 1e-12)[:, None]
    out = n * 1e-4
    for k in range(3):
        near = (n[f[:, k]] * unit).sum(1) > 0.8
        np.add.at(out, f[near, k], face[near])
    return out / np.linalg.norm(out, axis=1)[:, None]


def carved(whole, cut, origin, floor, step, counts, flats=False):
    """Light meshes of a cut-off volume, shaded as if it had not been cut off."""
    v, f = surface(cut, origin, step)
    out = []
    for count in counts:
        w, g = reduce(v, f, count)
        n = field_normals(w, whole, origin, step)
        if flats:
            n = flatten(w, n, g)
        # Nothing sees the flat underside where the carving sits on its turned part.
        low = (w[g][:, :, 1] < floor + step * 0.1).all(1)
        g = g[~low]
        used, g = np.unique(g, return_inverse=True)
        out.append((w[used], n[used], g.reshape(-1, 3)))
    return out


def join(parts):
    v, n, f, at = [], [], [], 0
    for a, b, c in parts:
        v.append(a), n.append(b), f.append(c + at)
        at += len(a)
    return np.concatenate(v), np.concatenate(n), np.concatenate(f)


def felt(r):
    """The disc of felt under the weight, showing as a thin dark line."""
    return curve([('p', 0, 0.02), ('p', r - 0.5, 0.02, 0.1), ('p', r - 0.45, FELT, 0.1), ('p', 0, FELT + 0.01)])


LEVELS = [dict(gap=0.008, bend=20, around=96), dict(gap=0.03, bend=32, around=44), dict(gap=0.3, bend=60, around=14)]


def build(step):
    """All pieces at all levels: name -> [(vertices, normals, triangles, count of felt triangles)]."""
    out = {}
    tops = {'k': (KING, 83.4), 'q': (QUEEN, 52.05), 'r': (ROOK, 46.2), 'b': (BISHOP, 45.85), 'p': (PAWN, None), 'n': (KNIGHT, None)}
    counts = {'k': (3200, 700, 90), 'q': (15000, 3200, 260), 'r': (11000, 2200, 200), 'b': (12000, 2400, 220), 'n': (44000, 9000, 900)}
    for name, (outline, cut) in tops.items():
        p = curve(outline)
        n = normals_of(p)
        carving = None
        if name == 'k':
            carving = carved(*king_top(step * 0.6), step * 0.6, counts['k'])
        if name == 'q':
            carving = carved(*queen_top(p, step), step, counts['q'])
        if name == 'r':
            carving = carved(*rook_top(p, step), step, counts['r'], True)
        if name == 'b':
            carving = carved(*bishop_top(p, step), step, counts['b'])
        if name == 'n':
            d, at = knight.volume(step)
            carving = carved(d, np.maximum(d, 10.0 - (at[1] + step * np.arange(d.shape[1]))[None, :, None]), at, 10.0, step, counts['n'])
        below, above = [(p, n)], []
        if cut and name != 'k':
            # The lathe stops where the carving starts, and takes over again above it.
            i = np.argmax(p[:, 1] > cut)
            below = [(np.vstack([p[:i], [[np.interp(cut, p[i - 1 : i + 1, 1], p[i - 1 : i + 1, 0]), cut]]]), np.vstack([n[: i + 1]]))]
            if name == 'q':
                j = len(p) - np.argmax(p[::-1, 1] < 82.15)
                above = [(p[j - 1 :], n[j - 1 :])]
            if name == 'b':
                j = len(p) - np.argmax(p[::-1, 1] < 70.3)
                above = [(p[j - 1 :], n[j - 1 :])]
        levels = []
        for k, level in enumerate(LEVELS):
            parts = [lathe(*thin(a, b, level['gap'], level['bend']), level['around']) for a, b in below + above]
            if carving:
                parts.append(carving[k])
            v, m, f = join(parts)
            q = felt(outline[1][1] + 0.75)
            fv, fn, ff = lathe(*thin(q, normals_of(q), level['gap'], level['bend']), level['around'])
            wood = len(f)
            v, m, f = join([(v, m, f), (fv, fn, ff)])
            levels.append((v, m, f, wood))
        out[name] = levels
        print(name, [len(l[2]) for l in levels], flush=True)
    return out


if __name__ == '__main__':
    from export import write_set

    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    write_set(build(0.12), args[0])
