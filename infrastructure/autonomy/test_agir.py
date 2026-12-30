import json, os, sqlite3, tempfile, types, unittest
from pathlib import Path
import agir

NOW = 1_800_000_000
KEY = 'a' * 64


class World:
    """Docker e systemd falsos. Mudam de estado como os verdadeiros."""
    def __init__(self, history):
        self.history, self.calls, self.started, self.key, self.count, self.recovers = history, [], 1, 'id1', 0, True

    def __call__(self, *a, timeout=0):
        a = [x for x in a if not x.startswith('--host')]
        out, code = '', 0
        if a[:3] == ['docker', 'container', 'inspect'] and '--format' in a:
            out = json.dumps([dict(Destination='/history', Source=str(self.history))])
        elif a[:3] == ['docker', 'container', 'inspect']:
            out = json.dumps([dict(Id=self.key, State=dict(Status='running' if self.recovers else 'restarting', StartedAt=self.started, Health=dict(Status='healthy')), RestartCount=self.count)])
        else:
            self.calls.append(a)
            if a[:2] == ['docker', 'restart']:
                self.started += 1
            if a[:2] == ['systemctl', 'show']:
                out = 'active'
            if 'status' in a:
                out = 'Pi-hole blocking is enabled'
        return types.SimpleNamespace(returncode=code, stdout=out)


