"""Builds the glass room and bakes how light settles in it.

python room.py OUT_DIR [samples]   writes room.glb and light-room.webp
Metres, y up; the same axes as src/room/layout.ts. The light map holds sqrt(light / RANGE).
"""

import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image

from export import write_glb
from shapes import block, join, move, sweep, turned

X, BACK, GLASS, TOP = 3.66, -3.3, 2.2, 2.9
PANELS = [(x, z) for x in (-2.2, 0, 2.2) for z in (-1.8, 0.5)]
PANEL = (1.5, 1.3)
HANG = 2.79
RANGE = 5.0
PANEL_LIGHT, COVE_LIGHT = 3.4, 7.0
WARM = np.array([1.0, 0.93, 0.84])
KEY = dict(at=(-0.35, 2.78, -1.5), to=(0, 0.77, 0), power=3.6, color=(1.0, 0.86, 0.72))

ALBEDO = {
    'fabric': (0.075, 0.092, 0.135),
    'walnut': (0.13, 0.075, 0.045),
    'plaster': (0.66, 0.63, 0.59),
    'bronze': (0.30, 0.21, 0.12),
    'carpet': (0.040, 0.043, 0.055),
    'rug': (0.022, 0.034, 0.075),
    'screen': (0.02, 0.03, 0.08),
    'dark': (0.02, 0.02, 0.022),
}

rng = np.random.default_rng(3)
parts = {k: [] for k in ALBEDO}
add = lambda kind, *shapes: parts[kind].extend(shapes)

DADO, RAIL = 0.86, 0.045
UPPER = (DADO + RAIL + 0.02, 2.47)
# Top of the panelling, where the cornice sits.
CROWN = 2.51


def bay(a, b, wall, door=False):
    """One bay of panelling between `a` and `b` along a wall: skirting, framed walnut, rail, padded cloth.

    `wall` puts a shape drawn on the back wall (x along, z out of the wall) where it belongs.
    """
    g = 0.004
    a, b = a + g, b - g
    w = 0.085
    out = 0.034
    add('walnut', *map(wall, [
        block(a - g, b + g, 0, 0.11, 0, out + 0.012, 0.004, '-y -z'),
        block(a, a + w, 0.11, DADO, 0, out, 0.0025, '-z -y'),
        block(b - w, b, 0.11, DADO, 0, out, 0.0025, '-z -y'),
        block(a + w, b - w, 0.11, 0.11 + w, 0, out, 0.0025, '-z -x +x -y'),
        block(a + w, b - w, DADO - w, DADO, 0, out, 0.0025, '-z -x +x'),
        # The field sits back and rises to a flat centre.
        block(a + w, b - w, 0.11 + w, DADO - w, 0, 0.012, 0.0004, '-z -x +x -y +y'),
        block(a + w + 0.035, b - w - 0.035, 0.11 + w + 0.035, DADO - w - 0.035, 0.0, 0.026, 0.012, '-z'),
        block(a - g, b + g, DADO, DADO + RAIL, 0, out + 0.022, 0.008, '-z'),
    ]))
    add('bronze', wall(block(a - g, b + g, DADO + RAIL, DADO + RAIL + 0.007, 0, out + 0.004, 0.001, '-z -y')))
    # Cloth stretched over a padded board, with a dark gap all round.
    add('fabric', wall(block(a + 0.004, b - 0.004, *UPPER, 0, 0.034, 0.014, '-z')))
    add('dark', wall(block(a - g, b + g, DADO, CROWN, -0.01, 0.002, 0.0002, '-z')))


on_back = lambda s: move(s, z=BACK)
on_left = lambda s: move(s, x=-X, turn=90)
on_right = lambda s: move(s, x=X, turn=-90)


