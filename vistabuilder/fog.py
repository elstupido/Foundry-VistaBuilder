"""Fog of war on a vista: the parts the players have not yet seen stay covered until a token walks there.

A vista has fog when its folder holds fog.toml. Every length in it is in feet, as everywhere else; the band turns
feet into the module's pixels. An empty file is fog with every default.

    reveal_ft   = 14                 # how far a token uncovers to each side of itself
    feather_ft  = 3                  # how soft the edge of the uncovered part is
    fade_s      = 1.5                # how long newly seen ground takes to clear; 0 opens it at once
    enter       = "view"             # where the party starts, so that much is uncovered when the scene opens:
                                     #   "view" (the middle of the opening view), "left", "middle", "right",
                                     #   or feet from the plate's left edge at the front of the walk
    revealers   = ["Nabu Nabu"]      # only these tokens uncover (token or actor names); left out: every token a
                                     #   player owns
    gm_alpha    = 0.5                # how strongly the GM sees the fog; players always see it whole
    animate     = true               # the drifting mist
    vignette    = [0.3, 0.2, 0.2]    # the fog's dark edge colour
    pattern     = "PATH"             # a seamless picture the fog is made of, as Foundry will load it
    grunge      = "PATH"             # a second picture worn into it, and how strongly
    grunge_power = 0.2

What the module does with it (ars-vistas.mjs, "The vista fog", read 2026-12-01): a vista is seen as columns, so
the fog covers columns. flags.fog.spans [[x0, x1], ...] in canvas pixels are uncovered; a revealer uncovers radius
pixels to each side of its x when it is placed, moved or shown; feather pixels soften each edge; newly seen
ground clears over fadeMs (1500 when left out, ars-vistas 0.62.3). The GM's client
writes the spans, so a GM must be in the world for the fog to open. Foundry's own token vision is not used and
stays off on the scene. To cover a vista again, write fog.spans afresh.
"""
import os, tomllib
from .blockout import band

FILE = 'fog.toml'
KEYS = {'reveal_ft', 'feather_ft', 'fade_s', 'enter', 'revealers', 'gm_alpha', 'animate', 'vignette', 'pattern', 'grunge', 'grunge_power'}
RADIUS_PX, FEATHER_PX = 1000, 400            # the module's own defaults, used when a length is left out


def read(vista):
    """The vista's fog.toml as a dict, or None when the vista has no fog."""
    path = os.path.join(vista, FILE)
    if not os.path.exists(path):
        return None
    with open(path, 'rb') as f:
        d = tomllib.load(f)
    bad = sorted(set(d) - KEYS)
    if bad:
        raise ValueError(f'{path}: unknown key {", ".join(bad)}; the keys are {", ".join(sorted(KEYS))}')
    return d


def block(scene, fog):
    """The module's fog flags from a vista's fog settings and its scene (describe()'s dict or scene.json)."""
    W = scene['plate']['width']
    px = band(scene['tokens'])['px_per_ft']
    for k in ('reveal_ft', 'feather_ft'):
        if k in fog and not fog[k] > 0:
            raise ValueError(f'fog: {k} is more than 0')
    radius = round(fog['reveal_ft'] * px) if 'reveal_ft' in fog else RADIUS_PX
    feather = round(fog['feather_ft'] * px) if 'feather_ft' in fog else FEATHER_PX
    enter = fog.get('enter', 'view')
    view = scene['dimensions']['view']['width']
    if enter == 'view':
        x = scene['dimensions']['initial']['x']
    elif enter in ('left', 'middle', 'right'):
        x = {'left': view / 2, 'middle': W / 2, 'right': W - view / 2}[enter]
    elif isinstance(enter, (int, float)) and not isinstance(enter, bool):
        x = enter * px
        if not 0 <= x <= W:
            raise ValueError(f'fog: enter = {enter} ft is off the plate, which is {W / px:.1f} ft wide at the front of the walk')
    else:
        raise ValueError('fog: enter is "view", "left", "middle", "right" or feet from the plate\'s left edge')
    out = {'radius': radius, 'feather': feather, 'gmAlpha': fog.get('gm_alpha', 0.5), 'animateFog': bool(fog.get('animate', True)),
           'spans': [[max(0, round(x - radius)), min(W, round(x + radius))]]}
    if 'revealers' in fog:
        if not (isinstance(fog['revealers'], list) and fog['revealers'] and all(isinstance(n, str) for n in fog['revealers'])):
            raise ValueError('fog: revealers is a list of token or actor names; leave it out for every token a player owns')
        out['revealers'] = fog['revealers']
    if 'fade_s' in fog:
        if not fog['fade_s'] >= 0:
            raise ValueError('fog: fade_s is 0 or more seconds')
        out['fadeMs'] = round(fog['fade_s'] * 1000)
    for mine, theirs in (('vignette', 'vignetteColor'), ('pattern', 'seamless'), ('grunge', 'grunge'), ('grunge_power', 'grungePower')):
        if mine in fog:
            out[theirs] = fog[mine]
    return out
