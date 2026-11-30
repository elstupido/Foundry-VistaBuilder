"""A painter reached through an ai-bridge's paint tool (Google's image model, "Nano Banana"): a prompt and reference
pictures in, one picture out. Fills paint_whole.

    [provider.google]
    adapter = "bridge-paint"
    cmd     = ["/path/to/python", "/path/to/bridge_call.py"]
    model   = "gemini-nano-banana-2.1"     # checked on every return: a picture by another model is a failure
    size    = "4K"
"""
import json, os, re, subprocess, time
from ..seam import Adapter, Result, DONE, FAILED, REFUSED

ASPECTS = {'1:1': 1, '4:5': 0.8, '5:4': 1.25, '3:2': 1.5, '2:3': 2 / 3, '16:9': 16 / 9, '9:16': 9 / 16, '21:9': 21 / 9,
           '4:1': 4, '1:4': 0.25, '8:1': 8, '1:8': 0.125}


class BridgePaint(Adapter):
    name = 'bridge-paint'
    fills = ('paint_whole',)

    def __init__(self, settings):
        super().__init__(settings)
        if not isinstance(self.settings.get('cmd'), list) or not self.settings.get('model'):
            raise ValueError('bridge-paint: give cmd = ["python", "bridge_call.py"] and model = "..."')

    def args(self, job):
        from PIL import Image
        with Image.open(job.inputs['drawing']) as im:
            w, h = im.size
        aspect = min(ASPECTS, key=lambda a: abs(ASPECTS[a] - w / h))
        with open(job.inputs['prompt']) as f:
            prompt = f.read()
        refs = [os.path.abspath(job.inputs['drawing'])] + ([os.path.abspath(job.inputs['style'])] if job.inputs.get('style') else [])
        out = os.path.splitext(os.path.abspath(job.outputs['plate']))[0] + '-return.jpg'
        return {'prompt': prompt, 'out': out, 'refs': refs, 'aspect': aspect, 'size': self.settings.get('size', '4K'),
                'model': self.settings['model']}, (w, h)

    def plan(self, jobs):
        lines = []
        for j in jobs:
            a, (w, h) = self.args(j)
            lines.append(f'{j.tag}: paint {w} x {h} as {a["aspect"]} at {a["size"]} with {a["model"]}, {len(a["refs"])} picture(s) sent, '
                         f'prompt of {len(a["prompt"])} characters -> {j.outputs["plate"]}')
        return lines

    def run(self, jobs):
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = None
        out = []
        for j in jobs:
            t = time.time()
            a, size = self.args(j)
            r = subprocess.run(self.settings['cmd'] + ['paint_gemini', json.dumps(a)], capture_output=True, text=True)
            answer = (r.stdout or '').strip()
            took = time.time() - t
            if r.returncode != 0 or not answer.startswith('wrote '):
                said = (answer + ' ' + (r.stderr or '')).strip()[-600:]
                out.append(Result(REFUSED if '(no image' in said else FAILED, said, seconds=took))
                continue
            model = re.search(r'model=(\S+?)[\s\]]', answer + ' ')
            if not model or model.group(1) != self.settings['model']:
                out.append(Result(FAILED, f'painted by {model.group(1) if model else "an unnamed model"}, not {self.settings["model"]}', seconds=took))
                continue
            with Image.open(a['out']) as ret:
                ret = ret.convert('RGB')
                # the model's own size for a shape can be a little off the drawing's (8256 for 8192): up to 2% is fitted
                if ret.size != size and abs(ret.width / size[0] - 1) <= 0.02 and abs(ret.height / size[1] - 1) <= 0.02:
                    ret = ret.resize(size, Image.LANCZOS)
                ret.save(j.outputs['plate'])
            out.append(Result(DONE, seconds=took))
        return out
