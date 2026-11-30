"""Stage 1, the block-out: the art director writes it, then it is drawn. Two steps, so the script is read by
whoever runs the chain before it is run: it is code written by a model.

    python -m vistabuilder.stages.blockout ask  VISTA [--review FILE] [--dry]
    python -m vistabuilder.stages.blockout draw VISTA

VISTA is the vista's folder: brief.txt, vista.toml, refs/ (pictures to look at). ask hands the art director the
brief, the library and the references and gets VISTA/blockout/draw-NN/blockout.py back. --review gives it a
reading of its last draw (and it is asked in the same conversation). draw runs the newest script, which writes
the pictures and scene.json beside itself.
"""
import glob, os, subprocess, sys
from .. import config, seam

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
NOTE = ('How the script is run: `python blockout.py OUTDIR`, with the library importable. So it starts with\n'
        '    import sys\n    from vistabuilder.blockout import Scene, Plane, perspective, section, strip\n'
        'and ends with\n    s.render(sys.argv[1])\n'
        'It uses only the library and Python\'s own math and random modules: no other import, no file or network '
        'access. The library file ends with a small working example; yours is far richer. The plate is 8192 x 2048.\n'
        'The band is part of your drawing. Tokens are people about six feet tall who walk the walked plane from its '
        'distance_ft to its far_ft, and the camera you pick decides how big they are at each depth and where they '
        'stand. Pick the camera and the walk with that in mind, and give every thing its true height in feet at the '
        'depth it stands, so a person beside it reads right: a doorway a person can walk through, a well rim at the '
        'waist, a bush at the chest. The library draws the band on the block-out unasked (its rows and six-foot '
        'figures at the front, middle and back of the walk) and a review will hold your things against those figures.')


def draws(vista):
    return sorted(glob.glob(os.path.join(vista, 'blockout', 'draw-[0-9][0-9]')))


def ask(vista, review=None, dry=False):
    cfg = config.load(vista_file=os.path.join(vista, 'vista.toml'))
    done = draws(vista)
    out = os.path.join(vista, 'blockout', f'draw-{len(done) + 1:02d}')
    os.makedirs(out, exist_ok=True)
    lib = os.path.join(vista, 'blockout', 'library.txt')
    with open(lib, 'w') as f:
        for path, head in ((os.path.join(REPO, 'vistabuilder', 'blockout.py'), '# ===== the block-out library: vistabuilder/blockout.py\n'),
                           (os.path.join(REPO, 'examples', 'well.py'), '\n\n# ===== a small working example: examples/well.py\n')):
            with open(path) as src:
                f.write(head + src.read())
    inputs = {'brief': os.path.join(vista, 'brief.txt'), 'library': lib}
    if os.path.isdir(os.path.join(vista, 'refs')):
        inputs['references'] = os.path.join(vista, 'refs')
    carry_file = os.path.join(vista, 'blockout', 'carry.txt')
    carry = None
    if review:
        inputs['review'] = review
        if os.path.exists(carry_file):
            with open(carry_file) as f:
                carry = f.read().strip() or None
    job = seam.Job('art_director', inputs, {'blockout': os.path.join(out, 'blockout.py')}, options={'note': NOTE}, carry=carry,
                   tag=os.path.basename(out))
    got = seam.call(cfg, [job], dry=dry)
    if dry:
        print('\n'.join(got))
        os.rmdir(out)
        return 0
    r = got[0]
    print(r)
    if r.carry:
        with open(carry_file, 'w') as f:
            f.write(r.carry)
    if r.state != seam.DONE:
        return 3
    print('wrote', job.outputs['blockout'], '- read it, then: draw')
    return 0


def draw(vista):
    done = draws(vista)
    if not done or not os.path.exists(os.path.join(done[-1], 'blockout.py')):
        print('no block-out script to draw; ask first'); return 2
    out = done[-1]
    env = {**os.environ, 'PYTHONPATH': REPO + os.pathsep + os.environ.get('PYTHONPATH', '')}
    r = subprocess.run([sys.executable, 'blockout.py', out], cwd=out, env=env, capture_output=True, text=True)
    print((r.stdout + r.stderr).strip()[-3000:])
    return 0 if r.returncode == 0 else 3


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) < 2 or a[0] not in ('ask', 'draw'):
        print(__doc__); sys.exit(2)
    if a[0] == 'draw':
        sys.exit(draw(os.path.abspath(a[1])))
    review = a[a.index('--review') + 1] if '--review' in a else None
    sys.exit(ask(os.path.abspath(a[1]), os.path.abspath(review) if review else None, '--dry' in a))