def shell():
    for a, b in ((-X, -2.72), (-2.72, -1.74), (1.74, 2.72), (2.72, X)):
        bay(a, b, on_back)
    # Side walls; the door takes one bay on the right.
    cuts = [BACK, -2.32, -1.34, -0.36, 0.73, 1.465, GLASS]
    for i, (a, b) in enumerate(zip(cuts[:-1], cuts[1:])):
        bay(-b, -a, on_left)
        if i != 3:
            bay(a, b, on_right)
    door(cuts[3], cuts[4])

    # Behind the title: walnut below, a shallow bronze-edged niche above.
    bay_low(-1.74, 1.74)
    y0, y1 = UPPER
    add('dark', on_back(block(-1.74, 1.74, DADO, CROWN, -0.01, 0.002, 0.0002, '-z')))
    fw = 0.022
    for s in (
        block(-1.735, -1.735 + fw, y0, y1, 0, 0.05, 0.003, '-z'),
        block(1.735 - fw, 1.735, y0, y1, 0, 0.05, 0.003, '-z'),
        block(-1.735 + fw, 1.735 - fw, y0, y0 + fw, 0, 0.05, 0.003, '-z -x +x'),
        block(-1.735 + fw, 1.735 - fw, y1 - fw, y1, 0, 0.05, 0.003, '-z -x +x'),
    ):
        add('bronze', on_back(s))
    add('screen', on_back(block(-1.735 + fw, 1.735 - fw, y0 + fw, y1 - fw, 0, 0.03, 0.0002, '-z -x +x -y +y')))

    # Cornice: a deep lip with a hidden strip of light behind it, washing down the walls.
    lip = lambda a, b: [
        block(a, b, CROWN, CROWN + 0.03, 0, 0.05, 0.002, '-z'),
        block(a, b, CROWN + 0.03, CROWN + 0.06, 0, 0.16, 0.003, '-z'),
        block(a, b, CROWN + 0.06, CROWN + 0.11, 0.146, 0.16, 0.002, '-y'),
        # The wall above, up to the ceiling.
        block(a, b, CROWN + 0.06, TOP, 0, 0.004, 0.0002, '-z -y +y'),
    ]
    add('plaster', *map(on_back, lip(-X, X)), *map(on_left, lip(-GLASS, -BACK)), *map(on_right, lip(BACK, GLASS)))

    # A plain ceiling, and six light boxes hung below it that also glow upwards.
    v = np.array([[-X, TOP, BACK], [X, TOP, BACK], [X, TOP, GLASS + 0.05], [-X, TOP, GLASS + 0.05]], float)
    add('plaster', (v, np.tile([0, -1.0, 0], (4, 1)), np.array([[0, 1, 2], [0, 2, 3]])))
    pw, pd = PANEL[0] / 2, PANEL[1] / 2
    rim, y0, y1 = 0.018, HANG - 0.012, HANG + 0.035
    for x, z in PANELS:
        for s in (-1, 1):
            add('plaster', block(x - pw - rim, x + pw + rim, y0, y1, *sorted((z + s * pd, z + s * (pd + rim))), 0.002))
            add('plaster', block(*sorted((x + s * pw, x + s * (pw + rim))), y0, y1, z - pd, z + pd, 0.002, '-z +z'))

    # Floor and rug.
    v = np.array([[-X, 0, BACK], [X, 0, BACK], [X, 0, GLASS + 0.35], [-X, 0, GLASS + 0.35]], float)
    add('carpet', (v, np.tile([0, 1.0, 0], (4, 1)), np.array([[0, 2, 1], [0, 3, 2]])))
    add('rug', block(-1.85, 1.85, 0, 0.004, -1.4, 1.5, 0.003, '-y'))


def bay_low(a, b):
    """The walnut part of a bay on its own, in three fields."""
    keep = {k: len(v) for k, v in parts.items()}
    for i in range(3):
        bay(a + (b - a) * i / 3, a + (b - a) * (i + 1) / 3, on_back)
    for k in ('fabric', 'dark'):
        del parts[k][keep[k]:]


def door(a, b):
    m, h = (a + b) / 2, 2.12
    w = 0.94
    add('walnut', *map(on_right, [
        block(a + 0.004, m - w / 2 - 0.006, 0, CROWN, 0, 0.04, 0.003, '-z -y'),
        block(m + w / 2 + 0.006, b - 0.004, 0, CROWN, 0, 0.04, 0.003, '-z -y'),
        block(m - w / 2 - 0.006, m + w / 2 + 0.006, h + 0.006, CROWN, 0, 0.04, 0.003, '-z -x +x'),
        block(m - w / 2, m + w / 2, 0.006, h, 0, 0.022, 0.003, '-z -y'),
        *(block(m - w / 2 + 0.11, m + w / 2 - 0.11, y0, y1, 0.0, 0.031, 0.009, '-z') for y0, y1 in ((0.16, 0.86), (0.98, 2.0))),
    ]))
    add('dark', on_right(block(a, b, 0, CROWN, -0.01, 0.002, 0.0002, '-z')))
    hx = m - w / 2 + 0.05
    add('bronze', *map(on_right, [
        block(hx - 0.02, hx + 0.02, 0.93, 1.13, 0.02, 0.028, 0.002, '-z'),
        block(hx - 0.007, hx + 0.007, 1.03, 1.044, 0.026, 0.07, 0.003, '-z'),
        block(hx - 0.008, hx + 0.125, 1.029, 1.045, 0.058, 0.074, 0.006),
    ]))


