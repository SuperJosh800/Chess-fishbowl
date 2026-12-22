"""The knight's head, carved the way a knight is: drawn from the side, then cut to depth.

Nose towards +x, y up, z across, in millimetres. Returns a very fine mesh; pieces.py makes the ones we ship.
"""

import numpy as np

from scipy.ndimage import gaussian_filter

from sculpt import Sheet, ramp, smax, smin, smooth, spline, surface, to_distance

OUTLINE = [
    (9.4, -12, 1), (9.4, 8), (10.5, 13.5), (11.3, 19), (10.7, 24.6), (8.5, 29.8), (5.6, 34.4), (3.6, 38.2), (2.9, 41.4, 1),
    (6.0, 40.9), (8.9, 39.5), (10.9, 37.7), (12.6, 37.0), (13.9, 37.9, 1),
    (14.3, 38.5, 1), (15.7, 37.7), (17.1, 38.6), (17.9, 41.0), (17.5, 43.6), (15.8, 46.9), (13.2, 51.0), (11.0, 54.7),
    (9.5, 57.5), (8.2, 60.0), (6.2, 62.4), (3.4, 64.2), (0, 64.9), (-3.2, 63.8), (-6.4, 61.0), (-9.2, 56.6), (-11.3, 50.6), (-12.4, 43.6),
    (-12.6, 36), (-12.2, 28), (-11.6, 20), (-11.2, 13.5), (-11.0, 8), (-11.0, -12, 1),
]

# The neck goes on up inside the head, well clear of the muzzle.
NECK = OUTLINE[:8] + [(3.2, 46), (4.0, 53), (4.2, 59), (3.4, 64.2)] + OUTLINE[26:]

HEAD = [
    (2.9, 41.4), (6.0, 40.9), (8.9, 39.5), (10.9, 37.7), (12.6, 37.0), (13.9, 37.9), (15.7, 37.7), (17.1, 38.6), (17.9, 41.0),
    (17.5, 43.6), (15.8, 46.9), (13.2, 51.0), (11.0, 54.7), (9.5, 57.5), (8.2, 60.0), (6.2, 62.4), (3.4, 64.2), (0.2, 64.0),
    (-2.2, 61.0), (-3.7, 56.6), (-4.3, 51.8), (-3.4, 47.0), (-0.8, 43.2),
]

CREST = [(3.4, 64.2), (0, 64.9), (-3.2, 63.8), (-6.4, 61.0), (-9.2, 56.6), (-11.3, 50.6), (-12.4, 43.6), (-12.6, 36), (-12.2, 28), (-11.6, 20), (-11.2, 13.5), (-11, 8)]


def arch(t, power=2.0):
    """How a rounded edge rises from the outline: 0 at the edge, 1 where the face is flat."""
    return (1 - (1 - np.clip(t, 0, 1)) ** power) ** (1 / power)


