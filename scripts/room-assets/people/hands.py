"""Works out how the hands hold things: finger joints solved so that the pads touch what they should.

Everything is in hand space: the wrist joint at the origin, fingers along +z, the back of the hand up (+y). It is
solved for the right hand; the left is its mirror image. The page turns the results back into bone turns.
"""

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

import human
from human import BODY, ID
from pose import frame, unit

# Grip sizes: the neck of each piece, from src/room/layout.ts.
NECKS = {'k': 0.0092, 'q': 0.0082, 'b': 0.0093, 'n': 0.0098, 'r': 0.0125, 'p': 0.0094}
# Radius in millimetres of each piece as modelled in set.py, every 3 mm up from its foot, and how high fingers take it.
OUTLINE = {
    'k': (69, [18.5, 19.0, 18.8, 18.0, 15.0, 10.9, 9.0, 7.7, 6.8, 6.2, 5.8, 5.5, 5.3, 5.1, 5.1, 5.3, 5.6, 11.1, 10.1, 6.4, 7.0, 7.6, 8.4, 9.2, 10.1, 11.1, 11.0, 8.2, 3.3, 5.0, 5.1, 5.0, 2.6]),
    'q': (66, [17.7, 18.2, 18.0, 17.2, 14.2, 10.2, 8.3, 7.1, 6.2, 5.6, 5.2, 5.0, 4.9, 4.8, 4.9, 5.2, 10.4, 10.2, 5.9, 6.2, 6.7, 7.3, 8.1, 9.0, 10.1, 11.2, 11.7, 5.5, 3.5, 3.4]),
    'r': (50, [16.0, 16.5, 16.3, 15.5, 12.6, 9.9, 9.0, 8.4, 8.0, 7.6, 7.2, 7.1, 7.2, 7.5, 9.0, 11.6, 11.3, 12.4, 12.5, 12.5, 12.4]),
    'b': (57, [16.0, 16.5, 16.3, 15.5, 12.6, 8.8, 7.1, 6.0, 5.3, 4.8, 4.5, 4.3, 4.3, 4.7, 9.3, 8.5, 8.2, 9.1, 9.3, 9.3, 8.7, 7.7, 6.1, 4.1, 3.4, 3.2]),
    'n': (53, [12.8, 16.5, 15.5, 12.6, 11.9, 11.2, 11.3, 11.6, 11.1, 10.5, 10.5, 10.1, 10.6, 11.7, 10.9, 11.2, 10.3, 10.1, 9.4, 8.6, 7.5, 5.6, 4.4, 4.4, 4.5]),
    'p': (41, [14.3, 14.8, 14.6, 13.8, 10.9, 7.3, 5.8, 4.8, 4.1, 4.0, 5.3, 8.6, 8.4, 9.3, 9.4, 9.1, 7.7, 3.4]),
}
# How the hand is held while picking something up: see reachTurn in src/room/players.ts.
UP = unit([0, 0.72, -0.70])  # the way up, felt from inside the hand
AHEAD = unit([0, 0.70, 0.72])
SIDE = np.array([1.0, 0, 0])  # towards the thumb, for a right hand

# Comfortable angles: fingers [bend, spread, bend, bend]; thumb [three turns at its root, bend, bend].
RELAXED = {'fingers': [[0.18, 0, 0.25, 0.15], [0.22, 0, 0.3, 0.18], [0.28, 0, 0.35, 0.2], [0.32, 0, 0.36, 0.2]], 'thumb': [0, 0, 0, 0.1, 0.1]}


def canon(rig, s):
    """The hand's own axes in the rest pose, as columns."""
    along = unit(rig.rest(f'f{s}20') - rig.rest(f'hand{s}'))
    across = rig.rest(f'f{s}10') - rig.rest(f'f{s}40')  # towards the thumb
    down = np.cross(across, along) * (-1 if s == 'L' else 1)
    f = frame(along, down)  # columns: palm, fingers, palm x fingers
    y, z = -f[:, 0], f[:, 1]
    return np.column_stack([np.cross(y, z), y, z])


