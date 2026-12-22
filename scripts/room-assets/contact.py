"""The shade each piece casts on the wood around its foot, from the ceiling panels and the walls.

python contact.py OUT_DIR   writes contact.webp: six stamps of 12 cm, in the order k q b n r p.
"""

import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.ndimage import gaussian_filter

import pieces

STAMP, PX, RAYS = 120.0, 96, 220
ROOM = dict(x=3660, back=-3300, glass=2200, top=2872, board=770)


def light(way):
    """Brightness of the room in a direction, seen from the board."""
    t = (ROOM['top'] - ROOM['board']) / np.maximum(way[:, 1], 1e-3)
    x, z = way[:, 0] * t, way[:, 2] * t
    panel = np.zeros(len(way), bool)
    for px in (-2200, 0, 2200):
        for pz in (-1800, 500):
            panel |= (np.abs(x - px) < 750) & (np.abs(z - pz) < 650)
    return np.where(panel, 1.0, 0.16)


def stamp(v, f):
    tree = BVHTree.FromPolygons(v.tolist(), f.tolist())
    i = np.arange(RAYS) + 0.5
    r, a = np.sqrt(i / RAYS), i * 2.399963
    dirs = np.stack([r * np.cos(a), np.sqrt(1 - r * r), r * np.sin(a)], 1)
    out = np.ones((PX, PX))
    for j in range(PX):
        for k in range(PX):
            x, z = ((np.array([k, j]) + 0.5) / PX - 0.5) * STAMP
            turn = (j * 0.7548 + k * 0.5698) % 1 * 6.283
            c, s = np.cos(turn), np.sin(turn)
            way = np.stack([dirs[:, 0] * c - dirs[:, 2] * s, dirs[:, 1], dirs[:, 0] * s + dirs[:, 2] * c], 1)
            w = light(way)
            at = Vector((x, 0.05, z))
            hid = np.array([tree.ray_cast(at, d, 160)[0] is not None for d in way.tolist()])
            out[j, k] = (w * ~hid).sum() / w.sum()
    return gaussian_filter(out, 0.7)


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    built = pieces.build(0.2)
    row = np.concatenate([stamp(*[built[k][2][n] for n in (0, 2)]) for k in 'kqbnrp'], 1)
    Image.fromarray(np.clip(row * 255, 0, 255).astype(np.uint8)).save(Path(sys.argv[1]) / 'contact.webp', quality=95, method=6)
    print(row.min(), row.max())