def desks():
    for s in (-1, 1):
        put = lambda q: move(q, x=s * 2.72, z=-1.5, turn=-s * 17.19)
        add('walnut', *map(put, [
            move(sweep(0.62, 1.1, 0.012, [(4, 712, 0), (0, 716, 2), (0, 738, 3), (6, 742, 3), (12, 742, 0)], step=30), 0),
            block(-s * 0.24 - 0.0125, -s * 0.24 + 0.0125, 0.1, 0.712, -0.49, 0.49, 0.002, '+y -z +z'),
            block(-0.26, 0.26, 0, 0.712, 0.48, 0.51, 0.003, '-y +y'),
            block(-0.26, 0.26, 0, 0.712, -0.51, -0.48, 0.003, '-y +y'),
        ]))
        add('bronze', put(block(-s * 0.253 - 0.0015, -s * 0.253 + 0.0015, 0.66, 0.668, -0.48, 0.48, 0.0005, '-z +z')))


# ---- light map layout ----


def charts(shape):
    """Splits a shape into flat views along the six axes, one rectangle of light map each."""
    v, n, f = shape
    size = np.ptp(v, axis=0)
    long = size.argmax()
    start = rng.uniform(0, 1, 2)
    mean = n[f].sum(1)
    axis = np.abs(mean + [1e-4, 2e-4, 0]).argmax(1)
    way = axis * 2 + (np.take_along_axis(mean, axis[:, None], 1)[:, 0] > 0)
    for w in np.unique(way):
        a = w // 2
        u, t = [(2, 1), (0, 2), (0, 1)][a]
        g = f[way == w]
        flat = v[g][:, :, [u, t]]
        lo, hi = flat.reshape(-1, 2).min(0), flat.reshape(-1, 2).max(0)
        # A second map for wood grain and brushing, in metres: v runs along the part.
        grain = v[g][:, :, [t, u] if u == long else [u, t]] + start
        yield v[g], n[g], grain, flat - lo, hi - lo


def pack(rects, size, pad=2):
    """Largest scale at which every rectangle fits, by shelves."""
    rects = np.array(rects)
    order = np.argsort(-rects[:, 1])

    def place(d):
        x = y = pad
        shelf = 0
        at = np.zeros_like(rects)
        for i in order:
            w, h = np.ceil(rects[i] * d) + 1 + pad * 2
            if w > size:
                return None
            if x + w > size:
                x, y, shelf = pad, y + shelf, 0
            if y + h > size:
                return None
            at[i] = x + pad, y + pad
            x, shelf = x + w, max(shelf, h)
        return at

    lo, hi = 10.0, 2000.0
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if place(mid) is not None else (lo, mid)
    return lo, place(lo)


# Even light needs fewer texels.
SHARE = {'plaster': 0.55, 'screen': 0.4, 'carpet': 0.9, 'dark': 0.25, 'bronze': 0.6}


def layout(size):
    pieces, rects, kinds = [], [], []
    for kind, shapes in parts.items():
        for s in shapes:
            for v, n, grain, flat, extent in charts(s):
                turned_ = extent[1] > extent[0]
                share = SHARE.get(kind, 1) if extent.min() > 0.3 else 1
                flat, extent = flat * share, extent * share
                pieces.append((v, n, flat[:, :, ::-1] if turned_ else flat, grain))
                rects.append(extent[::-1] if turned_ else extent)
                kinds.append(kind)
    scale, at = pack(rects, size)
    print('light map: %.0f texels a metre, %d charts' % (scale, len(rects)), flush=True)
    out = {}
    for (v, n, flat, grain), p, kind in zip(pieces, at, kinds):
        out.setdefault(kind, []).append((v, n, (flat * scale + p + 0.5) / size, grain))
    return {k: tuple(np.concatenate([x[i] for x in group]) for i in range(4)) for k, group in out.items()}


# ---- baking ----

to_blender = lambda a: np.stack([a[..., 0], -a[..., 2], a[..., 1]], -1)


