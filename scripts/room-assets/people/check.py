"""Looks for limbs that pass through things, and for fingers that miss the piece they hold.

python check.py SAMPLES.json WORK_DIR [report.json]     (samples from sample.cjs, bodies from build.py)
Distances are millimetres. A touch is fine: soft things give a little, so each pair has its own allowance.
"""

import json
import sys
from collections import defaultdict
from multiprocessing import Pool

import bpy  # noqa: F401  (loads mathutils)
import numpy as np
from mathutils.bvhtree import BVHTree

import human
from human import ID

WHO = {'w': 'ding', 'b': 'gukesh'}
TOP, BOARD, HIP = 0.75, 0.77, 0.565
# Hands pressed to a face or to each other touch in folds that no solver gets to nothing; it is hidden under them.
# Sleeves flatten where they lie on the table.
SOFT = 8.0
ALLOW = {'table': 2.5, 'board': 2.5, 'piece': 2.0, 'other hand': 8.0, 'own head': 10.0, 'other arm': 10.0, 'own body': 14.0, 'chair': 12.0, 'things': 3.0, 'other player': 8.0}
ROLE = {}


def allowed(limb, thing):
    return SOFT if thing == 'table' and limb.startswith('fore') else ALLOW.get(thing, 3.0)


class Body:
    def __init__(self, work, who):
        self.info = json.load(open(f'{work}/{who}.json'))
        raw = open(f'{work}/{who}.bin', 'rb').read()

        def read(ref):
            n = int(np.prod(ref['shape']))
            return np.frombuffer(raw, getattr(np, ref['type']), n, ref['at']).reshape(ref['shape'])

        self.at = np.array([b['at'] for b in self.info['figure']['bones']])
        self.pads = self.info['figure']['pads']
        self.part = {}
        for name in ('skin', 'cloth'):
            m = self.info['meshes'][name]
            a = {k: read(v) for k, v in m['attributes'].items()}
            w = np.zeros((len(a['position']), len(human.BONES)))
            for k in range(4):
                np.add.at(w, (np.arange(len(w)), a['joints'][:, k].astype(int)), a['weights'][:, k])
            self.part[name] = {'v': a['position'].astype(float), 'w': w, 'f': read(m['faces']), 'morph': {k: read(x['position']) for k, x in m['morphs'].items()}, 'uv': a['uv']}
        self.group = {}
        s, c = self.part['skin'], self.part['cloth']
        hand = {k: [i for n, i in ID.items() if n == f'hand{k}' or (n[0] == 'f' and n[1] == k and n[2:].isdigit())] for k in 'LR'}
        fore = {k: [ID[f'fore{k}'], ID[f'foreTwist{k}']] for k in 'LR'}
        upper = {k: [ID[f'upper{k}'], ID[f'upperTwist{k}']] for k in 'LR'}
        pick = lambda p, ids, much=0.5: p['w'][:, ids].sum(1) > much
        for k in 'LR':
            self.group[f'hand{k}'] = ('skin', pick(s, hand[k]))
            self.group[f'fore{k}'] = ('cloth', pick(c, fore[k], 0.6))
            self.group[f'arm{k}'] = ('cloth', pick(c, fore[k] + upper[k], 0.6))
        self.group['head'] = ('skin', pick(s, [ID['head']], 0.5))
        self.group['torso'] = ('cloth', pick(c, [ID[n] for n in ('hips', 'spine', 'chest')], 0.85))
        self.group['back'] = ('cloth', pick(c, [ID[n] for n in ('hips', 'spine', 'chest', 'clavL', 'clavR')], 0.7) & (c['v'][:, 2] < 0.0))
        self.group['legs'] = ('cloth', pick(c, [ID[n + k] for n in ('thigh', 'shin', 'foot') for k in 'LR'], 0.8))
        bone = s['w'][self.group['handR'][1]].argmax(1)
        self.ends = [np.nonzero(bone == ID[f'fR{k}2'])[0] for k in range(3)]
        self.faces = {}
        for name, (part, mask) in self.group.items():
            f = self.part[part]['f']
            f = f[mask[f].all(1)]
            ids = np.nonzero(mask)[0]
            back = np.full(len(mask), -1)
            back[ids] = np.arange(len(ids))
            self.faces[name] = back[f]

    def pose(self, person):
        m = np.array(person['bones']).reshape(-1, 4, 4).transpose(0, 2, 1)
        r, p = m[:, :3, :3], m[:, :3, 3]
        t = p - np.einsum('nij,nj->ni', r, self.at)
        out = {}
        for name, part in self.part.items():
            v = part['v'].copy()
            for k, d in part['morph'].items():
                if k in person['folds'] and k[:4] in ('fold', 'reac', 'stan') and person['folds'][k] > 0.01:
                    v += d * person['folds'][k]
            out[name] = np.einsum('vn,nij,vj->vi', part['w'], r, v, optimize=True) + part['w'] @ t
        group = {k: out[part][mask] for k, (part, mask) in self.group.items()}
        pads = {k: r[ID[f'f{k}2']] @ (np.array(x) - self.at[ID[f'f{k}2']]) + p[ID[f'f{k}2']] for k, (x, _) in self.pads.items()}
        return group, pads


