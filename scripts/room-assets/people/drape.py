"""Runs Blender's cloth solver on a garment while its wearer moves from one pose to the next."""

import bpy
import numpy as np

from meshes import quads


def _mesh(name, v, f):
    m = bpy.data.meshes.new(name)
    m.from_pydata(v.tolist(), [], [[int(i) for i in q if i >= 0] for q in quads(f)])
    m.update()
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    return o


def _animate(o, steps, frames):
    """Moves an object's points through `steps`, reached at `frames`."""
    o.shape_key_add(name='rest', from_mix=False)
    for k, v in enumerate(steps[1:], 1):
        key = o.shape_key_add(name=f'k{k}', from_mix=False)
        key.data.foreach_set('co', v.astype(np.float32).ravel())
        for frame, value in ((frames[k - 1], 0), (frames[k], 1), *(((frames[k + 1], 0),) if k + 1 < len(steps) else ())):
            key.value = value
            key.keyframe_insert('value', frame=frame)
    action = o.data.shape_keys.animation_data.action
    curves = action.layers[0].strips[0].channelbags[0].fcurves if hasattr(action, 'layers') and action.layers else action.fcurves
    for c in curves:
        for p in c.keyframe_points:
            p.interpolation = 'LINEAR'


def drape(steps, f, pins, colliders, move=40, settle=30, tension=25, shear=12, bending=4, mass=0.35, quality=7, gap=0.004, self_gap=0.003, shrink=0.0, air=1.0, damping=8, gravity=1.0, goal=0.9, squash=5, friction=1.0, stiff=None, stiffest=4000):
    """`steps` are the garment's own positions as if it were painted on the wearer; the first is its cut.

    `pins` (0..1 per point) says how firmly each point follows that. `colliders` is a list of (steps, faces, gap).
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.gravity = (0, -9.81 * gravity, 0)
    frames = [1 + round(move * k / max(1, len(steps) - 1)) for k in range(len(steps))]
    end = frames[-1] + settle
    s.frame_start, s.frame_end = 1, end
    for i, (cs, cf, cg) in enumerate(colliders):
        o = _mesh(f'c{i}', cs[0], cf)
        if len(cs) > 1:
            _animate(o, cs, frames)
        m = o.modifiers.new('c', 'COLLISION')
        o.collision.thickness_outer = cg
        o.collision.thickness_inner = 0.02
        o.collision.cloth_friction = friction
        o.collision.damping = 0.5
    o = _mesh('cloth', steps[0], f)
    if len(steps) > 1:
        _animate(o, steps, frames)
    g = o.vertex_groups.new(name='pin')
    for level in np.unique(np.round(pins, 2)):
        if level > 0:
            g.add(np.nonzero(np.round(pins, 2) == level)[0].tolist(), float(level), 'REPLACE')
    m = o.modifiers.new('cloth', 'CLOTH')
    c, k = m.settings, m.collision_settings
    c.quality = quality
    c.mass = mass
    c.air_damping = air
    c.tension_stiffness, c.compression_stiffness = tension, squash
    c.shear_stiffness = shear
    c.bending_stiffness = bending
    c.tension_damping = c.compression_damping = damping
    c.shear_damping = damping
    c.bending_damping = 0.8
    c.vertex_group_mass = 'pin'
    if stiff is not None:
        h = o.vertex_groups.new(name='stiff')
        for level in np.unique(np.round(stiff, 1)):
            if level > 0:
                h.add(np.nonzero(np.round(stiff, 1) == level)[0].tolist(), float(level), 'REPLACE')
        c.vertex_group_bending = 'stiff'
        c.bending_stiffness_max = stiffest
    c.pin_stiffness = goal
    c.shrink_min = shrink
    k.distance_min = gap
    k.collision_quality = 2
    k.use_self_collision = self_gap > 0
    k.self_distance_min = max(self_gap, 0.001)
    k.friction = friction
    k.self_friction = friction
    m.point_cache.frame_start, m.point_cache.frame_end = 1, end
    deps = bpy.context.evaluated_depsgraph_get()
    out = np.empty(len(steps[0]) * 3, np.float32)
    for frame in range(1, end + 1):
        s.frame_set(frame)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    e.data.vertices.foreach_get('co', out)
    return out.reshape(-1, 3).astype(float)