class Agir(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.d = Path(tmp.name)
        (self.d / 'state.json').write_text(json.dumps(dict(active=KEY)))
        self.db = sqlite3.connect(self.d / 'shield.sqlite')
        self.addCleanup(self.db.close)
        self.db.executescript('CREATE TABLE shield_v1(id,body);CREATE TABLE au_log(id INTEGER PRIMARY KEY,at,rule,uid,title,verdict,reason,action,ended)')
        self.world, self.t = World(self.d), NOW
        self.e = agir.Executor(self.d / 'permitido.json', self.d, self.d, self.world, lambda: self.t, lambda s: None, os.getuid())
        self.permit(site=['loja-1'], collector='aegis-nexus.timer', dns='pihole-1')
        self.propose('site', 'u1', 'sudo docker restart loja-1')

    def permit(self, **rules):
        (self.d / 'permitido.json').write_text(json.dumps(rules))
        (self.d / 'permitido.json').chmod(0o600)

    def propose(self, rule, uid, action, state='active'):
        self.db.execute("INSERT INTO au_log(at,rule,uid,title,verdict,reason,action) VALUES (?,?,?,?,'faria','',?)", (NOW, rule, uid, 'Falha ' + uid, action))
        rows = [dict(uid=r[0], state=state) for r in self.db.execute('SELECT uid FROM au_log')]
        self.db.execute('DELETE FROM shield_v1')
        self.db.execute('INSERT INTO shield_v1 VALUES (1,?)', (json.dumps(dict(rows=rows, latest=dict(dns=NOW - 30))),))
        self.db.commit()

    def results(self):
        return [r['result'] for r in self.e.log()]

    def test_approved_by_name_restarts_once_and_is_confirmed(self):
        self.assertTrue(self.e.execute('site', lambda _: 'loja-1'))
        self.assertEqual(self.world.calls, [['docker', 'restart', '--time', '30', 'loja-1']])
        self.assertEqual(self.results(), ['iniciado', 'recuperado'])

    def test_anything_but_the_exact_name_does_nothing(self):
        for answer in ('', 's', 'sim', 'loja', 'LOJA-1'):
            self.assertIsNone(self.e.execute('site', lambda _: answer))
        self.assertEqual((self.world.calls, self.results()), ([], []))

    def test_the_command_in_the_proposal_is_never_run(self):
        self.db.execute("UPDATE au_log SET action='sudo rm -rf / ; docker restart loja-1'")
        self.db.commit()
        self.e.execute('site', lambda _: 'loja-1')
        self.assertEqual(self.world.calls, [['docker', 'restart', '--time', '30', 'loja-1']])
        self.db.execute("UPDATE au_log SET action='sudo docker restart outra-1'")
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, 'não está autorizado'):
            self.e.execute('site', lambda _: 'outra-1')

    def test_databases_and_the_dashboard_can_never_be_listed(self):
        for name in ('nextcloud-db-1', 'immich-database-1', 'x_postgres_1', 'aegis-release-2026', 'redis', 'a b', '--all', '../x'):
            self.permit(site=[name])
            with self.assertRaises(RuntimeError, msg=name):
                self.e.allowed()
        self.permit(collector='ssh.service')
        with self.assertRaises(RuntimeError):
            self.e.allowed()
        self.permit(outra='x')
        with self.assertRaises(RuntimeError):
            self.e.allowed()

    def test_the_list_must_not_be_writable_by_others(self):
        (self.d / 'permitido.json').chmod(0o666)
        with self.assertRaisesRegex(RuntimeError, 'só root'):
            self.e.allowed()
        (self.d / 'permitido.json').unlink()
        with self.assertRaises(FileNotFoundError):
            self.e.allowed()

    def test_no_permission_no_action(self):
        self.permit()
        with self.assertRaisesRegex(RuntimeError, 'não está autorizada'):
            self.e.execute('site', lambda _: 'loja-1')

    def test_stops_when_the_incident_ended_or_the_dashboard_is_old(self):
        def late(_):
            self.db.execute('UPDATE au_log SET ended=1')
            self.db.commit()
            return 'loja-1'
        with self.assertRaisesRegex(RuntimeError, 'entretanto'):
            self.e.execute('site', late)
        self.assertEqual(self.world.calls, [])
        self.t = NOW + 3600
        with self.assertRaisesRegex(RuntimeError, '15 minutos'):
            self.e.proposals()

    def test_a_container_that_does_not_stay_up_is_a_failure_and_attempts_are_limited(self):
        self.world.recovers = False
        for _ in range(2):
            self.assertFalse(self.e.execute('site', lambda _: 'loja-1'))
        with self.assertRaisesRegex(RuntimeError, '2 tentativas'):
            self.e.execute('site', lambda _: 'loja-1')
        self.assertEqual(self.results(), ['iniciado', 'falhou'] * 2)

    def test_two_sites_down_is_left_to_a_person(self):
        self.propose('site', 'u2', 'sudo docker restart loja-1')
        with self.assertRaisesRegex(RuntimeError, 'mais do que uma'):
            self.e.execute('site', lambda _: 'loja-1')

    def test_the_dashboard_gets_a_summary_it_can_only_read(self):
        self.e.public = self.d / 'recuperacoes.json'
        self.assertTrue(self.e.execute('site', lambda _: 'loja-1'))
        self.assertEqual(json.loads(self.e.public.read_text()), dict(schema=1, items=[dict(at=NOW, target='loja-1', incident='Falha u1', result='recuperado', seconds=0)]))
        self.assertEqual(self.e.public.stat().st_mode & 0o777, 0o640)
        self.e.note(rule='site', target='loja-1', incident='x', result='iniciado')
        self.assertEqual(json.loads(self.e.public.read_text())['items'][-1]['result'], 'incompleto')
        self.e.public = self.d / 'nao-existe' / 'x.json'
        self.e.publish()

    def test_units_and_pihole(self):
        self.propose('collector', 'u3', 'sudo systemctl restart aegis-nexus.timer')
        self.propose('dns', 'u4', 'sudo docker exec pihole-1 pihole enable')
        self.assertTrue(self.e.execute('collector', lambda _: 'aegis-nexus.timer'))
        self.assertTrue(self.e.execute('dns', lambda _: 'pihole-1'))
        self.assertIn(['systemctl', 'restart', 'aegis-nexus.timer'], self.world.calls)


if __name__ == '__main__':
    unittest.main()