class Hand:
    def __init__(self, v, rig, pads):
        s = 'R'
        self.k = k = canon(rig, s)
        wrist = rig.rest(f'hand{s}')
        to = lambda p: (np.asarray(p) - wrist) @ k
        self.joint = np.array([[to(rig.rest(f'f{s}{f}{i}')) for i in range(3)] for f in range(5)])
        self.tip = np.array([to(rig.tips[f'{s}{f}']) for f in range(5)])
        self.pad = np.array([to(pads[f'{s}{f}'][0]) for f in range(5)])
        self.face = np.array([pads[f'{s}{f}'][1] @ k for f in range(5)])
        self.axis = np.array([rig.knuckle(s, f) @ k for f in range(5)])
        b = human.base()
        w = b['w'][:BODY]
        ids = [ID[f'hand{s}']] + [ID[f'f{s}{f}{i}'] for f in range(5) for i in range(3)]
        mine = w[:, ids].sum(1) > 0.5
        self.v = to(v[:BODY][mine])
        self.w = w[mine][:, ids] / w[mine][:, ids].sum(1, keepdims=True)
        q = b['quads'][b['group'] == 0]
        q = q[mine[q].all(1)]
        remap = np.cumsum(mine) - 1
        self.f = remap[q]
        # Thickness of the finger ends, for fingers that lie on a table.
        self.x0 = np.concatenate([np.ravel(RELAXED['fingers']), RELAXED['thumb']])

    def turns(self, x):
        """Local turn of each finger bone, in hand space: thumb first, three per finger."""
        out = np.empty((5, 3, 3, 3))
        t = x[16:]
        out[0, 0] = Rotation.from_rotvec(t[:3]).as_matrix()
        out[0, 1] = Rotation.from_rotvec(self.axis[0] * t[3]).as_matrix()
        out[0, 2] = Rotation.from_rotvec(self.axis[0] * t[4]).as_matrix()
        for f in range(1, 5):
            a, spread, b, c = x[4 * (f - 1) : 4 * f]
            out[f, 0] = Rotation.from_rotvec([0, spread, 0]).as_matrix() @ Rotation.from_rotvec(self.axis[f] * a).as_matrix()
            out[f, 1] = Rotation.from_rotvec(self.axis[f] * b).as_matrix()
            out[f, 2] = Rotation.from_rotvec(self.axis[f] * c).as_matrix()
        return out

    def bones(self, x):
        t = self.turns(x)
        r, p = np.empty((16, 3, 3)), np.zeros((16, 3))
        r[0] = np.eye(3)
        for f in range(5):
            for i in range(3):
                k, up = 1 + f * 3 + i, f * 3 + i if i else 0
                r[k] = r[up] @ t[f, i]
                p[k] = self.joint[f, i] if i == 0 else p[up] + r[up] @ (self.joint[f, i] - self.joint[f, i - 1])
        return r, p

    def pads(self, x):
        """Where the pads are and the way they face."""
        r, p = self.bones(x)
        k = [3 + 3 * f for f in range(5)]
        at = np.array([p[j] + r[j] @ (self.pad[f] - self.joint[f, 2]) for f, j in enumerate(k)])
        return at, np.array([r[j] @ self.face[f] for f, j in enumerate(k)])

    def skin(self, x):
        r, p = self.bones(x)
        rest = np.vstack([np.zeros(3), self.joint.reshape(-1, 3)])
        t = p - np.einsum('nij,nj->ni', r, rest)
        return np.einsum('vn,nij,vj->vi', self.w, r, self.v) + self.w @ t

    def solve(self, wish, x0=None, comfort=0.006, stiff=None):
        """Finds joint angles near the comfortable ones that meet `wish(x)`, a list of misses in metres."""
        x0 = self.x0 if x0 is None else x0
        stiff = np.ones(21) if stiff is None else stiff
        lo = np.concatenate([np.tile([-0.35, -0.3, -0.05, -0.1], 4), [-1.3, -1.3, -1.3, -0.35, -0.5]])
        hi = np.concatenate([np.tile([1.55, 0.3, 1.8, 1.2], 4), [1.3, 1.3, 1.3, 1.0, 1.3]])

        def miss(x):
            # The last joint of a finger follows the one before it.
            follow = [0.35 * comfort * (x[4 * f + 3] - 0.55 * x[4 * f + 2]) for f in range(4)]
            return np.concatenate([np.ravel(wish(x)), comfort * 0.12 * stiff * (x - x0), follow])

        return least_squares(miss, np.clip(x0, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), x_scale=0.3, max_nfev=200).x


