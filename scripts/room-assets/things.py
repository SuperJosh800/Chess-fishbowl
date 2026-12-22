"""Table, chair, clock, glassware and the small things.

python things.py OUT.glb     meshes are named object.material; see src/room/things.ts
"""

import sys

import bpy  # noqa: F401  (brings Blender's maths library, which export needs)
import numpy as np

from export import occlusion, write_glb
from shapes import block, facing, join, loft, move, outline, sweep, turned

rng = np.random.default_rng(11)
things = {}


def add(name, *shapes, along=None):
    """`along` gives the grain map of a shape itself; otherwise it follows the longest side."""
    for i, s in enumerate(shapes):
        things.setdefault(name, []).append((*s, along if along is not None else grain(s)))


def grain(shape):
    """Metres across and along the longest side, so that wood and brushing follow each part."""
    v, n, _ = shape
    long = np.ptp(v, axis=0).argmax()
    others = [a for a in range(3) if a != long]
    a = np.where(np.abs(n[:, others[0]]) > np.abs(n[:, others[1]]), others[1], others[0])
    return np.column_stack([v[np.arange(len(v)), a], v[:, long]]) + rng.uniform(0, 1, 2)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grid(points, around=True, uv=None):
    """A surface through a grid of points (rows, columns, 3), shaded smoothly; columns may close on themselves."""
    r, c, _ = points.shape
    dr = np.gradient(points, axis=0)
    dc = (np.roll(points, -1, 1) - np.roll(points, 1, 1)) if around else np.gradient(points, axis=1)
    n = np.cross(dr, dc)
    n /= np.maximum(np.linalg.norm(n, axis=2), 1e-12)[..., None]
    i, j = np.meshgrid(np.arange(r - 1), np.arange(c if around else c - 1), indexing='ij')
    a, b = i * c + j, i * c + (j + 1) % c
    f = np.concatenate([np.stack([a, b, a + c], -1).reshape(-1, 3), np.stack([b, b + c, a + c], -1).reshape(-1, 3)])
    v, n = points.reshape(-1, 3), n.reshape(-1, 3)
    # Outwards is away from the middle line of the tube.
    mid = np.repeat(points.mean(1), c, 0)
    if ((v - mid) * n).sum() < 0:
        n = -n
    return v, n, facing(v, n, f)


