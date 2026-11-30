"""The scene: feet in, pictures and a band out. Run: python -m unittest discover tests  (needs Pillow)"""
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from vistabuilder.blockout import Scene, Plane, perspective, band, check_band

CLASSES = {'sky': ((20, 30, 60), 30), 'earth': ((150, 70, 40), 110), 'stone': ((200, 200, 190), 200),
           'leaf': ((40, 120, 60), 60), 'mist': ((220, 220, 240), 180)}


def get(path):
    with open(path) as f:
        return json.load(f)


def scene(plate=(1024, 256)):
    s = Scene(plate, CLASSES, [Plane('sky', 2000), Plane('ground', 40, walked=True, far_ft=160), Plane('mist', 60, soft=True),
                               Plane('near', 20)])
    s.camera('main', perspective(eye_ft=10, near_ft=40, width_ft=160))
    return s


class Band(unittest.TestCase):
    def test_band_is_the_cameras_arithmetic(self):
        d = scene((8192, 2048)).describe()
        F = 8192 * 40 / 160                               # 2048 px
        eye_row = 2048 - F * 10 / 40                      # 1536
        t = d['tokens']
        self.assertEqual(t['nearest'], {'elevation': 0, 'y': 2048, 'scale': 1})
        self.assertEqual(t['farthest']['y'], round(eye_row))          # the module's farthest.y is the horizon
        # the module's own sum, row = farthest.y + (nearest.y - farthest.y) * scale, puts the far foot where the camera does
        a = t['farthest']['scale'] * -t['farthest']['elevation'] / (1 - t['farthest']['scale'])
        for depth in (0, 30, 60, 120):
            scale = a / (depth + a)
            row = t['farthest']['y'] + (t['nearest']['y'] - t['farthest']['y']) * scale
            self.assertAlmostEqual(row, eye_row + F * 10 / (40 + depth), delta=1)
        self.assertEqual(t['farthest']['elevation'], -120)
        self.assertAlmostEqual(t['farthest']['scale'], 0.25)
        self.assertAlmostEqual(t['distancePixels'], F / 40)

    def test_plane_elevations(self):
        e = {p['name']: p['elevation'] for p in scene().describe()['planes']}
        self.assertEqual(e, {'sky': -1960, 'ground': -121, 'mist': -20, 'near': 20})     # the floor: a foot behind the farthest token (-120)

    def test_view_and_canvas(self):
        d = scene((8192, 2048)).describe()['dimensions']
        self.assertEqual(d['canvas'], {'width': 8192, 'height': 2048}); self.assertEqual(d['view'], {'width': 3641, 'height': 2048})

    def test_band_in_plain_words(self):
        d = scene((8192, 2048)).describe()
        self.assertEqual(d['band'], {'front_row': 2048, 'horizon_row': 1536, 'back_row': 1664, 'px_per_ft': 51.2,
                                     'eye_ft': 10.0, 'walk_ft': 120})
        self.assertEqual(check_band(d), d['band'])

    def test_a_band_that_disagrees_with_its_camera_is_refused(self):
        d = scene((8192, 2048)).describe()
        d['tokens']['farthest']['y'] = d['band']['back_row']      # the Coca Fields' fault: the far foot's row as farthest.y
        with self.assertRaisesRegex(ValueError, 'horizon'):
            check_band(d)

    def test_the_coca_fields_band_as_it_first_went_to_the_table(self):
        tokens = {'nearest': {'elevation': 0, 'y': 1928, 'scale': 1}, 'farthest': {'elevation': -72.0, 'y': 1208, 'scale': 0.4545},
                  'distancePixels': 73.33}
        cams = {'main': {'kind': 'perspective', 'eye_ft': 18, 'near_ft': 55, 'width_ft': 102.4}}
        self.assertAlmostEqual(band(tokens)['eye_ft'], 9.82, places=2)
        with self.assertRaises(ValueError):
            check_band({'tokens': tokens, 'cameras': cams})
        tokens['farthest']['y'] = 608
        self.assertEqual(check_band({'tokens': tokens, 'cameras': cams})['back_row'], 1208)

    def test_the_band_is_drawn_on_the_block_out(self):
        s = scene((2048, 512))
        m = s.band_marks(columns=4)
        self.assertEqual([r for _, r in m['rows']], [m['band']['front_row'], m['band']['back_row'], m['band']['horizon_row']])
        self.assertEqual(len(m['figures']), 12)                                   # front, middle, back across four columns
        front, back = m['figures'][0], m['figures'][-1]
        self.assertAlmostEqual(front[2], 6 * m['band']['px_per_ft'], places=3)      # six feet at the front row
        self.assertAlmostEqual(back[2] / front[2], 0.25, places=3)                  # and a quarter of that at the back
        self.assertEqual(round(back[1]), m['band']['back_row'])
        with tempfile.TemporaryDirectory() as d:
            s.render(d)
            self.assertTrue(os.path.exists(os.path.join(d, 'blockout-band.png')))
            from PIL import Image
            with Image.open(os.path.join(d, 'blockout-band.png')) as band_pic, Image.open(os.path.join(d, 'blockout-clean.png')) as clean:
                self.assertNotEqual(band_pic.tobytes(), clean.tobytes())
            with open(os.path.join(d, 'scene.json')) as f:
                planes = {p['name']: p for p in json.load(f)['planes']}
        self.assertEqual(planes['ground']['foot_row'], m['band']['front_row'])
        self.assertAlmostEqual(planes['ground']['six_ft_px'], 6 * m['band']['px_per_ft'], delta=0.06)


