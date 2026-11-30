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
import json, os, time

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


# What the stage checks on a done job's outputs, beyond "it is there and newer than the call":
# (check, output name, input name). same_size: the two pictures are one size. same_aspect: within 1%.
# scaled: the output is the option scale (default 2) times the input.
CHECKS = {
    'paint_whole': [('same_size', 'plate', 'drawing')], 'paint_windows': [('same_aspect', 'window', 'window')],
    'repaint_piece': [('same_size', 'piece', 'canvas')], 'heal': [('same_size', 'plate', 'plate')],
    'upscale': [('scaled', 'frame', 'frame')], 'cut_ground': [('same_size', 'alpha', 'plate')],
    'cut_brightness': [('same_size', 'alpha', 'plate')], 'depth': [('same_size', 'depth', 'plate')],
    'normals': [('same_size', 'normal', 'plate')], 'key_colour': [('same_size', 'plate', 'plate')],
}


class Job:
    """One piece of work for one seat. seat: its name. inputs: {name: path}. outputs: {name: path the provider
    must write}. options: the stage's own options; the seat's options from the config are added at the call.
    carry: what the last job on this thread handed back, or None. tag: a short name, used in the record and in
    what a dry run prints."""

    def __init__(self, seat, inputs, outputs, options=None, carry=None, tag=None):
        if seat not in SPEC:
            raise ValueError(f'{seat}: not a seat a stage calls')
        spec = SPEC[seat]
        need = {n for n in spec['in'] if not n.endswith('?')}
        allowed = {n.rstrip('?') for n in spec['in']}
        if need - set(inputs) or set(inputs) - allowed:
            raise ValueError(f'{seat}: inputs are {sorted(spec["in"])}; got {sorted(inputs)}')
        if set(outputs) != set(spec['out']):
            raise ValueError(f'{seat}: outputs are {sorted(spec["out"])}; got {sorted(outputs)}')
        self.seat, self.inputs, self.outputs = seat, dict(inputs), dict(outputs)
        self.options, self.carry, self.tag = dict(options or {}), carry, tag or seat

    def record(self):
        return {'seat': self.seat, 'tag': self.tag, 'inputs': self.inputs, 'outputs': self.outputs, 'options': self.options, 'carry': self.carry}


class Result:
    """How one job ended. state: DONE, FAILED or REFUSED. note: the provider's own words when it failed or
    refused. carry: what to send with the next job on this thread, or None. seconds: how long it took.
    provider: who filled the seat."""

    def __init__(self, state, note='', carry=None, seconds=0.0, provider=None):
        self.state, self.note, self.carry, self.seconds, self.provider = state, note, carry, seconds, provider

    def __repr__(self):
        return f'{self.state} by {self.provider} in {self.seconds:.0f} s' + (f': {self.note}' if self.note else '')


def _size(path):
    from PIL import Image
    with Image.open(path) as im:
        return im.size


def _broken(job, started):
    """Why a job reported done does not keep its seat's rule, or None."""
    kinds = SPEC[job.seat]['out']
    for name, path in job.outputs.items():
        if kinds[name] == 'pictures':
            if not os.path.isdir(path) or not os.listdir(path):
                return f'{name}: no pictures in {path}'
            continue
        if not os.path.exists(path):
            return f'{name}: {path} was not written'
        if os.path.getmtime(path) < started - 1:
            return f'{name}: {path} is older than the call'
        if os.path.getsize(path) == 0:
            return f'{name}: {path} is empty'
        if kinds[name] == 'json':
            try:
                with open(path) as f:
                    json.load(f)
            except ValueError as e:
                return f'{name}: {path} is not JSON: {e}'
        if kinds[name] == 'script':
            try:
                with open(path) as f:
                    compile(f.read(), path, 'exec')
            except SyntaxError as e:
                return f'{name}: {path} is not Python: {e}'
    for check, out, inp in CHECKS.get(job.seat, ()):
        (ow, oh), (iw, ih) = _size(job.outputs[out]), _size(job.inputs[inp])
        if check == 'same_size' and (ow, oh) != (iw, ih):
            return f'{out} is {ow} x {oh}; {inp} is {iw} x {ih}: the seat asks for the same size'
        if check == 'same_aspect' and abs(ow / oh - iw / ih) > 0.01 * iw / ih:
            return f'{out} is {ow} x {oh}; {inp} is {iw} x {ih}: the seat asks for the same aspect'
        if check == 'scaled':
            k = job.options.get('scale', 2)
            if (ow, oh) != (round(iw * k), round(ih * k)):
                return f'{out} is {ow} x {oh}; the seat asks for {k} times {iw} x {ih}'
    return None


