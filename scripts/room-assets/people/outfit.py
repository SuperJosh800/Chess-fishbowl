"""Dresses a person: cuts the clothes, lets the cloth solver settle them in each pose, and sews the parts on."""

import bpy  # noqa: F401  (loads mathutils)
import numpy as np

import human
from drape import drape
from meshes import Surface, neighbours, normals, quads
from pose import X, hand_turn, turn, unit
from tailor import Tailor, smooth
from trimmings import Trimmer, Wrap, grid, join, mirror, outward

TABLE_TOP = 0.185  # above the hip joints
TABLE_EDGE = 0.235  # in front of them
SEAT = -0.087
FLOOR = -0.565

# Kinds of cloth, as the page's shader knows them.
WOOL, COTTON, HORN, LEATHER, LINING = 0, 1, 2, 3, 4


def legs():
    return {s: ([k * 0.115, FLOOR + 0.082, 0.40], [k * 0.12, 0.7, 1]) for s, k in (('L', 1), ('R', -1))}


def seated(rig):
    """Sitting at the table with both forearms on its edge: how the clothes are meant to hang."""
    w = {}
    for s, k in (('L', 1), ('R', -1)):
        w[s] = (np.array([k * 0.13, TABLE_TOP + 0.035, 0.29]), hand_turn(rig, s, [-k * 0.8, -0.05, 0.45], [0, -1, 0]), [k * 0.8, -0.6, -0.4])
    return rig.pose(lean=0.2, head=0.25, wrists=w, legs=legs())


def reaching(rig):
    """The left arm folded up to the chin, the right stretched across the board."""
    r, p = rig.pose(lean=0.45, head=0.3, legs=legs())
    h = human.ID['head']
    chin = p[h] + r[h] @ np.array([0.05, -0.12, 0.10])
    w = {
        'L': (chin, hand_turn(rig, 'L', [-0.1, 0.95, -0.2], [-0.4, 0.2, -0.85]), [0.5, -1, 0.35]),
        'R': (np.array([-0.10, TABLE_TOP + 0.17, 0.80]), hand_turn(rig, 'R', [0, -0.5, 0.8], [0, -0.8, -0.5]), [-0.8, -0.2, -0.3]),
    }
    return rig.pose(lean=0.45, head=0.3, wrists=w, legs=legs(), shrug={'R': (0.05, 0.25)})