def material(name, color, glow=None, mirror=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = t.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 0.08 if mirror else 0.8
    if mirror:
        b.inputs['Metallic'].default_value = 1
    else:
        b.inputs['Specular IOR Level'].default_value = 0
    if glow is not None:
        b.inputs['Emission Color'].default_value = (*glow, 1)
        b.inputs['Emission Strength'].default_value = 1
    return m


def mesh(name, corners, mat, normals=None, uv=None):
    m = bpy.data.meshes.new(name)
    v = to_blender(corners.reshape(-1, 3))
    f = np.arange(len(v)).reshape(-1, corners.shape[1])
    m.from_pydata(v.tolist(), [], f.tolist())
    if uv is not None:
        m.uv_layers.new(name='light').data.foreach_set('uv', uv.reshape(-1, 2).astype('f').ravel())
    if normals is not None:
        m.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
        m.normals_split_custom_set(to_blender(normals.reshape(-1, 3)).tolist())
    m.materials.append(mat)
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    return o


def quad(name, points, mat):
    return mesh(name, np.array(points, float)[None], mat)


def solid(name, shape, mat):
    v, _, f = shape
    return mesh(name, v[f], mat)


def furniture():
    """Dark stand-ins for the table and the people, so that the floor and walls know they are there."""
    wood, cloth = material('t', (0.2, 0.08, 0.04)), material('c', (0.03, 0.03, 0.04))
    solid('top', block(-0.43, 0.43, 0.712, 0.75, -0.6, 0.6), wood)
    solid('board', block(-0.25, 0.25, 0.75, 0.77, -0.25, 0.25), wood)
    for sx in (-1, 1):
        for sz in (-1, 1):
            solid('leg', block(sx * 0.37 - 0.02, sx * 0.37 + 0.02, 0, 0.712, sz * 0.53 - 0.02, sz * 0.53 + 0.02), wood)
    seats = [(-0.66, 0, 90), (0.66, 0, -90), (-3.28, -1.33, 73), (3.28, -1.33, -73)]
    for x, z, turn in seats:
        for q in (
            block(-0.24, 0.24, 0.39, 0.48, -0.23, 0.25),
            block(-0.21, 0.21, 0.5, 1.29, -0.32, -0.22),
            block(-0.3, 0.3, 0.05, 0.09, -0.03, 0.03),
            block(-0.03, 0.03, 0.05, 0.09, -0.3, 0.3),
            block(-0.03, 0.03, 0.05, 0.4, -0.03, 0.03),
            block(-0.2, 0.2, 0.5, 1.0, -0.2, 0.02),
            block(-0.1, 0.1, 1.0, 1.28, -0.12, 0.1),
            block(-0.17, 0.17, 0.48, 0.62, -0.1, 0.42),
            block(-0.17, -0.05, 0.02, 0.5, 0.3, 0.42),
            block(0.05, 0.17, 0.02, 0.5, 0.3, 0.42),
        ):
            solid('body', move(q, x=x, z=z, turn=turn), cloth)


def bake(atlas, size, samples):
    s = bpy.context.scene
    image = bpy.data.images.new('light', size, size, alpha=True, float_buffer=True)
    image.pixels.foreach_set(np.zeros(size * size * 4, 'f'))
    objects = []
    for kind, (v, n, uv, _) in atlas.items():
        mat = material(kind, ALBEDO[kind], glow=(0.035, 0.05, 0.12) if kind == 'screen' else None)
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        mat.node_tree.nodes.active = node
        objects.append(mesh(kind, v, mat, n, uv))
    glow = material('panel', (0.8, 0.8, 0.8), glow=WARM * PANEL_LIGHT)
    halo = material('halo', (0.6, 0.6, 0.6), glow=WARM * 2.6)
    pw, pd = PANEL[0] / 2, PANEL[1] / 2
    for x, z in PANELS:
        y = HANG
        quad('panel', [[x - pw, y, z - pd], [x + pw, y, z - pd], [x + pw, y, z + pd], [x - pw, y, z + pd]], glow)
        up = HANG + 0.036
        quad('up', [[x - pw, up, z - pd], [x + pw, up, z - pd], [x + pw, up, z + pd], [x - pw, up, z + pd]], halo)
    wash = material('wash', (0, 0, 0), glow=WARM * 5)
    strip = material('strip', (0, 0, 0), glow=WARM * COVE_LIGHT)
    for turn, at, a, b in ((0, (0, 0, BACK), -X, X), (90, (-X, 0, 0), -GLASS, -BACK), (-90, (X, 0, 0), BACK, GLASS)):
        y = CROWN + 0.068
        c = [[a, y, 0.06], [b, y, 0.06], [b, y, 0.12], [a, y, 0.12]]
        v, _, _ = move((np.array(c), np.zeros((4, 3)), None), *at, turn=turn)
        quad('strip', v, strip)
        # Lamps under the cornice graze the cloth.
        c = [[a, CROWN - 0.001, 0.055], [b, CROWN - 0.001, 0.055], [b, CROWN - 0.001, 0.115], [a, CROWN - 0.001, 0.115]]
        v, _, _ = move((np.array(c), np.zeros((4, 3)), None), *at, turn=turn)
        quad('wash', v + [0, 0.028, 0], wash)
    pane = material('pane', (0.30, 0.33, 0.34), mirror=True)
    quad('pane', [[-X, 0, GLASS], [X, 0, GLASS], [X, TOP, GLASS], [-X, TOP, GLASS]], pane)
    furniture()

    lamp = bpy.data.lights.new('key', 'AREA')
    lamp.shape, lamp.size = 'DISK', 0.26
    lamp.spread = np.radians(110)
    at, to = Vector(to_blender(np.array(KEY['at']))), Vector(to_blender(np.array(KEY['to'])))
    lamp.energy = KEY['power'] * np.pi * (at - to).length_squared
    lamp.color = KEY['color']
    o = bpy.data.objects.new('key', lamp)
    o.location, o.rotation_euler = at, (to - at).to_track_quat('-Z', 'Y').to_euler()
    s.collection.objects.link(o)

    world = bpy.data.worlds.new('w')
    s.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)
    s.render.engine = 'CYCLES'
    s.cycles.samples = samples
    s.cycles.max_bounces = s.cycles.diffuse_bounces = 6
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 6
    s.render.bake.margin = 0
    s.render.bake.use_pass_color = False
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    out = np.empty(size * size * 4, 'f')
    image.pixels.foreach_get(out)
    out = out.reshape(size, size, 4)
    return out[:, :, :3], out[:, :, 3] > 0.5


