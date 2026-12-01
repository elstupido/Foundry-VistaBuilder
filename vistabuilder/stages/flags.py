"""Stage 7, the flags: the last door before a scene is made.

    python -m vistabuilder.stages.flags VISTA FLAGS.json

FLAGS.json is the packer's file, the scene's whole flags value (spritesheets, sprites, tokens, dimensions). This
stage checks its band against the block-out's camera, so a band changed anywhere on the way is refused here, and
writes into it what the packer does not know: the vista's fog (see vistabuilder/fog.py). Every vista has fog
unless VISTA/fog.toml says `fog = false`; then a fog block left in the file from an earlier run is taken out.
"""
import json, os, sys
from .blockout import draws
from ..blockout import check_band
from .. import fog


def build(vista, flags_file):
    with open(os.path.join(draws(vista)[-1], 'scene.json')) as f:
        scene = json.load(f)
    with open(flags_file) as f:
        flags = json.load(f)
    b = check_band({'tokens': flags['tokens'], 'cameras': scene['cameras']})
    print('band: front row', b['front_row'], 'back row', b['back_row'], 'horizon', b['horizon_row'], 'eye', b['eye_ft'], 'ft')
    settings = fog.read(vista)
    if settings is None:
        flags.pop('fog', None)
        print('fog: none (fog.toml asks for none)')
    else:
        flags['fog'] = fog.block(scene, settings)
        print('fog:', json.dumps(flags['fog']))
    with open(flags_file, 'w') as f:
        json.dump(flags, f, indent=1)
    print('wrote', flags_file)
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 3:
        print(__doc__); sys.exit(2)
    sys.exit(build(os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])))