def angles(fingers, thumb):
    return np.concatenate([np.ravel(fingers), thumb]).astype(float)


def grip(hand, kind, room=0.0, start=None):
    """Thumb against index and middle finger, round an upright neck. Returns the joints and where the neck is."""
    reach = NECKS[kind] + room
    held, outline = OUTLINE[kind]
    heights, radii = (np.arange(len(outline)) * 3.0 - held) / 1000, np.array(outline) / 1000
    some = np.arange(0, len(hand.v), 2)

    def deep(x):
        d = hand.skin(x[:21])[some] - x[21:24]
        up = d @ UP
        out = np.linalg.norm(d - np.outer(up, UP), axis=1)
        return np.maximum(np.interp(up, heights, radii, -1, -1) + room * 0.5 - out - 0.0006, 0)

    def wish(x):
        at, face = hand.pads(x[:21])
        c = x[21:24]
        turned = x[24]
        out = []
        ahead, side = AHEAD, SIDE
        ways = {0: np.pi + turned, 1: turned - 0.10, 2: turned - 1.15}
        for f, a in ways.items():
            way = np.cos(a) * ahead - np.sin(a) * -side
            want = c + way * reach
            out.append((at[f] - want) @ way)
            out.append(((at[f] - want) @ np.cross(way, UP)) * (1 if f < 2 else 0.6))
            out.append(((at[f] - c) @ UP - (0.0 if f < 2 else -0.004)) * (0.8 if f < 2 else 0.3))
            out.append(0.006 * np.linalg.norm(face[f] + way) * (1 if f < 2 else 0.5))
        out.append(0.004 * (turned - 0.35))
        return np.array(out)

    base = angles([[0.75, 0.0, 0.75, 0.35], [0.8, 0.0, 0.8, 0.35], [1.0, 0, 1.0, 0.5], [1.05, 0, 1.0, 0.5]], [0.1, -0.35, 0.2, 0.2, 0.25]) if start is None else start[0]
    p0, _ = hand.pads(base)
    c0 = (p0[0] + p0[1]) / 2 if start is None else start[1]
    x0 = np.concatenate([base, c0, [0.35]])
    lo = np.concatenate([np.tile([-0.35, -0.3, 0.05, 0.0], 4), [-1.4, -1.4, -1.4, -0.3, -0.4], c0 - 0.05, [-0.6]])
    hi = np.concatenate([np.tile([1.5, 0.3, 1.7, 1.0], 4), [1.4, 1.4, 1.4, 0.9, 1.1], c0 + 0.05, [1.3]])
    weight = np.concatenate([np.full(21, 0.0011), np.zeros(4)])
    weight[8:16] *= 3
    # First a clean pinch, then the skin eased out of the flare above and below the neck.
    got = x0
    for clear, n in ((0, 200), (1.5, 120)):
        got = least_squares(lambda x: np.concatenate([wish(x), clear * deep(x) if clear else [], weight * (x - x0), [0.002 * (x[4 * f + 3] - 0.5 * x[4 * f + 2]) for f in range(2)]]), np.clip(got, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), x_scale=np.r_[np.full(21, 0.3), np.full(3, 0.02), 0.3], max_nfev=n).x
    at, _ = hand.pads(got[:21])
    d = at[:3] - got[21:24]
    d = d - np.outer(d @ UP, UP)
    return got[:21], got[21:24], np.abs(np.linalg.norm(d, axis=1) - reach)


