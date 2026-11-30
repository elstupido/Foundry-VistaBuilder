"""Contract 1: the block-out library's interface. Settled 2026-11-29; nothing below is built yet.

A block-out is the first picture of a vista: flat colour for each kind of thing, a word on each, drawn through a
camera. It is written as a short script against this library, by a person or by a model. The script gives every
place in FEET. There is no way to enter a pixel. Because the camera is known, everything the later stages need
falls out of the same script: where tokens walk and how big they are, how far back each layer sits, where the
lights stand, the size of the canvas, and the list of things the mattes are planned from.

Where this came from. Three vistas were blocked out by three scripts with three ways of turning a place into a
pixel: one perspective camera (the shrine), two flat drawings joined at a slab (the waterfall cutout), and a flat
strip typed in pixels (the cloud forest). All three kept the same three lists (classes, planes, shapes) and wrote
the same pictures. This interface is those three lists, with the three ways as three kinds of camera.

Axes, in feet: x to the right of the camera's axis, y up from the ground, z away from the camera.

A point is (x, y, z). A point on the ground is (x, 0, z). A point with z left out, (x, y), sits at its plane's
distance: that is how the sky, a canopy or a near bough, which stand on no ground, are still written in feet.

The test of the library: the shrine's block-out, rewritten against it, reproduces its picture, and the band in its
scene file equals the band in the live scene's flags.
"""
import json, math, os, random


# ------------------------------------------------------------------ cameras

class Camera:
    """Turns feet into plate pixels and, on the ground, pixels back into feet. A camera is given in feet; it
    learns the plate's size when it is added to a scene (bind)."""

    kind = None

    def bind(self, width, height):
        """Fixes the camera to a plate of width x height pixels. Returns the camera."""
        self.W, self.H = float(width), float(height)
        self._bound()
        return self

    def project(self, x, y, z):
        """The plate pixel (px, py) of the point x, y, z feet."""
        raise NotImplementedError

    def ground(self, px, py):
        """The ground point (x, z) in feet seen at plate pixel px, py. Raises where no ground is seen."""
        raise NotImplementedError

    def px_per_ft(self, z):
        """Pixels a foot for a thing standing z feet away."""
        raise NotImplementedError

    def given(self):
        """The camera as it was given, for the scene file."""
        return dict(kind=self.kind, **self.args)


class _Perspective(Camera):
    kind = 'perspective'

    def __init__(self, eye_ft, near_ft, width_ft):
        if min(eye_ft, near_ft, width_ft) <= 0:
            raise ValueError('perspective: eye_ft, near_ft and width_ft are all more than 0')
        self.args = dict(eye_ft=eye_ft, near_ft=near_ft, width_ft=width_ft)

    def _bound(self):
        a = self.args
        self.F = self.W * a['near_ft'] / a['width_ft']                # focal length in plate pixels
        self.eye_row = self.H - self.F * a['eye_ft'] / a['near_ft']    # the horizon's row

    def project(self, x, y, z):
        if z <= 0:
            raise ValueError(f'perspective: z {z} ft is at or behind the eye')
        return (self.W / 2 + self.F * x / z, self.eye_row + self.F * (self.args['eye_ft'] - y) / z)

    def ground(self, px, py):
        if py <= self.eye_row:
            raise ValueError(f'row {py} is at or above the horizon (row {self.eye_row:.1f}): no ground there')
        z = self.F * self.args['eye_ft'] / (py - self.eye_row)
        return ((px - self.W / 2) * z / self.F, z)

    def px_per_ft(self, z):
        return self.F / z


class _Section(Camera):
    kind = 'section'

    def __init__(self, width_ft, above_ft, rise):
        if width_ft <= 0 or rise < 0:
            raise ValueError('section: width_ft is more than 0 and rise is 0 or more')
        self.args = dict(width_ft=width_ft, above_ft=above_ft, rise=rise)

    def _bound(self):
        self.S = self.W / self.args['width_ft']                        # pixels a foot, at every depth
        self.ground_row = self.args['above_ft'] * self.S

    def project(self, x, y, z):
        return (self.W / 2 + self.S * x, self.ground_row - self.S * (y + self.args['rise'] * z))

    def ground(self, px, py):
        if self.args['rise'] == 0:
            raise ValueError('a section with rise 0 shows the ground edge on: a row does not say how far away')
        return ((px - self.W / 2) / self.S, (self.ground_row - py) / (self.S * self.args['rise']))

    def px_per_ft(self, z):
        return self.S


