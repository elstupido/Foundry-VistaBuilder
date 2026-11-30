"""Stage 3, the paint: each plane painted whole, in one picture, from its line drawing.

    python -m vistabuilder.stages.paint prompts VISTA [PLANE ...] [--dry]
    python -m vistabuilder.stages.paint paint   VISTA PLANE [--take N] [--style PICTURE] [--dry]
    python -m vistabuilder.stages.paint signoff VISTA PLANE [--take N]
    python -m vistabuilder.stages.paint prompts VISTA PLANE --after N
    python -m vistabuilder.stages.paint look    VISTA

prompts asks the prompt writer for each plane's prompt, in the block-out's own conversation when the same mind
drew it, and writes VISTA/paint/PLANE-prompt.txt and PLANE-ground.txt (white, black or none). Read them.
paint sends one plane's drawing and prompt to the painter and writes VISTA/paint/PLANE-tN-plate.png, with a look
picture: the drawing above the return. One plane at a time, looked at before the next.
signoff shows the art director a take beside the drawing and writes PLANE-tN-verdict.json: {accept, why}.
prompts --after N has the prompt rewritten for the next take, given take N's look and its verdict.
look stacks the newest take of every plane into VISTA/paint/stack-look.jpg with a rough cut (white ground keyed
out, black ground added as light). It is for looking only: the real cut is the matte stage's.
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


def prompts(vista, planes, dry=False, after=None):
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
        note, more = f'The plane is "{p}".\n\n' + FORM, []
        if after:
            tag = os.path.join(vista, 'paint', f'{p}-t{after}')
            more = [tag + '-look.jpg', os.path.join(vista, 'paint', f'{p}-prompt.txt')] + [f for f in (tag + '-verdict.json',) if os.path.exists(f)]
            note = (f'The plane is "{p}". Your prompt for it was painted: the look picture (given for context) shows the drawing above '
                    f'and the painting below, and your prompt as sent and the verdict on it are given too. Write the prompt again '
                    f'so the next take fixes what is wrong, changing only what needs it.\n\n' + FORM)
        jobs.append(seam.Job('prompt_writer', {'drawing': drawing, 'words': words}, {'prompt': os.path.join(vista, 'paint', f'{p}-prompt.raw.txt')},
                             options={'note': note, 'also_read': context + more}, carry=carry, tag=p))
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


def scale_look(vista, plane, take):
    """The drawing above and the painting below, each with six-foot figures standing at this plane's own distance:
    the band held against the paint. Written beside the look picture; returns the words that tell the sign-off
    what it is, or nothing for a plane no figure stands at (a sky, a far wall, a plane of light)."""
    from PIL import Image, ImageDraw
    Image.MAX_IMAGE_PIXELS = None
    d, drawing, _ = paths(vista, plane)
    with open(os.path.join(d, 'scene.json')) as f:
        p = next(x for x in json.load(f)['planes'] if x['name'] == plane)
    tag = os.path.join(vista, 'paint', f'{plane}-t{take}')
    if p['soft'] or p['walked'] or 'six_ft_px' not in p:
        return ''
    with Image.open(drawing) as a, Image.open(tag + '-plate.png') as b:
        H, W = a.height, a.width
        if p['six_ft_px'] < 0.02 * H or not 0 < p['foot_row'] <= H:
            return ''
        w = min(W, 2600); h = round(w * H / W); k = w / W
        look = Image.new('RGB', (w, 2 * h + 20), (20, 20, 24))
        for im, top in ((a, 0), (b, h + 20)):
            im = im.convert('RGB').resize((w, h), Image.LANCZOS)
            dr = ImageDraw.Draw(im)
            fh, y = p['six_ft_px'] * k, p['foot_row'] * k
            for c in range(10):
                x = (c + 0.5) * w / 10
                dr.rounded_rectangle([x - fh * 0.14, y - fh * 0.86, x + fh * 0.14, y], radius=max(1, int(fh * 0.1)), outline=(225, 30, 30), width=3)
                dr.ellipse([x - fh * 0.09, y - fh, x + fh * 0.09, y - fh * 0.82], outline=(225, 30, 30), width=3)
            look.paste(im, (0, top))
        look.save(tag + '-scale.jpg', quality=88)
    return (f'A second picture, {tag}-scale.jpg, shows the same pair with red figures: six-foot people standing at this plane\'s '
            f'distance, feet on row {p["foot_row"]}, {p["six_ft_px"]:.0f} px tall on the plate. They are the tokens that will walk here. Hold '
            'each painted thing against them: refuse a thing a person could not use at that size (a doorway they could not pass, a '
            'well they could not reach into, a bush over their head that was drawn at their chest), or one whose foot is not on '
            'their row, and say in change how many feet tall it must be. ')


def signoff(vista, plane, take=1):
    cfg = config.load(vista_file=os.path.join(vista, 'vista.toml'))
    tag = os.path.join(vista, 'paint', f'{plane}-t{take}')
    _, drawing, _ = paths(vista, plane)
    carry_file, carry = os.path.join(vista, 'blockout', 'carry.txt'), None
    if cfg.who('sign_off').provider == cfg.who('art_director').provider and os.path.exists(carry_file):
        with open(carry_file) as f:
            carry = f.read().strip() or None
    note = (f'This is the plane "{plane}" of your block-out, painted alone on a plain ground. The plate must sit on the block-out: each '
            'thing where it was drawn and the size it was drawn, because the figures\' size and the other planes are worked out from the '
            'drawing. The look picture shows the drawing above and the painting below. ' + scale_look(vista, plane, take) +
            'Write the verdict as JSON: '
            '{"accept": true or false, "why": "...", "change": ["what the next prompt must say differently", ...]}.')
    job = seam.Job('sign_off', {'plate': tag + '-plate.png', 'blockout': drawing, 'brief': os.path.join(vista, 'brief.txt')},
                   {'verdict': tag + '-verdict.json'}, options={'note': note, 'also_read': [tag + '-look.jpg'] + ([tag + '-scale.jpg'] if os.path.exists(tag + '-scale.jpg') else [])}, carry=carry, tag=f'{plane} take {take}')
    r, = seam.call(cfg, [job])
    print(r)
    if r.state != seam.DONE:
        return 3
    with open(tag + '-verdict.json') as f:
        print(f.read())
    return 0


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


def look(vista, width=4096):
    import numpy as np
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    with open(os.path.join(draws(vista)[-1], 'scene.json')) as f:
        scene = json.load(f)
    comp, used = None, []
    for p in scene['planes']:
        takes = sorted(glob.glob(os.path.join(vista, 'paint', f'{p["name"]}-t*-plate.png')), key=lambda f: int(f.rsplit('-t', 1)[1].split('-')[0]))
        if not takes:
            print('not painted yet:', p['name']); continue
        with open(os.path.join(vista, 'paint', f'{p["name"]}-ground.txt')) as f:
            ground = f.read().strip()
        with Image.open(takes[-1]) as im:
            a = np.asarray(im.convert('RGB').resize((width, round(width * im.height / im.width)), Image.LANCZOS)).astype(np.float32)
        if comp is None:
            comp = np.zeros_like(a)
        if ground == 'none':
            comp = a
        elif ground == 'black':                                         # light: added, brightness is thickness
            comp = np.clip(comp + a * 0.85, 0, 255)
        else:                                                           # white: how far a pixel is from the ground
            alpha = np.clip((255 - a.min(axis=2) - 14) / 34, 0, 1)[..., None]
            comp = comp * (1 - alpha) + a * alpha
        used.append(os.path.basename(takes[-1]))
    out = os.path.join(vista, 'paint', 'stack-look.jpg')
    Image.fromarray(comp.astype(np.uint8)).save(out, quality=90)
    print('stacked', ', '.join(used), '->', out)
    return 0


if __name__ == '__main__':
    a = sys.argv[1:]
    dry = '--dry' in a
    opt = {}
    for k in ('--take', '--style', '--after'):
        if k in a:
            i = a.index(k); opt[k] = a[i + 1]; del a[i:i + 2]
    a = [x for x in a if x != '--dry']
    if len(a) == 2 and a[0] == 'look':
        sys.exit(look(os.path.abspath(a[1])))
    if len(a) < 2 or a[0] not in ('prompts', 'paint', 'signoff') or (a[0] in ('paint', 'signoff') and len(a) != 3):
        print(__doc__); sys.exit(2)
    v = os.path.abspath(a[1])
    if a[0] == 'prompts':
        sys.exit(prompts(v, a[2:], dry, opt.get('--after')))
    if a[0] == 'signoff':
        sys.exit(signoff(v, a[2], int(opt.get('--take', 1))))
    sys.exit(paint(v, a[2], int(opt.get('--take', 1)), os.path.abspath(opt['--style']) if '--style' in opt else None, dry))
