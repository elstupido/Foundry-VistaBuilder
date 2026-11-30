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

# How much of the view's move a layer follows, by where it sits: far things hang back, near things run ahead.
# A layer that hangs back never shows its end. One that runs ahead does (the Coca Fields' near leaves, seen at the
# table panned hard left), so it is made bigger by what it runs: see overscan.
DRIFT_SKY, DRIFT_FAR, DRIFT_NEAR = 0.35, 0.10, -0.1
TOO_BIG = 1.4         # a thing painted this many times its drawn height is brought back to its drawing: see fit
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


def fit(rgba, things, name):
    """The painter returns a thing standing alone bigger than it was drawn (the well came back 1.64 times its
    height, and a token beside it looked a child). Each piece of paint that is one drawn thing and stands more than
    TOO_BIG times its drawn height is made its drawn height, about the middle of its foot, its foot on the drawn
    foot. A piece that holds more than one thing is left: there is no saying which of them is wrong."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage
    lab, _ = ndimage.label(rgba[..., 3] > 128)
    boxes = ndimage.find_objects(lab)
    out = rgba
    for t in things:
        x0, y0, x1, y1 = t['box']
        ids, n = np.unique(lab[y0:y1, x0:x1], return_counts=True)
        n = n[ids > 0]; ids = ids[ids > 0]
        if not len(ids):
            continue
        k = int(ids[n.argmax()])
        ys, xs = boxes[k - 1]
        tall, wide = ys.stop - ys.start, xs.stop - xs.start
        ratio = tall / (y1 - y0)
        if ratio < TOO_BIG or wide > TOO_BIG * ratio * (x1 - x0):
            continue
        if any((lab[o['box'][1]:o['box'][3], o['box'][0]:o['box'][2]] == k).any() for o in things if o is not t):
            continue                                    # the piece reaches into another thing's place: more than one thing
        if out is rgba:
            out = rgba.copy()
        piece = out[ys, xs].copy()
        piece[lab[ys, xs] != k] = 0
        soft = ndimage.binary_dilation(lab[ys, xs] == k, iterations=6)       # the cut's soft rim goes with the piece
        piece = np.where(soft[..., None], out[ys, xs], 0).astype(np.uint8)
        out[ys, xs] = np.where(soft[..., None], 0, out[ys, xs])
        w, h = max(1, round(wide / ratio)), y1 - y0
        small = np.asarray(Image.fromarray(piece, 'RGBA').resize((w, h), Image.LANCZOS)).astype(np.float32)
        left, top = round((xs.start + xs.stop) / 2 - w / 2), y1 - h
        under = out[top:top + h, left:left + w].astype(np.float32)
        a = small[..., 3:4] / 255
        under[..., :3] = under[..., :3] * (1 - a) + small[..., :3] * a
        under[..., 3:4] = np.maximum(under[..., 3:4], small[..., 3:4])
        out[top:top + h, left:left + w] = under.astype(np.uint8)
        print(f'{name:10} {t["part"]}: painted {tall} px tall, drawn {y1 - y0}; brought back to its drawing')
    return out


def build(vista):
    import numpy as np
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    with open(os.path.join(draws(vista)[-1], 'scene.json')) as f:
        scene = json.load(f)
    with open(os.path.join(vista, 'paint', 'picked.json')) as f:
        picked = json.load(f)['planes']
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
        if ground == 'white' and not p['walked']:
            rgba = fit(rgba, [t for t in scene['things'] if t['planes'] == [name]], name)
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