def lying(hand, height, pitch, bend=1.0, tips=0.0005):
    """A hand resting on a table: the wrist joint `height` above it, fingertips and thumb just touching."""
    down = np.array([0, -np.cos(pitch), np.sin(pitch)])
    x0 = hand.x0.copy()
    x0[:16] *= bend
    x0[[1, 5, 9, 13]] = [-0.07, 0.0, 0.08, 0.17]
    x0[16:] = [-0.25, 0.1, 0.35, 0.05, 0.1]
    some = np.arange(0, len(hand.v), 3)

    def wish(x):
        at, face = hand.pads(x)
        r, p = hand.bones(x)
        tip = p[3] + r[3] @ (hand.tip[0] - hand.joint[0, 2])
        low = np.maximum(hand.skin(x)[some] @ down - height + 0.0002, 0)
        return np.concatenate([(at @ down - (height - tips)) * np.array([0.6, 1, 1, 1, 1]), [0.35 * ((tip - at[0]) @ down), 0.012 * min(face[0] @ down - 0.55, 0)], low])

    return hand.solve(wish, x0, 0.004)


TILT = 0.48  # how far the hands of a handshake point down
SHAKE = angles([[0.25, -0.05, 0.35, 0.2], [0.42, 0, 0.5, 0.3], [0.65, 0.06, 0.65, 0.35], [0.7, 0.12, 0.65, 0.35]], [0.15, -0.1, 0.15, 0.2, 0.3])


def shapes(v, rig, pads):
    """Every hand shape the room uses, as fifteen turns (x, y, z, w) in hand space for a right hand."""
    h = Hand(v, rig, pads)
    out, report = {}, {}
    out['rest'] = lying(h, 0.040, 0.10)
    out['flat'] = lying(h, 0.040, 0.10, 0.4)
    fist = [[1.25, 0.0, 1.45, 0.75], [1.32, 0, 1.5, 0.8], [1.38, 0, 1.5, 0.8], [1.42, 0, 1.45, 0.8]]
    loose = [[0.95, -0.03, 1.1, 0.55], [1.02, 0, 1.15, 0.6], [1.08, 0.05, 1.2, 0.6], [1.12, 0.1, 1.2, 0.6]]
    for name, bend in (('fist', fist), ('loose', loose)):
        x0 = angles(bend, [0.3, -0.5, 0.35, 0.35, 0.5])

        def over(x):
            r, p = h.bones(x)
            # The thumb lies across the middle joints of the index and middle fingers.
            index = p[5] + r[5] @ ((h.joint[1, 2] - h.joint[1, 1]) * 0.6) + r[5] @ (-h.face[1]) * 0.0095
            middle = p[8] + r[8] @ ((h.joint[2, 2] - h.joint[2, 1]) * 0.45) + r[8] @ (-h.face[2]) * 0.0105
            return h.pads(x)[0][0] - (index * 0.5 + middle * 0.5)

        stiff = np.ones(21)
        stiff[:16] = 60
        out[name] = h.solve(over, x0, 0.004, stiff)
    out['cup'] = angles([[0.5, -0.05, 0.5, 0.3], [0.52, 0, 0.55, 0.3], [0.56, 0.07, 0.56, 0.3], [0.6, 0.14, 0.55, 0.3]], [0.1, -0.05, 0.15, 0.1, 0.2])
    out['wave'] = angles([[-0.05, 0.12, 0.05, 0.02], [-0.08, 0.02, 0.05, 0.02], [-0.06, -0.09, 0.06, 0.02], [0.0, -0.2, 0.08, 0.02]], [0.0, 0.35, -0.1, -0.1, -0.1])
    out['shake'] = SHAKE
    # Round a tumbler, 33 mm in radius, its axis along x.
    out['hold'] = around(h, 0.035)
    grips, last = {}, None
    for name, _ in sorted(NECKS.items(), key=lambda k: k[1]):
        x, c, miss = grip(h, name, 0, last)
        last = (x, c)
        wide, c2, _ = grip(h, name, 0.013, last)
        # The open hand waits round the same spot.
        grips[name] = {'closed': x, 'at': c, 'open': wide, 'openAt': c2}
        report[name] = miss
    return h, out, grips, report


