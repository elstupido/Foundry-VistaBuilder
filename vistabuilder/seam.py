"""Contract 2: the seam contract, how a stage calls a provider. Settled 2026-11-29; nothing below is built yet.

A stage never speaks to a model or a tool itself. It makes jobs, hands them over and reads files back. Who does the
work is the config's answer (config.py). The pattern is the one our ViTMatte helper already used: write every input
to disk, hand all the solves over in one request, wait, read the outputs back.

The rules:
- A job is a small record and files. Pictures and long text are always files on disk, never passed in memory.
- Each seat fixes its own inputs and outputs, in SPEC below: their names, their kinds and the rule they must keep.
- A stage hands over all its jobs at once and waits. The adapter decides whether to run them one by one or to give
  them to a queue in one request. The queue belongs to the provider (run = "direct" or "queue" in its block), not
  to the seam, so a user without a queue never meets one.
- Each job ends one of three ways: done, failed (the provider broke) or refused (the provider said no). There is
  no falling through to another provider.
- The stage checks what came back. An output that is missing, older than the call or the wrong size is a failure,
  whatever the provider reported. Outputs left by an earlier run are removed before the call.
- A provider may hand back something to carry, such as a painter's chat. The stage keeps it and sends it with the
  next job. When to start afresh (a new chat every four sends) is the adapter's setting, not the stage's.
- Every adapter can say what it would run without running it.
- A record is left beside the outputs: the job, who filled it, how long it took and how it ended.

Two seats are not called this way: production and table_tuner. The production agent is the caller: it runs the
chain and stops to look. Those two are filled by whoever runs the toolkit and are not written in a config file
(config.CALLERS). The other 20 seats are below.
"""

DONE, FAILED, REFUSED = 'done', 'failed', 'refused'