def relief(step=0.05):
    """Half the thickness of the horse at every point of the side view."""
    s = Sheet(-15, 20, 8, 67, step)
    x, y = s.x, s.y
    inside = s.inside(spline(NECK, True))
    head_in = s.inside(spline(HEAD, True))
    crest_d, along, _ = s.line(spline(CREST))

    # Neck and chest: nearly round at the foot, flatter and thinner towards the crest.
    ys = [8, 12, 17, 24, 32, 40, 48, 56, 66]
    half = np.interp(y, ys, [12.3, 11.4, 10.5, 9.3, 8.2, 7.2, 6.4, 5.4, 4.2])
    half = half - 1.7 * ramp(0, 11, -x - 1) * ramp(16, 36, y)
    reach = np.interp(y, ys, [11, 10.5, 9.8, 8.6, 7.6, 6.6, 6, 5.6, 5])
    neck = half * arch(inside / reach, 2.15)
    # A long hollow behind the chest muscle keeps the neck from looking like a sausage.
    hollow, _, _ = s.line(spline([(2.4, 40), (1.0, 34), (2.6, 27.5), (6.0, 21), (8.8, 15)]))
    neck -= 0.75 * np.exp(-((hollow / 2.3) ** 2)) * ramp(12, 18, y)
    # Distances to an outline have creases down the middle of the shape; smooth them out of the big forms.
    soft = lambda v, mm: np.where(inside > 0, gaussian_filter(np.maximum(v, 0) ** 2, mm / step) ** 0.5, v)
    keep = ramp(0.6, 2.4, inside)
    neck = neck * (1 - keep) + soft(neck, 0.9) * keep

    # The mane: locks that fall from the crest, each with a full back and a sharp cut under it.
    width = 5.15
    sweep = 0.62 * crest_d + 0.052 * crest_d**2
    u = (along - 3.2 - sweep) / width
    cell = np.floor(u)
    f = u - cell
    long = 8.7 + 1.5 * np.sin(cell * 2.4 + 0.6) + 1.2 * ramp(16, 34, along)
    # Tips come to a point low down on each lock.
    tip = long * (0.42 + 0.58 * np.where(f < 0.72, np.sin(np.pi / 2 * f / 0.72), np.cos(np.pi / 2 * (f - 0.72) / 0.28)) ** 0.7)
    edge = tip - crest_d
    body = np.where(f < 0.72, np.sin(np.pi / 2 * np.clip(f / 0.72, 0, 1)) ** 0.75, np.cos(np.pi / 2 * np.clip((f - 0.72) / 0.28, 0, 1)) ** 0.55)
    strand = 0.16 * (np.cos(2 * np.pi * (f * 3.0 + 0.16 * crest_d / 8)) - 1) * ramp(0.1, 0.3, f) * ramp(1.0, 0.75, f)
    ends = ramp(2.0, 6.5, along) * ramp(57.5, 52, along) * ramp(-0.4, 0.2, u)
    lift = (1.75 * body + strand - 0.3) * ramp(-0.05, 1.0, edge) * ends
    mane = lift
    # The cuts reach the crest itself, so the outline is notched too.
    notch = (1 - body) * ends * np.exp(-((crest_d / 3.2) ** 2)) * 0.62
    crested = half * arch(np.maximum(inside - notch, 0) / np.minimum(reach, 5.2), 2.0)
    near = np.exp(-((crest_d / 8) ** 4)) * ends
    neck = neck * (1 - near) + np.minimum(crested, neck + 0.6) * near
    neck = neck + mane * arch(np.maximum(inside - notch, 0) / 2.2)

    # Along the head: 0 at the poll, 1 at the lips. `drop` is the distance below the line of the nose.
    ax, ay = 0.536, -0.844
    t = ((x - 1.5) * ax + (y - 63.5) * ay) / 30.0
    nose = spline([(3.4, 64.2), (6.2, 62.4), (8.2, 60.0), (9.5, 57.5), (11.0, 54.7), (13.2, 51.0), (15.8, 46.9), (17.5, 43.6), (17.9, 41.0), (17.1, 38.6)])
    drop, _, _ = s.line(nose)
    full = np.interp(t, [-0.05, 0.1, 0.24, 0.42, 0.6, 0.76, 0.88, 1.0], [5.0, 6.7, 7.6, 7.3, 5.3, 4.15, 4.55, 3.7])
    top = np.interp(t, [0, 0.2, 0.4, 0.6, 0.8, 1.0], [3.4, 4.3, 3.3, 2.2, 1.9, 2.0])
    slope = np.interp(t, [0, 0.25, 0.5, 0.75, 1.0], [0.95, 0.95, 0.74, 0.62, 0.72])
    # Two planes meet along the facial crest: the bridge falls away above, the cheek stands upright below.
    planes = smin(full, top + slope * drop, 0.55)
    rear = np.interp(t, [0.1, 0.35, 0.55, 0.75, 1], [1.5, 1.7, 2.6, 2.8, 2.6])
    nearnose = np.exp(-((drop / 4.0) ** 2))
    rim = rear * (1 - nearnose) + 2.7 * nearnose
    skull = planes * arch(head_in / rim, 2.2)
    keep = ramp(0.5, 1.8, head_in)
    skull = skull * (1 - keep) + gaussian_filter(np.where(head_in > 0, skull, 0) ** 2, 0.5 / step) ** 0.5 * keep
    # The plate of the cheek, with a clean edge that dies away towards the mouth.
    disc, du, _ = s.ellipse((2.2, 49.6), (6.9, 6.0), 118)
    dome = 7.75 - 0.011 * ((x - 2.2) ** 2 + (y - 49.6) ** 2)
    face = ramp(0.4, -3.2, disc)
    skull = np.where(head_in > 0, skull * (1 - face) + smin(skull + 1, dome, 1.0) * face, skull)
    # Crisp at the back and under the jaw, soft where it runs into the face.
    ahead = ramp(-1, 4.5, (x - 2.2) * 0.83 + (y - 49.6) * -0.1)
    skull += 0.6 * (ramp(0.35, -0.5, disc) * (1 - ahead) + ramp(1.2, -3.5, disc) * ahead) * ramp(-0.2, 1.0, head_in)
    skull -= 0.38 * np.exp(-(((disc - 0.65) / 0.55) ** 2)) * ramp(0.4, 1.6, head_in) * (1 - 0.75 * ahead)
    # The hollow that runs from the cheek down to the corner of the mouth.
    lane, _, _ = s.line(spline([(9.8, 50.0), (11.6, 46.2), (12.2, 43.2)]))
    skull -= 0.55 * np.exp(-((lane / 1.5) ** 2)) * ramp(0, 2, head_in)

    # Eye: a deep socket under a firm brow, an almond opening, a round ball.
    turn = -52
    eye = (6.95, 55.3)
    pit, _, _ = s.ellipse((eye[0] + 0.1, eye[1] - 0.1), (3.5, 2.35), turn)
    skull -= 0.95 * ramp(1.1, -1.3, pit)
    brow, along_brow, _ = s.line(spline([(3.6, 58.9), (6.4, 59.0), (8.6, 56.6), (9.9, 53.4)]))
    skull += 0.62 * np.exp(-((brow / 0.85) ** 2)) * ramp(0, 2.5, along_brow) * ramp(7.7, 5, along_brow)
    _, a, b = s.ellipse(eye, (1, 1), turn)
    lens = np.maximum(np.hypot(a - 0.1, b + 1.45) - 2.32, np.hypot(a + 0.1, b - 1.15) - 1.98)
    base = gaussian_filter(skull, 0.6 / step)
    ball = base + 0.66 - 0.16 * (a**2 + 1.6 * b**2)
    skull += 0.62 * np.exp(-(((lens - 0.3) / 0.27) ** 2)) - 0.3 * np.exp(-(((lens - 1.0) / 0.3) ** 2)) * (b > -0.6)
    # The upper lid hangs a little over the ball.
    skull += 0.25 * np.exp(-(((lens - 0.3) / 0.3) ** 2)) * ramp(-0.3, 0.8, b)
    skull = np.where(lens < 0.12, np.maximum(ball * ramp(0.12, -0.25, lens) + (base - 0.16) * (1 - ramp(0.12, -0.25, lens)), base - 0.16), skull)

    # Nostril: a comma with a raised rim.
    hole = np.minimum(s.ellipse((15.55, 42.35), (1.55, 0.95), 62)[0], s.ellipse((14.75, 43.3), (1.05, 0.55), 10)[0])
    skull += 0.55 * np.exp(-(((hole - 0.45) / 0.5) ** 2)) - 1.55 * ramp(0.12, -0.75, hole)
    # Mouth and lips.
    mouth, run, _ = s.line(spline([(14.4, 38.0), (13.0, 39.6), (11.4, 40.9), (10.4, 42.2)]))
    skull -= 1.0 * np.exp(-((mouth / 0.34) ** 2)) * ramp(5.6, 3.8, run)
    skull += 0.3 * np.exp(-(((mouth - 0.95) / 0.6) ** 2)) * ramp(5.0, 2.5, run)
    skull = np.where(head_in > 0, skull, 0)

    neck = np.where(inside > 0, neck, 0)
    z = smax(neck, skull, 0.35)
    return s, np.maximum(inside - notch, head_in), np.maximum(z, 0)