def around(h, radius):
    """Fingers wrapped round an upright glass held in front of the palm."""
    x0 = angles([[0.55, 0.04, 0.6, 0.35], [0.55, 0, 0.62, 0.35], [0.56, -0.02, 0.62, 0.35], [0.58, -0.06, 0.6, 0.35]], [0.2, -0.3, 0.2, 0.15, 0.25])

    def wish(x):
        at, _ = h.pads(x)
        c = np.array([0, -radius - 0.012, 0.078])
        d = at - c
        d[:, 0] = 0
        return np.linalg.norm(d, axis=1) - radius

    return h.solve(wish, x0, 0.004)


class Touch:
    """Brings a right hand to rest against something without going through it."""

    def __init__(self, hand, solid, table=None):
        self.h, self.solid, self.table = hand, solid, table
        # Points spread over the hand, enough to notice a finger going in.
        self.some = np.arange(0, len(hand.v), 3)
        self.small = Hand.__new__(Hand)
        self.small.__dict__.update(hand.__dict__)
        self.small.v, self.small.w = hand.v[self.some], hand.w[self.some]

    def turn(self, z):
        return Rotation.from_rotvec(z[24:27]).as_matrix() @ self.base

    def place(self, z, p):
        return p @ self.turn(z).T + z[21:24]

    def depth(self, p):
        d = np.zeros(len(p))
        for i, q in enumerate(p.tolist()):
            c, n, _, far = self.solid.tree.find_nearest(q, 0.04)
            if c is not None and (q[0] - c[0]) * n[0] + (q[1] - c[1]) * n[1] + (q[2] - c[2]) * n[2] < 0:
                d[i] = far
        return d

    def solve(self, wrist, fingers, palm, start, goals, loose=1.0, rounds=60, firm=1.0):
        """`goals(pads, bones(local point) -> place)` lists the misses, in metres."""
        y = -np.asarray(palm, float)
        zed = unit(fingers)
        y = unit(y - zed * (y @ zed))
        self.base = np.column_stack([np.cross(y, zed), y, zed])
        z0 = np.concatenate([start, wrist, np.zeros(3)])
        lo = np.concatenate([np.tile([-0.35, -0.3, -0.05, -0.1], 4), [-1.3, -1.3, -1.3, -0.35, -0.5], np.asarray(wrist) - 0.09, np.full(3, -0.9)])
        hi = np.concatenate([np.tile([1.5, 0.3, 1.75, 1.1], 4), [1.3, 1.3, 1.3, 1.0, 1.2], np.asarray(wrist) + 0.09, np.full(3, 0.9)])
        comfort = np.concatenate([np.full(21, 0.0012), np.full(3, 0.02 * firm), np.full(3, 0.004 * firm)]) * loose

        def miss(z, want, clear):
            r, p = self.h.bones(z[:21])
            spot = lambda bone, local: self.place(z, p[bone] + r[bone] @ (local - (self.h.joint.reshape(-1, 3)[bone - 1] if bone else 0)))
            pads, _ = self.h.pads(z[:21])
            skin = self.place(z, self.small.skin(z[:21]))
            deep = self.depth(skin)
            if self.table is not None:
                deep = np.maximum(deep, self.table - skin[:, 1])
            follow = [0.0008 * (z[4 * f + 3] - 0.55 * z[4 * f + 2]) for f in range(4)]
            return np.concatenate([want * np.ravel(goals(self.place(z, pads), spot)), clear * np.maximum(deep - 0.0008, 0), comfort * (z - z0), follow])

        z = z0
        # First find the pose, then ease the skin out of whatever it still presses into.
        for want, clear, n in ((1, 1.6, rounds), (0.5, 8, rounds // 2)):
            z = least_squares(miss, np.clip(z, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), x_scale=np.r_[np.full(21, 0.3), np.full(3, 0.02), np.full(3, 0.2)], max_nfev=n, diff_step=1e-4, args=(want, clear)).x
        skin = self.place(z, self.h.skin(z[:21]))
        return {'joints': z[:21], 'wrist': z[21:24], 'turn': self.turn(z), 'deep': self.depth(skin).max()}


def mirrored(solid_v, f):
    from meshes import Surface

    return Surface(solid_v * [-1, 1, 1], f[:, ::-1])


def clasped(pair, starts):
    """Two right hands in each other. Places are from the middle of the clasp, +z towards the other person.

    The palms are brought together, thumb web to thumb web, and then every finger closes until it meets the other hand.
    """
    from meshes import Surface

    round_ = np.array([-1.0, 1, -1])
    turn = np.column_stack([[0, np.cos(TILT), np.sin(TILT)], [-1.0, 0, 0], [0, -np.sin(TILT), np.cos(TILT)]])
    web = np.array([0.0, 0.022, 0.004])
    open_ = angles([[0.02, 0.02, 0.06, 0.03], [0.02, 0, 0.06, 0.03], [0.02, -0.02, 0.06, 0.03], [0.02, -0.04, 0.06, 0.03]], [0.0, 0.42, 0.1, -0.1, -0.1])
    shut = angles([[0.75, 0.02, 1.05, 0.55], [0.85, 0, 1.15, 0.6], [0.95, -0.02, 1.2, 0.6], [1.05, -0.04, 1.2, 0.6]], [0.75, -0.1, 0.3, 0.45, 0.5])
    held = [{'joints': open_.copy(), 'wrist': web - turn @ np.array([0.026, 0.0, 0.069]), 'turn': turn} for _ in pair]
    far = 0.0

    def skin(me, points=None):
        x = held[me]
        return pair[me].skin(x['joints']) @ turn.T + x['wrist'] - [far, 0, 0]

    def deep(p, solid, room=0.0):
        worst = 0.0
        for q in p.tolist():
            c, n, _, d = solid.tree.find_nearest(q, 0.03)
            if c is not None and (q[0] - c[0]) * n[0] + (q[1] - c[1]) * n[1] + (q[2] - c[2]) * n[2] < 0:
                worst = max(worst, d)
        return worst

    other = lambda me: Surface(skin(1 - me) * round_, pair[1 - me].f)
    def palm(me):
        h = pair[1 - me]
        return Surface(skin(1 - me) * round_, h.f[(h.w[h.f][:, :, :4].sum(2) > 0.6).all(1)])

    # Palms: apart until they no more than touch.
    lo, hi = 0.0, 0.05
    for _ in range(9):
        far = (lo + hi) / 2
        lo, hi = (far, hi) if max(deep(skin(m)[pair[m].w[:, :4].sum(1) > 0.6], palm(m)) for m in (0, 1)) > 0.006 else (lo, far)
    far = hi
    # Fingers: they close together, a little at a time, and each stops where it touches.
    part = [[3 * f + 1 + i for i in range(3)] for f in range(5)]
    slots = [np.r_[16:21]] + [np.r_[4 * f : 4 * f + 4] for f in range(4)]
    done = np.zeros((2, 5), bool)
    much = np.zeros((2, 5))
    for _ in range(40):
        for me in (0, 1):
            solid = other(me)
            for f in range(5):
                if done[me, f] or much[me, f] >= 1:
                    continue
                before = held[me]['joints'].copy()
                k = much[me, f] + 0.025
                x = before.copy()
                x[slots[f]] = open_[slots[f]] * (1 - k) + shut[slots[f]] * k
                held[me]['joints'] = x
                mine = pair[me].w[:, part[f]].sum(1) > 0.6
                if deep(skin(me)[mine], solid) > (0.0062 if f == 0 else 0.0028):
                    held[me]['joints'] = before
                    done[me, f] = True
                else:
                    much[me, f] = k
    for me in (0, 1):
        held[me]['deep'] = deep(skin(me), other(me))
        held[me]['wrist'] = held[me]['wrist'] - [far, 0, 0]
    return held


def poses(h, shape, v, rig, other=None, top=0.185):
    """Hands that touch the face or each other. Places are from the head joint, or from the hips."""
    from meshes import Surface

    b = human.base()
    q = b['quads'][b['group'] == 0]
    o = rig.rest('head')
    face = q[(v[q].mean(1)[:, 1] > o[1] - 0.10) & (np.abs(v[q].mean(1)[:, 0]) < 0.1)]
    head = Surface(v[:BODY] - o, face)
    e = rig.rest('eyeR') - o

    def on(x, y, way=(0, 0, 1)):
        """A point of the face, seen along `way`: measured from the middle between the eyes."""
        w = unit(way)
        start = np.array([x, e[1] + y, e[2] - 0.05]) + w * 0.3
        hit = head.tree.ray_cast(start.tolist(), (-w).tolist())
        assert hit[0] is not None, (x, y)
        return np.array(hit[0])

    t = Touch(h, head)
    out = {}
    # Thumb under the jaw, forefinger along the cheek, the others folded before the chin.
    jaw, cheek, chin = on(-0.046, -0.095, (-0.6, -0.75, 0.2)), on(-0.064, -0.018, (-0.85, 0, 0.5)), on(-0.026, -0.088, (-0.3, -0.1, 1))
    start = angles([[0.55, -0.05, 0.35, 0.15], [1.1, 0, 1.25, 0.6], [1.2, 0.03, 1.35, 0.7], [1.25, 0.06, 1.35, 0.7]], [0.2, 0.1, 0.1, 0.1, 0.2])
    mid = lambda f, k: (h.joint[f, 2] * k + h.joint[f, 1] * (1 - k)) + h.face[f] * 0.0

    def think(pad, spot):
        return np.concatenate([pad[0] - jaw, (pad[1] - cheek), (spot(1 + 2 * 3 + 1, mid(2, 0.5)) - (chin + [-0.004, 0.0, 0.011])) * 0.4])

    out['think'] = t.solve([-0.082, -0.135, 0.090], [0.08, 0.97, -0.05], [0.72, 0.0, -0.68], start, think)
    # The chin on the back of a loose fist.
    under = on(-0.006, -0.118, (0, -0.85, 0.5))

    def prop(pad, spot):
        back = h.joint[2, 0] * 0.35 + h.joint[2, 1] * 0.65 - h.face[2] * 0.012
        beside = h.joint[3, 0] * 0.35 + h.joint[3, 1] * 0.65 - h.face[3] * 0.012
        return np.concatenate([spot(1 + 2 * 3, back) - under, (spot(1 + 3 * 3, beside) - under - [0.018, 0, 0.0]) * 0.4])

    out['prop'] = t.solve([-0.035, -0.150, 0.125], [0.35, 0.45, -0.8], [0.15, -0.85, -0.5], shape['loose'], prop)
    # Fingertips on the forehead, thumb at the temple.
    brow = [on(-0.030, 0.043), on(-0.012, 0.050), on(0.006, 0.049), on(0.022, 0.042)]
    temple = on(-0.062, 0.010, (-0.9, 0, 0.45))

    def hold(pad, spot):
        return np.concatenate([pad[0] - temple, *(pad[1 + i] - brow[i] for i in range(4))]) * 0.8

    out['brow'] = t.solve([-0.066, -0.080, 0.145], [0.32, 0.90, -0.22], [0.25, -0.25, -0.93], shape['rest'], hold)
    # Face in the hand: the fingers over brow and eye, the heel of the hand at the jaw.
    tips = [on(-0.012, 0.030), on(-0.028, 0.040), on(-0.045, 0.034, (-0.4, 0, 0.9)), on(-0.060, 0.018, (-0.8, 0, 0.6))]
    side = on(-0.020, -0.045)

    def cover(pad, spot):
        return np.concatenate([(pad[0] - side) * 0.3, *((pad[1 + i] - tips[i]) * 0.8 for i in range(4))])

    out['cover'] = t.solve([-0.045, -0.115, 0.095], [-0.02, 0.98, -0.05], [0.12, -0.05, -0.98], shape['rest'], cover)

    # A handshake, for the two who will shake hands: the same pair is solved for each of them.
    if other:
        mate, start, first = other
        both = [(mate, start), (h, shape['shake'])] if first else [(h, shape['shake']), (mate, start)]
        out['shake'] = clasped([a for a, _ in both], [b for _, b in both])[1 if first else 0]

    # Folded hands: the right lies on the table, the left over it. In the mirror world the left is a right hand.
    first = {'joints': shape['rest'], 'wrist': np.array([-0.118, top + 0.0405, 0.300])}
    zed = unit([0.93, -0.10, 0.22])
    y = unit(np.array([0, 1.0, 0]) - zed * zed[1])
    first['turn'], first['deep'] = np.column_stack([np.cross(y, zed), y, zed]), 0.0
    solid = mirrored(h.skin(first['joints']) @ first['turn'].T + first['wrist'], h.f)
    t = Touch(h, solid, top)

    def over(pad, spot):
        palm = [spot(0, np.array([x, -0.014, z])) for x, z in ((0.012, 0.085), (-0.018, 0.075))]
        gap = solid.nearest(np.array([*palm, *pad[1:4]]))[2]
        return np.concatenate([gap[:2] * 0.8, (gap[2:] - 0.0004) * 0.6, (pad[0] - [0.012, top + 0.03, 0.375]) * 0.25, np.minimum(spot(0, np.zeros(3)) - [0, top + 0.058, 0], 0)[1:2] * 2, (spot(0, np.zeros(3)) - [0, 0, 0.292])[2:] * 0.4])

    second = t.solve([-0.105, top + 0.078, 0.292], [0.95, -0.14, 0.24], [0.0, -1.0, 0.0], shape['rest'], over)
    out['under'], out['over'] = first, second
    return out


def table(v, rig, pads, other=None):
    """All of it, ready for the page."""
    h, out, grips, report = shapes(v, rig, pads)
    held = poses(h, out, v, rig, other)
    report['deepest'] = np.array([p['deep'] for p in held.values()])
    turn = {s: [round(float(q), 6) for q in Rotation.from_matrix(canon(rig, s)).as_quat()] for s in 'LR'}
    r5 = lambda a: [round(float(q), 5) for q in a]
    # Moved so that the neck is at the same spot whether the hand is open or closed.
    holds = {k: {'at': r5(g['at']), 'closed': quats(h, g['closed']), 'open': quats(h, g['open']), 'openAt': r5(g['openAt'])} for k, g in grips.items()}
    return {'canon': turn, 'shapes': {k: quats(h, x) for k, x in out.items()}, 'grips': holds, 'poses': {k: {'wrist': r5(p['wrist']), 'turn': [round(float(q), 5) for q in Rotation.from_matrix(p['turn']).as_quat()], 'shape': quats(h, p['joints'])} for k, p in held.items()}}, report


def quats(h, x):
    t = h.turns(x).reshape(-1, 3, 3)
    return [[round(float(q), 5) for q in Rotation.from_matrix(m).as_quat()] for m in t]