def tree_of(v, f):
    return BVHTree.FromPolygons(v.tolist(), f.tolist())


def inside(points, v, f, near=0.03, tree=None):
    """Deepest point of `points` under the surface (metres)."""
    lo, hi = v.min(0) - 0.001, v.max(0) + 0.001
    mask = ((points > lo) & (points < hi)).all(1)
    if not mask.any():
        return 0.0
    tree = tree or tree_of(v, f)
    worst = 0.0
    for q in points[mask].tolist():
        c, n, _, d = tree.find_nearest(q, near)
        if c is None or d <= worst:
            continue
        # Count crossings, so that open edges and folds do not fool the test.
        if (q[0] - c[0]) * n[0] + (q[1] - c[1]) * n[1] + (q[2] - c[2]) * n[2] < 0:
            hits = 0
            for way in ((0.31, 0.87, 0.38), (-0.52, 0.61, -0.6), (0.8, 0.12, -0.59), (-0.75, -0.2, 0.63), (0.1, 0.3, 0.95)):
                o, count = q, 0
                for _ in range(12):
                    h = tree.ray_cast(o, way)
                    if h[0] is None:
                        break
                    count += 1
                    o = (h[0][0] + way[0] * 1e-5, h[0][1] + way[1] * 1e-5, h[0][2] + way[2] * 1e-5)
                hits += count % 2
            if hits >= 4:
                worst = d
    return worst


def beside(points, pose, kind):
    """Points in a piece's own space, and the piece."""
    (cy, sy), (ct, st) = ((np.cos(a), np.sin(a)) for a in pose[4:6])
    # As the page turns them: the yaw about y, then the tilt about z.
    turn = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[ct, -st, 0], [st, ct, 0], [0, 0, 1]])
    return (points - pose[:3]) @ turn, *ROLE['pieces'][kind]


def setup(work, statics, pieces):
    ROLE['pieces'] = {}
    for k, m in pieces.items():
        v, f = np.array(m['points']).reshape(-1, 3), np.array(m['index']).reshape(-1, 3)
        ROLE['pieces'][k] = v, f, tree_of(v, f)
    ROLE['body'] = {k: Body(work, w) for k, w in WHO.items()}
    ROLE['statics'] = {}
    for s in statics:
        parts = [(np.array(m['points']).reshape(-1, 3), np.array(m['index']).reshape(-1, 3)) for m in s['list']]
        ROLE['statics'][s['name']] = parts


KINDS = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'] + ['p'] * 8


