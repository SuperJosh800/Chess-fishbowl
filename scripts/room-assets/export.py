"""Occlusion baked to vertices, and a plain .glb writer that keeps exactly the attributes we ask for."""

import json
import struct

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def rays(count):
    """Directions spread evenly with the cosine of their angle to +z."""
    i = np.arange(count) + 0.5
    r, a = np.sqrt(i / count), i * 2.399963
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)


def occlusion(v, n, blockers, reach, near, count=72, floor=None):
    """Open sky at each vertex, 0..1, over a long and a short distance."""
    tree = BVHTree.FromPolygons(blockers[0].tolist(), blockers[1].tolist())
    dirs = rays(count)
    out = np.ones((len(v), 2))
    helper = np.where(np.abs(n[:, :1]) < 0.7, [[1.0, 0, 0]], [[0, 1.0, 0]])
    t = np.cross(n, helper)
    t /= np.maximum(np.linalg.norm(t, axis=1), 1e-9)[:, None]
    b = np.cross(n, t)
    start = v + n * near * 0.02
    for i in range(len(v)):
        s = Vector(start[i])
        wide = close = 0.0
        turn = (i * 0.754877) % 1 * 6.283
        c, k = np.cos(turn), np.sin(turn)
        x, y = dirs[:, 0] * c - dirs[:, 1] * k, dirs[:, 0] * k + dirs[:, 1] * c
        way = x[:, None] * t[i] + y[:, None] * b[i] + dirs[:, 2:] * n[i]
        for d in way.tolist():
            hit = tree.ray_cast(s, d, reach)[3]
            if hit is None:
                continue
            wide += 1 - hit / reach
            if hit < near:
                close += 1 - hit / near
        out[i] = 1 - wide / count, 1 - close / count
    return out


TYPES = {'position': 'POSITION', 'normal': 'NORMAL', 'color': 'COLOR_0', 'uv': 'TEXCOORD_0', 'uv1': 'TEXCOORD_1', 'tangent': 'TANGENT'}


def write_glb(path, meshes):
    """`meshes` maps a name to {position, normal, color (0..1, four channels), uv, uv1, index}."""
    blob = bytearray()
    views, accessors, nodes, out = [], [], [], []

    def put(data, kind, component, target, normalized=False, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        raw = data.tobytes()
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), 'target': target})
        blob.extend(raw)
        a = {'bufferView': len(views) - 1, 'componentType': component, 'count': len(data), 'type': kind}
        if normalized:
            a['normalized'] = True
        if bounds:
            a['min'], a['max'] = data.min(0).tolist(), data.max(0).tolist()
        accessors.append(a)
        return len(accessors) - 1

    for name, m in meshes.items():
        attributes = {}
        for key, label in TYPES.items():
            if key not in m:
                continue
            data = np.asarray(m[key])
            if key == 'color':
                attributes[label] = put(np.round(np.clip(data, 0, 1) * 255).astype(np.uint8), 'VEC4', 5121, 34962, True)
            else:
                attributes[label] = put(data.astype(np.float32), {2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}[data.shape[1]], 5126, 34962, bounds=key == 'position')
        index = put(np.asarray(m['index']).astype(np.uint32).ravel(), 'SCALAR', 5125, 34963)
        out.append({'name': name, 'primitives': [{'attributes': attributes, 'indices': index}]})
        nodes.append({'name': name, 'mesh': len(out) - 1})
    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'chess-fishbowl room-assets'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes,
        'meshes': out,
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)))
        f.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
        f.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))


def write_set(pieces, path):
    """The chessmen in metres. Colour holds open sky, open sky close by, and 1 for felt."""
    meshes = {}
    for name, levels in pieces.items():
        for k, (v, n, f, wood) in enumerate(levels):
            shade = occlusion(v, n, (v, f), 28.0, 2.2, 72 if k < 2 else 24)
            felt = np.zeros(len(v))
            felt[np.unique(f[wood:])] = 1
            color = np.stack([shade[:, 0], shade[:, 1], felt, np.ones(len(v))], 1)
            meshes[f'{name}{k}'] = {'position': v * 0.001, 'normal': n, 'color': color, 'index': f}
        print('shaded', name, flush=True)
    write_glb(path, meshes)
