"""Contract 3: the config cascade. Settled 2026-11-29; nothing below is built yet.

Who fills each seam is written once and inherited. The file format and the order of looking are in
config.example.toml beside this file. This module is how a stage asks.

A seat is one seam, by its fixed name. A family is a group of seats that one kind of provider tends to fill.
A provider is something the user has: a model, a tool, a service. An adapter is our code that speaks to one kind
of provider, and it is the adapter that says which seats it can fill.
"""
import os, tomllib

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
    adapter: the adapter's name ('code' and 'none' for those two). settings: the provider's block.
    options: the seat's own options. source: where the answer came from, as (file path, table, key),
    or ('built in', None, None)."""

    def __init__(self, seat, provider, adapter, settings, options, source):
        self.seat, self.provider, self.adapter = seat, provider, adapter
        self.settings, self.options, self.source = dict(settings), dict(options), source

    def __repr__(self):
        return f'{self.seat}: {self.provider} ({self.source[0]}' + (f', [{self.source[1]}] {self.source[2]})' if self.source[1] else ')')


class ConfigError(Exception):
    """A file that cannot be used: an unknown seat, family, provider or adapter, a seat given a provider whose
    adapter cannot fill it, a key written in the file, 'none' on a seat that is not optional, a caller seat.
    Says the file, the table and the key."""


class Unfilled(ConfigError):
    """A seat nobody fills. Names the seat and each place that was looked in."""


ALL = tuple(s for f in SEATS.values() for s in f)
FAMILY = {s: f for f, ss in SEATS.items() for s in ss}
USER_FILE = os.path.join('~', '.config', 'vistabuilder', 'config.toml')
SECRET = ('key', 'api_key', 'apikey', 'token', 'secret', 'password')


def _read(path):
    if not path or not os.path.exists(path):
        return {}
    with open(path, 'rb') as f:
        try:
            d = tomllib.load(f)
        except tomllib.TOMLDecodeError as e:
            raise ConfigError(f'{path}: not TOML: {e}')
    for t in d:
        if t not in ('defaults', 'seams', 'provider'):
            raise ConfigError(f'{path}: unknown table [{t}]; the tables are [defaults], [seams] and [provider.NAME]')
    for fam, names in d.get('defaults', {}).items():
        if fam not in SEATS:
            raise ConfigError(f'{path}: [defaults] {fam}: not a family; the families are {", ".join(SEATS)}')
        if not isinstance(names, list) or not all(isinstance(n, str) for n in names):
            raise ConfigError(f'{path}: [defaults] {fam}: give a list of provider names, in order')
    for seat, v in d.get('seams', {}).items():
        if seat in CALLERS:
            raise ConfigError(f'{path}: [seams] {seat}: nobody calls this seat; whoever runs the toolkit fills it')
        if seat not in ALL:
            raise ConfigError(f'{path}: [seams] {seat}: not a seat')
        if not (isinstance(v, str) or (isinstance(v, dict) and isinstance(v.get('provider'), str))):
            raise ConfigError(f'{path}: [seams] {seat}: give a provider name, or a table with provider = "..."')
    for name, block in d.get('provider', {}).items():
        if name in (CODE, NONE):
            raise ConfigError(f'{path}: [provider.{name}]: "{name}" is a reserved name')
        if not isinstance(block, dict) or not isinstance(block.get('adapter'), str):
            raise ConfigError(f'{path}: [provider.{name}]: give adapter = "..."')
        for k in block:
            if k.lower() in SECRET:
                raise ConfigError(f'{path}: [provider.{name}] {k}: a key is never written here; name its environment '
                                  f'variable with key_env = "..."')
    return d


def load(user_file=None, vista_file=None, adapters=None):
    """Reads the two files (either may be missing) and returns a Config. user_file left out: the user's own
    config, ~/.config/vistabuilder/config.toml. adapters: {adapter name: class}, left out: the ones that ship.
    Raises ConfigError on a file that cannot be used."""
    if adapters is None:
        from .adapters import REGISTRY as adapters
    user_file = user_file or os.path.expanduser(USER_FILE)
    return Config([(vista_file, _read(vista_file)), (user_file, _read(user_file))], adapters)


class Config:
    def __init__(self, files, adapters):
        self.files, self.adapters = files, adapters          # files: the vista's, then the user's
        self.providers = {}
        for path, d in reversed(files):                      # the vista's block of a name replaces the user's
            for name, block in d.get('provider', {}).items():
                if block['adapter'] not in adapters:
                    raise ConfigError(f'{path}: [provider.{name}] adapter = "{block["adapter"]}": no such adapter; '
                                      f'there are {", ".join(sorted(adapters)) or "none"}')
                self.providers[name] = (path, block)
        for seat in ALL:                                     # every line of every file is checked now, not when asked
            try:
                self.who(seat)
            except Unfilled:
                pass

    def _provider(self, name, seat, path, table, key, options):
        if name == NONE:
            if seat not in OPTIONAL:
                raise ConfigError(f'{path}: [{table}] {key}: "none" is only for a seat a vista can be made without '
                                  f'({", ".join(OPTIONAL)})')
            return Filled(seat, NONE, NONE, {}, options, (path, table, key))
        if name == CODE:
            if seat not in CODE_PATH:
                raise ConfigError(f'{path}: [{table}] {key}: {seat} has no code path')
            return Filled(seat, CODE, CODE, {}, options, (path, table, key))
        if name not in self.providers:
            raise ConfigError(f'{path}: [{table}] {key}: no [provider.{name}] block in either file')
        block = self.providers[name][1]
        if seat not in self.adapters[block['adapter']].fills:
            return None
        return Filled(seat, name, block['adapter'], block, options, (path, table, key))

    def who(self, seat):
        """The Filled for one seat, by the order in config.example.toml. Raises Unfilled."""
        if seat in CALLERS:
            raise ConfigError(f'{seat}: nobody calls this seat; whoever runs the toolkit fills it')
        if seat not in ALL:
            raise ConfigError(f'{seat}: not a seat')
        looked = []
        for path, d in self.files:                           # 1, 2: a line naming the seat
            v = d.get('seams', {}).get(seat)
            looked.append(f'{path or "(no vista file)"} [seams]')
            if v is None:
                continue
            name, options = (v, {}) if isinstance(v, str) else (v['provider'], {k: x for k, x in v.items() if k != 'provider'})
            got = self._provider(name, seat, path, 'seams', seat, options)
            if got is None:
                raise ConfigError(f'{path}: [seams] {seat} = "{name}": its adapter '
                                  f'"{self.providers[name][1]["adapter"]}" cannot fill {seat}')
            return got
        if seat in CODE_PATH:                                # 3: the seat's own code
            return Filled(seat, CODE, CODE, {}, {}, ('built in', None, None))
        looked.append('no code path')
        fam = FAMILY[seat]
        for path, d in self.files:                           # 4, 5: the family's list, first that can
            looked.append(f'{path or "(no vista file)"} [defaults] {fam}')
            for name in d.get('defaults', {}).get(fam, []):
                got = self._provider(name, seat, path, 'defaults', fam, {})
                if got is not None:
                    return got
        raise Unfilled(f'nobody fills {seat}. Looked in: ' + '; '.join(looked))

    def table(self):
        """Every seat with its Filled, or its Unfilled, in the order of SEATS, then the warnings: (rows,
        warnings). This is what the command `vistabuilder seams` prints, and what the contract's test reads.
        It warns, without refusing, when reviewer and art_director are the same provider: a review by the one
        who drew is worth less."""
        rows = []
        for seat in ALL:
            try:
                rows.append((seat, self.who(seat)))
            except Unfilled as e:
                rows.append((seat, e))
        got = dict(rows)
        warnings = []
        a, r = got['art_director'], got['reviewer']
        if isinstance(a, Filled) and isinstance(r, Filled) and a.provider == r.provider and r.provider != NONE:
            warnings.append(f'reviewer and art_director are both {a.provider}: a review by the one who drew is worth less')
        return rows, warnings
