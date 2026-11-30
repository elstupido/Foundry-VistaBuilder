"""Stage 5, the layers: the picked paint and its cuts made into layers, a comp to look at, and the stack file.

    python -m vistabuilder.stages.layers VISTA

Reads VISTA/paint/picked.json (which take of each plane), paint/PLANE-ground.txt, and VISTA/cut/PLANE.png for each
plane painted on white (the cut stage's RGBA). A plane with ground none is opaque. A plane on black is light:
its alpha is its brightness. Writes VISTA/layers/PLANE.png, VISTA/comp.png (and comp-small.jpg) and
VISTA/stack.json: the layers with their elevations, and the token band, view and canvas, all from the block-out's
scene.json. Nothing here is typed by hand.
"""
import json, os, sys
from .blockout import draws
from ..blockout import check_band

# How much of the view's move a layer follows, by where it sits: far things hang back, near things run ahead.
# A layer that hangs back never shows its end. One that runs ahead does (the Coca Fields' near leaves, seen at the
# table panned hard left), so it is made bigger by what it runs: see overscan.
DRIFT_SKY, DRIFT_FAR, DRIFT_NEAR = 0.35, 0.10, -0.1
LIGHT_GAIN = 0.5      # a plane of light laid over the picture at full strength hides what it lights (the hut, first comp)
FAR_CAP = -300        # a sky is thousands of feet away; its layer only has to be behind everything


def overscan(rgba, drift, W, H):
    """A layer that runs ahead of the view slides drift x (the view's move) off its own end: at most half the plate.
    Make it bigger about its bottom middle by that much each side. Returns the layer and where its corner sits."""
    from PIL import Image
    over = int(-drift * W / 2 + 0.999)
    s = (W + 2 * over) / W
    w, h = W + 2 * over, round(H * s)
    return Image.fromarray(rgba, 'RGBA').resize((w, h), Image.LANCZOS), -over, H - h


def build(vista):
    import numpy as np
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    with open(os.path.join(draws(vista)[-1], 'scene.json')) as f:
        scene = json.load(f)
    with open(os.path.join(vista, 'paint', 'picked.json')) as f:
        picked = json.load(f)['planes']
    b = check_band(scene)                              # a band that disagrees with its camera goes no further
    print('band: front row', b['front_row'], 'back row', b['back_row'], 'horizon', b['horizon_row'], 'eye', b['eye_ft'], 'ft,', b['px_per_ft'], 'px a foot')
    W, H = scene['plate']['width'], scene['plate']['height']
    L = os.path.join(vista, 'layers')
    os.makedirs(L, exist_ok=True)
    planes, walked = scene['planes'], next(i for i, p in enumerate(scene['planes']) if p['walked'])
    comp, layers = np.zeros((H, W, 3), np.float32), []
    for i, p in enumerate(planes):
        name = p['name']
        with open(os.path.join(vista, 'paint', f'{name}-ground.txt')) as f:
            ground = f.read().strip()
        plate = os.path.join(vista, 'paint', f'{name}-t{picked[name]}-plate.png')
        if ground == 'white':
            with Image.open(os.path.join(vista, 'cut', f'{name}.png')) as im:
                rgba = np.asarray(im.convert('RGBA'))
        else:
            with Image.open(plate) as im:
                rgb = np.asarray(im.convert('RGB'))
            if ground == 'black':                       # light: alpha is brightness, the colour is the paint's own, undimmed
                a = rgb.max(axis=2)
                lit = (rgb.astype(np.float32) * 255 / np.maximum(a, 1)[..., None]).clip(0, 255).astype(np.uint8)
                rgba = np.dstack([lit, (a * LIGHT_GAIN).astype(np.uint8)])
            else:
                rgba = np.dstack([rgb, np.full(rgb.shape[:2], 255, np.uint8)])
        if rgba.shape[:2] != (H, W):
            raise ValueError(f'{name}: {rgba.shape[1]} x {rgba.shape[0]}, not the plate\'s {W} x {H}')
        out = os.path.join(L, f'{name}.png')
        layer = {'name': name, 'src': out, 'x': 0, 'y': 0, 'scale': 1, 'elevation': max(p['elevation'], FAR_CAP)}
        if i < walked:
            layer['drift'] = DRIFT_SKY if i == 0 else DRIFT_FAR
        elif p['elevation'] > 0:
            layer['drift'] = DRIFT_NEAR
        if layer.get('drift', 0) < 0:
            big, layer['x'], layer['y'] = overscan(rgba, layer['drift'], W, H)
            big.save(out)
            rgba = np.asarray(big)[-layer['y']:-layer['y'] + H, -layer['x']:-layer['x'] + W]     # as it sits at rest
        else:
            Image.fromarray(rgba, 'RGBA').save(out)
        al = rgba[..., 3:4].astype(np.float32) / 255
        comp = comp * (1 - al) + rgba[..., :3].astype(np.float32) * al
        layers.append(layer)
        print(f'{name:10} ground {ground:5} take {picked[name]}  elevation {layer["elevation"]:8}  covers {100 * float(al.mean()):5.1f}%')
    Image.fromarray(comp.astype(np.uint8)).save(os.path.join(vista, 'comp.png'))
    Image.fromarray(comp.astype(np.uint8)).resize((2600, round(2600 * H / W)), Image.LANCZOS).save(os.path.join(vista, 'comp-small.jpg'), quality=90)
    stack = {'width': W, 'height': H, 'layers': layers, 'tokens': {**scene['tokens'], 'parallaxScale': 0},
             'view': scene['dimensions']['view'], 'initial': scene['dimensions']['initial']}
    with open(os.path.join(vista, 'stack.json'), 'w') as f:
        json.dump(stack, f, indent=1)
    print('wrote', os.path.join(vista, 'stack.json'), 'and comp.png')
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print(__doc__); sys.exit(2)
    sys.exit(build(os.path.abspath(sys.argv[1])))