class Feet(unittest.TestCase):
    def test_a_point_is_feet(self):
        s = scene()
        with self.assertRaises(ValueError): s.poly('ground', 'earth', [(1,), (2, 3, 4), (5, 6, 7)])
        with self.assertRaises(ValueError): s.poly('ground', 'earth', [(0, 0, -5), (1, 0, 50), (2, 0, 60)])    # behind the eye
        with self.assertRaises(ValueError): s.poly('nowhere', 'earth', [(0, 0, 50), (1, 0, 50), (2, 0, 60)])
        with self.assertRaises(ValueError): s.poly('ground', 'gold', [(0, 0, 50), (1, 0, 50), (2, 0, 60)])

    def test_two_numbers_sit_at_the_planes_distance(self):
        s = scene()
        s.poly('sky', 'sky', [(-100, 0), (100, 0), (0, 300)])
        cam = s.cameras['main']
        self.assertEqual(s.shapes[0]['pts'][0], cam.project(-100, 0, 2000))

    def test_same_seed_same_shape(self):
        a, b = scene(), scene()
        for s in (a, b):
            s.blob('near', 'leaf', (5, 4, 20), 3, 2, seed=7)
        self.assertEqual(a.shapes[0]['pts'], b.shapes[0]['pts'])
        self.assertEqual(a.ragged((0, 5, 50), (20, 5, 50), 1, 3), b.ragged((0, 5, 50), (20, 5, 50), 1, 3))

    def test_turned_frame(self):
        f = scene().turned((10, 100), 90)
        x, y, z = f(4, 2, 0)                               # 4 ft along a front turned 90 degrees runs away from the camera
        self.assertAlmostEqual(x, 10); self.assertEqual(y, 2); self.assertAlmostEqual(z, 104)

    def test_one_walked_plane(self):
        with self.assertRaises(ValueError): Scene((100, 50), CLASSES, [Plane('a', 5), Plane('b', 9)])
        with self.assertRaises(ValueError): Plane('g', 40, walked=True)


class Pictures(unittest.TestCase):
    def test_render(self):
        from PIL import Image
        s = scene()
        s.fill('sky', 'sky', 'night sky')
        s.part('court')
        s.poly('ground', 'earth', [(-80, 0, 40), (80, 0, 40), (300, 0, 160), (-300, 0, 160)], 'red earth')
        s.part('well')
        s.poly('ground', 'stone', [(-4, 0, 70), (4, 0, 70), (4, 4, 70), (-4, 4, 70)], 'stone well', hatch=True)
        s.poly('ground', 'stone', [(20, 0, 70), (22, 0, 70), (22, 1, 70), (20, 1, 70)], 'bucket', told=False)
        s.tint('ground', 'sky', [(-80, 0, 40), (0, 0, 40), (0, 0, 80), (-80, 0, 80)], 0.5)
        s.part('mist')
        s.blob('mist', 'mist', (100, 6, 60), 10, 4, seed=1)        # off to the right, clear of the well
        s.figure((0, 0, 50))
        with tempfile.TemporaryDirectory() as out:
            s.render(out)
            for f in ('blockout-semantic.png', 'blockout-clean.png', 'blockout-layers.png', 'blockout-values.png', 'scene.json',
                      'paint/ground-drawing.png', 'paint/ground-words.json', 'paint/mist-drawing.png'):
                self.assertTrue(os.path.exists(os.path.join(out, f)), f)
            clean, lay, val = (Image.open(os.path.join(out, f'blockout-{n}.png')) for n in ('clean', 'layers', 'values'))
            self.assertEqual(clean.size, (1024, 256))
            cam = s.cameras['main']
            wx, wy = (round(v) for v in cam.project(0, 2, 70))                # the middle of the well's face
            self.assertEqual(clean.getpixel((wx, wy)), (200, 200, 190)); self.assertEqual(val.getpixel((wx, wy)), 200)
            self.assertEqual(lay.getpixel((wx, wy)), 85)                      # the second of four planes
            self.assertEqual(clean.getpixel((512, 10)), (20, 30, 60))         # sky at the top
            tx, ty = (round(v) for v in cam.project(-40, 0, 55))             # earth under the half-strength wash
            self.assertEqual(clean.getpixel((tx, ty)), (85, 50, 50))
            self.assertEqual(lay.getpixel((tx, ty)), 85)                      # a wash leaves the plane picture alone
            words = [w['word'] for w in get(os.path.join(out, 'paint/ground-words.json'))]
            self.assertEqual(words, ['red earth', 'stone well'])              # the bucket's word is not sent to the painter
            d = get(os.path.join(out, 'scene.json'))
            self.assertEqual([t['part'] for t in d['things']], ['sky', 'court', 'well', 'mist'])
            self.assertTrue(d['things'][3]['soft'])


if __name__ == '__main__':
    unittest.main()