class _Strip(Camera):
    kind = 'strip'

    def __init__(self, width_ft, eye_ft, near_ft, below_ft):
        if min(width_ft, eye_ft, near_ft) <= 0 or below_ft < 0:
            raise ValueError('strip: width_ft, eye_ft and near_ft are more than 0; below_ft is 0 or more')
        self.args = dict(width_ft=width_ft, eye_ft=eye_ft, near_ft=near_ft, below_ft=below_ft)

    def _bound(self):
        a = self.args
        self.S = self.W / a['width_ft']                                # pixels a foot at the walk line
        self.walk_row = self.H - a['below_ft'] * self.S
        self.horizon = self.walk_row - a['eye_ft'] * self.S

    def project(self, x, y, z):
        if z <= 0:
            raise ValueError(f'strip: z {z} ft is at or behind the eye')
        s = self.args['near_ft'] / z                                   # 1 at the walk line, smaller behind it
        return (self.W / 2 + self.S * x, self.horizon + self.S * s * (self.args['eye_ft'] - y))

    def ground(self, px, py):
        if py <= self.horizon:
            raise ValueError(f'row {py} is at or above the horizon (row {self.horizon:.1f}): no ground there')
        s = (py - self.horizon) / (self.S * self.args['eye_ft'])
        return ((px - self.W / 2) / self.S, self.args['near_ft'] / s)

    def px_per_ft(self, z):
        return self.S * self.args['near_ft'] / z


def perspective(eye_ft, near_ft, width_ft):
    """One camera with a vanishing point (the shrine). eye_ft: the eye's height over the ground. near_ft: how far
    away the ground is at the plate's bottom edge. width_ft: how many feet the plate is wide at that distance.
    The focal length and the horizon's row follow from these and the plate's size. The shrine as painted is about
    eye_ft 14, near_ft 62.4, width_ft 127.7 (its script had focal 4000 px, eye row 1150, on 8192 x 2048)."""
    return _Perspective(eye_ft, near_ft, width_ft)


def section(width_ft, above_ft, rise):
    """A flat drawing with no vanishing point (the waterfall cutout's top and its cut). The scale is the same at
    every depth: the plate is width_ft wide. above_ft: feet of plate above the ground's front edge. rise: feet up
    the plate for each foot away (0.30 for the cutout's top, 0.10 for its cut)."""
    return _Section(width_ft, above_ft, rise)


def strip(width_ft, eye_ft, near_ft, below_ft):
    """A long plate that scrolls sideways (the cloud forest). Along x the scale is flat, the plate width_ft wide
    at the walk line, so there is no single vanishing point. The walk line is near_ft from the eye, which is
    eye_ft up; a thing farther than near_ft moves up the plate toward the horizon and gets smaller, as a
    perspective camera would show it. below_ft: feet of plate under the walk line. z is feet from the eye."""
    return _Strip(width_ft, eye_ft, near_ft, below_ft)


# ------------------------------------------------------------------ the scene

def band(tokens):
    """The token band in plain words, worked from the module's flags by the module's own sum, so no reader has to
    know that farthest.y is the horizon and not the far end of the walk:
      front_row, horizon_row   the rows of the nearest walked foot and of the horizon
      back_row                 the row of the farthest walked foot
      px_per_ft                pixels a foot at the front row
      eye_ft                   the eye's height over the ground, as the band says it
      walk_ft                  how deep the walk runs
    The module (ars-vistas getElevationY, getElevationScale): scale = a / (a + depth), a = s * walk / (1 - s),
    row = farthest.y + (nearest.y - farthest.y) * scale. A flat band (scale 1) has no horizon: eye_ft is None."""
    n, f = tokens['nearest'], tokens['farthest']
    walk, s, dp = n['elevation'] - f['elevation'], f['scale'], tokens['distancePixels']
    if s >= 1 or walk == 0:
        return {'front_row': n['y'], 'horizon_row': None, 'back_row': f['y'], 'px_per_ft': dp, 'eye_ft': None, 'walk_ft': walk}
    return {'front_row': n['y'], 'horizon_row': f['y'], 'back_row': round(f['y'] + (n['y'] - f['y']) * s),
            'px_per_ft': dp, 'eye_ft': round((n['y'] - f['y']) / dp, 2), 'walk_ft': walk}


