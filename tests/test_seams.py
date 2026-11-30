"""The config cascade and the seam call, with a made-up adapter. Run: python -m unittest discover tests"""
import json, os, sys, tempfile, textwrap, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from vistabuilder import config, seam
from vistabuilder.config import load, ConfigError, Unfilled


def put(path, text):
    with open(path, 'w') as f:
        f.write(text)


def get(path):
    with open(path) as f:
        return json.load(f)


class Mind(seam.Adapter):
    name, fills = 'mind', ('art_director', 'sign_off', 'reviewer', 'prompt_writer', 'gate', 'matte_planner', 'object_namer')
    said = 'x = 1\n'

    def run(self, jobs):
        for j in jobs:
            for p in j.outputs.values():
                put(p, self.said)
        return [seam.Result(seam.DONE, carry='chat-1', seconds=1) for _ in jobs]


class Brush(seam.Adapter):
    name, fills = 'brush', ('paint_whole', 'paint_windows')
    size = None

    def run(self, jobs):
        from PIL import Image
        for j in jobs:
            with Image.open(j.inputs['drawing']) as im:
                Image.new('RGB', self.size or im.size).save(j.outputs['plate'])
        return [seam.Result(seam.DONE) for _ in jobs]


ADAPTERS = {'mind': Mind, 'brush': Brush}


class Files(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)

    def toml(self, name, text):
        p = os.path.join(self.dir.name, name)
        put(p, textwrap.dedent(text))
        return p

    def cfg(self, user, vista=None):
        return load(self.toml('user.toml', user), self.toml('vista.toml', vista) if vista else None, ADAPTERS)


class Cascade(Files):
    ONLY_CLAUDE = '''
        [defaults]
        intelligence = ["claude"]
        [provider.claude]
        adapter = "mind"
        '''

    def test_one_mind_fills_every_intelligence_seat_but_code_stays_code(self):
        c = self.cfg(self.ONLY_CLAUDE)
        got = {s: c.who(s).provider for s in config.SEATS['intelligence']}
        self.assertEqual(got, {'art_director': 'claude', 'sign_off': 'claude', 'reviewer': 'claude', 'object_namer': 'claude',
                               'prompt_writer': 'code', 'gate': 'code', 'matte_planner': 'code'})
        with self.assertRaises(Unfilled) as e: c.who('paint_whole')
        self.assertIn('paint_whole', str(e.exception)); self.assertIn('[defaults] painter', str(e.exception))

    def test_a_seat_line_beats_code_and_family(self):
        c = self.cfg(self.ONLY_CLAUDE + '''
            [seams]
            prompt_writer = "claude"
            reviewer = "none"
            ''')
        self.assertEqual(c.who('prompt_writer').provider, 'claude'); self.assertEqual(c.who('reviewer').provider, 'none')

    def test_the_vista_file_wins_seat_before_family(self):
        user = self.ONLY_CLAUDE + '''
            [seams]
            art_director = "claude"
            [provider.neon]
            adapter = "mind"
            model = "user's"
            '''
        c = self.cfg(user, '[defaults]\nintelligence = ["neon"]\n')
        self.assertEqual(c.who('art_director').provider, 'claude')       # the user's seat line beats the vista's family
        self.assertEqual(c.who('reviewer').provider, 'neon')             # the vista's family beats the user's family
        c = self.cfg(user, '[seams]\nart_director = { provider = "neon", note = "night" }\n[provider.neon]\nadapter = "mind"\nmodel = "vista\'s"\n')
        f = c.who('art_director')
        self.assertEqual((f.provider, f.options, f.settings['model']), ('neon', {'note': 'night'}, "vista's"))
        self.assertEqual(f.source[1:], ('seams', 'art_director'))

    def test_a_family_list_takes_the_first_that_can(self):
        c = self.cfg('[defaults]\npainter = ["claude", "google"]\n[provider.claude]\nadapter = "mind"\n[provider.google]\nadapter = "brush"\n')
        self.assertEqual(c.who('paint_whole').provider, 'google')
        with self.assertRaises(Unfilled): c.who('upscale')

    def test_files_that_are_refused(self):
        for bad, word in (('[seams]\nproduction = "x"\n', 'nobody calls'), ('[seams]\nart_director = "none"\n', 'only for'),
                          ('[seams]\npaint_whole = "code"\n', 'no code path'), ('[seams]\nwizard = "x"\n', 'not a seat'),
                          ('[seams]\nreviewer = "ghost"\n', 'no [provider.ghost]'), ('[defaults]\ndepth = ["x"]\n', 'not a family'),
                          ('[provider.g]\nadapter = "mind"\napi_key = "abc"\n', 'never written'),
                          ('[provider.g]\nadapter = "nope"\n', 'no such adapter'), ('[colours]\na = 1\n', 'unknown table'),
                          ('[seams]\npaint_whole = "c"\n[provider.c]\nadapter = "mind"\n', 'cannot fill')):
            with self.assertRaises(ConfigError, msg=bad) as e: self.cfg(bad)
            self.assertIn(word, str(e.exception), bad)

    def test_the_table_and_its_warning(self):
        rows, warnings = self.cfg(self.ONLY_CLAUDE).table()
        self.assertEqual(len(rows), 20); self.assertEqual(len(warnings), 1); self.assertIn('both claude', warnings[0])

    def test_the_example_file_is_good(self):
        from vistabuilder.adapters import REGISTRY
        names = ('claude-cli', 'ai-bridge', 'google-image', 'vitmatte', 'marigold', 'seedvr2')
        fake = {n: type(n, (seam.Adapter,), {'name': n, 'fills': config.ALL}) for n in names}
        ex = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'vistabuilder', 'config.example.toml')
        rows, _ = load(ex, None, {**fake, **REGISTRY}).table()
        self.assertEqual(dict(rows)['art_director'].provider, 'neon'); self.assertEqual(dict(rows)['animate'].provider, 'none')


