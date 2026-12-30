import json, tempfile, types, unittest
from pathlib import Path
import example, extension as e


class Extension(unittest.TestCase):
    def test_contract(self):
        r = e.report('UPS', 300, [('ok', 'Bateria'), ('review', 'Velha', 'upsc')], now=5)
        self.assertEqual((r['schema'], r['at'], r['items'][1]['how']), (1, 5, 'upsc'))
        for name, every, items in (('', 300, [('ok', 'a')]), ('a', 5, [('ok', 'a')]), ('a', 300, []), ('a', 300, [('mau', 'a')]), ('a', 300, [('ok', 'a\nb')]), ('a', 300, [('ok', 'x' * 201)])):
            with self.assertRaises(ValueError):
                e.report(name, every, items)

    def test_publish_is_private_and_atomic(self):
        with tempfile.TemporaryDirectory() as d:
            e.publish('ups', e.report('UPS', 300, [('ok', 'a')]), Path(d), group=0)
            self.assertEqual([p.name for p in Path(d).iterdir()], ['ups.json'])
            self.assertEqual((Path(d) / 'ups.json').stat().st_mode & 0o777, 0o640)
            self.assertEqual(json.loads((Path(d) / 'ups.json').read_text())['name'], 'UPS')
            with self.assertRaises(ValueError):
                e.publish('../x', {}, Path(d))

    def test_example(self):
        answer = lambda code, text: lambda *a, **k: types.SimpleNamespace(returncode=code, stdout=text)
        with tempfile.TemporaryDirectory() as d:
            two = 'Inst a [1] (2 Debian-Security:13/stable-security)\nInst b [1] (2 Debian:13)\nConf a\n'
            self.assertIn('2 pacotes por atualizar, 1 de segurança', example.collect(Path(d), answer(0, two))[1][1])
            self.assertEqual([r[0] for r in example.collect(Path(d), answer(1, ''))], ['ok', 'unknown'])
            (Path(d) / 'run').mkdir()
            (Path(d) / 'run/reboot-required').touch()
            self.assertEqual([r[0] for r in example.collect(Path(d), answer(0, ''))], ['review', 'ok'])


if __name__ == '__main__':
    unittest.main()
