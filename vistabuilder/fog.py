"""Fog of war on a vista: the parts the players have not yet seen stay covered until a token walks there.

Every vista has fog unless its maker asks for none (his rule 2026-12-01: "fog of war is added to a map unless the
user askes for none"). With no fog.toml in the vista's folder the fog is made with the defaults below, which are
the Coca Fields' as he saw them at the table. fog.toml changes any of them; `fog = false` in it is how to ask for
none. Every length is in feet, as everywhere else; the band turns feet into the module's pixels.

    fog         = false              # no fog on this vista; leave the line out to have it
    mode        = "shared"           # "shared": one uncovered ground for every player. "individual": each player
                                     #   uncovers their own, by the tokens they own, and the GM sees all of it
    reveal_ft   = 14                 # how far a token uncovers to each side of itself
    feather_ft  = 3                  # how soft the edge of the uncovered part is
    fade_s      = 1.5                # how long newly seen ground takes to clear, sweeping outward from the ground
                                     #   already seen to the new edge; 0 opens it at once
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

Foundry's own Fog of War settings drive it (ars-vistas 0.63.0; his words 2026-12-01: "our fog, foundry controls").
The fog on a scene is on or off by the scene's Exploration Mode, takes Foundry's Unexplored Image and Unexplored
Color, and is covered again by Foundry's Reset Fog of War. So `mode` here is not a module flag: the scene builder
takes it out of the block and sets the scene's Exploration Mode from it (Shared or Individual; None for a vista
with no fog block). A GM can change any of it afterwards in the scene's own settings.

What the module does with it (ars-vistas.mjs, "The vista fog", read 2026-12-01): a vista is seen as columns, so
the fog covers columns. flags.fog.spans [[x0, x1], ...] in canvas pixels are uncovered; a revealer uncovers radius
pixels to each side of its x when it is placed, moved or shown; feather pixels soften each edge; newly seen
ground clears over fadeMs, sweeping outward from the ground already seen (ars-vistas 0.62.4). The GM's client
writes the spans, so a GM must be in the world for the fog to open. Foundry's own token vision is not used and
stays off on the scene.
"""
import os, tomllib
from .blockout import band

FILE = 'fog.toml'
KEYS = {'fog', 'mode', 'reveal_ft', 'feather_ft', 'fade_s', 'enter', 'revealers', 'gm_alpha', 'animate', 'vignette', 'pattern', 'grunge', 'grunge_power'}
DEFAULTS = {'mode': 'shared', 'reveal_ft': 14, 'feather_ft': 3, 'fade_s': 1.5}      # the Coca Fields' fog, seen at the table 2026-12-01


def read(vista):
    """The vista's fog settings as a dict, the defaults filled in; None when its maker asked for none."""
    path = os.path.join(vista, FILE)
    if not os.path.exists(path):
        return dict(DEFAULTS)
    with open(path, 'rb') as f:
        d = tomllib.load(f)
    bad = sorted(set(d) - KEYS)
    if bad:
        raise ValueError(f'{path}: unknown key {", ".join(bad)}; the keys are {", ".join(sorted(KEYS))}')
    if not isinstance(d.get('fog', True), bool):
        raise ValueError(f'{path}: fog is true or false')
    if d.pop('fog', True) is False:
        return None
    return {**DEFAULTS, **d}


def block(scene, fog):
    """The module's fog flags from a vista's fog settings and its scene (describe()'s dict or scene.json)."""
    W = scene['plate']['width']
    px = band(scene['tokens'])['px_per_ft']
    for k in ('reveal_ft', 'feather_ft'):
        if k in fog and not fog[k] > 0:
            raise ValueError(f'fog: {k} is more than 0')
    fog = {**DEFAULTS, **fog}
    radius, feather = round(fog['reveal_ft'] * px), round(fog['feather_ft'] * px)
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
    if fog['mode'] not in ('shared', 'individual'):
        raise ValueError('fog: mode is "shared" or "individual"; to have no fog write fog = false')
    out = {'mode': fog['mode'], 'radius': radius, 'feather': feather, 'gmAlpha': fog.get('gm_alpha', 0.5), 'animateFog': bool(fog.get('animate', True)),
           'spans': [[max(0, round(x - radius)), min(W, round(x + radius))]]}
    if 'revealers' in fog:
        if not (isinstance(fog['revealers'], list) and fog['revealers'] and all(isinstance(n, str) for n in fog['revealers'])):
            raise ValueError('fog: revealers is a list of token or actor names; leave it out for every token a player owns')
        out['revealers'] = fog['revealers']
    if not fog['fade_s'] >= 0:
        raise ValueError('fog: fade_s is 0 or more seconds')
    out['fadeMs'] = round(fog['fade_s'] * 1000)
    for mine, theirs in (('vignette', 'vignetteColor'), ('pattern', 'seamless'), ('grunge', 'grunge'), ('grunge_power', 'grungePower')):
        if mine in fog:
            out[theirs] = fog[mine]
    return out
