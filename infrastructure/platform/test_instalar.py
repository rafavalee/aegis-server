import json, tempfile, unittest
from pathlib import Path
import check, instalar
from test_check import COMPONENTS, Fake

IDS = lambda modules: [c['id'] for c in instalar.chosen(COMPONENTS, modules)]


class Installer(unittest.TestCase):
    def guide(self, answers=(), have=(), running=(), facts=None, code=0, name='casa.tail00.ts.net'):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.said, self.ran, self.host, answers = [], [], Fake(have, facts, list(running)), iter(answers)

        def run(text):
            self.ran.append(text)
            if not code:  # Um passo que corre bem deixa instalado o que o componente promete.
                c = next(c for c in COMPONENTS if instalar.command(c, dict(ip='192.168.1.9', copias=None), name) == text)
                self.host.have |= {x.split('|')[0] for k in ('commands', 'files', 'secrets', 'units') for x in c.get(k, [])}
                self.host.running += [n + '-1' for n in c.get('containers', [])]
            return code
        return instalar.Guide(self.host, Path(folder.name) / 'c/instalacao.json', lambda t: next(answers), self.said.append, run, lambda: name, lambda: '192.168.1.9')

    def test_choices_bring_what_they_need_and_nothing_private(self):
        self.assertNotIn('nextcloud', IDS([]))
        self.assertFalse({'cherie', 'security', 'fleet'} & set(IDS([i for i, _, _ in instalar.QUESTIONS])))
        chosen = IDS(['nextcloud'])
        self.assertLess(chosen.index('nextcloud'), chosen.index('nextcloud-backup'))
        self.assertLess(chosen.index('docker'), chosen.index('nextcloud'))

    def test_every_step_has_a_command_or_is_manual_on_purpose(self):
        choice = dict(ip='192.168.1.9', copias='/mnt/outro')
        alone = [c['id'] for c in instalar.chosen(COMPONENTS, [i for i, _, _ in instalar.QUESTIONS]) if instalar.command(c, choice, 'casa.tail00.ts.net') is None]
        self.assertEqual(alone, ['tailscale'])
        by = {c['id']: c for c in COMPONENTS}
        self.assertIn('--origin https://casa.tail00.ts.net:8452 --pihole 192.168.1.9', instalar.command(by['dashboard'], choice, 'casa.tail00.ts.net'))
        self.assertIsNone(instalar.command(by['dashboard'], choice, None))
        self.assertTrue(instalar.command(by['immich'], choice, None).endswith('backup /mnt/outro/immich'))

    def test_questions_are_checked_and_saved_without_secrets(self):
        g = self.guide(['n'] * 10 + ['1.2.3; rm', ''])
        choice = g.question()
        self.assertEqual((choice['modulos'], choice['ip']), ([], '192.168.1.9'))
        self.assertEqual(g.load(), choice)
        self.assertEqual(g.path.stat().st_mode & 0o777, 0o600)
        g.path.write_text(json.dumps({**choice, 'modulos': ['outra']}))
        self.assertIsNone(g.load())

    def test_a_whole_installation_runs_in_order_and_resumes(self):
        g = self.guide([''] * 40)
        choice = dict(versao=1, modulos=['drills'], ip='192.168.1.9', copias=None)
        self.host.have |= {'tailscale', 'tailscaled.service'}
        self.assertEqual(g.advance(choice), 0)
        order = [next(i for i, t in enumerate(self.ran) if k in t) for k in ('bases.sh docker', 'bases.sh pihole', 'AEGIS-Install.sh', 'aegis init', 'drills/install.sh')]
        self.assertEqual(order, sorted(order))
        count = len(self.ran)
        self.assertEqual(g.advance(choice), 0)
        self.assertEqual(len(self.ran), count, 'o que está feito não se repete')

    def test_a_failure_stops_there(self):
        g = self.guide([''] * 5, code=7)
        self.assertEqual(g.advance(dict(modulos=[], ip='192.168.1.9', copias=None)), 1)
        self.assertEqual(len(self.ran), 1)
        self.assertIn('código 7', self.said[-1])

    def test_a_manual_step_that_was_not_done_stops(self):
        g = self.guide([''] * 40)
        self.assertEqual(g.advance(dict(modulos=[], ip='192.168.1.9', copias=None)), 1)
        self.assertIn('tailscale', self.said[-1])
        self.assertNotIn('aegis init', ' '.join(self.ran))

    def test_the_wrong_host_is_refused_before_anything(self):
        g = self.guide([], facts=dict(host='outro'))
        self.assertEqual(g.advance(dict(modulos=[], ip='192.168.1.9', copias=None)), 1)
        self.assertEqual(self.ran, [])


if __name__ == '__main__':
    unittest.main()
