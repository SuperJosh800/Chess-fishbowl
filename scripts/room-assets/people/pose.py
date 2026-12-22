"""Poses the skeleton: a spine that leans, arms and legs that reach for a point, hands that curl.

The person sits at the origin of their hip joints, facing +z, +y up, +x their own left. src/room/figure.ts does the
same at run time; here it is needed to drape the clothes.
"""

import numpy as np

import human

X, Y, Z = np.eye(3)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def turn(axis, angle):
    a = unit(axis)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


def frame(direction, normal):
    d = unit(direction)
    n = np.asarray(normal, float)
    n = unit(n - d * (n @ d))
    return np.column_stack([n, d, np.cross(n, d)])


def between(a, b, t):
    """Part of the way from one rotation to another."""
    r = a.T @ b
    angle = np.arccos(np.clip((np.trace(r) - 1) / 2, -1, 1))
    if angle < 1e-6:
        return a.copy()
    axis = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1]])
    return a @ turn(axis, angle * t)


def roll_of(r, axis):
    """Angle that a rotation turns about an axis, leaving out the tilting."""
    q = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1], 1 + np.trace(r)])
    return 2 * np.arctan2(q[:3] @ unit(axis), q[3])


class Rig:
    def __init__(self, at, tips):
        self.at, self.tips = at, tips
        self.id = human.ID

    def rest(self, name):
        return self.at[self.id[name]]

    def pose(self, hips=(0, 0, 0), lean=0.15, head=0.1, wrists=None, legs=None, shrug=None, hands=None, straight=0.0):
        """World turn and place of every bone. `wrists[side]` is (point, turn or None, elbow direction), from the hips."""
        n = len(human.BONES)
        r = np.tile(np.eye(3), (n, 1, 1))
        p = np.zeros((n, 3))
        mid = (self.rest('thighL') + self.rest('thighR')) / 2
        done = set()

        def put(name, turn_, at=None):
            i = self.id[name]
            r[i] = turn_
            k = human.PARENT[i]
            p[i] = at if at is not None else p[k] + r[k] @ (self.at[i] - self.at[k])
            done.add(i)

        put('hips', turn(X, lean * 0.3 - 0.12 * (1 - straight)), None if 0 else np.zeros(3))
        # The root bone lies behind the hip joints: keep the joints themselves where they are asked to be.
        p[self.id['hips']] = np.asarray(hips, float) + r[self.id['hips']] @ (self.rest('hips') - mid)
        put('spine', turn(X, lean * 0.7))
        put('chest', turn(X, lean))
        put('neck', turn(X, lean * 0.7 + head * 0.35))
        put('neck2', turn(X, lean * 0.35 + head * 0.7))
        put('head', turn(X, head))
        for s, k in (('L', 1), ('R', -1)):
            up, forward = (shrug or {}).get(s, (0, 0))
            chest = r[self.id['chest']]
            put(f'clav{s}', chest @ turn(Y, -k * forward) @ turn(Z, k * up))
            if wrists and s in wrists:
                point, hand, pole = wrists[s]
                self.limb(put, r, p, f'upper{s}', f'fore{s}', f'hand{s}', point, pole, hand)
            else:
                for b in ('upper', 'upperTwist', 'fore', 'foreTwist', 'hand'):
                    put(b + s, r[self.id[f'clav{s}']])
            for f in range(5):
                for i in range(3):
                    name = f'f{s}{f}{i}'
                    q = r[human.PARENT[self.id[name]]]
                    curl = hands[s][f][i] if hands and s in hands else 0
                    put(name, q @ turn(self.knuckle(s, f), curl) if curl else q)
            hipturn = r[self.id['hips']]
            if legs:
                ankle, knee = legs[s]
                self.limb(put, r, p, f'thigh{s}', f'shin{s}', f'foot{s}', ankle, knee, turn(Y, k * 0.15))
            else:
                for b in ('thigh', 'shin', 'foot'):
                    put(b + s, hipturn)
        for i in range(n):
            if i not in done:
                k = human.PARENT[i]
                r[i] = r[k]
                p[i] = p[k] + r[k] @ (self.at[i] - self.at[k])
        return r, p

    def knuckle(self, s, f):
        """Axis a finger bends about, in the rest pose."""
        a, b, c = (self.rest(f'f{s}{f}{i}') for i in range(3))
        if f == 0:
            return unit(np.cross(b - a, c - b))
        across = self.rest(f'f{s}40') - self.rest(f'f{s}10')
        return unit(across - unit(c - a) * (across @ unit(c - a))) * (1 if s == 'R' else -1) * -1

    def limb(self, put, r, p, upper, lower, end, target, pole, last=None):
        a, b, c = self.rest(upper), self.rest(lower), self.rest(end)
        la, lb = np.linalg.norm(b - a), np.linalg.norm(c - b)
        k = human.PARENT[self.id[upper]]
        start = p[k] + r[k] @ (a - self.at[k])
        axis = np.asarray(target, float) - start
        d = np.clip(np.linalg.norm(axis), abs(la - lb) + 0.01, (la + lb) * 0.998)
        axis = unit(axis)
        along = (la * la - lb * lb + d * d) / (2 * d)
        out = np.asarray(pole, float)
        out = unit(out - axis * (out @ axis))
        joint = start + axis * along + out * np.sqrt(max(0, la * la - along * along))
        tip = start + axis * d
        normal = np.cross(joint - start, tip - joint)
        rest_normal = np.cross(b - a, c - b)
        ra = frame(joint - start, normal) @ frame(b - a, rest_normal).T
        rb = frame(tip - joint, normal) @ frame(c - b, rest_normal).T
        side = upper[-1]
        arm = upper.startswith('upper')
        if arm:
            # The shoulder end of the arm takes up only part of its roll; the elbow end has all of it.
            local = r[k].T @ ra
            d0 = unit(b - a)
            roll = roll_of(local, d0)
            put(upper, ra @ turn(d0, -roll * 0.5), start)
            put(f'upperTwist{side}', ra)
        else:
            put(upper, ra, start)
        put(lower, rb, joint)
        last = rb if last is None else last
        if arm:
            d1 = unit(c - b)
            roll = roll_of(rb.T @ last, d1)
            put(lower, rb @ turn(d1, roll * 0.25), joint)
            i = self.id[f'foreTwist{side}']
            put(f'foreTwist{side}', rb @ turn(d1, roll * 0.7), joint + rb @ (self.at[i] - b))
        put(end, last, tip)

    def path(self, posed, shares):
        """Poses part of the way from the rest pose, joint by joint."""
        r, p = posed
        out = []
        for t in shares:
            q, at = np.empty_like(r), np.empty_like(p)
            for i, k in enumerate(human.PARENT):
                if k < 0:
                    q[i] = between(np.eye(3), r[i], t)
                    at[i] = self.at[i] - (self.rest('thighL') + self.rest('thighR')) / 2 * t + (p[i] - self.at[i] + (self.rest('thighL') + self.rest('thighR')) / 2) * t
                    continue
                q[i] = q[k] @ between(np.eye(3), r[k].T @ r[i], t)
                at[i] = at[k] + q[k] @ (self.at[i] - self.at[k])
            out.append((q, at))
        return out

    def skin(self, v, w, posed):
        """Moves points along with the bones."""
        r, p = posed
        t = p - np.einsum('nij,nj->ni', r, self.at)
        m = np.einsum('vn,nij->vij', w, r)
        return np.einsum('vij,vj->vi', m, v) + w @ t


def hand_turn(rig, side, fingers, palm):
    """Turn that points a hand's fingers and palm the given ways."""
    wrist, knuckle = rig.rest(f'hand{side}'), rig.rest(f'f{side}20')
    along = unit(knuckle - wrist)
    across = rig.rest(f'f{side}10') - rig.rest(f'f{side}40')
    down = np.cross(across, along) * (-1 if side == 'L' else 1)
    # The palm faces away from the back of the hand.
    rest = frame(along, down)
    return frame(fingers, palm) @ rest.T
