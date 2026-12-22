"""Builds one person for the room: python build.py NAME WORK_DIR [TEXTURE_SIZE] [paint,dress,hands,mesh]

Writes NAME.json and NAME.bin (raw meshes for pack.mjs) and the skin's pictures. The steps can be run one at a
time, `mesh` last; NAME `strands` writes the picture that all hair is cut from.
"""

import json
import os
import sys
import time

import bpy  # noqa: F401  (loads mathutils)
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

import hair
import hands
import human
import outfit
import paint
import pose
from cast import CAST
from human import BODY, ID
from looks import LOOKS
from meshes import Surface, normals, quads, split, triangles
from pose import unit
from skin import Skin
from tailor import Tailor, smooth

PLAYERS = ('ding', 'gukesh')

EXPRESSIONS = {
    'blink': {'eye-left-closure': 1.0, 'eye-right-closure': 1.0},
    'smile': {'mouth-corner-puller': 0.62, 'eye-left-slit': 0.25, 'eye-right-slit': 0.25, 'mouth-retraction': 0.15},
    'sorrow': {'eyebrows-left-inner-up': 0.75, 'eyebrows-right-inner-up': 0.75, 'mouth-depression': 0.4, 'mouth-compression': 0.25},
    'wide': {'eye-left-opened-up': 0.75, 'eye-right-opened-up': 0.75, 'eyebrows-left-up': 0.7, 'eyebrows-right-up': 0.7, 'mouth-parling': 0.25},
    'focus': {'eyebrows-left-down': 0.55, 'eyebrows-right-down': 0.55, 'eye-left-slit': 0.2, 'eye-right-slit': 0.2, 'mouth-compression': 0.2},
}


def units(n):
    size = np.linalg.norm(n, axis=1)[:, None]
    return np.where(size > 1e-9, n / np.maximum(size, 1e-9), [0.0, 0.0, 1.0])


def occlusion(points, n, solids, rays=48, reach=0.35, seed=1):
    """Share of the open sky each point sees over its surface, softened with distance."""
    rng = np.random.default_rng(seed)
    a = rng.random((rays, 2))
    z = np.sqrt(1 - a[:, 0])
    s = np.sqrt(a[:, 0])
    d = np.column_stack([s * np.cos(2 * np.pi * a[:, 1]), s * np.sin(2 * np.pi * a[:, 1]), z])
    out = np.ones(len(points))
    helper = np.where(np.abs(n[:, :1]) > 0.8, [[0, 1.0, 0]], [[1.0, 0, 0]])
    x = np.cross(n, helper)
    x /= np.linalg.norm(x, axis=1)[:, None]
    y = np.cross(n, x)
    trees = [t.tree for t in solids]
    for i in range(len(points)):
        w = d[:, :1] * x[i] + d[:, 1:2] * y[i] + d[:, 2:] * n[i]
        o = (points[i] + n[i] * 0.0012).tolist()
        lost = 0.0
        for q in w.tolist():
            near = reach
            for t in trees:
                hit = t.ray_cast(o, q, near)
                if hit[0] is not None:
                    near = hit[3]
            if near < reach:
                lost += 1 - (near / reach) ** 0.7
        out[i] = 1 - lost / rays
    return out


class Raw:
    """Arrays for the packer, one after another in a file."""

    def __init__(self):
        self.data, self.at, self.meshes = [], 0, {}

    def put(self, a, kind):
        a = np.ascontiguousarray(a, kind)
        self.data.append(a.tobytes())
        ref = {'at': self.at, 'shape': list(a.shape), 'type': kind.__name__}
        self.at += a.nbytes
        return ref

    def mesh(self, name, faces, morphs=None, **attributes):
        self.meshes[name] = {
            'faces': self.put(faces, np.uint32),
            'attributes': {k: self.put(v, np.float32) for k, v in attributes.items()},
            'morphs': {k: {'position': self.put(p, np.float32), 'normal': self.put(n, np.float32)} for k, (p, n) in (morphs or {}).items()},
        }


