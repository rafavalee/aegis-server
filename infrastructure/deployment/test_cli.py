import contextlib, io, json, re, sqlite3, tempfile, unittest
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


class Verify(unittest.TestCase):
    good = dict(running=True, oom=False, restarts=0, streak=0, failed=0, samples=20, dns=30, errors=0, incidents=[])

    def load(self):
        cli = {'__name__': 'aegis_cli'}
        exec(compile(source, 'aegis', 'exec'), cli)
        return cli

    def test_only_real_failures_recommend_a_rollback(self):
        decide = self.load()['verdict']
        self.assertEqual(decide(self.good)[0], 'MANTER')
        for bad in (dict(running=False), dict(oom=True), dict(restarts=1), dict(streak=3, failed=3)):
            self.assertEqual(decide({**self.good, **bad})[0], 'REPOR', bad)
        for doubt in (dict(failed=1, streak=1), dict(dns=None), dict(dns=999), dict(errors=2), dict(incidents=['edge.http0'])):
            self.assertEqual(decide({**self.good, **doubt})[0], 'REVER', doubt)

    def run_verify(self, probes, rows=(), log=b''):
        cli, now, clock = self.load(), 1_800_000_000, [0.0]
        container = dict(Name='/aegis-release-x', RestartCount=0,
                         State=dict(StartedAt='2027-01-15T07:50:00.123456789Z', Running=True, OOMKilled=False))
        class Time:
            monotonic = staticmethod(lambda: clock[0])
            time = staticmethod(lambda: now)
            sleep = staticmethod(lambda s: clock.__setitem__(0, clock[0] + s))
            strptime = staticmethod(__import__('time').strptime)
        answers = iter(probes)
        calls = []
        class Run:
            PIPE = STDOUT = None
            CalledProcessError = RuntimeError
            @staticmethod
            def run(args, **_):
                calls.append(args)
                return type('R', (), dict(stdout=log))
        cli.update(time=Time, get=lambda k: container, inspect=lambda k: container, probe=lambda p: next(answers, True),
                   ledger=lambda c: dict(latest=dict(dns=now - 20), rows=list(rows)), sp=Run, event=lambda *a: None)
        out = io.StringIO()
        with redirect_stdout(out):
            code = cli['verify'](dict(active='a', previous='b'), 1)
        return code, out.getvalue(), calls

    def test_observes_and_never_changes_anything(self):
        code, out, calls = self.run_verify([])
        self.assertEqual(code, 0)
        self.assertIn('5 verificações, 0 falhadas', out)
        self.assertEqual([c[4] for c in calls], ['logs'])

    def test_repeated_failures_stop_early(self):
        code, out, _ = self.run_verify([False] * 9)
        self.assertEqual(code, 4)
        self.assertIn('3 verificações, 3 falhadas', out)
        self.assertIn('aegis rollback --confirm', out)

    def test_new_incident_asks_for_review_without_names(self):
        rows = [dict(id='docker.socket.nome-privado', state='active', first=1_800_000_000),
                dict(id='edge.http0', state='active', first=1_000)]
        code, out, _ = self.run_verify([], rows)
        self.assertEqual(code, 3)
        self.assertIn('docker.socket.', out)
        self.assertNotIn('nome-privado', out)
        self.assertNotIn('edge.http0', out)


class Init(unittest.TestCase):
    """Primeira instalação num servidor sem nada, com o Docker simulado."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.home = Path(self.dir.name)
        self.cli = cli = {'__name__': 'aegis_cli'}
        exec(compile(source, 'aegis', 'exec'), cli)
        root = self.home / 'aegis-deployment'
        root.mkdir()
        self.calls, self.fail = [], False
        def docker(*args):
            self.calls.append(args)
            return 'a' * 64 if args[0] == 'create' else ''
        def ready(*_):
            if self.fail:
                raise RuntimeError('sem DNS')
        cli.update(H=self.home, R=root, S=root / 'state.json', docker=docker, managed=lambda: [], free=lambda p: None, build=lambda b, r: 'sha256:x',
                   ready=ready, start=lambda k: None, stop=lambda k: True, diagnostic=lambda k: None, event=lambda *a: None,
                   get=lambda k: dict(Name='/aegis-release-x'), cmd=lambda *a: self.calls.append(a) or '')
        answers = iter(['frase de teste longa', 'frase de teste longa', 'chave-pihole'])
        cli['getpass'] = type('G', (), dict(getpass=staticmethod(lambda _: next(answers))))
        paths = cli['sources']
        def local(conf):
            out = paths(conf)
            for k in ('/edge', '/shield', '/perimeter'):
                out[k] = self.home / k[1:]
                out[k].mkdir(exist_ok=True)
            return out
        cli['sources'] = local

    def run_init(self, **kw):
        with redirect_stdout(io.StringIO()) as out:
            self.cli['init'](*{**dict(ref='HEAD', origin='https://x.ts.net:8452', pihole='192.0.2.1', history=None), **kw}.values())
        return out.getvalue()

    def test_creates_the_first_version_with_every_mount(self):
        self.run_init()
        create = next(c for c in self.calls if c[0] == 'create')
        mounted = {p.split(',')[2][4:] for p in create if p.startswith('type=bind')}
        self.assertEqual(mounted, self.cli['RO'] | {'/history'})
        self.assertTrue(all(p.endswith(',readonly') for p in create if p.startswith('type=bind') and 'dst=/history' not in p))
        self.assertEqual(json.loads(self.cli['S'].read_text()), dict(active='a' * 64, previous=None))
        conf = self.home / '.config/aegis'
        self.assertRegex((conf / 'aegis.hash').read_text(), '^[0-9a-f]{32}:[0-9a-f]{64}$')
        self.assertTrue(all(f.stat().st_mode & 0o077 == 0 for f in conf.iterdir()))
        self.assertNotIn('frase de teste', str(self.calls))

    def test_restores_the_history_of_a_backup(self):
        old = self.home / 'antigo'
        old.mkdir()
        for name, table in (('shield.sqlite', 'shield_v1'), ('host.sqlite', 'host_samples')):
            with contextlib.closing(sqlite3.connect(old / name)) as db, db:
                db.execute(f'CREATE TABLE {table}(id)')
        self.assertIn('Histórico restaurado', self.run_init(history=str(old)))
        self.assertEqual(len(list(self.cli['R'].glob('history-*/*.sqlite'))), 2)

    def test_failure_leaves_nothing_active_and_bad_input_does_nothing(self):
        self.fail = True
        with self.assertRaisesRegex(RuntimeError, 'sem DNS'):
            self.run_init()
        self.assertIn(('rm', 'a' * 64), self.calls)
        self.assertFalse(self.cli['S'].exists())
        self.calls.clear()
        for bad in (dict(origin='http://x:8452'), dict(origin=None), dict(pihole='nome'), dict(history=str(self.home))):
            with self.assertRaises(RuntimeError):
                self.run_init(**bad)
        self.assertFalse([c for c in self.calls if c[0] == 'create'])

    def test_refuses_an_existing_installation(self):
        self.cli['S'].write_text('{}')
        with self.assertRaisesRegex(RuntimeError, 'Já existe'):
            self.run_init()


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
