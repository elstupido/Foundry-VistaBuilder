"""A small block-out to try the library on: a well and two bushes at night. Not a vista; a test of the drawing.
Usage: python examples/well.py OUTDIR
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from vistabuilder.blockout import Scene, Plane, perspective

C = {
    'night sky':            ((24, 34, 70), 34),
    'jungle wall (black)':  ((14, 30, 24), 14),
    'red earth':            ((150, 66, 40), 96),
    'stone (moonlit)':      ((170, 176, 186), 170),
    'stone in shade':       ((70, 72, 84), 60),
    'well mouth (black)':   ((8, 8, 12), 4),
    'timber':               ((120, 92, 64), 90),
    'coca leaves':          ((40, 120, 66), 70),
    'near leaves':          ((230, 120, 40), 30),
}
s = Scene((8192, 2048), C, [
    Plane('sky', 3000), Plane('jungle', 400),
    Plane('field', 30, walked=True, far_ft=140),
    Plane('near', 14),
], light='a full moon, high and behind the left shoulder; blue on every top')
s.camera('main', perspective(eye_ft=7, near_ft=30, width_ft=120))

s.fill('sky', 'night sky', 'night sky, full moon', at=(0, 900))
s.part('jungle')
s.poly('jungle', 'jungle wall (black)', [(-900, 0), *s.ragged((-900, 60), (900, 60), 14, seed=4, steps=30), (900, 0)], 'black jungle wall, palms', at=(0, 40))
s.part('earth')
s.poly('field', 'red earth', [(-60, 0, 30), (60, 0, 30), (2000, 0, 400), (-2000, 0, 400)], 'red earth, trodden', at=(-18, 0, 44))

s.part('well')                                   # 6 ft across, 3 ft of wall, a frame 8 ft high, 70 ft away
s.ellipse('field', 'stone (moonlit)', (0, 3, 70), 3.6, 3.6, on_ground=True)
s.poly('field', 'stone in shade', [(-3.6, 0, 70), (3.6, 0, 70), (3.6, 3, 70), (-3.6, 3, 70)], 'stone well', hatch=True)
s.ellipse('field', 'well mouth (black)', (0, 3, 70), 2.6, 2.6, on_ground=True)
for x in (-3.2, 3.2):
    s.line('field', 'timber', [(x, 0, 70), (x, 8, 70)], 0.5)
s.line('field', 'timber', [(-3.8, 8, 70), (3.8, 8, 70)], 0.5, 'timber frame', at=(0, 9, 70))

s.part('bush left')                              # two bushes 5 ft high, either side of the lane
s.blob('field', 'coca leaves', (-14, 2.6, 52), 4.5, 2.8, seed=11, word='coca bush')
s.part('bush right')
s.blob('field', 'coca leaves', (16, 2.6, 60), 4.5, 2.8, seed=12, word='coca bush')

s.part('near frame')
s.blob('near', 'near leaves', (-9.5, 5.5), 4, 3.2, seed=21, word='wet leaves, close')

for at in ((0, 0, 40), (8, 0, 70), (-20, 0, 120)):
    s.figure(at)
print('wrote', s.render(sys.argv[1]))