def examine(job):
    sample, kinds = job
    bodies = {k: ROLE['body'][k].pose(p) for k, p in sample['people'].items()}
    found = []

    def say(who, limb, what, depth):
        if depth * 1000 > 0.5:
            found.append((who, limb, what, round(depth * 1000, 1)))

    pieces = np.array(sample['pieces'])
    cue = sample['cue']
    for k, (g, pads) in bodies.items():
        body = ROLE['body'][k]
        sit = sample['people'][k]['seat']
        for limb in ('handL', 'handR', 'foreL', 'foreR', 'torso', 'legs'):
            v = g[limb]
            x, y, z = v.T
            on = (np.abs(x) < 0.428) & (np.abs(z) < 0.598) & (y > 0.712)
            # The way out of a table top is up, or back over its near edge.
            edge = 0.43 - np.abs(x)
            d = np.where(on, np.minimum(TOP - y, edge), 0)
            say(k, limb, 'table', d.max(initial=0))
            on = (np.abs(x) < 0.249) & (np.abs(z) < 0.249) & (y > 0.75)
            d = np.where(on, np.minimum(BOARD - y, 0.25 - np.abs(x)), 0)
            say(k, limb, 'board', d.max(initial=0))
            if limb in ('torso', 'legs'):
                continue
            for i, p in enumerate(pieces):
                if p[3] < 0.5:
                    continue
                held = cue and cue['piece'] == i and cue['side'] == k and limb == 'handR'
                near = np.abs(v - p[:3] - [0, 0.05, 0]).max(1) < 0.08
                if not near.any():
                    continue
                q, pv, pf, tree = beside(v[near], p, kinds[i])
                say(k, limb, 'held piece' if held else 'piece', inside(q, pv, pf, tree=tree))
        for limb in ('handL', 'handR', 'foreL', 'foreR'):
            for v, f in ROLE['statics']['table'][3:]:
                # A hand may close round the glass it is about to lift.
                taken = 'realise' in sample['what'] and np.abs(v.mean(0) - sample['glass'][k])[[0, 2]].max() < 0.02
                if len(f) < 20 or taken:
                    continue
                say(k, limb, 'things', inside(g[limb][::2], v, f, 0.02))
        say(k, 'handR', 'other hand', inside(g['handR'], g['handL'], body.faces['handL']))
        say(k, 'handL', 'other hand', inside(g['handL'], g['handR'], body.faces['handR']))
        head = tree_of(g['head'], body.faces['head'])
        for s in 'LR':
            say(k, f'hand{s}', 'own head', inside(g[f'hand{s}'], g['head'], body.faces['head'], tree=head))
            o = 'R' if s == 'L' else 'L'
            say(k, f'hand{s}', 'other arm', inside(g[f'hand{s}'], g[f'arm{o}'], body.faces[f'arm{o}']))
            say(k, f'hand{s}', 'own body', inside(g[f'hand{s}'], g['torso'], body.faces['torso']))
        say(k, 'foreL', 'other arm', inside(g['foreL'][::3], g['foreR'], body.faces['foreR']))
        say(k, 'foreR', 'other arm', inside(g['foreR'][::3], g['foreL'], body.faces['foreL']))
        # The seat back, in the chair's own place.
        turn = 1 if k == 'w' else -1
        b = g['back'][::3]
        local = np.column_stack([-(b[:, 2]) * turn, b[:, 1], (b[:, 0] - sit[0]) * turn])
        for v, f in ROLE['statics'][f'chair-{k}']:
            say(k, 'back', 'chair', inside(local, v, f, 0.04))
    a, b = bodies['w'][0], bodies['b'][0]
    for s in ('handL', 'handR', 'foreR'):
        for o in ('handL', 'handR', 'foreR'):
            say('w', s, 'other player', inside(a[s], b[o], ROLE['body']['b'].faces[o]))
            say('b', s, 'other player', inside(b[s], a[o], ROLE['body']['w'].faces[o]))
    pinch = None
    if cue and cue['closed'] == 1 and cue['weight'] == 1:
        # How far the ends of thumb, index and middle finger are from the surface of the piece.
        g, _ = bodies[cue['side']]
        local, _, _, tree = beside(g['handR'], pieces[cue['piece']], kinds[cue['piece']])
        ends = ROLE['body'][cue['side']].ends
        pinch = [round(1000 * min(tree.find_nearest(q)[3] for q in local[e].tolist()), 2) for e in ends]
    return sample['what'], found, pinch, max(p['miss'] for p in sample['people'].values()) * 1000


def main():
    data = json.load(open(sys.argv[1]))
    # Which piece is which, read off the starting position.
    kinds = []
    start = data['samples'][0]['pieces']
    back = {0: 'r', 1: 'n', 2: 'b', 3: 'q', 4: 'k', 5: 'b', 6: 'n', 7: 'r'}
    for x, y, z, s, *_ in start:
        file, rank = round(z / 0.05 + 3.5), round(x / 0.05 + 3.5)
        kinds.append(('p' if rank in (1, 6) else back[file]) if s > 0.5 and abs(x) < 0.2 else 'q')
    human.base.cache_clear()
    with Pool(4, setup, (sys.argv[2], data['statics'], data['pieces'])) as pool:
        results = pool.map(examine, [(s, kinds) for s in data['samples']], 4)
    worst = defaultdict(lambda: (0, '', 0))
    bad = 0
    for what, found, _, _ in results:
        over = [x for x in found if x[3] > allowed(x[1], x[2])]
        bad += bool(over)
        for who, limb, thing, d in found:
            k = (who, limb, thing)
            m, w, n = worst[k]
            worst[k] = (max(m, d), what if d > m else w, n + (d > allowed(limb, thing)))
    print(f'{len(results)} samples, {bad} with something deeper than allowed')
    for k, (d, w, n) in sorted(worst.items(), key=lambda x: -x[1][0]):
        if n:
            print(f'  {WHO[k[0]]:7s}{k[1]:7s}{k[2]:13s}{d:6.1f} mm   {n:4d} samples, worst: {w}')
    pinches = np.array([p for _, _, p, _ in results if p])
    if len(pinches):
        print(f'{len(pinches)} samples hold a piece. Thumb, index and middle finger are off its surface by at most', pinches.max(0), 'mm')
    print('wrists fall short by at most', round(max(m for *_, m in results), 2), 'mm')
    if len(sys.argv) > 3:
        json.dump(results, open(sys.argv[3], 'w'))


if __name__ == '__main__':
    main()
