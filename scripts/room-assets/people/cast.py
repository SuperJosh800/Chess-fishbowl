"""Who sits in the room, as amounts of MakeHuman's shapes. Stand-ins, not portraits."""

CAST = {
    'ding': {
        'shape': {
            'race': {'asian': 0.88, 'caucasian': 0.12},
            'muscle': 0.5,
            'weight': 0.38,
            'height': 0.45,
            'stature': 1.68,
            'details': {
                'head/head-oval': 0.45, 'head/head-rectangular': 0.2, 'head/head-scale-horiz-decr': 0.35, 'head/head-back-scale-depth-decr': 0.15,
                'cheek/*-cheek-bones-incr': 0.45, 'cheek/*-cheek-volume-incr': 0.1, 'chin/chin-jaw-drop-decr': 0.1, 'chin/chin-prominent-incr': 0.4, 'chin/chin-bones-incr': 0.35, 'chin/chin-width-decr': 0.2,
                'eyes/*-eye-scale-incr': 0.4, 'eyes/*-eye-height2-incr': 0.4, 'eyes/*-eye-height1-incr': 0.2, 'eyes/*-eye-trans-in': 0.2, 'eyes/*-eye-corner2-up': 0.15, 'eyebrows/eyebrows-trans-forward': 0.35,
                'nose/nose-width3-decr': 0.2, 'nose/nose-width2-decr': 0.35, 'nose/nose-width1-decr': 0.2, 'nose/nose-trans-forward': 0.25, 'nose/nose-flaring-decr': 0.1, 'nose/nose-greek-incr': 0.2,
                'mouth/mouth-lowerlip-volume-incr': 0.2, 'mouth/mouth-lowerlip-height-incr': 0.1, 'mouth/mouth-upperlip-height-decr': 0.15,
                'mouth/mouth-cupidsbow-incr': 0.5, 'mouth/mouth-philtrum-volume-incr': 0.4, 'mouth/mouth-scale-horiz-incr': 0.1, 'mouth/mouth-laugh-lines-in': 0.25,
                'ears/*-ear-wing-decr': 0.25, 'ears/*-ear-scale-decr': 0.15, 'neck/neck-scale-horiz-decr': 0.1, 'measure/measure-shoulder-dist-decr': 0.35,
            },
        },
    },
    'gukesh': {
        'shape': {
            'race': {'caucasian': 0.78, 'african': 0.08, 'asian': 0.14},
            'muscle': 0.5,
            'weight': 0.4,
            'height': 0.5,
            'stature': 1.70,
            'details': {
                'head/head-oval': 0.6, 'head/head-age-decr': 0.1, 'head/head-scale-horiz-decr': 0.3,
                'cheek/*-cheek-volume-incr': 0.1, 'cheek/*-cheek-bones-incr': 0.3, 'chin/chin-prominent-incr': 0.3, 'chin/chin-bones-incr': 0.2, 'chin/chin-triangle': 0.15,
                'eyes/*-eye-scale-incr': 0.5, 'eyes/*-eye-height2-incr': 0.5, 'eyes/*-eye-height1-incr': 0.3, 'eyes/*-eye-trans-in': 0.15, 'eyebrows/eyebrows-trans-forward': 0.3,
                'nose/nose-scale-vert-decr': 0.2, 'nose/nose-scale-depth-decr': 0.25, 'nose/nose-width3-incr': 0.25, 'nose/nose-point-width-incr': 0.2, 'nose/nose-point-up': 0.2, 'nose/nose-flaring-incr': 0.15,
                'mouth/mouth-upperlip-volume-incr': 0.15, 'mouth/mouth-lowerlip-volume-incr': 0.4, 'mouth/mouth-lowerlip-height-incr': 0.25,
                'mouth/mouth-cupidsbow-incr': 0.4, 'mouth/mouth-philtrum-volume-incr': 0.4, 'mouth/mouth-scale-horiz-decr': 0.1, 'mouth/mouth-laugh-lines-in': 0.2,
                'ears/*-ear-wing-decr': 0.25, 'ears/*-ear-scale-decr': 0.1, 'neck/neck-scale-horiz-decr': 0.15, 'measure/measure-shoulder-dist-decr': 0.35,
            },
        },
    },
    # Two arbiters, nobody in particular.
    'arbiter1': {
        'shape': {
            'race': {'caucasian': 0.8, 'african': 0.2},
            'muscle': 0.5,
            'weight': 0.62,
            'height': 0.5,
            'stature': 1.77,
            'age': 0.62,
            'details': {'head/head-square': 0.3, 'nose/nose-hump-incr': 0.3, 'chin/chin-prominent-incr': 0.2, 'eyes/*-eye-scale-incr': 0.2, 'measure/measure-shoulder-dist-decr': 0.2, 'ears/*-ear-wing-decr': 0.2},
        },
    },
    'arbiter2': {
        'shape': {
            'race': {'caucasian': 0.6, 'asian': 0.25, 'african': 0.15},
            'muscle': 0.45,
            'weight': 0.45,
            'height': 0.5,
            'stature': 1.66,
            'sex': 'female',
            'age': 0.3,
            'details': {'head/head-oval': 0.4, 'eyes/*-eye-scale-incr': 0.3, 'eyes/*-eye-height2-incr': 0.3, 'cheek/*-cheek-bones-incr': 0.3, 'nose/nose-width3-decr': 0.2, 'mouth/mouth-lowerlip-volume-incr': 0.2},
        },
    },
}