def path(points, step=0.004):
    """A smooth line through points, sampled evenly (centripetal Catmull-Rom)."""
    p = np.array(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for a, b, c, d in zip(p[:-3], p[1:-2], p[2:-1], p[3:]):
        t = np.linspace(0, 1, 40, endpoint=False)[:, None]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    p = np.vstack([*out, p[-2:-1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    at = np.linspace(0, s[-1], max(3, int(s[-1] / step)))
    return np.column_stack([np.interp(at, s, p[:, k]) for k in range(3)]), at


def tube(points, size, step=0.012, sides=14, up=(1, 0, 0), ends=True, square=2.0):
    """A rod along a path. `size(t)` gives half width (along `up`) and half height at 0..1; ends are rounded."""
    p, at = path(points, step)
    t = at / at[-1]
    tangent = np.gradient(p, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    side = np.array(up, float) - tangent * (tangent @ np.array(up, float))[:, None]
    side /= np.linalg.norm(side, axis=1)[:, None]
    other = np.cross(tangent, side)
    wh = np.array([size(x) for x in t])
    if ends:
        k = 5
        q = np.sin(np.linspace(0, np.pi / 2, k, endpoint=False))
        back = np.cos(np.linspace(0, np.pi / 2, k, endpoint=False))
        reach = wh[[0, -1]].min(1)
        first = [(p[0] - tangent[0] * reach[0] * b, side[0], other[0], wh[0] * max(a, 0.02)) for a, b in zip(q, back)]
        last = [(p[-1] + tangent[-1] * reach[1] * b, side[-1], other[-1], wh[-1] * max(a, 0.02)) for a, b in zip(q[::-1], back[::-1])]
        rows = [*first, *zip(p, side, other, wh), *last]
    else:
        rows = list(zip(p, side, other, wh))
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    e = 2 / square
    cx, cy = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
    return grid(np.array([c + np.outer(cx * w[0], s) + np.outer(cy * w[1], o) for c, s, o, w in rows]))


def prism(points, width, bevel):
    """Extrudes a convex outline of (z, y, fillet) in millimetres along x, with rounded ends."""
    from pieces import curve, normals_of, thin

    p = np.array(points, float)
    start = (p[0] + p[-1]) / 2
    q = curve([('p', *start[:2], 0), *(('p', *r) for r in p), ('p', *start[:2], 0)])
    n = normals_of(q)
    q, n = thin(q, n, 0.03, 7)
    q, n = q[:-1] / 1000, n[:-1]
    if (n * (q - q.mean(0))).sum() < 0:
        n = -n
    rows, shade = [], []
    a = np.linspace(0, np.pi / 2, 6)
    for s, angles in ((-1, a[::-1]), (1, a)):
        for t in angles:
            c = q - n * bevel * (1 - np.cos(t))
            rows.append(np.column_stack([np.full(len(q), s * (width / 2 - bevel + bevel * np.sin(t))), c[:, 1], c[:, 0]]))
            shade.append(np.column_stack([np.full(len(q), s * np.sin(t)), n[:, 1] * np.cos(t), n[:, 0] * np.cos(t)]))
    m = len(q)
    f = []
    for i in range(len(rows) - 1):
        for j in range(m):
            k = (j + 1) % m
            f += [(i * m + j, i * m + k, (i + 1) * m + j), (i * m + k, (i + 1) * m + k, (i + 1) * m + j)]
    v, n = np.concatenate(rows), np.concatenate(shade)
    for row, s in ((0, -1), (len(rows) - 1, 1)):
        at = len(v)
        v = np.vstack([v, rows[row], rows[row].mean(0)])
        n = np.vstack([n, np.tile([s, 0, 0], (m + 1, 1))])
        f += [(at + j, at + (j + 1) % m, at + m) for j in range(m)]
    f = np.array(f)
    return v, n, facing(v, n, f)


def table():
    """0.86 by 1.2 m: a moulded top, a slim apron, four tapered legs in bronze shoes. The top is at y = 0."""
    add('table.wood', sweep(0.86, 1.2, 0.03, [(26, -37, 0), (16, -37, 1), (14.5, -33, 2.5), (6, -28.5, 5), (5, -25, 0.8), (1, -24, 0.8), (0, -21, 2), (0, -7, 3), (2.2, -4.6, 1.2), (3.4, -4.2, 0.5), (4.4, -0.8, 1.8), (7, 0, 1.2), (12, 0, 0)], step=9))
    x, z, under, floor = 0.86 / 2 - 0.066, 1.2 / 2 - 0.07, -0.037, -0.75
    for sx in (-1, 1):
        for sz in (-1, 1):
            leg = [(sx * x, under, sz * z, 0.027, 0.027), (sx * x, under - 0.085, sz * z, 0.027, 0.027), (sx * x, floor + 0.075, sz * z, 0.0155, 0.0155)]
            add('table.wood', loft(leg, 0.16, 22))
            shoe = [(0.0155, 0.075), (0.0172, 0.0745), (0.0178, 0.072), (0.0162, 0.003), (0.0150, 0.0), (0.001, 0)]
            add('table.bronze', loft([(sx * x, floor + y, sz * z, r, r) for r, y in shoe], 0.2, 22))
            # Thin bronze line where the taper starts.
            add('table.bronze', loft([(sx * x, under - 0.085 + d, sz * z, r, r) for d, r in ((-0.0016, 0.0265), (-0.0012, 0.0279), (0.0012, 0.0279), (0.0016, 0.0265))], 0.16, 22))
    for s in (-1, 1):
        add('table.wood', block(-x + 0.026, x - 0.026, under - 0.055, under, s * z - 0.011, s * z + 0.011, 0.0025, '+y -x +x'))
        add('table.wood', block(s * x - 0.011, s * x + 0.011, under - 0.034, under, -z + 0.026, z - 0.026, 0.0025, '+y -z +z'))
        add('table.wood', block(-x + 0.026, x - 0.026, under - 0.0595, under - 0.054, s * z - 0.0135, s * z + 0.0135, 0.0022, '-x +x'))
    v = np.array([[-0.4, under, -0.57], [0.4, under, -0.57], [0.4, under, 0.57], [-0.4, under, 0.57]])
    add('table.wood', (v, np.tile([0, -1.0, 0], (4, 1)), np.array([[0, 1, 2], [0, 2, 3]])))


def chair():
    """A high-backed chair: one long channelled leather pad slung between aluminium rails. Faces +z."""
    lean = lambda y: -0.21 - 0.11 * np.clip((y - 0.5) / 0.8, 0, 1) + 0.032 * np.exp(-(((y - 0.66) / 0.11) ** 2))
    line = [(0, 0.405, 0.262), (0, 0.438, 0.236), (0, 0.451, 0.17), (0, 0.447, 0.05), (0, 0.444, -0.06), (0, 0.452, -0.14), (0, 0.50, -0.196)]
    line += [(0, y, lean(y) + 0.027) for y in np.linspace(0.58, 1.27, 9)]
    p, s = path(line, 0.0062)
    total = s[-1]
    tangent = np.gradient(p, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    front = np.cross([1.0, 0, 0], tangent)
    front *= np.where((front * [0, 1, 0.6]).sum(1) < 0, -1, 1)[:, None]
    sides = 48
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    rib = 0.047
    rows, uv = [], []
    for q, d, at in zip(p, front, s):
        up = np.clip((q[1] - 0.5) / 0.8, 0, 1)
        w = 0.236 - 0.026 * smooth(0, 1, up) - 0.018 * np.exp(-(((q[1] - 1.04) / 0.07) ** 2))
        end = min(at, total - at)
        h = 0.029
        round_ = np.sqrt(np.clip(1 - (1 - np.clip(end / 0.03, 0, 1)) ** 2, 0, 1))
        w = w - 0.02 * (1 - round_)
        phase = ((at - total / 2) / rib) % 1
        puff = np.clip(1 - np.abs(2 * phase - 1) ** 2.6, 0, 1) ** 0.55
        c, k = np.cos(a), np.sin(a)
        x = np.sign(c) * np.abs(c) ** 0.32 * w
        y = np.sign(k) * np.abs(k) ** 0.75 * h * max(round_, 0.03)
        # Channels stop short of the piped edge.
        inner = smooth(w - 0.012, w - 0.034, np.abs(x))
        y *= 1 - 0.36 * inner * (1 - puff) * (y > 0) - 0.15 * inner * (1 - puff) * (y <= 0)
        edge = 0.0035 * np.exp(-(((np.abs(x) - w + 0.017) / 0.007) ** 2)) * np.sign(k) * -1
        hug = x * x * 1.1 * smooth(0.5, 0.62, q[1]) + x * x * 0.35 * (1 - smooth(0.5, 0.62, q[1]))
        rows.append(q + np.outer(x, [1, 0, 0]) + np.outer(y + edge + hug, d))
        uv.append(np.column_stack([np.where(k > 0, x, x + 0.7), np.full(sides, at)]))
    pad = grid(np.array(rows))
    add('chair.leather', pad, along=np.concatenate(uv))

    metal = 'chair.metal'
    # Rails: follow the pad, a hand's width behind its edge.
    for sx in (-1, 1):
        rail = []
        for q, d, at in zip(p, front, s):
            up = np.clip((q[1] - 0.5) / 0.8, 0, 1)
            w = 0.236 - 0.026 * smooth(0, 1, up) - 0.018 * np.exp(-(((q[1] - 1.04) / 0.07) ** 2)) + 0.006
            rail.append(q + d * (w * w * (1.1 if q[1] > 0.6 else 0.35 + 0.75 * smooth(0.5, 0.62, q[1])) - 0.006) + [sx * w, 0, 0])
        rail = rail[8:-6:14]
        add(metal, tube(rail, lambda t: (0.0065, 0.013), 0.02, 10, square=2.6))
        # Arm: out from the rail, up, and forward under a leather rest.
        arm = [(sx * 0.215, 0.425, 0.03), (sx * 0.262, 0.432, 0.04), (sx * 0.292, 0.475, 0.05), (sx * 0.297, 0.56, 0.062), (sx * 0.297, 0.625, 0.075), (sx * 0.297, 0.652, 0.05), (sx * 0.297, 0.655, -0.02), (sx * 0.296, 0.652, -0.12)]
        add(metal, tube(arm, lambda t: (0.011, 0.0075), 0.012, 12, square=2.6))
        add('chair.leather', move(sweep(0.052, 0.27, 0.022, [(6, 0, 0), (1.5, 2, 3), (0, 8, 5), (3, 17, 9), (12, 20, 20), (20, 20.5, 0)], step=15, bend=12), sx * 0.297, 0.6605, -0.005))
    # Bridges under the seat and the tilt housing.
    for z, y in ((0.13, 0.404), (-0.07, 0.4)):
        add(metal, tube([(-0.225, y + 0.012, z), (-0.12, y, z), (0.12, y, z), (0.225, y + 0.012, z)], lambda t: (0.02, 0.006), 0.03, 12, up=(0, 0, 1), square=2.8))
    add('chair.dark', sweep(0.17, 0.25, 0.03, [(10, 362, 0), (4, 364, 5), (0, 372, 5), (0, 398, 2), (3, 401, 0)], step=15))
    # Back stay.
    add(metal, tube([(0, 0.385, -0.09), (0, 0.39, -0.17), (0, 0.44, -0.245), (0, 0.54, -0.262), (0, 0.66, -0.262)], lambda t: (0.032 - 0.012 * t, 0.007), 0.016, 14, square=2.8))
    # Column and five-star base.
    add('chair.dark', turned([(26, 118, 0), (26, 262, 1), (24.5, 264, 0.6), (1, 264, 0)], 24))
    add(metal, turned([(14, 262, 0), (14, 372, 0)], 20))
    add(metal, turned([(30, 78, 0), (39, 80, 2), (39, 112, 4), (31, 124, 3), (27, 126, 0.6), (1, 126, 0)], 30))
    for i in range(5):
        a = i / 5 * 2 * np.pi + 0.3
        d = np.array([np.sin(a), 0, np.cos(a)])
        add(metal, tube([d * r + [0, y, 0] for r, y in ((0.025, 0.099), (0.10, 0.096), (0.2, 0.084), (0.30, 0.0715))], lambda t: (0.0225 - 0.007 * t, 0.0145 - 0.006 * t), 0.02, 14, up=(np.cos(a), 0, -np.sin(a)), square=2.7))
        c = d * 0.298
        turn = np.degrees(a) + 40
        for side in (-1, 1):
            wheel = turned([(4, 0, 0), (22, 0, 1), (25.5, 1.5, 1.5), (25.5, 13, 2), (22, 15.5, 1.5), (17, 16, 1), (15, 14.6, 1), (1, 14.2, 0)], 18)
            if side < 0:
                wheel = move(wheel, tip=180)
            add('chair.dark', put(wheel, side, c, turn))
        hood = turned([(1, 60, 0), (9, 60, 0), (9, 66, 0)], 12)
        add('chair.dark', move(hood, c[0], 0, c[2]))
        add('chair.dark', move(block(-0.016, 0.016, 0.045, 0.062, -0.014, 0.014, 0.004), c[0], 0, c[2], turn=turn))


def put(wheel, side, c, turn):
    """Stands a wheel up beside its castor's middle."""
    v, n, f = wheel
    v = v + [0, side * 0.0035, 0]
    # The axle, y, becomes x.
    r = np.array([[0, -1.0, 0], [1.0, 0, 0], [0, 0, 1.0]])
    w = (v @ r, n @ r, f)
    return move(w, c[0], 0.0256, c[2], turn=turn)


def clock():
    """A digital chess clock: a satin wedge with a glass front and a long rocker. Faces +z."""
    body = [(-44, 1.5, 3), (43, 1.5, 3), (47, 9, 4), (31.5, 37, 5), (14, 42, 14), (-26, 42, 12), (-46, 27, 9)]
    add('clock.dark', prism(body, 0.212, 0.007))
    # A saddle in brushed metal under the rocker.
    add('clock.metal', prism([(-15, 38, 2), (9, 38, 2), (7, 45.5, 2.5), (-13, 45.5, 2.5)], 0.034, 0.002))
    slope = np.degrees(np.arctan2(15.5, 28))
    face = lambda q: move(q, 0, 0.0232, 0.0392, tip=-slope)
    add('clock.metal', face(sweepface(0.186, 0.0268, 0.004, 0.0012)))
    for i in range(5):
        cap = turned([(3.9, -1, 0), (3.9, 1.0, 0.5), (3.2, 1.5, 0.6), (0.01, 1.7, 0)], 20)
        add('clock.metal', move(cap, -0.034 + i * 0.017, 0.0404, 0.021, tip=16))
    for x in (-0.09, 0.09):
        for z in (-0.034, 0.034):
            add('clock.dark', move(turned([(7, 0, 0), (7, 2, 0.4)], 16), x, 0, z))
    # The rocker, about its own middle.
    rock = [(-0.082, 0.0062), (-0.05, 0.003), (0, 0.0012), (0.05, 0.003), (0.082, 0.0062)]
    add('rocker.metal', tube([(x, y, 0) for x, y in rock], lambda t: (0.0088, 0.0038), 0.006, 20, up=(0, 0, 1), square=3.2))
    add('rocker.dark', tube([(x, 0.0095, 0) for x in (-0.078, -0.066, -0.054)], lambda t: (0.0068, 0.0012), 0.006, 16, up=(0, 0, 1), square=3))
    add('rocker.dark', tube([(x, 0.0095, 0) for x in (0.054, 0.066, 0.078)], lambda t: (0.0068, 0.0012), 0.006, 16, up=(0, 0, 1), square=3))


def sweepface(w, h, corner, lift):
    """A thin bezel lying in the x-y plane, facing +z: a frame around an opening."""
    ring_out, dirs = outline(w, h, corner, 15)
    t = lift * 1000
    prof = [(0, -1.0), (0, t * 0.6), (0.25, t * 0.9), (0.6, t), (1.5, t), (1.8, t * 0.9), (1.95, 0.0)]
    rows = np.array([np.column_stack([ring_out - dirs * i / 1000, np.full(len(ring_out), y / 1000)]) for i, y in prof])
    v, n, f = grid(rows)
    # Its middle is empty, so work out which way is out from the rim instead.
    if n[len(ring_out) * 3 : len(ring_out) * 4, 2].mean() < 0:
        n = -n
    return v, n, facing(v, n, f)


def glassware():
    """Walls and water are separate, so that the water can bend what is seen through it."""
    rim = [(1, 6, 0), (22, 6.2, 3), (26.8, 9, 5), (30.6, 90, 0.4), (31.2, 90.8, 0.5), (32, 90, 0.5), (28.6, 5, 5), (26, 0.4, 2), (23, 0, 0.5), (1, 0.8, 0)]
    add('tumbler.glass', turned(rim[::-1], 48))
    add('tumbler.water', turned([(1, 6.4, 0), (22, 6.6, 3), (26.7, 9.2, 5), (29.1, 58.6, 0), (28.9, 58.0, 0.3), (27.6, 57.6, 1), (0.01, 57.6, 0)], 48))
    glass = [(1, 5, 0), (20, 2.6, 6), (26, 0, 3), (31, 1, 4), (33.2, 7, 5), (33.2, 128, 14), (27, 150, 16), (14.6, 172, 12), (13.4, 187, 1.5), (14.8, 188.5, 1), (14.8, 191, 1), (13.4, 192.2, 1), (13.4, 206, 0)]
    add('bottle.glass', turned(glass, 48))
    add('bottle.water', turned([(1, 7, 0), (26, 5, 5), (31.0, 10, 5), (31.0, 127, 13), (25.6, 147, 14), (14.6, 166, 3), (14.4, 167, 0.3), (0.01, 167, 0)], 48))
    add('bottle.cap', turned([(15.4, 193, 0), (15.6, 193.6, 0.4), (15.6, 209.5, 1.3), (13, 210.6, 1), (0.01, 210.8, 0)], 48))
    label, _ = path([(0, 0.052, 0), (0, 0.108, 0)], 0.01)
    a = np.linspace(-np.pi * 0.72, np.pi * 0.72, 60)
    rows = np.array([np.column_stack([np.sin(a) * 0.03345, np.full(60, q[1]), np.cos(a) * 0.03345]) for q in label])
    v, n, f = grid(rows, around=False)
    n = v * [1, 0, 1] / 0.03345
    add('bottle.label', (v, n, facing(v, n, f)), along=np.column_stack([np.tile((a / (np.pi * 1.44)) + 0.5, len(label)), np.repeat(np.linspace(0, 1, len(label)), 60)]))


def small():
    # Table flag: turned foot, pole, finial. Its foot is at y = 0.
    add('flagstand.bronze', turned([(1, 0, 0), (27, 0, 0.6), (27.5, 2.2, 0.8), (26, 3.4, 0.6), (20, 5, 3), (7, 7.5, 3), (4.4, 12, 1.5), (3.2, 13, 0.6), (1.7, 16, 1.5), (1.7, 205, 0), (3.2, 206, 0.6), (3.2, 207.6, 0.6), (2.2, 208.4, 0.5), (3.6, 213, 3), (0.01, 222, 0)], 32))
    # Floor flag.
    add('flagpole.bronze', turned([(1, 0, 0), (150, 0, 2), (152, 8, 4), (146, 14, 3), (120, 19, 12), (44, 30, 14), (26, 52, 8), (24, 92, 1.5), (18, 95, 1), (1, 95, 0)], 48), move(turned([(1, 0, 0), (15, 0, 1), (18, 4, 2), (15, 9, 1.5), (13, 14, 2), (22, 34, 16), (0.01, 88, 0)], 28), y=2.24))
    add('flagpole.bronze', turned([(13, 90, 0), (13, 2242, 0)], 20))
    # Pen along x, tip at +x.
    pen = [(0.01, -71, 0), (0.5, -70.6, 0.2), (0.9, -69.5, 0.3), (3.0, -58, 2), (4.0, -40, 20), (4.6, 0, 40), (4.6, 1, 0.2), (4.7, 1, 0.2), (4.7, 5, 0.2), (4.8, 5.6, 0.2), (4.7, 62, 8), (3.4, 66, 1.5), (0.01, 66.8, 0)]
    lie = lambda q: (q[0] @ np.array([[0, 1.0, 0], [-1.0, 0, 0], [0, 0, 1.0]]), q[1] @ np.array([[0, 1.0, 0], [-1.0, 0, 0], [0, 0, 1.0]]), q[2])
    add('pen.dark', lie(turned(pen, 20)))
    add('pen.metal', lie(turned([(4.72, 0.6, 0), (4.95, 0.9, 0.2), (4.95, 4.6, 0.2), (4.72, 5, 0)], 20)), lie(turned([(0.01, -72, 0), (0.45, -71.7, 0.1), (0.95, -69.2, 0.3), (2.1, -63.5, 0.5), (0.1, -63, 0)], 14)))
    clip = tube([(-0.0, 0.0048, 0), (-0.004, 0.0066, 0), (-0.03, 0.0062, 0), (-0.036, 0.0056, 0)], lambda t: (0.0013, 0.0005), 0.003, 8, up=(0, 0, 1))
    add('pen.metal', (clip[0] * [-1, 1, 1] + [0.022, 0, 0], clip[1] * [-1, 1, 1], clip[2][:, ::-1]))
    # Laptop: lid hinged at the back edge, facing +z.
    add('laptop.metal', sweep(0.312, 0.218, 0.009, [(3, 0, 0), (0.5, 1, 0.8), (0, 7.5, 0.6), (0.9, 8.4, 0.5), (3, 8.4, 0)], step=20))
    # Lid: its foot on the hinge, leaning back by 18 degrees.
    add('laptop.metal', move(block(-0.156, 0.156, 0.0, 0.214, -0.003, 0.003, 0.0022), 0, 0.0085, -0.106, tip=-18))
    add('laptop.dark', move(block(-0.15, 0.15, 0.008, 0.208, 0.0028, 0.0036, 0.0002, '-z'), 0, 0.0085, -0.106, tip=-18))
    add('laptop.dark', block(-0.135, 0.135, 0.0085, 0.0095, -0.088, 0.012, 0.0004))


def hall():
    """A padded chair for the audience, seen by the hundred, so it is kept very light. Faces -z."""
    pad = lambda w, d, h: sweep(w, d, 0.07, [(26, 0, 0), (4, 6, 8), (0, 22, 14), (4, h - 14, 16), (40, h, 0)], step=45, bend=50)
    add('hallchair.cloth', move(pad(0.47, 0.46, 78), 0, 0.395, -0.01))
    add('hallchair.cloth', move(pad(0.45, 0.47, 62), 0, 0.70, 0.245, tip=-97), move(sweep(0.45, 0.47, 0.07, [(0, 0, 0), (26, 4, 0)], step=45, bend=50), 0, 0.70, 0.243, tip=83))
    for x in (-0.19, 0.19):
        for z in (-0.17, 0.2):
            add('hallchair.cloth', loft([(x * 1.04, 0.0, z * 1.06, 0.011, 0.011), (x, 0.41, z, 0.015, 0.015)], 0.2, 90))


def main(path_):
    table(), chair(), clock(), glassware(), small(), hall()
    whole = {}
    for name in things:
        whole.setdefault(name.split('.')[0], []).append(name)
    meshes = {}
    for thing, names in whole.items():
        body = join([s[:3] for n in names for s in things[n] if 'glass' not in n])
        reach = {'chair': 0.45, 'hallchair': 0.6, 'table': 0.5}.get(thing, 0.06)
        if thing == 'table':
            # The floor under it and the board on it.
            body = join([body, block(-3, 3, -0.8, -0.75, -3, 3), block(-0.25, 0.25, 0, 0.02, -0.25, 0.25, 0.002)])
        elif thing in ('chair', 'hallchair'):
            body = join([body, block(-2, 2, -0.05, -0.0005, -2, 2)])
        for name in names:
            v, n, f = join([s[:3] for s in things[name]])
            uv = np.concatenate([s[3] for s in things[name]])
            shade = occlusion(v, n, (body[0], body[2]), reach, reach / 8, 96)
            # Dots do not survive three's loader.
            meshes[name.replace('.', '_')] = {'position': v, 'normal': n, 'uv': uv, 'color': np.column_stack([shade, np.ones(len(v)), np.ones(len(v))]), 'index': f}
            print(f'{name:18} {len(f)} triangles', flush=True)
    write_glb(path_, meshes)


if __name__ == '__main__':
    main(sys.argv[1])