def check_band(scene):
    """Refuse a scene whose band and camera disagree. scene is describe()'s dict, or scene.json read back. The band
    is the camera said a second way, so the eye it implies must be the camera's eye, and its back row must be where
    the camera puts a foot at the far end of the walk. The Coca Fields went to the table with a band that failed
    both (an eye of 9.8 ft from a camera at 18) because nothing checked."""
    cam = scene['cameras'].get('main') or next(iter(scene['cameras'].values()))
    b = band(scene['tokens'])
    if cam['kind'] == 'section':
        if b['eye_ft'] is not None:
            raise ValueError(f"the band has a horizon (row {b['horizon_row']}) but its camera is a section, which has none")
        return b
    if b['eye_ft'] is None or abs(b['eye_ft'] - cam['eye_ft']) > 0.02 * cam['eye_ft'] + 0.05:
        raise ValueError(f"the band and the camera disagree: the band's rows {b['front_row']} and {scene['tokens']['farthest']['y']} "
                         f"at {b['px_per_ft']} px a foot put the eye {b['eye_ft']} ft up; the camera's eye is {cam['eye_ft']} ft. "
                         f"tokens.farthest.y is the horizon's row, not the far end of the walk")
    return b


class Plane:
    """One layer of the painting, back to front. distance_ft: how far away a shape on this plane sits when it
    gives no z. walked: tokens walk on it; then distance_ft is the nearest they walk and far_ft the farthest.
    soft: cut by brightness (smoke, mist), not by an outline."""

    def __init__(self, name, distance_ft, walked=False, soft=False, far_ft=None):
        if walked and (far_ft is None or far_ft <= distance_ft):
            raise ValueError(f'plane {name}: a walked plane gives far_ft, farther than distance_ft')
        self.name, self.distance_ft, self.walked, self.soft, self.far_ft = name, float(distance_ft), walked, soft, far_ft


INK = (146, 92, 190)             # the painter's line drawing is drawn in this
FONTS = ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
         '/Library/Fonts/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf')