def volume(step=0.2):
    """The whole carving as distances on a grid, and where that grid starts."""
    s, inside, z = relief(step / 2)
    k = 2
    z, inside = z[::k, ::k], inside[::k, ::k]
    xs, ys = s.xs[::k], s.ys[::k]
    zs = np.arange(-15, 15 + step / 2, step)
    square = np.where(inside > 0, z**2, 9 * inside)
    # Above the poll there is room for the ears.
    top = np.arange(ys[-1] + step, 74, step)
    square = np.concatenate([square, np.repeat(square[:, -1:], len(top), 1) - 9 * (top - ys[-1])], 1)
    ys = np.concatenate([ys, top])
    X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij', sparse=True)
    d = to_distance((Z**2 - square[:, :, None]).astype(np.float32), step)
    a = np.abs(Z)

    # Ears: pricked leaves with a hollow that opens forwards and out.
    foot, tip = np.array([1.6, 62.0, 3.2]), np.array([3.7, 72.0, 2.55])
    way = tip - foot
    h = ((X - foot[0]) * way[0] + (Y - foot[1]) * way[1] + (a - foot[2]) * way[2]) / (way @ way)
    hc = np.clip(h, 0, 1)
    px, pz = X - foot[0] - hc * way[0], a - foot[2] - hc * way[2]
    py = Y - foot[1] - hc * way[1]
    girth = np.interp(hc, [0, 0.25, 0.5, 0.8, 1], [2.2, 2.65, 2.25, 1.05, 0.12]).astype(np.float32)
    ear = np.sqrt((px / 1.12) ** 2 + (pz / 0.8) ** 2 + py**2) - girth
    fx, fz = 0.83, 0.56
    hollow = np.sqrt((px - fx * girth * 1.05) ** 2 + (pz - fz * girth * 0.9) ** 2) - girth * 0.78
    hollow = np.maximum(hollow, 0.16 - h)
    ear = smax(ear, -hollow, 0.25)
    d = smin(d, ear, 0.7)

    # The forelock falls between the ears onto the brow, in three strands.
    lock = [np.array(p) for p in [(-0.5, 64.9), (4.6, 64.0), (7.6, 60.9), (9.45, 57.2)]]
    fore = np.full(np.broadcast_shapes(X.shape, Y.shape, Z.shape), 99.0, np.float32)
    total = 0
    for i, (p, q) in enumerate(zip(lock[:-1], lock[1:])):
        w = q - p
        h = np.clip(((X - p[0]) * w[0] + (Y - p[1]) * w[1]) / (w @ w), 0, 1)
        g = (i + h) / 3
        wide = np.interp(g, [0, 0.35, 0.7, 1], [2.0, 2.5, 1.9, 0.25])
        thick = np.interp(g, [0, 0.35, 0.8, 1], [1.3, 1.25, 0.95, 0.2])
        strand = 0.28 * np.abs(np.sin(np.clip(a / wide, 0, 1) * np.pi * 1.5)) - 0.2
        off = np.sqrt((X - p[0] - h * w[0]) ** 2 + (Y - p[1] - h * w[1]) ** 2)
        fore = np.minimum(fore, (np.sqrt((off / thick) ** 2 + (Z / wide) ** 2) - 1) * np.minimum(thick, wide) - strand * 0.6)
    d = smin(d, fore, 0.3)

    # The carving spreads into the round of its turned foot.
    round_ = np.sqrt(X**2 + Z**2)
    disc = np.maximum(round_ - 12.5, Y - 11.0)
    d = smin(d, disc, 2.2)
    return d.astype(np.float32), (xs[0], ys[0], zs[0])


if __name__ == '__main__':
    import sys

    step = float(sys.argv[1]) if len(sys.argv) > 1 else 0.2
    v, f = surface(*volume(step), step)
    np.savez(sys.argv[2] if len(sys.argv) > 2 else 'knight.npz', v=v, f=f)
    print(len(v), len(f))
