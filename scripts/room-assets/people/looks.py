"""Hairlines, brows, beards and colouring. Distances are in metres from the eyes, angles in degrees from straight ahead."""

import numpy as np

from tailor import smooth


def head_place(p, painter):
    """Place relative to the middle between the eyes, and the direction round the head (0 front, 180 back)."""
    e = painter.rig.rest('eyeL')
    q = p - [0, e[1], e[2]]
    return q, np.degrees(np.arctan2(np.abs(q[:, 0]), q[:, 2] + 0.085))


def line_of_hair(points):
    a, h = np.array(points, float).T

    def under(p, painter):
        q, turn = head_place(p, painter)
        return q[:, 1] - np.interp(turn, a, h)

    return under


def brows(inner, arch, outer, thick):
    """The brow as a tapering stroke from (x, y) to (x, y) by way of its highest point."""

    def area(p, painter):
        q, _ = head_place(p, painter)
        x = np.abs(q[:, 0])
        t = (x - inner[0]) / (outer[0] - inner[0])
        mid = (arch[0] - inner[0]) / (outer[0] - inner[0])
        y = np.where(t < mid, inner[1] + (arch[1] - inner[1]) * np.sin(np.clip(t / mid, 0, 1) * np.pi / 2), arch[1] + (outer[1] - arch[1]) * np.clip((t - mid) / (1 - mid), 0, 1) ** 1.6)
        w = thick * (0.55 + 0.45 * smooth(0, 0.18, t)) * (1 - 0.72 * smooth(0.5, 1.02, t))
        return smooth(w, w * 0.35, np.abs(q[:, 1] - y)) * smooth(-0.03, 0.05, t) * smooth(1.04, 0.95, t) * (q[:, 2] > -0.03)

    return area


def beard(cheek, neck, lip=1.0):
    """Cheeks below a line from the ear to the corner of the mouth, the upper lip, chin and the top of the neck."""

    def area(p, painter):
        q, turn = head_place(p, painter)
        x = np.abs(q[:, 0])
        edge = np.interp(x, [0.0, 0.026, 0.045, 0.062, 0.075], [-0.082, -0.070, -0.055 + cheek, -0.036 + cheek, -0.012])
        side = smooth(edge + 0.006, edge - 0.006, q[:, 1]) * smooth(0.012, 0.026, x)
        chin = smooth(-0.085, -0.092, q[:, 1]) * smooth(0.03, 0.02, x)
        top = lip * smooth(-0.050, -0.055, q[:, 1]) * smooth(0.033, 0.027, x + 0.15 * (q[:, 1] + 0.06)) * smooth(-0.086, -0.07, q[:, 1])
        soul = 0.75 * smooth(-0.086, -0.09, q[:, 1]) * smooth(0.008, 0.004, x)
        out = np.max([side, chin, top, soul], 0)
        out *= smooth(neck - 0.02, neck + 0.012, q[:, 1]) * smooth(76, 66, turn) * smooth(-0.075, -0.05, q[:, 2])
        return out * (1 - smooth(0.2, 0.5, painter.m['lips'] if len(painter.m['lips']) == len(p) else np.zeros(len(p))))

    return area


LOOKS = {
    'ding': {
        'skin': (227, 194, 173),
        'lips': (186, 118, 104),
        'hair': (42, 34, 30),
        'blush': 1.0,
        'circles': 0.2,
        'palm': 0.35,
        'lines': 0.6,
        'spots': 9,
        'stubble': 0.16,
        'hairline': line_of_hair([(0, 0.055), (20, 0.055), (34, 0.051), (44, 0.040), (52, 0.020), (58, -0.002), (62, -0.018), (67, -0.016), (71, 0.008), (80, 0.018), (92, 0.018), (104, 0.0), (115, -0.03), (135, -0.056), (180, -0.062)]),
        'brow_area': brows((0.0125, 0.0165), (0.034, 0.0235), (0.0505, 0.0165), 0.0040),
        'beard_area': beard(-0.004, -0.15),
        'iris': (116, 82, 60),
        'cards': 3600,
    },
    'gukesh': {
        'skin': (188, 147, 119),
        'lips': (148, 90, 78),
        'hair': (38, 30, 26),
        'blush': 0.75,
        'circles': 0.28,
        'palm': 1.0,
        'lines': 0.1,
        'spots': 5,
        'stubble': 1.15,
        'hairline': line_of_hair([(0, 0.050), (20, 0.050), (34, 0.047), (44, 0.038), (52, 0.020), (58, -0.004), (62, -0.03), (67, -0.028), (71, 0.008), (80, 0.018), (92, 0.018), (104, 0.0), (115, -0.03), (135, -0.058), (180, -0.066)]),
        'brow_area': brows((0.0095, 0.0165), (0.033, 0.0235), (0.0515, 0.0150), 0.0052),
        'beard_area': beard(0.003, -0.145),
        'iris': (104, 72, 52),
        'beard': 4600,
        'cards': 3600,
    },
    'arbiter1': {
        'skin': (212, 168, 143),
        'lips': (164, 104, 92),
        'hair': (92, 86, 82),
        'blush': 1.1,
        'circles': 0.8,
        'palm': 0.4,
        'lines': 2.2,
        'spots': 12,
        'stubble': 0.25,
        'hairline': line_of_hair([(0, 0.070), (18, 0.068), (28, 0.076), (40, 0.052), (52, 0.030), (58, 0.0), (62, -0.016), (67, -0.014), (71, 0.008), (80, 0.018), (92, 0.018), (104, 0.0), (115, -0.03), (135, -0.056), (180, -0.062)]),
        'brow_area': brows((0.0115, 0.0165), (0.034, 0.0225), (0.0515, 0.0145), 0.0048),
        'beard_area': beard(-0.002, -0.15),
        'iris': (74, 66, 58),
        'cards': 1300,
    },
    'arbiter2': {
        'skin': (228, 186, 162),
        'lips': (182, 92, 88),
        'hair': (52, 34, 26),
        'blush': 1.3,
        'circles': 0.3,
        'palm': 0.4,
        'lines': 0.5,
        'spots': 4,
        'stubble': 0.0,
        'hairline': line_of_hair([(0, 0.058), (20, 0.058), (34, 0.052), (46, 0.036), (56, 0.014), (62, 0.0), (68, 0.004), (74, 0.016), (92, 0.018), (104, 0.004), (115, -0.024), (135, -0.05), (180, -0.058)]),
        'brow_area': brows((0.0120, 0.0165), (0.034, 0.0240), (0.0500, 0.0165), 0.0033),
        'beard_area': beard(-0.004, -0.15),
        'iris': (70, 48, 32),
        'cards': 1300,
        'bun': True,
    },
}