class Scene:
    """A block-out.

    plate: the plate's size in pixels (width, height): the painter's limit (4K today). It is the only number in
    pixels a script gives, and no shape or camera takes one.
    classes: {name: (colour (r, g, b), value 0 black .. 255 white)}: the kinds of thing and how light each is.
    planes: [Plane, ...] back to front. Exactly one is walked.
    light: where the light comes from and its colour, in the script's own words; it goes to the scene file as given.
    view_aspect: the shape of the window the table looks through, width over height.
    """

    def __init__(self, plate, classes, planes, light=None, view_aspect=16 / 9):
        self.W, self.H = int(plate[0]), int(plate[1])
        for n, c in classes.items():
            if not (len(c) == 2 and len(c[0]) == 3 and 0 <= c[1] <= 255):
                raise ValueError(f'class {n!r}: give ((r, g, b), value 0..255)')
        self.classes = dict(classes)
        self.planes = list(planes)
        names = [p.name for p in self.planes]
        if len(set(names)) != len(names):
            raise ValueError('two planes share a name')
        if sum(1 for p in self.planes if p.walked) != 1:
            raise ValueError('exactly one plane is walked')
        self.light, self.view_aspect = light, view_aspect
        self.cameras, self.shapes, self.figures, self._part = {}, [], [], None

    def camera(self, name, camera, region=None, level=None):
        """Adds a camera. One camera covers the whole plate. A second camera over a region of the plate, and
        cameras for Foundry levels (the cutout's cut under its slab), are in the contract and not built yet."""
        if region is not None or level is not None:
            raise NotImplementedError('a camera over a region, and levels, are not built yet')
        if self.cameras:
            raise NotImplementedError('a second camera is not built yet')
        self.cameras[name] = camera.bind(self.W, self.H)
        return self.cameras[name]

    # ---- feet to pixels
    def _cam(self, camera):
        if not self.cameras:
            raise ValueError('add a camera before drawing')
        return self.cameras[camera] if camera else next(iter(self.cameras.values()))

    def _plane(self, plane):
        for p in self.planes:
            if p.name == plane:
                return p
        raise ValueError(f'no plane {plane!r}; the planes are {[p.name for p in self.planes]}')

    def _cls(self, cls):
        if cls not in self.classes:
            raise ValueError(f'no class {cls!r}')
        return cls

    def _px(self, plane, p, camera):
        """A point in feet, (x, y, z) or (x, y) at the plane's distance, as ((px, py), z)."""
        p = tuple(p)
        if len(p) == 2:
            p = (p[0], p[1], self._plane(plane).distance_ft)
        if len(p) != 3:
            raise ValueError(f'a point is (x, y, z) feet, or (x, y) at its plane\'s distance; got {p!r}')
        return self._cam(camera).project(*p), p[2]

    def _add(self, plane, cls, kind, pts, word=None, at=None, **more):
        self._plane(plane)
        if cls is not None:
            self._cls(cls)
        if word and at is None and pts:
            at = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        self.shapes.append(dict(plane=plane, cls=cls, kind=kind, pts=pts, word=word, at=at, part=self._part, **more))

    # ---- shapes: every point in feet; plane and cls are names from the lists above; word is what the painter is
    # told. A shape with no camera named is drawn through the first camera added.
    def poly(self, plane, cls, points, word=None, at=None, hatch=False, told=True, camera=None):
        """told=False keeps the word on the labelled picture and out of the painter's drawing: a word beside a small
        thing on open ground gets painted as lettering."""
        pts = [self._px(plane, p, camera)[0] for p in points]
        if len(pts) < 3:
            raise ValueError('a polygon has three points or more')
        self._add(plane, cls, 'poly', pts, word, self._px(plane, at, camera)[0] if at else None, hatch=hatch, told=told)

    def fill(self, plane, cls, word=None, at=None, camera=None):
        """The whole plate in one class: the sky behind everything, a far wall. A thing 2000 ft away would need
        corners thousands of feet apart to cover the plate; this says it outright."""
        W, H = self.W, self.H
        self._add(plane, cls, 'poly', [(0, 0), (W, 0), (W, H), (0, H)], word, self._px(plane, at, camera)[0] if at else None, hatch=False, told=True)

    def line(self, plane, cls, points, width_ft, word=None, at=None, camera=None):
        got = [self._px(plane, p, camera) for p in points]
        z = sum(g[1] for g in got) / len(got)
        w = max(1, round(width_ft * self._cam(camera).px_per_ft(z)))
        self._add(plane, cls, 'line', [g[0] for g in got], word, self._px(plane, at, camera)[0] if at else None, width=w, told=True)

    def blob(self, plane, cls, centre, rx_ft, ry_ft, seed, word=None, camera=None, n=26, amp=0.22):
        """A lumpy round mass (a crown, a cloud), facing the camera. The same seed draws the same blob."""
        (cx, cy), z = self._px(plane, centre, camera)
        k, r = self._cam(camera).px_per_ft(z), random.Random(seed)
        pts = [(cx + rx_ft * k * (1 + amp * (r.random() * 2 - 1)) * math.cos(2 * math.pi * i / n),
                cy + ry_ft * k * (1 + amp * (r.random() * 2 - 1)) * math.sin(2 * math.pi * i / n)) for i in range(n)]
        self._add(plane, cls, 'poly', pts, word, (cx, cy) if word else None, hatch=False, told=True)

    def ragged(self, start, end, amp_ft, seed, steps=12):
        """A leaf edge of unlike clumps between two points, not a ruled line: returns points in feet to put in a
        polygon. The same seed gives the same edge. (The contract had this as a shape; an edge alone is not one.)"""
        if len(start) != len(end):
            raise ValueError('ragged: start and end are both (x, y) or both (x, y, z)')
        r, pts, t = random.Random(seed), [], 0.0
        while t < 1:
            p = [a + (b - a) * t for a, b in zip(start, end)]
            p[1] += (r.random() * 2 - 1) * amp_ft * (0.4 + r.random())
            pts.append(tuple(p))
            t += (0.4 + 1.6 * r.random()) / steps
        e = list(end); e[1] += (r.random() * 2 - 1) * amp_ft
        return pts + [tuple(e)]

    def ellipse(self, plane, cls, centre, rx_ft, ry_ft, word=None, at=None, told=True, camera=None, on_ground=False):
        """A true ellipse. Facing the camera as given; with on_ground it lies flat (a pool, a well's mouth seen
        from above): rx_ft along x and ry_ft along z, each point through the camera."""
        if on_ground:
            x, y, z = centre
            pts = [self._px(plane, (x + rx_ft * math.cos(a), y, z + ry_ft * math.sin(a)), camera)[0]
                   for a in (2 * math.pi * i / 48 for i in range(48))]
            c = self._px(plane, centre, camera)[0]
        else:
            c, z = self._px(plane, centre, camera)
            k = self._cam(camera).px_per_ft(z)
            pts = [(c[0] + rx_ft * k * math.cos(2 * math.pi * i / 48), c[1] + ry_ft * k * math.sin(2 * math.pi * i / 48)) for i in range(48)]
        self._add(plane, cls, 'poly', pts, word, self._px(plane, at, camera)[0] if at else (c if word else None), hatch=False, told=told)

    def broken(self, plane, cls, points, width_ft, seed, gap=0.72, word=None, camera=None):
        """A line drawn in unlike dashes (a bedding line in rock). gap: the part of its length left drawn."""
        got = [self._px(plane, p, camera) for p in points]
        z = sum(g[1] for g in got) / len(got)
        k, r = self._cam(camera).px_per_ft(z), random.Random(seed)
        w, first = max(1, round(width_ft * k)), True
        for (a, _), (b, _) in zip(got, got[1:]):
            length, t = math.dist(a, b), 0.0
            while t < 1 and length > 0:
                d = min(1 - t, (2 + 6 * r.random()) * k / length)        # dashes of 2 to 8 ft
                if r.random() < gap:
                    seg = [(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u) for u in (t, t + d)]
                    self._add(plane, cls, 'line', seg, word if first else None, width=w, told=True)
                    first = False
                t += d

    def tint(self, plane, cls, points, alpha, value_alpha=None, camera=None):
        """A wash of the class's colour over what is already drawn, alpha 0..1 (murk under water, haze). It
        changes the colour and value pictures and leaves the plane picture alone. value_alpha: its strength on
        the value picture when that differs."""
        if not 0 <= alpha <= 1:
            raise ValueError('tint: alpha is 0..1')
        self._add(plane, cls, 'tint', [self._px(plane, p, camera)[0] for p in points], alpha=alpha,
                  value_alpha=alpha if value_alpha is None else value_alpha, told=False)

    def turned(self, at, yaw_deg):
        """A local frame for a thing that does not face the camera (the shrine's temple, turned 30 degrees).
        at: where its origin stands on the ground, (x, z). Returns a function (u, y, w) -> (x, y, z): u feet
        along the thing's front, y up, w into it."""
        c, s, (x0, z0) = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg)), at
        return lambda u, y, w: (x0 + u * c - w * s, y, z0 + u * s + w * c)

    def part(self, name):
        """Every shape drawn from here on belongs to the part `name` (the fig, the slab, the water), until the
        next call. Parts are the things a matte is planned from: describe() lists them."""
        self._part = name

    def word(self, plane, text, at, camera=None):
        """A word with no shape of its own."""
        self._add(plane, None, 'word', [], text, self._px(plane, at, camera)[0], told=True)

    def figure(self, at, height_ft=6.0, camera=None):
        """A standing figure on the labelled picture only: where a token stands and how big it is there.
        at: where its feet are, (x, y, z)."""
        (px, py), z = self._px(next(p.name for p in self.planes if p.walked), at, camera)
        self.figures.append((px, py, height_ft * self._cam(camera).px_per_ft(z)))

    def band_marks(self, columns=8):
        """The band as it is drawn on the block-out: its rows, and six-foot figures at the front, the middle and the
        back of the walk, across the plate. The band is part of the drawing (his rule 2026-11-30: "the band should
        be considered when making the blockout"): whoever draws, reviews or approves a block-out sees where a token
        stands and how big it is there, beside the things, before anything is painted."""
        cam = self._cam(None)
        wp = next(p for p in self.planes if p.walked)
        near, far = wp.distance_ft, float(wp.far_ft)
        b = band(self.describe()['tokens'])
        figures = []
        for i, z in enumerate((near, (near + far) / 2, far)):
            row, h = cam.project(0, 0, z)[1], 6 * cam.px_per_ft(z)
            for c in range(columns):
                figures.append(((c + 0.5 + (i - 1) * 0.18) * self.W / columns, row, h))
        return {'rows': [('front of the walk', b['front_row']), ('back of the walk', b['back_row']), ('horizon', b['horizon_row'])],
                'figures': figures, 'band': b}

    # ---- what comes out
    def describe(self):
        """What falls out of the camera, as one dict. tokens and dimensions take the shape of the module's flags,
        so the scene builder copies them and nothing is typed twice:
          tokens      {nearest: {elevation, y, scale}, farthest: {elevation, y, scale}, distancePixels}: the band
                      (farthest.y is the horizon's row, as the module reads it; the walk stops at farthest.elevation)
          band        the same band in plain words: front_row, horizon_row, back_row, px_per_ft, eye_ft, walk_ft
          dimensions  {canvas: {width, height}, view: {width, height}, initial: {x, y}}
          planes      [{name, distance_ft, elevation, walked, soft, foot_row, six_ft_px}] back to front; foot_row
                      and six_ft_px are where a six-foot person stands at that plane's distance and how tall they
                      are there: the yardstick the paint is judged by; elevation is the layer's
                      Foundry elevation: 0 at the nearest walked row, minus the feet behind it, plus in front;
                      the walked plane, a floor, sits a foot behind everything that draws over it
          things      [{part, planes, classes, soft, box}]: each part as drawn, with its box in plate pixels. This
                      is what the matte planner seat reads. It is not the matte spec: that seat writes it.
          cameras     each camera as it was given, so a later stage can project a point the same way
          plate, light  as given
        The module's lighting block (rooms and render cameras) is for a vista rendered from 3D; a painted vista
        places Foundry lights by its token band, so none is written."""
        cam = self._cam(None)
        wp = next(p for p in self.planes if p.walked)
        near, far = wp.distance_ft, float(wp.far_ft)
        # The module puts a token at row  farthest.y + (nearest.y - farthest.y) * scale  (ars-vistas getElevationY):
        # farthest.y is the row where the scale reaches nothing, the horizon, not the row of the farthest walked
        # foot. Written as the far foot's row (the Coca Fields, first scene) every token behind the front row
        # stands too high and the walk runs on to a speck. farthest.elevation and scale say where the walk stops.
        y_near, y_far = cam.project(0, 0, near)[1], cam.project(0, 0, far)[1]
        shrink = cam.px_per_ft(far) / cam.px_per_ft(near)
        vanish = (y_far - shrink * y_near) / (1 - shrink) if shrink < 1 else y_far      # a section's band is flat
        tokens = {'nearest': {'elevation': 0, 'y': round(y_near), 'scale': 1},
                  'farthest': {'elevation': round(near - far, 2), 'y': round(vanish), 'scale': round(shrink, 4)},
                  'distancePixels': round(cam.px_per_ft(near), 2)}
        vw = min(self.W, round(self.H * self.view_aspect))
        things = {}
        for s in self.shapes:
            if s['kind'] == 'word' or not s['pts']:
                continue
            t = things.setdefault(s['part'] or s['plane'], {'part': s['part'] or s['plane'], 'planes': [], 'classes': [], 'soft': False,
                                                            'box': [self.W, self.H, 0, 0]})
            if s['plane'] not in t['planes']: t['planes'].append(s['plane'])
            if s['cls'] not in t['classes']: t['classes'].append(s['cls'])
            t['soft'] = t['soft'] or self._plane(s['plane']).soft
            xs, ys = [p[0] for p in s['pts']], [p[1] for p in s['pts']]
            b = t['box']
            t['box'] = [max(0, min(b[0], int(min(xs)))), max(0, min(b[1], int(min(ys)))),
                        min(self.W, max(b[2], math.ceil(max(xs)))), min(self.H, max(b[3], math.ceil(max(ys))))]
        return {'plate': {'width': self.W, 'height': self.H}, 'tokens': tokens, 'band': band(tokens),
                'dimensions': {'canvas': {'width': self.W, 'height': self.H}, 'view': {'width': vw, 'height': self.H},
                               'initial': {'x': self.W // 2, 'y': self.H // 2}},
                'planes': self._layers(near, far),
                'things': list(things.values()), 'cameras': {n: c.given() for n, c in self.cameras.items()}, 'light': self.light}

    def _layers(self, near, far):
        """Each plane's Foundry elevation: 0 at the nearest walked row, minus the feet behind it, plus in front.
        The walked plane is a floor, not a thing that stands at one depth: every token and everything painted
        after it must draw over it, so it sits a foot behind the farthest of them."""
        cam = self._cam(None)
        out = [{'name': p.name, 'distance_ft': p.distance_ft, 'elevation': round(near - p.distance_ft, 2), 'walked': p.walked,
                'soft': p.soft, 'foot_row': round(cam.project(0, 0, p.distance_ft)[1]),
                'six_ft_px': round(6 * cam.px_per_ft(p.distance_ft), 1)} for p in self.planes]
        i = next(i for i, p in enumerate(self.planes) if p.walked)
        out[i]['elevation'] = round(min([near - far] + [o['elevation'] for o in out[i + 1:]]) - 1, 2)
        return out

    def render(self, outdir):
        """Writes the block-out into outdir:
          blockout-semantic.png  flat colour, the words, the figures, the band, a legend (and a small jpg)
          blockout-band.png      flat colour and the band alone: its rows and six-foot figures (and a small jpg)
          blockout-clean.png     flat colour only
          blockout-layers.png    a grey for each plane, near is light (and a small jpg)
          blockout-values.png    each class's value: where the lights and darks will fall (and a small jpg)
          paint/PLANE-drawing.png, paint/PLANE-words.json   for each plane, the line drawing the painter is sent
          scene.json             describe()
        """
        from PIL import Image, ImageDraw, ImageFont, ImageFilter
        W, H, k = self.W, self.H, self.H / 2048
        os.makedirs(os.path.join(outdir, 'paint'), exist_ok=True)

        def font(size):
            for f in FONTS:
                if os.path.exists(f):
                    return ImageFont.truetype(f, max(8, round(size * k)))
            return ImageFont.load_default()

        def mask(pts, fill=255):
            m = Image.new('L', (W, H), 0)
            ImageDraw.Draw(m).polygon(pts, fill=fill)
            return m

        def small(im, name):
            im.convert('RGB').resize((min(W, 2600), round(min(W, 2600) * im.height / W)), Image.LANCZOS).save(os.path.join(outdir, name), quality=90)

        grey = {p.name: round(255 * i / max(1, len(self.planes) - 1)) for i, p in enumerate(self.planes)}
        sem, lay, val = Image.new('RGB', (W, H), (128, 128, 128)), Image.new('L', (W, H), 0), Image.new('L', (W, H), 128)
        for plane in self.planes:
            for s in self.shapes:
                if s['plane'] != plane.name or s['kind'] == 'word':
                    continue
                col, v = self.classes[s['cls']]
                if s['kind'] == 'tint':
                    sem.paste(col, (0, 0), mask(s['pts'], round(255 * s['alpha'])))
                    val.paste(v, (0, 0), mask(s['pts'], round(255 * s['value_alpha'])))
                elif plane.soft and s['kind'] == 'poly':                 # soft: a tint, not a solid
                    m = mask(s['pts'], 110).filter(ImageFilter.GaussianBlur(30 * k))
                    sem.paste(col, (0, 0), m); lay.paste(grey[plane.name], (0, 0), m); val.paste(v, (0, 0), m)
                elif s['kind'] == 'poly':
                    for im, f in ((sem, col), (lay, grey[plane.name]), (val, v)):
                        ImageDraw.Draw(im).polygon(s['pts'], fill=f)
                else:
                    for im, f in ((sem, col), (lay, grey[plane.name]), (val, v)):
                        ImageDraw.Draw(im).line(s['pts'], fill=f, width=s['width'], joint='curve')
        sem.save(os.path.join(outdir, 'blockout-clean.png'))
        lay.save(os.path.join(outdir, 'blockout-layers.png')); small(lay, 'blockout-layers-small.jpg')
        val.save(os.path.join(outdir, 'blockout-values.png')); small(val, 'blockout-values-small.jpg')

        f_mid, marks = font(32), self.band_marks()

        def draw_band(im):
            d, gold, lw = ImageDraw.Draw(im), (255, 214, 0), max(2, round(4 * k))
            for label, row in marks['rows']:
                if row is None or not 0 <= row < H:
                    continue
                for x in range(0, W, round(80 * k)):                       # a dashed row
                    d.line([(x, row), (x + round(46 * k), row)], fill=gold, width=lw)
                d.text((round(14 * k), row - round(6 * k)), label, font=f_mid, fill=gold, anchor='ls', stroke_width=max(2, round(3 * k)), stroke_fill=(0, 0, 0))
            for x, y, h in marks['figures']:                               # an outline: it must not hide what stands there
                d.rounded_rectangle([x - h * 0.14, y - h * 0.86, x + h * 0.14, y], radius=max(1, int(h * 0.1)), outline=(0, 0, 0), width=lw + 2 * max(1, round(2 * k)))
                d.ellipse([x - h * 0.09, y - h, x + h * 0.09, y - h * 0.82], outline=(0, 0, 0), width=lw + 2 * max(1, round(2 * k)))
                d.rounded_rectangle([x - h * 0.14, y - h * 0.86, x + h * 0.14, y], radius=max(1, int(h * 0.1)), outline=gold, width=lw)
                d.ellipse([x - h * 0.09, y - h, x + h * 0.09, y - h * 0.82], outline=gold, width=lw)

        only = sem.copy()
        draw_band(only)
        only.save(os.path.join(outdir, 'blockout-band.png')); small(only, 'blockout-band-small.jpg')
        draw_band(sem)
        d = ImageDraw.Draw(sem)
        for x, y, h in self.figures:
            d.rounded_rectangle([x - h * 0.14, y - h * 0.86, x + h * 0.14, y], radius=max(1, int(h * 0.1)), fill=(235, 50, 50), outline=(90, 0, 0), width=max(1, round(3 * k)))
            d.ellipse([x - h * 0.09, y - h, x + h * 0.09, y - h * 0.82], fill=(235, 50, 50), outline=(90, 0, 0), width=max(1, round(3 * k)))
        for s in self.shapes:
            if s['word']:
                bx = d.textbbox(s['at'], s['word'], font=f_mid, anchor='mm')      # a word is kept whole on the plate
                at = (s['at'][0] + max(0, 8 - bx[0]) - max(0, bx[2] - (W - 8)), s['at'][1] + max(0, 8 - bx[1]) - max(0, bx[3] - (H - 8)))
                d.text(at, s['word'], font=f_mid, fill=(255, 255, 255), anchor='mm', stroke_width=max(2, round(3 * k)), stroke_fill=(0, 0, 0))
        names, cols = list(self.classes), 5
        per = math.ceil(len(names) / cols)
        leg = round((per * 41 + 24) * k)
        full = Image.new('RGB', (W, H + leg), (18, 18, 22))
        full.paste(sem, (0, 0))
        d = ImageDraw.Draw(full)
        for i, n in enumerate(names):
            cx, cy = round(60 * k) + (i // per) * (W // cols), H + round((12 + (i % per) * 41) * k)
            d.rectangle([cx, cy, cx + round(44 * k), cy + round(30 * k)], fill=self.classes[n][0])
            d.text((cx + round(60 * k), cy - round(4 * k)), n, font=f_mid, fill=(235, 235, 235))
        full.save(os.path.join(outdir, 'blockout-semantic.png')); small(full, 'blockout-semantic-small.jpg')

        f_w, lw = font(38), max(2, round(5 * k))
        hatch = Image.new('RGB', (W, H), (255, 255, 255))
        hd = ImageDraw.Draw(hatch)
        for x in range(-H, W, max(8, round(46 * k))):
            hd.line([(x, H), (x + H, 0)], fill=(206, 184, 226), width=max(1, round(4 * k)))
        for plane in self.planes:
            mine = [s for s in self.shapes if s['plane'] == plane.name]
            if plane.soft:
                m = Image.new('L', (W, H), 0)
                for s in mine:
                    if s['kind'] == 'poly':
                        ImageDraw.Draw(m).polygon(s['pts'], fill=150)
                im = Image.merge('RGB', [m.filter(ImageFilter.GaussianBlur(34 * k))] * 3)
            else:
                im = Image.new('RGB', (W, H), (255, 255, 255))
                for s in mine:
                    if s['kind'] == 'poly':
                        if s['hatch']:
                            im.paste(hatch, (0, 0), mask(s['pts']))
                        ImageDraw.Draw(im).polygon(s['pts'], outline=INK, width=lw)
                    elif s['kind'] == 'line':
                        ImageDraw.Draw(im).line(s['pts'], fill=INK, width=max(lw, s['width'] // 2), joint='curve')
            d, words, placed = ImageDraw.Draw(im), [], []
            for s in mine:
                if not (s['word'] and s['told']):
                    continue
                x, y = s['at']
                box = d.textbbox((x, y), s['word'], font=f_w, anchor='mm')
                for _ in range(12):                                     # move a word down until it clears the others
                    if not any(box[0] - 14 < b[2] and box[2] + 14 > b[0] and box[1] - 8 < b[3] and box[3] + 8 > b[1] for b in placed):
                        break
                    y += 26 * k
                    box = d.textbbox((x, y), s['word'], font=f_w, anchor='mm')
                placed.append(box)
                if not plane.soft:
                    d.rectangle([box[0] - 8, box[1] - 6, box[2] + 8, box[3] + 6], fill=(255, 255, 255))
                d.text((x, y), s['word'], font=f_w, fill=(255, 255, 255) if plane.soft else INK, anchor='mm')
                words.append({'word': s['word'], 'x': round(x), 'y': round(y)})
            im.save(os.path.join(outdir, 'paint', f'{plane.name}-drawing.png')); small(im, os.path.join('paint', f'{plane.name}-drawing-small.jpg'))
            with open(os.path.join(outdir, 'paint', f'{plane.name}-words.json'), 'w') as f:
                json.dump(words, f, indent=1)
        with open(os.path.join(outdir, 'scene.json'), 'w') as f:
            json.dump(self.describe(), f, indent=1)
        return outdir
