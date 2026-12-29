import io, re, unittest
from contextlib import redirect_stdout
from pathlib import Path

script = Path(__file__).with_name('AEGIS-Install.sh').read_text()
source = re.search(r"<<'CLI'\n(.*?)\nCLI\n", script, re.S)[1]


class Health(unittest.TestCase):
    def run_health(self, failing=()):
        cli = {'__name__': 'aegis_cli'}
        exec(compile(source, 'aegis', 'exec'), cli)
        def cmd(*args):
            unit, key = args[2], args[4]
            if unit in failing:
                return key + '=failed'
            return key + ('=success' if key == 'Result' else '=active')
        cli['cmd'] = cmd
        out = io.StringIO()
        with redirect_stdout(out):
            cli['health']()
        return out.getvalue()

    def test_healthy(self):
        self.assertIn('sem avisos', self.run_health())

    def test_failed_backup_is_reported(self):
        out = self.run_health({'aegis-cherie-backup.service'})
        self.assertIn('falhou: aegis-cherie-backup', out)
        self.assertIn('1 avisos', out)


    def test_optional_nexus_collector(self):
        self.assertIn('falhou: aegis-nexus', self.run_health({'aegis-nexus.service'}))
        self.assertIn('sem avisos', self.run_health({'aegis-nexus.timer', 'aegis-nexus.service',
                                                     'aegis-nexus-scan.timer', 'aegis-nexus-scan.service'}))


class Suites(unittest.TestCase):
    def test_every_suite_of_the_revision_runs(self):
        cli = {'__name__': 'aegis_cli'}
        exec(compile(source, 'aegis', 'exec'), cli)
        dashboard = Path(__file__).resolve().parents[2] / 'dashboard'
        self.assertEqual(cli['suites'](dashboard), sorted(p.name for p in dashboard.glob('*.test.mjs')))
        with self.assertRaises(RuntimeError):
            cli['suites'](Path(__file__).parent)


class Cleanup(unittest.TestCase):
    def test_vanished_container_does_not_stop_cleanup(self):
        cli = {'__name__': 'aegis_cli'}
        exec(compile(source, 'aegis', 'exec'), cli)
        def docker(*args):
            if args[-1] == 'gone':
                raise cli['sp'].CalledProcessError(1, 'docker')
            return 'sha256:' + args[-1]
        cli['docker'] = docker
        self.assertEqual(cli['images_in_use'](['a', 'gone', 'b']), {'sha256:a', 'sha256:b'})


if __name__ == '__main__':
    unittest.main()