# kinds: 'picture' a PNG or JPEG; 'mask' a one-channel picture; 'text' a UTF-8 file; 'json' a JSON file;
# 'script' a block-out script against blockout.py; 'pictures' a folder of pictures; 'clip' a video file.
# A name ending in ? is optional. 'same size as X' is checked by the stage after the call.
SPEC = {
    # ---- intelligence
    'art_director':   {'in': {'brief': 'text', 'library': 'text', 'references?': 'pictures', 'review?': 'text'},
                       'out': {'blockout': 'script'},
                       'rule': 'library is blockout.py; the script picks its own cameras and gives every place in feet; review is the last draw read back'},
    'sign_off':       {'in': {'plate': 'picture', 'blockout': 'picture', 'brief': 'text'},
                       'out': {'verdict': 'json'},
                       'rule': 'verdict is {accept: true or false, why}; meant for whoever fills art_director'},
    'reviewer':       {'in': {'picture': 'picture', 'brief': 'text'},
                       'out': {'review': 'text'},
                       'rule': 'what is wrong and what to change'},
    'prompt_writer':  {'in': {'drawing': 'picture', 'words': 'json'},
                       'out': {'prompt': 'text'},
                       'rule': 'says what the drawing shows and names only what is drawn'},
    'gate':           {'in': {'returned': 'picture', 'kept': 'picture', 'look': 'picture'},
                       'out': {'verdict': 'json'},
                       'rule': 'verdict is {accept: true or false, why}'},
    'matte_planner':  {'in': {'scene': 'json'},
                       'out': {'matte': 'json'},
                       'rule': 'reads scene.things; matte is the one matte spec the cutters read: which thing earns a plate, what crosses what, how each is cut'},
    'object_namer':   {'in': {'plate': 'picture', 'depth': 'picture', 'scene': 'json'},
                       'out': {'objects': 'json'},
                       'rule': 'objects is [{name, box, seed}] in plate pixels'},
    # ---- painter
    'paint_whole':    {'in': {'drawing': 'picture', 'prompt': 'text', 'style?': 'picture'},
                       'out': {'plate': 'picture'},
                       'rule': 'same size as drawing, nothing resampled; style is for the style only'},
    'paint_windows':  {'in': {'window': 'picture', 'prompt': 'text', 'style?': 'picture'},
                       'out': {'window': 'picture'},
                       'rule': 'same aspect as the window sent, at any size; the stage resizes it, finds its scale and shift against the kept half and joins it; carries the chat'},
    'repaint_piece':  {'in': {'canvas': 'picture', 'guide': 'picture', 'references?': 'pictures', 'prompt': 'text'},
                       'out': {'piece': 'picture'},
                       'rule': 'same size as canvas'},
    'heal':           {'in': {'plate': 'picture', 'hole': 'mask'},
                       'out': {'plate': 'picture'},
                       'rule': 'same size as plate; changed only inside the hole'},
    'upscale':        {'in': {'frame': 'picture'},
                       'out': {'frame': 'picture'},
                       'rule': 'the option scale times the size of frame; a source frame, never a layer with alpha'},
    'animate':        {'in': {'still': 'picture', 'prompt': 'text'},
                       'out': {'clip': 'clip'},
                       'rule': 'a short clip of the still'},
    # ---- matter
    'cut_ground':     {'in': {'plate': 'picture', 'trimap': 'mask'},
                       'out': {'alpha': 'mask'},
                       'rule': 'same size as plate'},
    'cut_brightness': {'in': {'plate': 'picture'},
                       'out': {'alpha': 'mask'},
                       'rule': 'same size as plate; alpha is brightness'},
    'cut_object':     {'in': {'plate': 'picture', 'depth': 'picture', 'scene': 'json', 'objects': 'json'},
                       'out': {'alphas': 'pictures', 'objects': 'json'},
                       'rule': 'one alpha per object, same size as plate; each object gains its elevation'},
    'depth':          {'in': {'plate': 'picture'},
                       'out': {'depth': 'picture'},
                       'rule': 'the whole plate in, same size out, 16 bit; an adapter that needs pieces cuts and merges them itself; in feet once the band is known'},
    'normals':        {'in': {'plate': 'picture'},
                       'out': {'normal': 'picture'},
                       'rule': 'the whole plate in, same size out; an adapter that needs pieces cuts and merges them itself; rgb = n * 0.5 + 0.5'},
    'key_colour':     {'in': {'plate': 'picture'},
                       'out': {'plate': 'picture'},
                       'rule': 'same size as plate; the option colour goes to alpha, with despill'},
    'encode':         {'in': {'stack': 'json'},
                       'out': {'pages': 'pictures', 'sprites': 'json'},
                       'rule': 'KTX2 pages and the sprites file the module reads'},
}


class Job:
    """One piece of work for one seat. seat: its name. inputs: {name: path}. outputs: {name: path the provider
    must write}. options: the seat's options from the config, and the stage's own. carry: what the last job on
    this thread handed back, or None. tag: a short name, used in the record and in what a dry run prints."""

    def __init__(self, seat, inputs, outputs, options=None, carry=None, tag=None):
        raise NotImplementedError


class Result:
    """How one job ended. state: DONE, FAILED or REFUSED. note: the provider's own words when it failed or
    refused. carry: what to send with the next job on this thread, or None. seconds: how long it took.
    provider: who filled the seat."""


def call(config, jobs, dry=False):
    """Hands the jobs over and waits. Jobs may be for different seats; each goes to whoever config.who(seat)
    names. Before the call, outputs left by an earlier run are removed. After it, each done job's outputs are
    checked against SPEC and a job that does not keep its rule becomes FAILED. Writes the record beside the
    outputs. Returns one Result per job, in order. With dry, runs nothing and returns what each adapter says it
    would run. Raises config.Unfilled for a seat nobody fills, before anything runs."""
    raise NotImplementedError


class Adapter:
    """Our code that speaks to one kind of provider. One subclass per kind, named in a provider's block as
    adapter = "...". settings: that block."""

    fills = ()          # the seats this adapter can fill

    def __init__(self, settings):
        raise NotImplementedError

    def plan(self, jobs):
        """What run(jobs) would do, as lines of text, without doing it."""
        raise NotImplementedError

    def run(self, jobs):
        """Does the jobs, directly or through the provider's queue, and returns one Result per job, in order.
        Writes each job's outputs at the paths the job names and nowhere else."""
        raise NotImplementedError
