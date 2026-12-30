import json, subprocess, tempfile, types, unittest
from pathlib import Path
import agent, collect


class Fleet(unittest.TestCase):
    def test_agent_reads_this_machine_and_takes_no_orders(self):
        v = agent.collect(0.2)
        self.assertEqual(v['schema'], 1)
        self.assertGreater(v['memory']['total'], v['memory']['used'])
        self.assertTrue(v['cpu'] is None or 0 <= v['cpu'] <= 100)
        json.dumps(v, allow_nan=False)
        self.assertNotIn('sys.argv', Path(agent.__file__).read_text())
        self.assertNotIn('SSH_ORIGINAL_COMMAND', Path(agent.__file__).read_text())

    def test_usage(self):
        self.assertEqual(agent.usage('cpu 0 0 0 0 0 0 0 0', 'cpu 25 0 0 75 0 0 0 0'), 25.0)
        self.assertIsNone(agent.usage('cpu 1 0 0 0 0 0 0 0', 'cpu 1 0 0 0 0 0 0 0'))
        self.assertIsNone(agent.memory(''))

    def test_list_is_strict(self):
        good = dict(name='pc-1', address='192.0.2.5', port=22)
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'm'
            p.write_text(json.dumps([good]))
            self.assertEqual(collect.machines(p), [good])
            for bad in ({**good, 'address': '-oProxyCommand=x'}, {**good, 'address': 'a b'}, {**good, 'port': True}, {**good, 'port': 0}, {**good, 'name': '../x'}, {**good, 'extra': 1}):
                p.write_text(json.dumps([bad]))
                with self.assertRaises(ValueError, msg=str(bad)):
                    collect.machines(p)
            p.write_text(json.dumps([good, good]))
            with self.assertRaises(ValueError):
                collect.machines(p)

    def test_failures_are_named_and_never_look_healthy(self):
        m = dict(name='pc', address='192.0.2.5', port=22)
        reply = lambda code=0, out=b'', err=b'': lambda *a, **k: types.SimpleNamespace(returncode=code, stdout=out, stderr=err)
        why = lambda run: collect.ask(m, Path('/x'), run)['error']
        self.assertEqual(why(reply(255, err=b'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!')), 'A identidade da máquina mudou')
        self.assertEqual(why(reply(255, err=b'Permission denied (publickey).')), 'Chave recusada')
        self.assertEqual(why(reply(255)), 'Sem ligação')
        for bad in (b'x', b'[]', b'{"schema":2}', b' ' * 20000):
            self.assertEqual(why(reply(out=bad)), 'Resposta inválida')
        self.assertIsNone(why(reply(out=b'{"schema":1}')))

        def slow(*a, **k):
            raise subprocess.TimeoutExpired('ssh', 25)
        self.assertEqual(why(slow), 'Sem ligação')


if __name__ == '__main__':
    unittest.main()