def four(w):
    i = np.argsort(-w, axis=1)[:, :4]
    k = np.take_along_axis(w, i, 1)
    k = k / k.sum(1, keepdims=True)
    i[k < 1e-4] = 0
    k[k < 1e-4] = 0
    return i.astype(np.float32), k.astype(np.float32)


def blended(rig, w, posed):
    """The one matrix per point that the graphics card will use."""
    r, p = posed
    t = p - np.einsum('nij,nj->ni', r, rig.at)
    return np.einsum('vn,nij->vij', w, r), w @ t


def eyes(rig, v):
    """Eyeballs with a clear bulge in front. The picture coordinates are the direction from the middle."""
    b = human.base()
    out = []
    ring = np.radians([0, 5, 9, 13, 17, 21, 25, 28, 31, 35, 42, 52, 64, 78, 95, 115])
    seg = 28
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    for name, side in (('eyeL', 'l'), ('eyeR', 'r')):
        c = rig.rest(name)
        q = b['quads'][b['group'] == b['groups'].index(f'helper-{side}-eye')]
        size = np.linalg.norm(v[np.unique(q)] - c, axis=1)
        r0 = np.median(size)
        d = np.array([[[np.sin(t) * np.cos(k), np.sin(t) * np.sin(k), np.cos(t)] for k in a] for t in ring])
        bulge = 0.0011 * np.clip(1 - (ring / np.radians(31)) ** 2, 0, 1) ** 0.8
        p = d * (r0 + bulge)[:, None, None] + c
        i, j = np.meshgrid(np.arange(len(ring) - 1), np.arange(seg), indexing='ij')
        f = np.stack([i * seg + j, (i + 1) * seg + j, (i + 1) * seg + (j + 1) % seg, i * seg + (j + 1) % seg], -1).reshape(-1, 4)
        w = np.zeros((p.shape[0] * p.shape[1], len(human.BONES)))
        w[:, ID[name]] = 1
        d = d.reshape(-1, 3)
        out.append((p.reshape(-1, 3), f, w, np.column_stack([d[:, 0], d[:, 1]]) * 0.5 + 0.5, d, r0))
    n = len(out[0][0])
    return {'v': np.vstack([o[0] for o in out]), 'f': np.vstack([out[0][1], out[1][1] + n]), 'w': np.vstack([o[2] for o in out]), 'uv': np.vstack([o[3] for o in out]), 'n': np.vstack([o[4] for o in out]), 'r': float(np.mean([o[5] for o in out]))}


def pads(v, rig):
    """The soft pad of each fingertip and where it faces, in the rest pose."""
    b = human.base()
    solid = Surface(v[:BODY], b['quads'][b['group'] == 0])
    out = {}
    for s in 'LR':
        for f in range(5):
            joint, tip = rig.rest(f'f{s}{f}2'), rig.tips[f'{s}{f}']
            axis = rig.knuckle(s, f)
            way = unit(np.cross(axis, tip - joint))  # the way the tip moves when the finger curls
            o = joint + (tip - joint) * 0.62
            hit = solid.tree.ray_cast((o + way * 0.0005).tolist(), way.tolist(), 0.03)
            assert hit[0] is not None, (s, f)
            out[f'{s}{f}'] = (np.array(hit[0]), way)
    return out


def partner(who):
    """The hand this player will shake, and whether it is solved first."""
    pair = ('ding', 'gukesh')
    if who not in pair:
        return None
    other = pair[1 - pair.index(who)]
    v, _ = human.shaped(**CAST[other]['shape'])
    rig = pose.Rig(*human.joints(v))
    hand = hands.Hand(v, rig, pads(v, rig))
    return hand, hands.SHAKE, other == pair[0]


