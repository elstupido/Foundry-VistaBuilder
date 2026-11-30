"""The three cameras, checked by arithmetic. Run: python -m unittest discover tests"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from vistabuilder.blockout import perspective, section, strip


class Perspective(unittest.TestCase):
    def setUp(self):
        # the shrine's camera: focal 4000 px, eye row 1150, eye 14 ft, on 8192 x 2048
        self.near = 4000 * 14 / (2048 - 1150)
        self.cam = perspective(14, self.near, 8192 * self.near / 4000).bind(8192, 2048)

    def test_matches_the_shrine_script(self):
        self.assertAlmostEqual(self.cam.F, 4000, places=6)
        self.assertAlmostEqual(self.cam.eye_row, 1150, places=6)
        # the script's P(X, Y, Z) = (W/2 + F X / Z, EYE + F (EYE_FT - Y) / Z)
        px, py = self.cam.project(10, 6, 100)
        self.assertAlmostEqual(px, 4096 + 4000 * 10 / 100); self.assertAlmostEqual(py, 1150 + 4000 * 8 / 100)

    def test_ground_at_the_bottom_edge_is_near_ft(self):
        self.assertAlmostEqual(self.cam.project(0, 0, self.near)[1], 2048)

    def test_ground_is_the_inverse_of_project(self):
        for x, z in ((0, 70), (-40, 90), (55.5, 300)):
            gx, gz = self.cam.ground(*self.cam.project(x, 0, z))
            self.assertAlmostEqual(gx, x); self.assertAlmostEqual(gz, z)

    def test_a_foot_is_the_scripts_ft(self):            # ft(y) = (y - EYE) / EYE_FT for a thing standing at row y
        row = self.cam.project(0, 0, 80)[1]
        self.assertAlmostEqual(self.cam.px_per_ft(80), (row - 1150) / 14)

    def test_no_ground_above_the_horizon(self):
        with self.assertRaises(ValueError): self.cam.ground(100, 1150)
        with self.assertRaises(ValueError): self.cam.project(0, 0, 0)


class Section(unittest.TestCase):
    def setUp(self):                                     # the waterfall cutout's top: 228 ft wide on 3072 px, 90 ft above
        self.cam = section(228, 90, 0.30).bind(3072, 3314)

    def test_scale_is_flat(self):
        self.assertAlmostEqual(self.cam.px_per_ft(5), 3072 / 228); self.assertAlmostEqual(self.cam.px_per_ft(500), 3072 / 228)

    def test_a_foot_away_is_rise_feet_up(self):
        s = 3072 / 228
        self.assertAlmostEqual(self.cam.project(0, 0, 0)[1], 90 * s)
        self.assertAlmostEqual(self.cam.project(0, 0, 10)[1], 90 * s - 3 * s)
        self.assertAlmostEqual(self.cam.project(0, 10, 0)[1], 90 * s - 10 * s)

    def test_ground_is_the_inverse(self):
        gx, gz = self.cam.ground(*self.cam.project(-30, 0, 44))
        self.assertAlmostEqual(gx, -30); self.assertAlmostEqual(gz, 44)

    def test_edge_on_ground_has_no_depth(self):
        with self.assertRaises(ValueError): section(100, 10, 0).bind(1000, 500).ground(5, 5)


class Strip(unittest.TestCase):
    def setUp(self):                                     # 7680 x 1024, 10 px a foot at the walk line, eye 18.6 ft, walk row 836
        self.cam = strip(768, 18.6, 60, 18.8).bind(7680, 1024)

    def test_rows(self):
        self.assertAlmostEqual(self.cam.walk_row, 836); self.assertAlmostEqual(self.cam.horizon, 650)
        self.assertAlmostEqual(self.cam.project(0, 0, 60)[1], 836)

    def test_x_does_not_converge(self):
        self.assertAlmostEqual(self.cam.project(100, 0, 60)[0], self.cam.project(100, 0, 600)[0])

    def test_far_things_rise_and_shrink(self):
        self.assertAlmostEqual(self.cam.project(0, 0, 120)[1], 650 + 186 / 2)
        self.assertAlmostEqual(self.cam.px_per_ft(120), 5)

    def test_ground_is_the_inverse(self):
        gx, gz = self.cam.ground(*self.cam.project(-200, 0, 95))
        self.assertAlmostEqual(gx, -200); self.assertAlmostEqual(gz, 95)


if __name__ == '__main__':
    unittest.main()
