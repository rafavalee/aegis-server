import contextlib, io, json, sqlite3, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace

import contas, mfa

PW = 'uma frase de teste longa'


class Contas(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.db = Path(self.dir.name, 'shield.sqlite')

    def run_cli(self, *args, answers=('n',), hidden=(PW, PW)):
        answers, hidden, out = iter(answers), iter(hidden), io.StringIO()
        with contextlib.redirect_stdout(out):
            contas.main(['contas.py', *args], self.db, lambda _: next(hidden), lambda _: next(answers))
        return out.getvalue()

    def rows(self):
        with contextlib.closing(sqlite3.connect(self.db)) as db:
            return db.execute('SELECT name,password,secret,areas FROM ac_user').fetchall()

    def test_profiles_expand_to_known_areas(self):
        for name, areas in contas.PROFILES.items():
            self.assertEqual(contas.areas(name.upper()), areas)
        self.assertNotIn('pihole', contas.PROFILES['tecnico'])
        with self.assertRaises(RuntimeError):
            contas.areas('familiar,core')

    def test_create_list_change_and_remove(self):
        self.assertIn('Só existe', self.run_cli('listar'))
        self.assertIn('Atenção: a área link', self.run_cli('criar', 'Ana', 'link,atmosphere'))
        name, stored, secret, areas = self.rows()[0]
        self.assertEqual((name, secret, areas), ('ana', None, 'atmosphere,link'))
        self.assertRegex(stored, mfa.RECORD)
        self.assertNotIn(PW, self.run_cli('listar'))
        self.run_cli('areas', 'ana', 'core')
        self.run_cli('palavra-passe', 'ana')
        self.assertNotEqual(self.rows()[0][1], stored)
        self.run_cli('remover', 'ana')
        self.assertEqual(self.rows(), [])

    def test_bad_input_changes_nothing(self):
        for args, kw in ((('criar', 'ana', 'vault'), {}), (('criar', '1a', 'core'), {}), (('criar', 'ana', 'core'), dict(hidden=('curta', 'curta'))),
                         (('criar', 'ana', 'core'), dict(hidden=(PW, PW + 'x'))), (('remover', 'ana'), {}), (('criar', 'ana'), {})):
            with self.assertRaises(RuntimeError):
                self.run_cli(*args, **kw)
        self.run_cli('listar')
        self.assertEqual(self.rows(), [])

    def test_wrong_code_does_not_create_the_account(self):
        with self.assertRaisesRegex(RuntimeError, 'Código errado'):
            self.run_cli('criar', 'ana', 'core', answers=('s', '12'))
        self.run_cli('listar')
        self.assertEqual(self.rows(), [])

    def test_database_comes_from_the_active_version(self):
        state = Path(self.dir.name, 'state.json')
        state.write_text(json.dumps(dict(active='a' * 64)))
        self.db.touch()
        mounts = json.dumps([dict(Destination='/history', Source=self.dir.name)]).encode()
        ok = lambda args, **_: SimpleNamespace(returncode=0, stdout=mounts)
        self.assertEqual(contas.database(state, ok), self.db)
        with self.assertRaisesRegex(RuntimeError, 'não suporta'):
            contas.database(state, lambda args, **_: SimpleNamespace(returncode=1))


if __name__ == '__main__':
    unittest.main()
