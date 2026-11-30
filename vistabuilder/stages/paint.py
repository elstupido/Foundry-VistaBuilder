"""Stage 3, the paint: each plane painted whole, in one picture, from its line drawing.

    python -m vistabuilder.stages.paint prompts VISTA [PLANE ...] [--dry]
    python -m vistabuilder.stages.paint paint   VISTA PLANE [--take N] [--style PICTURE] [--dry]

prompts asks the prompt writer for each plane's prompt, in the block-out's own conversation when the same mind
drew it, and writes VISTA/paint/PLANE-prompt.txt and PLANE-ground.txt (white, black or none). Read them.
paint sends one plane's drawing and prompt to the painter and writes VISTA/paint/PLANE-tN-plate.png, with a look
picture: the drawing above the return. One plane at a time, looked at before the next.
"""
import glob, json, os, sys
from .. import config, seam
from .blockout import draws

FORM = '''Write the painter's prompt for this one plane of your block-out. The painter is an image model that is sent
this plane's line drawing (outlined shapes on a plain ground, a word on each) and your prompt, and nothing else:
it has not seen the brief, the whole block-out or the other planes. Each plane is painted alone on a plain ground
and cut out afterwards, so the planes are stacked by depth.

Write exactly two parts.
First line: `ground: white` or `ground: black` or `ground: none`. white for a plane of solid things, cut out by
its outline. black for a soft plane of light, smoke or mist, painted in white only and cut by brightness. none for
a plane that fills the whole picture to all four edges and is not cut (the sky, the bare earth).
Then a blank line, then the prompt as one paragraph, in this order and close to these words:

Generate an image: the attached picture is a line drawing of WHAT: outlined shapes on a plain GROUND ground, with a
word written on each shape naming what it is. Paint it as a finished painting STYLE. Each word becomes the thing it
names, in its place, with its own natural silhouette. The words are labels for you alone: paint over every one, so
no letter, word or drawn line is left anywhere in the finished painting. The words in the picture are: WORDS. NOTE
Leave out NEVER, all lettering. Every part of the plain GROUND ground stays plain flat GROUND, with nothing painted
on it. Same size as the attached picture.

WHAT: what the plane is, as one would name a painting, seen as a very wide panorama.
STYLE: one short style line, the same words on every plane so they sit together.
WORDS: the words on this plane's drawing, as given to you.
NOTE: several sentences: where the light is and what it does here, each thing's own colour by name, what is
brightest and what is darkest, and how much of the picture stays plain ground.
NEVER: the things that must not appear (people, animals or figures of any kind, and whatever belongs to other planes).
For ground: none, leave out the sentence about the plain ground and say instead that the painting fills the whole
picture to all four edges. For ground: black, say "soft pale smudges" for "outlined shapes" and that brightness
is thickness.

What painting has taught us, so write for it:
- A dark key asked for in the style line turns the whole picture grey. Keep the style line short; name colours in the note.
- A word beside a small thing on open ground gets painted as lettering; name small things in the note.
- A cast shadow drawn and labelled is painted as an object. Say where the light is; the painter paints its own shadows.
- A near frame comes back about twice as deep as drawn. Say how thin it is and that nearly all of the picture is plain ground.
- Pale things on a white ground are cut away with the ground: say they are darker than the white.
- The painter invents a horizon, a sky or a ground behind a cut-out plane unless told there is nothing behind it.'''


def paths(vista, plane):
    d = draws(vista)[-1]
    return d, os.path.join(d, 'paint', f'{plane}-drawing.png'), os.path.join(d, 'paint', f'{plane}-words.json')


