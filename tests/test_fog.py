"""The fog: a vista's fog.toml in feet becomes the module's fog flags in pixels."""
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from vistabuilder import fog
from vistabuilder.stages import flags as flags_stage

# the Coca Fields' scene, as far as the fog needs it
SCENE = {'plate': {'width': 8192, 'height': 2048},
         'tokens': {'nearest': {'elevation': 0, 'y': 1928, 'scale': 1}, 'farthest': {'elevation': -72.0, 'y': 608, 'scale': 0.4545},
                    'distancePixels': 73.33},
         'dimensions': {'canvas': {'width': 8192, 'height': 2048}, 'view': {'width': 3641, 'height': 2048}, 'initial': {'x': 4096, 'y': 1024}},
         'cameras': {'main': {'kind': 'perspective', 'eye_ft': 18, 'near_ft': 55, 'width_ft': 102.4}}}


class Block(unittest.TestCase):
    def test_feet_become_the_modules_pixels(self):
        b = fog.block(SCENE, {'reveal_ft': 14, 'feather_ft': 3})
        self.assertEqual((b['radius'], b['feather']), (1027, 220))                 # 14 and 3 ft at 73.33 px a foot
        self.assertEqual(b['spans'], [[4096 - 1027, 4096 + 1027]])                 # uncovered round the opening view
        self.assertEqual((b['gmAlpha'], b['animateFog']), (0.5, True))
        self.assertEqual(b['mode'], 'shared')                                      # Foundry's Exploration Mode, set by the scene builder
        self.assertEqual(fog.block(SCENE, {'mode': 'individual'})['mode'], 'individual')
        with self.assertRaisesRegex(ValueError, 'fog = false'):
            fog.block(SCENE, {'mode': 'none'})
        self.assertNotIn('revealers', b)                                           # left out: every token a player owns
        self.assertEqual(b['fadeMs'], 1500)                                        # left out: 1.5 s
        self.assertEqual(fog.block(SCENE, {'fade_s': 2.5})['fadeMs'], 2500)
        self.assertEqual(fog.block(SCENE, {'fade_s': 0})['fadeMs'], 0)             # opens at once

    def test_nothing_said_is_the_coca_fields_fog(self):
        b = fog.block(SCENE, {})
        self.assertEqual((b['radius'], b['feather'], b['fadeMs']), (1027, 220, 1500))        # 14 ft, 3 ft, 1.5 s

    def test_where_the_party_enters(self):
        self.assertEqual(fog.block(SCENE, {'reveal_ft': 14, 'enter': 'left'})['spans'], [[794, 2848]])     # the leftmost view's middle
        self.assertEqual(fog.block(SCENE, {'reveal_ft': 14, 'enter': 'right'})['spans'], [[5344, 7398]])
        self.assertEqual(fog.block(SCENE, {'reveal_ft': 14, 'enter': 5})['spans'], [[0, 1394]])            # kept on the plate
        with self.assertRaisesRegex(ValueError, 'off the plate'):
            fog.block(SCENE, {'enter': 500})
        with self.assertRaises(ValueError):
            fog.block(SCENE, {'enter': 'north'})

    def test_the_look_and_the_revealers_take_the_modules_names(self):
        b = fog.block(SCENE, {'revealers': ['Nabu Nabu'], 'gm_alpha': 0.3, 'animate': False, 'vignette': [0.1, 0.2, 0.3],
                              'pattern': 'a/p.webp', 'grunge': 'a/g.webp', 'grunge_power': 0.4})
        self.assertEqual(b['revealers'], ['Nabu Nabu'])
        self.assertEqual((b['gmAlpha'], b['animateFog'], b['vignetteColor'], b['seamless'], b['grunge'], b['grungePower']),
                         (0.3, False, [0.1, 0.2, 0.3], 'a/p.webp', 'a/g.webp', 0.4))
        with self.assertRaises(ValueError):
            fog.block(SCENE, {'revealers': []})
        with self.assertRaises(ValueError):
            fog.block(SCENE, {'reveal_ft': 0})


class Stage(unittest.TestCase):
    def vista(self, d, fog_text=None, far_y=608):
        os.makedirs(os.path.join(d, 'blockout', 'draw-01'))
        with open(os.path.join(d, 'blockout', 'draw-01', 'scene.json'), 'w') as f:
            json.dump(SCENE, f)
        if fog_text is not None:
            with open(os.path.join(d, 'fog.toml'), 'w') as f:
                f.write(fog_text)
        tokens = json.loads(json.dumps(SCENE['tokens'])); tokens['farthest']['y'] = far_y
        path = os.path.join(d, 'sprites.json')
        with open(path, 'w') as f:
            json.dump({'spritesheets': [], 'sprites': {}, 'tokens': tokens, 'dimensions': SCENE['dimensions'], 'fog': {'old': 1}}, f)
        return path

    def read(self, path):
        with open(path) as f:
            return json.load(f)

    def test_fog_goes_into_the_flags(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d, 'reveal_ft = 14\nfeather_ft = 3\n')
            self.assertEqual(flags_stage.build(d, path), 0)
            self.assertEqual(self.read(path)['fog']['radius'], 1027)

    def test_no_fog_file_still_fog(self):                       # his rule: fog unless the user asks for none
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d)
            flags_stage.build(d, path)
            self.assertEqual(self.read(path)['fog'], fog.block(SCENE, {}))

    def test_asking_for_none(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d, 'fog = false\n')
            flags_stage.build(d, path)
            self.assertNotIn('fog', self.read(path))

    def test_a_file_changes_only_what_it_names(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d, 'reveal_ft = 20\n')
            flags_stage.build(d, path)
            self.assertEqual((self.read(path)['fog']['radius'], self.read(path)['fog']['feather']), (1467, 220))

    def test_an_unknown_key_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d, 'radius = 500\n')
            with self.assertRaisesRegex(ValueError, 'unknown key radius'):
                flags_stage.build(d, path)

    def test_a_wrong_band_is_refused_at_the_last_door(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.vista(d, far_y=1208)
            with self.assertRaisesRegex(ValueError, 'horizon'):
                flags_stage.build(d, path)


if __name__ == '__main__':
    unittest.main()
