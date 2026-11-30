"""Contract 3: the config cascade. Settled 2026-11-29; nothing below is built yet.

Who fills each seam is written once and inherited. The file format and the order of looking are in
config.example.toml beside this file. This module is how a stage asks.

A seat is one seam, by its fixed name. A family is a group of seats that one kind of provider tends to fill.
A provider is something the user has: a model, a tool, a service. An adapter is our code that speaks to one kind
of provider, and it is the adapter that says which seats it can fill.
"""

# The seats, by family. The names are fixed: a file that names any other seat is refused.
SEATS = {
    'intelligence': (
        'art_director',     # writes the block-out script
        'sign_off',         # accepts or sends back a painted plate
        'reviewer',         # reads a block-out or a plate and says what is wrong
        'prompt_writer',    # the painter's prompt from the drawing and its words (has a code path)
        'gate',             # accepts or refuses a return (has a code path; the look is the model's part)
        'matte_planner',    # which thing earns a plate; the matte spec (has a code path)
        'object_namer',     # names objects with a box and a seed when the finder fails
    ),
    'painter': (
        'paint_whole',      # a plate in one picture
        'paint_windows',    # a plate grown window by window
        'repaint_piece',    # one piece repainted in place
        'heal',             # the hole behind a removal filled
        'upscale',          # source frames at twice the size
        'animate',          # a still to a short clip (optional)
    ),
    'matter': (
        'cut_ground',       # an alpha off a plain ground
        'cut_brightness',   # alpha = brightness (code)
        'cut_object',       # one named object, core from depth, edge from a matter
        'depth',            # a depth map the plate's size
        'normals',          # a world normal map
        'key_colour',       # a colour to alpha, with despill (code)
        'encode',           # layers to KTX2 pages and the sprites file (code)
    ),
}
CODE, NONE = 'code', 'none'      # the two reserved provider names

# The two seats nobody calls, because they do the calling: whoever runs the toolkit fills them. They are not
# written in a config file; a file that names one is refused. The docs are written for them.
CALLERS = ('production',        # runs the chain and stops to look between steps
           'table_tuner')       # turns words at the table into a flag change

# Seats with a code path. A family default never replaces it; only a [seams] line naming the seat does.
CODE_PATH = ('prompt_writer', 'gate', 'matte_planner', 'cut_brightness', 'key_colour', 'encode')

# Seats a vista can be made without. Only these take "none".
OPTIONAL = ('reviewer', 'sign_off', 'object_namer', 'repaint_piece', 'heal', 'animate')


class Filled:
    """The answer for one seat. seat: its name. provider: the provider's name, or 'code', or 'none'.
    adapter: the adapter's name. settings: the provider's block. options: the seat's own options.
    source: where the answer came from, as (file path, table, key), or ('built in', None, None)."""


class ConfigError(Exception):
    """A file that cannot be used: an unknown seat, provider or adapter, a seat given a provider whose adapter
    cannot fill it, a key written in the file, 'none' on a seat that is not optional. Says the file and the line."""


class Unfilled(ConfigError):
    """A seat nobody fills. Names the seat and each place that was looked in."""


def load(user_file=None, vista_file=None):
    """Reads the two files (either may be missing) and returns a Config. user_file left out: the user's own
    config, ~/.config/vistabuilder/config.toml. Raises ConfigError on a file that cannot be used."""
    raise NotImplementedError


class Config:
    def who(self, seat):
        """The Filled for one seat, by the order in config.example.toml. Raises Unfilled."""
        raise NotImplementedError

    def table(self):
        """Every seat with its Filled, or its Unfilled, in the order of SEATS. This is what the command
        `vistabuilder seams` prints, and what the contract's test reads. It also warns, without refusing, when
        reviewer and art_director are the same provider: a review by the one who drew is worth less."""
        raise NotImplementedError
