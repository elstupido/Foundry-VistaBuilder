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


# ------------------------------------------------------------------ cameras

class Camera:
    """Turns feet into plate pixels and, on the ground, pixels back into feet."""

    def project(self, x, y, z):
        """The plate pixel (px, py) of the point x, y, z feet."""
        raise NotImplementedError

    def ground(self, px, py):
        """The ground point (x, z) in feet seen at plate pixel px, py. Raises where no ground is seen."""
        raise NotImplementedError

    def px_per_ft(self, z):
        """Pixels a foot for a thing standing z feet away."""
        raise NotImplementedError


def perspective(eye_ft, near_ft, width_ft):
    """One camera with a vanishing point (the shrine). eye_ft: the eye's height over the ground. near_ft: how far
    away the ground is at the plate's bottom edge. width_ft: how many feet the plate is wide at that distance.
    The focal length and the horizon's row follow from these and the plate's size. The shrine as painted is about
    eye_ft 14, near_ft 62.4, width_ft 127.7 (its script had focal 4000 px, eye row 1150, on 8192 x 2048)."""
    raise NotImplementedError


def section(width_ft, above_ft, rise):
    """A flat drawing with no vanishing point (the waterfall cutout's top and its cut). The scale is the same at
    every depth: the plate is width_ft wide. above_ft: feet of plate above the ground's front edge. rise: feet up
    the plate for each foot away (0.30 for the cutout's top, 0.10 for its cut)."""
    raise NotImplementedError


def strip(width_ft, eye_ft, near_ft, below_ft):
    """A long plate that scrolls sideways (the cloud forest). Along x the scale is flat, the plate width_ft wide
    at the walk line, so there is no single vanishing point. The walk line is near_ft from the eye, which is
    eye_ft up; depth moves a thing up the plate toward the horizon and makes it smaller, as a perspective camera
    would. below_ft: feet of plate under the walk line."""
    raise NotImplementedError


# ------------------------------------------------------------------ the scene

class Plane:
    """One layer of the painting, back to front. distance_ft: how far away a shape on this plane sits when it
    gives no z. walked: tokens walk on it. soft: cut by brightness (smoke, mist), not by an outline."""

    def __init__(self, name, distance_ft, walked=False, soft=False):
        raise NotImplementedError


class Scene:
    """A block-out.

    plate: the plate's size in pixels (width, height): the painter's limit (4K today). It is the only number in
    pixels a script gives, and no shape or camera takes one.
    classes: {name: (colour (r, g, b), value 0 black .. 255 white)}: the kinds of thing and how light each is.
    planes: [Plane, ...] back to front. Exactly one is walked, unless levels are given.
    light: where the light comes from, in feet, and its colour; None for none.
    """

    def __init__(self, plate, classes, planes, light=None):
        raise NotImplementedError

    def camera(self, name, camera, region=None, level=None):
        """Adds a camera. One camera covers the whole plate. A second takes a region of it, given in feet in the
        first camera's terms (the cutout's cut under its slab). level: the Foundry level this camera's band is for."""
        raise NotImplementedError

    # shapes: every point in feet; plane and cls are names from the lists above; word is what the painter is told.
    # A shape with no camera named is drawn through the camera whose region it falls in.
    def poly(self, plane, cls, points, word=None, at=None, hatch=False, told=True, camera=None):
        """told=False keeps the word on the labelled picture and out of the painter's drawing: a word beside a small
        thing on open ground gets painted as lettering."""
        raise NotImplementedError

    def line(self, plane, cls, points, width_ft, word=None, at=None, camera=None):
        raise NotImplementedError

    def blob(self, plane, cls, centre, rx_ft, ry_ft, seed, word=None, camera=None):
        """A lumpy round mass (a crown, a cloud). The same seed draws the same blob."""
        raise NotImplementedError

    def ragged(self, plane, cls, start, end, amp_ft, seed, word=None, camera=None):
        """A leaf edge of unlike clumps between two points, not a ruled line. The same seed draws the same edge."""
        raise NotImplementedError

    def ellipse(self, plane, cls, centre, rx_ft, ry_ft, word=None, at=None, told=True, camera=None):
        """A true ellipse (a pool, a mouth seen from above)."""
        raise NotImplementedError

    def broken(self, plane, cls, points, width_ft, seed, gap=0.72, word=None, camera=None):
        """A line drawn in unlike dashes (a bedding line in rock). gap: the part of its length left drawn."""
        raise NotImplementedError

    def tint(self, plane, cls, points, alpha, value_alpha=None, camera=None):
        """A wash of the class's colour over what is already drawn, alpha 0..1 (murk under water, haze). It
        changes the colour and value pictures and leaves the plane picture alone. value_alpha: its strength on
        the value picture when that differs."""
        raise NotImplementedError

    def turned(self, at, yaw_deg):
        """A local frame for a thing that does not face the camera (the shrine's temple, turned 30 degrees).
        at: where its origin stands on the ground, (x, z). Returns a function (u, y, w) -> (x, y, z): u feet
        along the thing's front, y up, w into it."""
        raise NotImplementedError

    def part(self, name):
        """Every shape drawn from here on belongs to the part `name` (the fig, the slab, the water), until the
        next call. Parts are the things a matte is planned from: describe() lists them."""
        raise NotImplementedError

    def word(self, plane, text, at, camera=None):
        """A word with no shape of its own."""
        raise NotImplementedError

    def figure(self, at, height_ft=6.0, camera=None):
        """A standing figure on the labelled picture only: where a token stands and how big it is there."""
        raise NotImplementedError

    def render(self, outdir):
        """Writes the block-out into outdir:
          blockout-semantic.png  flat colour, the words, the figures, a legend (and a small jpg)
          blockout-clean.png     flat colour only
          blockout-layers.png    a grey for each plane, near is light
          blockout-values.png    each class's value: where the lights and darks will fall
          paint/PLANE-drawing.png, paint/PLANE-words.json   for each plane, the line drawing the painter is sent
          scene.json             describe(), below
        """
        raise NotImplementedError

    def describe(self):
        """What falls out of the cameras, as one dict. The parts that go to Foundry take the shape of the module's
        flags, so the scene builder copies them and nothing is typed twice:
          tokens      {nearest: {elevation, y, scale}, farthest: {elevation, y, scale}, distancePixels}: the band
          dimensions  {canvas: {width, height}, view: {width, height}, initial: {x, y}}
          levels      {level id: {tokens, initial}} when cameras name levels
          lighting    the cameras as the module's lighting block takes them, so a Foundry light is placed in feet
          planes      [{name, distance_ft, elevation, walked, soft}] back to front; elevation is the layer's
                      Foundry elevation: 0 at the nearest walked row, minus the feet behind it, plus in front
          things      [{part, plane, classes, soft, box}]: each part as drawn, with its box in plate pixels. This
                      is what the matte planner seat reads. It is not the matte spec: that seat writes it.
          cameras     each camera as it was given, so a later stage can project a point the same way
        """
        raise NotImplementedError
