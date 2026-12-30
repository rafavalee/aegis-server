import json, os, runpy, sqlite3, tarfile, tempfile, time, unittest
from pathlib import Path

lib = runpy.run_path(str(Path(__file__).with_name('export-state.py')))
KEY = 'a' * 64
ACTIVE = '/home/aegis/aegis-deployment/history-new'


class State(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / 'root'
        for name in lib['REQUIRED'][1:]:
            self.write(name)
        self.db(lib['REQUIRED'][0])
        self.db('home/aegis/aegis-deployment/history-new/shield.sqlite')
        self.db('home/aegis/aegis-deployment/history-old/shield.sqlite')
        (self.root / 'home/aegis/aegis-deployment/state.json').write_text(json.dumps({'active': KEY}))
        self.out = Path(tmp.name) / 'state.tar.gz'

    def write(self, name):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('x')
        return path

    def db(self, name):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        c = sqlite3.connect(path)
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('CREATE TABLE t(x)')
        c.commit()
        c.close()
        return path

    def export(self, find=lambda key: ACTIVE):
        return lib['export'](self.root, self.out, find=find)

    def names(self):
        with tarfile.open(self.out) as tar:
            return tar.getnames()

    def test_active_history_and_atmosphere_are_included(self):
        self.assertEqual(self.export(), 2)
        names = self.names()
        self.assertIn('state/var/lib/aegis-atmosphere/room.db', names)
        self.assertIn('state/home/aegis/aegis-deployment/history-new/shield.sqlite', names)
        self.assertFalse([n for n in names if 'history-old' in n or n.endswith('-wal')])
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o640)

    def test_a_preview_written_later_is_not_the_active_history(self):
        deploy = self.root / 'home/aegis/aegis-deployment'
        now = time.time()
        os.utime(deploy / 'history-new/shield.sqlite', (now - 60,) * 2)
        os.utime(deploy / 'history-old/shield.sqlite', (now,) * 2)
        asked = []
        self.export(lambda key: asked.append(key) or ACTIVE)
        self.assertEqual(asked, [KEY])
        self.assertIn('state/home/aegis/aegis-deployment/history-new/shield.sqlite', self.names())
        self.assertFalse([n for n in self.names() if 'history-old' in n])

    def test_an_unknown_or_silent_active_history_fails_without_output(self):
        def broken(key):
            raise RuntimeError('Docker')
        for find in (broken, lambda key: '/tmp/other', lambda key: ACTIVE + '-gone'):
            with self.assertRaises(RuntimeError):
                self.export(find)
        os.utime(self.root / ACTIVE[1:] / 'shield.sqlite', (time.time() - 7200,) * 2)
        with self.assertRaises(RuntimeError):
            self.export()
        self.assertFalse(self.out.exists())

    def test_missing_required_file_fails_without_output(self):
        (self.root / lib['REQUIRED'][0]).unlink()
        with self.assertRaises(RuntimeError):
            self.export()
        self.assertFalse(self.out.exists())

    def test_restored_state_is_verified(self):
        verify = runpy.run_path(str(Path(__file__).with_name('verify-state.py')))
        self.export()
        work = self.out.parent / 'work'
        work.mkdir()
        self.assertEqual(verify['check'](self.out, work)[1], 2)


if __name__ == '__main__':
    unittest.main()
