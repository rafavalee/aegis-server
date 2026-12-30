import contextlib, importlib.util, io, json, tempfile, unittest
from pathlib import Path
import publish

spec = importlib.util.spec_from_file_location('ensaio_completo', Path(__file__).with_name('ensaio.py'))
drill = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drill)


class Rehearsal(unittest.TestCase):
    def run_with(self, **parts):
        now = iter(range(1798700000, 1798800000, 5))
        # Estes testes provocam falhas. Escritas no terminal, pareciam verdadeiras.
        with contextlib.redirect_stdout(io.StringIO()):
            return drill.rehearse(list(parts.items()), lambda: next(now))

    def test_one_failure_does_not_stop_the_others(self):
        def broken():
            raise RuntimeError('Sem cópias')
        d = self.run_with(nextcloud=lambda: (True, 1798690000), cherie=broken, immich=lambda: (False, 1798690000), atmosphere=lambda: (True, 1798690000))
        self.assertEqual((d['result'], [t['result'] for t in d['tests'].values()]), ('failed', ['passed', 'failed', 'failed', 'passed']))
        self.assertIsNone(d['tests']['cherie']['ageSecondsAtStart'])

    def test_the_dashboard_summary_reads_the_record(self):
        good = lambda: (True, 1798690000)
        d = self.run_with(nextcloud=good, cherie=good, immich=good, atmosphere=good)
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / '20261230T221500Z-0a1b2c3d.json').write_text(json.dumps(d))
            run = publish.history(Path(folder))[0]
        self.assertEqual((run['state'], len(run['tests']), {t['state'] for t in run['tests']}), ('passed', 4, {'passed'}))

    def test_optional_parts_only_when_installed(self):
        self.assertEqual([n for n, _ in drill.plan(lambda p: False)], ['nextcloud', 'cherie'])
        self.assertEqual(len(drill.plan(lambda p: True)), 4)

    def test_restic_times(self):
        self.assertEqual(drill.moment('2026-12-30T03:00:09.123456789Z'), drill.moment('2026-12-30T04:00:09.1+01:00'))


if __name__ == '__main__':
    unittest.main()