class Call(Files):
    def setUp(self):
        super().setUp()
        self.c = self.cfg('[defaults]\nintelligence = ["m"]\npainter = ["b"]\n[seams]\nreviewer = "none"\n[provider.m]\nadapter = "mind"\n[provider.b]\nadapter = "brush"\n')
        self.p = lambda n: os.path.join(self.dir.name, n)
        for n in ('brief.txt', 'library.txt'):
            put(self.p(n), 'words')
        from PIL import Image
        Image.new('RGB', (64, 16)).save(self.p('drawing.png'))

    def director(self, **k):
        return seam.Job('art_director', {'brief': self.p('brief.txt'), 'library': self.p('library.txt')}, {'blockout': self.p('out/blockout.py')}, **k)

    def test_done_writes_the_output_the_record_and_the_carry(self):
        r, = seam.call(self.c, [self.director(tag='first draw')])
        self.assertEqual((r.state, r.carry, r.provider), ('done', 'chat-1', 'm'))
        rec = get(self.p('out/blockout.py.job.json'))
        self.assertEqual((rec['tag'], rec['state'], rec['adapter'], rec['carry_out']), ('first draw', 'done', 'mind', 'chat-1'))

    def test_the_stage_checks_what_came_back(self):
        Mind.said = 'def broken(:\n'
        self.addCleanup(setattr, Mind, 'said', 'x = 1\n')
        r, = seam.call(self.c, [self.director()])
        self.assertEqual(r.state, 'failed'); self.assertIn('not Python', r.note)
        Brush.size = (32, 16)
        self.addCleanup(setattr, Brush, 'size', None)
        paint = seam.Job('paint_whole', {'drawing': self.p('drawing.png'), 'prompt': self.p('brief.txt')}, {'plate': self.p('plate.png')})
        r, = seam.call(self.c, [paint])
        self.assertEqual(r.state, 'failed'); self.assertIn('same size', r.note)
        Brush.size = None
        self.assertEqual(seam.call(self.c, [paint])[0].state, 'done')

    def test_jobs_of_two_providers_come_back_in_order(self):
        paint = seam.Job('paint_whole', {'drawing': self.p('drawing.png'), 'prompt': self.p('brief.txt')}, {'plate': self.p('plate.png')})
        rs = seam.call(self.c, [paint, self.director(), paint])
        self.assertEqual([r.provider for r in rs], ['b', 'm', 'b'])

    def test_a_seat_switched_off_is_refused_not_run(self):
        from PIL import Image
        r, = seam.call(self.c, [seam.Job('reviewer', {'picture': self.p('drawing.png'), 'brief': self.p('brief.txt')}, {'review': self.p('review.txt')})])
        self.assertEqual(r.state, 'refused'); self.assertFalse(os.path.exists(self.p('review.txt')))

    def test_nothing_runs_when_a_seat_is_unfilled_or_an_input_is_missing(self):
        up = seam.Job('upscale', {'frame': self.p('drawing.png')}, {'frame': self.p('up.png')})
        with self.assertRaises(Unfilled): seam.call(self.c, [self.director(), up])
        self.assertFalse(os.path.exists(self.p('out/blockout.py')))
        with self.assertRaises(ValueError): seam.call(self.c, [seam.Job('art_director', {'brief': self.p('gone.txt'), 'library': self.p('library.txt')}, {'blockout': self.p('o.py')})])

    def test_a_job_must_fit_its_seat(self):
        with self.assertRaises(ValueError): seam.Job('art_director', {'brief': 'b'}, {'blockout': 'o'})
        with self.assertRaises(ValueError): seam.Job('art_director', {'brief': 'b', 'library': 'l', 'camera': 'c'}, {'blockout': 'o'})
        with self.assertRaises(ValueError): seam.Job('production', {}, {})

    def test_dry_runs_nothing(self):
        lines = seam.call(self.c, [self.director(tag='first draw')], dry=True)
        self.assertEqual(len(lines), 1); self.assertIn('first draw', lines[0]); self.assertFalse(os.path.exists(self.p('out/blockout.py')))


if __name__ == '__main__':
    unittest.main()