def clean(light, mask):
    """Denoises, then lets every chart bleed outwards so that filtering never reaches the dark between them."""
    import ctypes

    import oidn
    from oidn import capi
    from scipy.ndimage import distance_transform_edt

    i = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    light = np.ascontiguousarray(light[i[0], i[1]], np.float32)
    out = np.zeros_like(light)
    device = oidn.NewDevice()
    oidn.CommitDevice(device)
    f = oidn.NewFilter(device, 'RTLightmap')
    h, w = light.shape[:2]
    oidn.SetSharedFilterImage(f, 'color', light, oidn.FORMAT_FLOAT3, w, h)
    oidn.SetSharedFilterImage(f, 'output', out, oidn.FORMAT_FLOAT3, w, h)
    oidn.CommitFilter(f)
    oidn.ExecuteFilter(f)
    print('denoise', oidn.GetDeviceError(device))
    out = out[i[0], i[1]]
    return np.maximum(out, 0)


def save_light(light, path):
    rng = np.random.default_rng(1)
    v = np.sqrt(np.clip(light / RANGE, 0, 1)) * 255 + rng.uniform(-0.5, 0.5, light.shape)
    # Row 0 of the picture is v = 0.
    Image.fromarray(np.clip(np.round(v), 0, 255).astype(np.uint8)).save(path, quality=90, method=6)


def weld(corners, normals, extra):
    """Puts shared corners back together."""
    rows = np.concatenate([corners.reshape(-1, 3), normals.reshape(-1, 3), *(e.reshape(-1, 2) for e in extra)], 1)
    _, first, index = np.unique(np.round(rows * 1e5).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    return rows[first], index.reshape(-1, 3)


def wipe():
    bpy.ops.wm.read_factory_settings(use_empty=True)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    samples = int(sys.argv[2]) if len(sys.argv) > 2 else 256
    size = 2048 if samples > 64 else 1024
    wipe()
    shell()
    desks()
    atlas = layout(size)
    light, mask = bake(atlas, size, samples)
    print('covered', mask.mean())
    light = clean(light, mask)
    save_light(light, out / 'light-room.webp')
    meshes = {}
    for kind, (v, n, uv, grain) in atlas.items():
        rows, index = weld(v, n, [uv, grain])
        meshes[kind] = {'position': rows[:, :3], 'normal': rows[:, 3:6], 'uv1': rows[:, 6:8], 'index': index}
        if kind in ('walnut', 'bronze'):
            meshes[kind]['uv'] = rows[:, 8:10]
        print(kind, len(index))
    write_glb(out / 'room.glb', meshes)
    print('light', light.min(), light.max(), np.percentile(light, [5, 50, 95]))