def call(config, jobs, dry=False):
    """Hands the jobs over and waits. Jobs may be for different seats; each goes to whoever config.who(seat)
    names. Before the call, outputs left by an earlier run are removed. After it, each done job's outputs are
    checked against SPEC and CHECKS, and a job that does not keep its rule becomes FAILED. Writes the record
    beside the first output, as NAME.job.json. Returns one Result per job, in order. With dry, runs nothing and
    returns the lines each adapter says it would run. Raises config.Unfilled for a seat nobody fills, and
    ValueError for an input that is not there, before anything runs."""
    from .config import CODE, NONE
    jobs = list(jobs)
    filled = [config.who(j.seat) for j in jobs]                       # Unfilled is raised here, before anything runs
    for j, f in zip(jobs, filled):
        for name, path in j.inputs.items():
            if not os.path.exists(path):
                raise ValueError(f'{j.tag}: input {name} is not there: {path}')
        j.options = {**f.options, **j.options}
    groups = {}                                                       # one hand-over per provider, order kept
    for i, f in enumerate(filled):
        groups.setdefault(f.provider, []).append(i)
    results, lines = [None] * len(jobs), []
    for provider, idx in groups.items():
        f, mine = filled[idx[0]], [jobs[i] for i in idx]
        if provider == NONE:
            for i in idx:
                results[i] = Result(REFUSED, 'this seat is switched off ("none") in the config', provider=NONE)
            lines.append(f'none: {len(idx)} job(s) not run')
            continue
        if provider == CODE:
            from . import code
            adapter = code.Code({})
        else:
            adapter = config.adapters[f.adapter](f.settings)
        if dry:
            lines += [f'{provider}: {line}' for line in adapter.plan(mine)]
            continue
        for j in mine:
            for path in j.outputs.values():
                if os.path.isfile(path):
                    os.remove(path)
                os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        started = time.time()
        got = adapter.run(mine)
        if len(got) != len(mine):
            raise RuntimeError(f'{f.adapter} gave {len(got)} results for {len(mine)} jobs')
        for i, j, r in zip(idx, mine, got):
            r.provider = provider
            if r.state == DONE:
                why = _broken(j, started)
                if why:
                    r.state, r.note = FAILED, why
            results[i] = r
            first = next(iter(j.outputs.values()))
            with open(first + '.job.json', 'w') as fh:
                json.dump({**j.record(), 'provider': provider, 'adapter': f.adapter, 'state': r.state, 'note': r.note,
                           'carry_out': r.carry, 'seconds': round(r.seconds, 1)}, fh, indent=1)
    return lines if dry else results


class Adapter:
    """Our code that speaks to one kind of provider. One subclass per kind, named in a provider's block as
    adapter = "...". settings: that block."""

    name = None         # what a provider's block calls it
    fills = ()          # the seats this adapter can fill

    def __init__(self, settings):
        self.settings = dict(settings)
        if self.settings.get('run', 'direct') not in ('direct', 'queue'):
            raise ValueError(f'run = "{self.settings["run"]}": it is "direct" or "queue"')

    def plan(self, jobs):
        """What run(jobs) would do, as lines of text, without doing it."""
        return [f'{j.tag}: {j.seat} -> {", ".join(j.outputs.values())}' for j in jobs]

    def run(self, jobs):
        """Does the jobs, directly or through the provider's queue, and returns one Result per job, in order.
        Writes each job's outputs at the paths the job names and nowhere else."""
        raise NotImplementedError