def main():
    who, work = sys.argv[1], sys.argv[2]
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
    steps = sys.argv[4].split(',') if len(sys.argv) > 4 else ['paint', 'dress', 'hands', 'mesh']
    os.makedirs(work, exist_ok=True)
    if who == 'strands':
        a = (hair.strands() * 255).round().astype(np.uint8)
        Image.fromarray(np.dstack([a[..., 0]] * 3 + [a[..., 1]])).save(f'{work}/strands.webp', quality=80, method=6, exact=True)
        return
    start = time.time()
    say = lambda *a: print(f'{who} {time.time() - start:5.0f}s', *a, flush=True)
    race = CAST[who]['shape']['race']
    v, scale = human.shaped(**CAST[who]['shape'])
    rig = pose.Rig(*human.joints(v))
    tailor = Tailor(v, rig)
    skin = Skin(v, rig, tailor)

    if 'paint' in steps:
        p = paint.Painter(v, rig, skin, LOOKS[who], size, seed=sum(map(ord, who)))
        c, relief, rough, thin = p.paint()
        color = Image.fromarray((paint.encoded(p.picture(c)) * 255).round().astype(np.uint8))
        slopes = Image.fromarray((p.slopes(relief) * 255).round().astype(np.uint8))
        other = Image.fromarray((p.picture(np.column_stack([np.ones(len(rough)), rough, thin])) * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BOX)
        color.save(f'{work}/{who}-skin.webp', quality=88, method=6)
        slopes.save(f'{work}/{who}-relief.webp', quality=86, method=6)
        other.save(f'{work}/{who}-gloss.webp', quality=82, method=6)
        say('painted')

    import pickle

    kept = f'{work}/{who}-parts.pkl'
    if 'dress' in steps:
        o = outfit.Outfit(v, rig)
        parts = o.dress(('seated', 'reaching') if who in PLAYERS else ('seated',))
        pickle.dump((parts, o.posed), open(kept, 'wb'))
        say('dressed')
    if 'mesh' not in steps:
        return
    parts, posed = pickle.load(open(kept, 'rb'))
    seat = posed['seated']
    raw = Raw()
    mid = (rig.rest('thighL') + rig.rest('thighR')) / 2

    # The skin, split where its picture has seams.
    b = human.base()
    offsets = {}
    for name, mix in EXPRESSIONS.items():
        offsets[name] = sum(human.expression(k, race) * a for k, a in mix.items()) * scale
    pairs, faces = skin.corners()
    at = skin.rest[pairs[:, 0]]
    tris = split(at, faces)
    skin_seat = rig.skin(skin.rest, skin.w, seat)
    solids = [Surface(skin_seat, skin.f)] + [Surface(p['shapes']['seated'], p['f']) for p in parts if p['name'].startswith(('jacket', 'shirt', 'lapel', 'collar', 'trousers'))]
    ao = occlusion(skin_seat, normals(skin_seat, skin.f), solids, 40, 0.16)
    say('skin shaded')
    ids, wts = four(np.asarray(skin.w))
    morphs = {}
    for name, d in offsets.items():
        moved = skin.carry(d)
        n = normals(skin.rest + moved, skin.f) - skin.n
        n[np.linalg.norm(moved, axis=1) < 2e-6] = 0
        morphs[name] = (moved[pairs[:, 0]], n[pairs[:, 0]])
    part = np.zeros(len(skin.rest))
    part[np.unique(skin.f[skin.kind == 'head'])] = 1
    head_only = (np.asarray(skin.w)[:, ID['head']] > 0.5).astype(float)
    raw.mesh('skin', tris, morphs, position=at - mid, normal=skin.n[pairs[:, 0]], uv=skin.uv[pairs[:, 1]] * [1, -1] + [0, 1], color=np.column_stack([ao, head_only, ao * 0, ao * 0 + 1])[pairs[:, 0]], joints=ids[pairs[:, 0]], weights=wts[pairs[:, 0]])

    # Eyes.
    e = eyes(rig, v)
    ids, wts = four(e['w'])
    raw.mesh('eyes', triangles(e['f']), position=e['v'] - mid, normal=e['n'], uv=e['uv'], joints=ids, weights=wts)

    # Hair. Each card point follows the skin or lash strip nearest to it.
    lash = {s * k: np.unique(b['quads'][b['group'] == b['groups'].index(f'helper-{"l" if s > 0 else "r"}-eyelashes-{k}')]) for s in (1, -1) for k in (1, 2)}
    front = np.nonzero((b['w'][:BODY, ID['head']] > 0.4) & (v[:BODY, 2] > rig.rest('eyeL')[2] - 0.05))[0]
    for level, detail in ((('hair', 1.0), ('hairLight', 0.42)) if who in PLAYERS else (('hair', 0.62), ('hairLight', 0.2))):
        g = hair.grow(who, v, rig, LOOKS[who], detail)
        w = np.zeros((len(g['v']), len(human.BONES)))
        low = smooth(rig.rest('head')[1] - 0.0, rig.rest('head')[1] - 0.03, g['v'][:, 1])
        d, i = cKDTree(v[front]).query(g['v'], 4)
        near = 1 / np.maximum(d, 1e-5) ** 2
        near /= near.sum(1, keepdims=True)
        w = np.einsum('nk,nkb->nb', near, b['w'][front][i])
        top = g['tag'] < 4
        w[top] = 0
        w[top, ID['head']] = 1
        ids, wts = four(w)
        moves = {}
        for name, o_ in offsets.items():
            m = np.einsum('nk,nkj->nj', near, o_[front][i])
            m[g['tag'] == 0] = 0
            for tag, k in ((1, 2), (2, 1)):
                for s in (1, -1):
                    c = (g['tag'] == tag) & (np.sign(g['v'][:, 0]) == s)
                    if not c.any():
                        continue
                    pts = lash[s * k]
                    dd, ii = cKDTree(v[pts]).query(g['v'][c], 3)
                    q = 1 / np.maximum(dd, 1e-5)
                    q /= q.sum(1, keepdims=True)
                    m[c] = np.einsum('nk,nkj->nj', q, o_[pts][ii])
            moves[name] = (m, m * 0)
        raw.mesh(level, g['f'], moves if level == 'hair' else {k: x for k, x in moves.items()}, position=g['v'] - mid, normal=g['n'], tangent=g['t'], uv=g['uv'] * [1, -1] + [0, 1], color=np.column_stack([g['c'][:, 0], g['c'][:, 1], (g['tag'] > 0).astype(float), np.ones(len(g['c']))]), joints=ids, weights=wts)
    say('hair grown')

    # Clothes: measured in the seated pose, then carried back so that the same bones bring them there again.
    cloth = [Surface(p['shapes']['seated'], p['f']) for p in parts] + [Surface(skin_seat, skin.f)]
    whole = {k: [] for k in ('v', 'n', 'f', 'w', 'kind', 'ao', 'seam', 'tone')}
    count = 0
    corrections = []
    covers = [p for p in parts if p['name'] in ('lapelL', 'lapelR', 'collar')]
    for p in parts:
        if p['name'] == 'jacket':
            p['f'] = p['f'][~hidden(p, covers)[np.where(p['f'] < 0, p['f'][:, :1], p['f'])].all(1)]
        x, w = p['shapes']['seated'], p['w']
        n = units(normals(x, p['f']))
        m, t = blended(rig, w, seat)
        inv = np.linalg.inv(m)
        rest = np.einsum('vij,vj->vi', inv, x - t)
        rest_n = np.einsum('vij,vj->vi', inv, n)
        rest_n = units(rest_n)
        whole['v'].append(rest)
        whole['n'].append(rest_n)
        whole['f'].append(split(x, p['f']) + count)
        whole['w'].append(w)
        whole['kind'].append(np.full(len(x), p['kind']))
        whole['ao'].append(occlusion(x, n, cloth, 40, 0.2))
        whole['seam'].append(seams(p, tailor))
        whole['tone'].append(np.full(len(x), {'horn': 0, 'pearl': 1}.get(p['name'], 0)))
        if 'reaching' in p['shapes']:
            corrections.append({**folds(p, rig, posed['reaching'], rest, rest_n, covers), 'stand': straight(p, tailor, rest, rest_n)})
        count += len(x)
    say('clothes shaded')
    ids, wts = four(np.vstack(whole['w']))
    morphs = {}
    if corrections:
        for k in corrections[0]:
            morphs[k] = (np.vstack([c[k][0] for c in corrections]), np.vstack([c[k][1] for c in corrections]))
    faces = np.vstack(whole['f'])
    kind, tone = np.concatenate(whole['kind']), np.concatenate(whole['tone'])
    lower = np.concatenate([np.full(len(p['v']), p['name'] == 'trousers') for p in parts])
    seam = np.concatenate(whole['seam'])
    raw.mesh('cloth', faces, morphs, position=np.vstack(whole['v']) - mid, normal=np.vstack(whole['n']), uv=np.column_stack([(kind + 0.5) / 8, seam * 0.5 + 0.5]), color=np.column_stack([np.concatenate(whole['ao']), tone, lower, np.ones(len(tone))]), joints=ids, weights=wts)

    pad = pads(v, rig)
    round_ = lambda a: [round(float(x), 6) for x in a]
    if 'hands' in steps:
        held, missed = hands.table(v, rig, pad, partner(who))
        say('worst gap between a finger and a piece, mm:', round(max(m[:2].max() for k, m in missed.items() if k != 'deepest') * 1000, 2), 'hands into faces, mm:', np.round(missed['deepest'] * 1000, 1))
    else:
        # Solving the hands is slow: keep the last ones while working on something else.
        held = json.load(open(f'{work}/{who}.json'))['figure']['hands']

    def bend(posed_, s):
        at_ = posed_[1]
        a, b_, c_ = (at_[ID[f'{k}{s}']] for k in ('upper', 'fore', 'hand'))
        return float(np.arccos(np.clip(unit(b_ - a) @ unit(c_ - b_), -1, 1)))

    figure = {
        'hands': held,
        'bend': {'seated': round(bend(seat, 'L'), 3), 'folded': round(bend(posed.get('reaching', seat), 'L'), 3), 'reaching': round(bend(posed.get('reaching', seat), 'R'), 3)},
        'bones': [{'name': name, 'parent': human.PARENT[i], 'at': round_(rig.at[i] - mid)} for i, name in enumerate(human.NAMES)],
        'tips': {k: round_(x - mid) for k, x in rig.tips.items()},
        'pads': {k: [round_(x - mid), round_(d)] for k, (x, d) in pad.items()},
        'curl': {f'{s}{f}': round_(rig.knuckle(s, f)) for s in 'LR' for f in range(5)},
        'eye': round(e['r'], 6),
    }
    json.dump({'figure': figure, 'meshes': raw.meshes}, open(f'{work}/{who}.json', 'w'))
    open(f'{work}/{who}.bin', 'wb').write(b''.join(raw.data))
    say('done', {k: m['faces']['shape'][0] for k, m in raw.meshes.items()})


def seams(p, tailor):
    """How near each point is to a sewn line, 0 far to 1 on it, over 12 mm."""
    v, name = p['v'], p['name']
    far = np.full(len(v), 1.0)
    rig = tailor.rig
    if name == 'jacket':
        arm = p['w'][:, [ID[f'{b}{k}'] for b in ('upper', 'upperTwist', 'fore', 'foreTwist') for k in 'LR']].sum(1)
        far = np.where((v[:, 2] < 0.0) & (arm < 0.5), np.abs(v[:, 0]), far)
        for s, k in (('L', 1), ('R', -1)):
            top = rig.rest(f'upper{s}')
            way = unit(np.array([k * 0.93, -0.36, 0]))
            d = np.abs((v - top - np.array([k * 0.012, 0, 0])) @ way)
            far = np.where((v[:, 0] * k > 0.1) & (v[:, 1] > top[1] - 0.17), np.minimum(far, d), far)
            a, c = rig.rest(f'fore{s}'), rig.rest(f'hand{s}')
        side = np.abs(v[:, 2] + 0.03)
        far = np.where((arm < 0.4) & (np.abs(v[:, 0]) > 0.08) & (v[:, 1] < rig.rest('upperL')[1] - 0.14), np.minimum(far, side), far)
    if name == 'trousers':
        far = np.abs(v[:, 2] - rig.rest('shinL')[2] - 0.0)
    return np.clip(1 - far / 0.012, 0, 1)


def hidden(p, covers):
    """Which points of the jacket lie well under a lapel or the collar, where they would only poke through."""
    from meshes import border_of

    x = p['shapes']['seated']
    out = np.zeros(len(x), bool)
    for c in covers:
        on = Surface(c['shapes']['seated'], c['f'])
        near, n, _ = on.nearest(x)
        rim = c['shapes']['seated'][np.unique(border_of(c['f']))]
        far = np.linalg.norm(near - x, axis=1)
        out |= (far < 0.016) & (((x - near) * n).sum(1) < 0) & (cKDTree(rim).query(near)[0] > 0.008)
    return out


def straight(p, tailor, rest, rest_n):
    """From the shape settled for sitting back to the one it was cut to, for standing up."""
    v, w = p['v'], p['w']
    if p['name'] not in ('jacket', 'trousers', 'flapL', 'flapR', 'horn', 'lapelL', 'lapelR'):
        return np.zeros_like(v), np.zeros_like(v)
    arm = w[:, [ID[f'{b}{k}'] for b in ('upper', 'upperTwist', 'fore', 'foreTwist', 'hand') for k in 'LR']].sum(1)
    much = 1.0 if p['name'] == 'trousers' else (1 - smooth(0.05, 0.4, arm)) * smooth(tailor.y['chest'] + 0.02, tailor.button + 0.04, v[:, 1])
    much = np.broadcast_to(much, len(v))[:, None]
    return (v - rest) * much, (units(normals(v, p['f'])) - rest_n) * much


def folds(p, rig, posed, rest, rest_n, covers):
    """What a sleeve does when folded up tight or stretched out, as offsets from its seated shape, for both sides."""
    x, w, v = p['shapes']['reaching'], p['w'], p['v']
    keys = ('foldL', 'foldR', 'reachL', 'reachR')
    zero = np.zeros_like(x)
    if p['name'] in ('trousers', 'shoeL', 'shoeR', 'soleL', 'soleR', 'cuffL', 'cuffR', 'shirt', 'placket', 'pearl', 'shirtCollar'):
        return {k: (zero, zero) for k in keys}
    n = units(normals(x, p['f']))
    m, t = blended(rig, w, posed)
    inv = np.linalg.inv(m)
    dp = np.einsum('vij,vj->vi', inv, x - t) - rest
    dn = np.einsum('vij,vj->vi', inv, n)
    dn = units(dn) - rest_n
    # Only the arm and shoulder of that side; the body of the jacket stays as it is.
    arm = w[:, [ID[f'{b}{k}'] for b in ('clav', 'upper', 'upperTwist', 'fore', 'foreTwist') for k in 'LR']].sum(1)
    much = smooth(0.05, 0.6, arm)[:, None] * (0 if p['name'] in ('collar', 'lapelL', 'lapelR', 'welt', 'flapL', 'flapR') else 1)
    # Under the lapels it stays put with them.
    much = much * smooth(0.012, 0.05, cKDTree(np.vstack([c['v'] for c in covers])).query(v)[0])[:, None]
    size = np.linalg.norm(dp, axis=1)
    dp = dp * np.minimum(1, 0.06 / np.maximum(size, 1e-9))[:, None] * much
    dn = dn * much
    left = (v[:, 0] > 0)[:, None]
    d, i = cKDTree(v).query(v * [-1, 1, 1], 3)
    q = 1 / np.maximum(d, 1e-5)
    q /= q.sum(1, keepdims=True)
    flip = lambda a: np.einsum('nk,nkj->nj', q, a[i]) * [-1, 1, 1]
    fold, reach = (dp * left, dn * left), (dp * ~left, dn * ~left)
    return {'foldL': fold, 'foldR': tuple(flip(a) for a in fold), 'reachR': reach, 'reachL': tuple(flip(a) for a in reach)}


if __name__ == '__main__':
    main()
