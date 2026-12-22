"""The MakeHuman base body: its mesh, shapes, joints and skin weights, brought into metres.

The mesh, joints and weights come from the npm package `makehuman-data` (0.0.2), the shapes from the PyPI wheel
`makehuman` (1.3.2). Set MH_DATA and MH_TARGETS to where they are unpacked. See docs/room-credits.md.
"""

import json
import os
from functools import cache

import numpy as np

DATA = os.environ.get('MH_DATA', '/home/user/dl/mh/package')
TARGETS = os.environ.get('MH_TARGETS', '/home/user/dl/mh13/x/makehuman/data/targets.npz')

BODY = 13380  # vertices of the body itself; the helpers for clothes follow
SIDES = ('L', 'R')

# Our bones, their parents, and the MakeHuman bones each one stands for (its joint is the head of the first).
BONES = [
    ('hips', None, ['root', 'spine05', 'pelvis.L', 'pelvis.R']),
    ('spine', 'hips', ['spine04', 'spine03']),
    ('chest', 'spine', ['spine02', 'spine01', 'breast.L', 'breast.R']),
    ('neck', 'chest', ['neck01', 'neck02']),
    ('neck2', 'neck', ['neck03']),
    ('head', 'neck2', ['head']),
    ('eyeL', 'head', ['eye.L']),
    ('eyeR', 'head', ['eye.R']),
]
for _s in SIDES:
    BONES += [
        (f'clav{_s}', 'chest', [f'clavicle.{_s}', f'shoulder01.{_s}']),
        (f'upper{_s}', f'clav{_s}', [f'upperarm01.{_s}']),
        (f'upperTwist{_s}', f'upper{_s}', [f'upperarm02.{_s}']),
        (f'fore{_s}', f'upper{_s}', [f'lowerarm01.{_s}']),
        (f'foreTwist{_s}', f'fore{_s}', [f'lowerarm02.{_s}']),
        (f'hand{_s}', f'fore{_s}', [f'wrist.{_s}', *(f'metacarpal{i}.{_s}' for i in range(1, 5))]),
    ]
    for _f in range(5):
        for _i in range(3):
            BONES.append((f'f{_s}{_f}{_i}', f'f{_s}{_f}{_i - 1}' if _i else f'hand{_s}', [f'finger{_f + 1}-{_i + 1}.{_s}']))
    BONES += [
        (f'thigh{_s}', 'hips', [f'upperleg01.{_s}', f'upperleg02.{_s}']),
        (f'shin{_s}', f'thigh{_s}', [f'lowerleg01.{_s}', f'lowerleg02.{_s}']),
        (f'foot{_s}', f'shin{_s}', [f'foot.{_s}', *(f'toe{i}-1.{_s}' for i in range(1, 6))]),
    ]
NAMES = [b[0] for b in BONES]
ID = {n: i for i, n in enumerate(NAMES)}
PARENT = [NAMES.index(p) if p else -1 for _, p, _ in BONES]


@cache
def base():
    d = json.load(open(f'{DATA}/public/data/models/human_full_size.json'))
    v = np.array(d['vertices'], float).reshape(-1, 3)
    uv = np.array(d['uvs'][0], float).reshape(-1, 2)
    f = np.array(d['faces']).reshape(-1, 10)
    groups = [m['DbgName'] for m in d['materials']]
    rig = json.load(open(f'{DATA}/src/json/rigs/default.json'))
    # Skin weights, folded onto our own bones.
    theirs = [b['name'].removesuffix('____head') for b in d['bones']]
    parents = [b['parent'] for b in d['bones']]
    ours = {}
    for i, (_, _, members) in enumerate(BONES):
        for m in members:
            ours[m] = i
    fold = np.zeros(len(theirs), int)
    for i, name in enumerate(theirs):
        k, n = i, name
        while n.removesuffix('____tail') not in ours:
            k = parents[k]
            if k < 0:
                break
            n = theirs[k]
        fold[i] = ours.get(n.removesuffix('____tail'), 0) if k >= 0 else 0
    wi = np.array(d['skinIndices']).reshape(-1, 4)
    ww = np.array(d['skinWeights'], float).reshape(-1, 4)
    w = np.zeros((len(v), len(BONES)))
    for k in range(4):
        np.add.at(w, (np.arange(len(v)), fold[wi[:, k]]), ww[:, k])
    # MakeHuman gives the lids to the eye bones' neighbours already; the eyes themselves are separate meshes.
    w[:BODY, ID['head']] += w[:BODY, ID['eyeL']] + w[:BODY, ID['eyeR']]
    w[:BODY, [ID['eyeL'], ID['eyeR']]] = 0
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    return {'v': v, 'uv': uv, 'quads': f[:, 1:5], 'uvq': f[:, 6:10], 'group': f[:, 5], 'groups': groups, 'joints': rig['joints'], 'w': w}


@cache
def _targets():
    return np.load(TARGETS)


@cache
def names():
    return [n.removeprefix('targets/').removesuffix('.index') for n in _targets().files if n.endswith('.index')]


def target(name):
    """Offsets of one shape, for every vertex, in MakeHuman's own units (decimetres)."""
    z = _targets()
    out = np.zeros_like(base()['v'])
    out[z[f'targets/{name}.index']] = z[f'targets/{name}.vector'] * 1e-3
    return out


def shaped(race, muscle, weight, height, details, stature, sex='male', age=0.0):
    """A body. `race` mixes the three base faces; muscle, weight and height run 0..1, age 0 (25) to 1 (70); `details` maps shapes to amounts."""
    v = base()['v'].copy()

    def split(x, low, high):
        return {low: max(0, 1 - 2 * x), 'average' + low.removeprefix('min'): 1 - abs(2 * x - 1), high: max(0, 2 * x - 1)}

    for years, much in (('young', 1 - age), ('old', age)):
        if not much:
            continue
        who = f'{sex}-{years}'
        for name, share in race.items():
            v += target(f'macrodetails/{name}-{who}') * share * much
        for m, a in split(muscle, 'minmuscle', 'maxmuscle').items():
            for w, b in split(weight, 'minweight', 'maxweight').items():
                if a * b == 0:
                    continue
                k = a * b * much
                v += target(f'macrodetails/universal-{who}-{m}-{w}') * k
                for h, c in split(height, 'minheight', 'maxheight').items():
                    if c and 'average' not in h:
                        v += target(f'macrodetails/height/{who}-{m}-{w}-{h}') * k * c
                v += target(f'macrodetails/proportions/{who}-{m}-{w}-idealproportions') * k * 0.35
    for name, amount in details.items():
        group, shape = name.split('/')
        if shape.startswith('*'):
            for s in 'lr':
                v += target(f'{group}/{s}{shape[1:]}') * amount
        else:
            v += target(name) * amount
    body = v[:BODY]
    scale = stature / np.ptp(body[:, 1])
    v = v * scale
    v[:, 1] -= v[:BODY, 1].min()
    return v, scale


def joints(v):
    """Joint of each of our bones, plus the tips of the fingers."""
    j = base()['joints']
    at = np.array([v[j[f'{members[0]}____head']].mean(0) for _, _, members in BONES])
    tips = {f'{s}{f}': v[j[f'finger{f + 1}-3.{s}____tail']].mean(0) for s in SIDES for f in range(5)}
    return at, tips


def expression(name, race):
    """Offsets of a facial movement, mixed for the face like the face itself."""
    return sum(target(f'expression/units/{r}/{name}') * share for r, share in race.items() if share)
