"""The built-in code paths: the seats that need no model (config.CODE_PATH). None is built yet: each is a tool
we already run by hand, still to be brought across."""
from .seam import Adapter


class Code(Adapter):
    name = 'code'
    fills = ('prompt_writer', 'gate', 'matte_planner', 'cut_brightness', 'key_colour', 'encode')

    def run(self, jobs):
        raise NotImplementedError(f'the code path for {jobs[0].seat} is not built yet')