def box(x0, x1, y0, y1, z0, z1):
    p = np.array([[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)], float)
    return p, np.array([[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])


def best_four(w):
    """The graphics card blends four bones per point; use the same four here."""
    i = np.argsort(-w, axis=1)[:, :4]
    k = np.take_along_axis(w, i, 1)
    k /= k.sum(1, keepdims=True)
    out = np.zeros_like(w)
    np.put_along_axis(out, i, k, 1)
    return out


class Outfit:
    def __init__(self, v, rig, quick=False):
        self.v, self.rig = v, rig
        self.t = Tailor(v, rig)
        self.mid = (rig.rest('thighL') + rig.rest('thighR')) / 2
        self.quick = quick

    def path(self, posed, n=9):
        """From the rest pose to a pose, measured from the hips."""
        rig = self.rig
        path = [(np.tile(np.eye(3), (len(human.BONES), 1, 1)), rig.at - self.mid)] + rig.path(posed, np.linspace(0, 1, n)[1:])
        out = []
        for r, p in path:
            out.append((r, p - (p[human.ID['thighL']] + p[human.ID['thighR']]) / 2))
        out[-1] = posed
        return out

    def settle_jacket(self, c, posed, table):
        rig, t = self.rig, self.t
        path = self.path(posed)
        steps = [rig.skin(c.v, c.w, q) for q in path]
        bv, bf, bw = t.skin
        body = [rig.skin(bv, bw, q) for q in path]
        solid = [(body, bf, 0.006)]
        if table:
            tb, tf = box(-0.6, 0.6, TABLE_TOP - 0.04, TABLE_TOP, TABLE_EDGE, 0.9)
            solid.append(([tb - [0, max(0, 0.25 - 0.05 * i) if i < 8 else 0, 0] for i in range(9)], tf, 0.002))
        sb, sf = box(-0.24, 0.24, -0.16, SEAT, -0.21, 0.24)
        solid.append(([sb], sf, 0.002))
        ax, y, z = np.abs(c.v[:, 0]), c.v[:, 1], c.v[:, 2]
        arm = c.w[:, [human.ID[f'{b}{k}'] for b in ('upper', 'upperTwist', 'fore', 'foreTwist') for k in 'LR']].sum(1)
        share = np.where(c.v[:, 0] > 0, t.along_arm(c.v, 'L'), t.along_arm(c.v, 'R'))
        # Canvas in the chest, shoulders and back keeps its shape; sleeves and skirt are free to fold.
        built = (1 - smooth(0.25, 0.75, arm)) * smooth(t.y['hips'] - 0.02, t.y['chest'] - 0.05, y)
        r, _ = t.around_neck(c.v)
        pins = np.maximum(0.62 * built, 0.95 * smooth(0.112, 0.085, r))
        pins = np.maximum(pins, 1.0 * ((ax < 0.012) & (np.abs(y - t.button) < 0.012) & (z > 0)))
        pins = np.maximum(pins, 0.8 * (arm > 0.5) * smooth(0.8, 0.93, share))
        pins = np.maximum(pins, 0.12 * smooth(0.3, 0.9, arm) * smooth(0.0, -0.9, share))
        x = drape(steps, c.f, np.clip(pins, 0, 1), solid, quality=5 if self.quick else 6, bending=300, gap=0.003, self_gap=0.002, stiff=np.clip(built, 0, 1))
        return self.eased(x, c.f, 2)

    def eased(self, x, f, rounds):
        """Takes the solver's fine chatter out but keeps the folds."""
        a = neighbours(f, len(x))
        from meshes import border_of

        rim = np.unique(border_of(f))
        for _ in range(rounds):
            for k in (0.5, -0.53):
                s = a @ x
                s[rim] = x[rim]
                x = x + k * (s - x)
        return x

    def settle_trousers(self, c, posed):
        rig = self.rig
        path = self.path(posed)
        steps = [rig.skin(c.v, c.w, q) for q in path]
        bv, bf, bw = self.t.skin
        body = [rig.skin(bv, bw, q) for q in path]
        sb, sf = box(-0.24, 0.24, -0.16, SEAT, -0.21, 0.24)
        y = c.v[:, 1]
        t = self.t
        pins = np.maximum(smooth(t.y['thighL'] - 0.02, t.y['hips'] + 0.02, y), 0.85 * smooth(t.rig.rest('footL')[1] + 0.12, t.rig.rest('footL')[1] - 0.01, y))
        x = drape(steps, c.f, np.clip(pins, 0, 1), [(body, bf, 0.005), ([sb], sf, 0.002)], quality=5, bending=120, gap=0.003, self_gap=0.002)
        return self.eased(x, c.f, 1)

    def dress(self, poses=('seated', 'reaching')):
        """All cloth as one list of parts: rest shape, faces, weights, kind, and the settled shape in each pose."""
        rig, t = self.rig, self.t
        posed = {'seated': seated(rig), 'reaching': reaching(rig)}
        posed = {k: posed[k] for k in poses}
        jacket = t.jacket()
        jacket.w = best_four(jacket.w)
        k = Trimmer(t, jacket)
        lapel = k.lapel()
        ny = t.y['neck']
        wool = [lapel, mirror(lapel), k.collar(), k.pocket(0.105, ny - 0.185, 0.095, 0.022, 0.12)]
        for s in (1, -1):
            wool.append(k.pocket(s * 0.086, t.button - 0.075, 0.106, 0.044, -s * 0.06, 0.0035))
        horn = [k.button(0, t.button - 0.004, 0.0105), k.sleeve_buttons('L'), k.sleeve_buttons('R')]
        shirt = t.shirt()
        shirt.w = best_four(shirt.w)
        ks = Trimmer(t, shirt)
        cotton = [ks.shirt_collar(), ks.placket()]
        cuffs = [ks.cuff('L'), ks.cuff('R')]
        pearl = [ks.button(0, ny - y, 0.0055, 0.0016) for y in (0.105, 0.19, 0.275)]
        trousers = t.trousers()
        trousers.w = best_four(trousers.w)

        settled = {n: self.settle_jacket(jacket, p, n == 'seated') for n, p in posed.items()}
        legs_ = self.settle_trousers(trousers, posed['seated'])
        parts = []

        def add(name, kind, v, f, w, shapes):
            parts.append({'name': name, 'kind': kind, 'v': v, 'f': quads(f), 'w': best_four(w), 'shapes': shapes})

        add('jacket', WOOL, jacket.v, jacket.f, jacket.w, settled)

        def sewn(name, kind, items, base, base_shapes):
            v, f = join(items)
            wrap = Wrap(base.v, base.f, v)
            w = np.einsum('nk,nkb->nb', wrap.w, base.w[wrap.i])
            w = best_four(w)
            add(name, kind, v, f, w, {n: wrap(x) for n, x in base_shapes.items()})

        for i, part in enumerate(wool):
            sewn(('lapelL', 'lapelR', 'collar', 'welt', 'flapL', 'flapR')[i], WOOL, [part], jacket, settled)
        sewn('horn', HORN, horn, jacket, settled)
        # The shirt keeps to the body; where the jacket has settled closer than that, it gives way.
        front = {n: rig.skin(shirt.v, shirt.w, p) for n, p in posed.items()}
        add('shirt', COTTON, shirt.v, shirt.f, shirt.w, front)
        # The collar is stiff: it rides on the chest and gives a little to the neck.
        v, f = cotton[0]
        w = np.zeros((len(v), len(human.BONES)))
        give = 0.35 * smooth(ny - 0.03, ny + 0.03, v[:, 1])
        w[:, human.ID['chest']], w[:, human.ID['neck']] = 1 - give, give
        add('shirtCollar', COTTON, v, f, w, {n: rig.skin(v, w, p) for n, p in posed.items()})
        sewn('placket', COTTON, [cotton[1]], shirt, front)
        sewn('pearl', HORN, pearl, shirt, front)
        for s, (v, f) in zip('LR', cuffs):
            # Cuffs turn with the wrist end of the forearm.
            w = np.zeros((len(v), len(human.BONES)))
            w[:, human.ID[f'foreTwist{s}']] = 1
            add(f'cuff{s}', COTTON, v, f, w, {n: rig.skin(v, w, p) for n, p in posed.items()})
        add('trousers', WOOL, trousers.v, trousers.f, trousers.w, {n: legs_ if n == 'seated' else legs_ for n in posed})
        for s in 'LR':
            w0 = np.zeros(len(human.BONES))
            w0[human.ID[f'foot{s}']] = 1
            for soles in (False, True):
                g = grid(t.shoe(s, soles), closed=soles)
                g = outward(g, np.array([rig.rest(f'foot{s}')[0], 0.03, rig.rest(f'foot{s}')[2] + 0.05]))
                w = np.tile(w0, (len(g[0]), 1))
                add(('shoe', 'sole')[soles] + s, LEATHER, g[0], g[1], w, {n: rig.skin(g[0], w, p) for n, p in posed.items()})
        self.posed, self.parts = posed, parts
        self.jacket = jacket
        return parts
