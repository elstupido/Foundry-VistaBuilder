"""A mind reached through an ai-bridge: a small server that runs a model as a one-off job in a folder and lets it
read the files it is shown (https://github.com/elstupido: the ai-bridge's ask_argon tool). Fills the seats where a
mind reads files and writes one: it is told where each input is and where each output must be written.

    [provider.neon]
    adapter = "ai-bridge"
    cmd     = ["/path/to/python", "/path/to/bridge_call.py"]    # how to call one bridge tool from a script
    model   = "gemini-4-neon-high"
    timeout_s = 1800
"""
import json, os, re, subprocess, time
from ..seam import Adapter, Result, SPEC, DONE, FAILED, REFUSED

ASK = {
    'art_director': 'You are the art director of a painted vista. Write its block-out: one Python script against the '
                    'block-out library. Read the brief and the library first, and look at every reference picture.',
    'sign_off': 'You are the art director of a painted vista. Look at the painted plate beside its block-out and the brief, '
                'and accept it or send it back.',
    'reviewer': 'You are reviewing a picture made for a painted vista. Look at it beside the brief and say what is wrong '
                'and what to change, most important first.',
    'object_namer': 'Look at the painted plate and its depth map. Name each object a figure could walk behind, with a box '
                    'and a seed point inside it, in plate pixels.',
    'prompt_writer': 'Write the prompt for the painter of this drawing.',
    'gate': 'Look at the returned picture beside the kept one and accept or refuse it.',
    'matte_planner': 'Plan the mattes for this scene.',
}


class AiBridge(Adapter):
    name = 'ai-bridge'
    fills = tuple(ASK)

    def __init__(self, settings):
        super().__init__(settings)
        if not isinstance(self.settings.get('cmd'), list):
            raise ValueError('ai-bridge: give cmd = ["python", "bridge_call.py"], how to call one bridge tool')

    def prompt(self, job):
        spec = SPEC[job.seat]
        lines = [ASK[job.seat], '', 'What you are given (open each file):']
        for name, path in job.inputs.items():
            lines.append(f'- {name} ({spec["in"].get(name) or spec["in"][name + "?"]}): {path}')
            if os.path.isdir(path):                              # a mind here cannot list a folder: name every file in it
                lines += [f'    {os.path.join(path, f)}' for f in sorted(os.listdir(path))]
        for path in job.options.get('also_read', []):
            lines.append(f'- for context: {path}')
        lines += ['', 'What you must write, at exactly these paths and nowhere else:']
        for name, path in job.outputs.items():
            lines.append(f'- {name} ({spec["out"][name]}): {path}')
        lines += ['', f'The rule for this work: {spec["rule"]}.']
        if job.options.get('note'):
            lines += ['', job.options['note']]
        lines += ['', 'Write the file(s) yourself.' + (' You cannot run anything: the script will be run for you and the picture '
                      'shown to you after.' if job.seat == 'art_director' else '') + ' End your answer with one short paragraph on the choices you made.']
        return '\n'.join(lines)

    def args(self, job):
        work = os.path.dirname(os.path.abspath(next(iter(job.outputs.values()))))
        a = {'prompt': self.prompt(job), 'workdir': work, 'edit': True, 'read': [os.path.abspath(p) for p in list(job.inputs.values()) + list(job.options.get('also_read', []))],
             'memory': 'off', 'timeout_s': int(self.settings.get('timeout_s', 1800))}
        if self.settings.get('model'):
            a['model'] = self.settings['model']
        if job.carry:
            a['conversation_id'] = job.carry
        return a

    def plan(self, jobs):
        return [f'{j.tag}: ask {self.settings.get("model", "the bridge\'s default model")} for {j.seat}, '
                f'{len(self.prompt(j))} characters, writing {", ".join(j.outputs.values())}' for j in jobs]

    def run(self, jobs):
        out = []
        for j in jobs:                                           # a mind is asked one job at a time
            t = time.time()
            r = subprocess.run(self.settings['cmd'] + ['ask_argon', json.dumps(self.args(j))], capture_output=True, text=True)
            answer = (r.stdout or '') + (r.stderr or '')
            with open(next(iter(j.outputs.values())) + '.answer.txt', 'w') as f:
                f.write(answer)
            m = re.search(r'conversation_id[=: ]+([0-9a-f-]{8,})', answer)
            carry = m.group(1) if m else j.carry
            if '(argon stopped' in answer:
                state = REFUSED
            elif r.returncode != 0 or '(argon failed' in answer:
                state = FAILED
            else:
                state = DONE
            out.append(Result(state, '' if state == DONE else answer.strip()[-600:], carry, time.time() - t))
        return out