def prompts(vista, planes, dry=False):
    cfg = config.load(vista_file=os.path.join(vista, 'vista.toml'))
    d = draws(vista)[-1]
    with open(os.path.join(d, 'scene.json')) as f:
        scene = json.load(f)
    planes = planes or [p['name'] for p in scene['planes']]
    os.makedirs(os.path.join(vista, 'paint'), exist_ok=True)
    carry_file = os.path.join(vista, 'blockout', 'carry.txt')
    carry = None
    if cfg.who('prompt_writer').provider == cfg.who('art_director').provider and os.path.exists(carry_file):
        with open(carry_file) as f:
            carry = f.read().strip() or None
    context = [os.path.join(vista, 'brief.txt'), os.path.join(d, 'blockout-semantic-small.jpg'), os.path.join(d, 'blockout-values-small.jpg')]
    jobs = []
    for p in planes:
        _, drawing, words = paths(vista, p)
        jobs.append(seam.Job('prompt_writer', {'drawing': drawing, 'words': words}, {'prompt': os.path.join(vista, 'paint', f'{p}-prompt.raw.txt')},
                             options={'note': f'The plane is "{p}".\n\n' + FORM, 'also_read': context}, carry=carry, tag=p))
    got = seam.call(cfg, jobs, dry=dry)
    if dry:
        print('\n'.join(got)); return 0
    bad = 0
    for j, r in zip(jobs, got):
        print(j.tag, r)
        if r.state != seam.DONE:
            bad += 1; continue
        with open(j.outputs['prompt']) as f:
            raw = f.read().strip()
        first, _, rest = raw.partition('\n')
        ground = first.replace('`', '').split(':')[-1].strip().lower()
        rest = ' '.join(rest.split())
        if not first.lower().replace('`', '').startswith('ground:') or ground not in ('white', 'black', 'none') or not rest.startswith('Generate an image:'):
            print(f'  {j.tag}: the prompt is not in the form asked for; read {j.outputs["prompt"]}'); bad += 1; continue
        with open(os.path.join(vista, 'paint', f'{j.tag}-prompt.txt'), 'w') as f:
            f.write(rest + '\n')
        with open(os.path.join(vista, 'paint', f'{j.tag}-ground.txt'), 'w') as f:
            f.write(ground + '\n')
    return 3 if bad else 0


def paint(vista, plane, take=1, style=None, dry=False):
    cfg = config.load(vista_file=os.path.join(vista, 'vista.toml'))
    _, drawing, _ = paths(vista, plane)
    tag = os.path.join(vista, 'paint', f'{plane}-t{take}')
    inputs = {'drawing': drawing, 'prompt': os.path.join(vista, 'paint', f'{plane}-prompt.txt')}
    if style:
        inputs['style'] = style
    job = seam.Job('paint_whole', inputs, {'plate': tag + '-plate.png'}, tag=f'{plane} take {take}')
    got = seam.call(cfg, [job], dry=dry)
    if dry:
        print('\n'.join(got)); return 0
    print(got[0])
    if got[0].state != seam.DONE:
        return 3
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    with Image.open(drawing) as a, Image.open(tag + '-plate.png') as b:
        w = min(a.width, 2600); h = round(w * a.height / a.width)
        look = Image.new('RGB', (w, 2 * h + 20), (20, 20, 24))
        look.paste(a.convert('RGB').resize((w, h), Image.LANCZOS), (0, 0)); look.paste(b.convert('RGB').resize((w, h), Image.LANCZOS), (0, h + 20))
        look.save(tag + '-look.jpg', quality=88)
    print('look at', tag + '-look.jpg')
    return 0


if __name__ == '__main__':
    a = sys.argv[1:]
    dry = '--dry' in a
    opt = {}
    for k in ('--take', '--style'):
        if k in a:
            i = a.index(k); opt[k] = a[i + 1]; del a[i:i + 2]
    a = [x for x in a if x != '--dry']
    if len(a) < 2 or a[0] not in ('prompts', 'paint') or (a[0] == 'paint' and len(a) != 3):
        print(__doc__); sys.exit(2)
    v = os.path.abspath(a[1])
    if a[0] == 'prompts':
        sys.exit(prompts(v, a[2:], dry))
    sys.exit(paint(v, a[2], int(opt.get('--take', 1)), os.path.abspath(opt['--style']) if '--style' in opt else None, dry))
