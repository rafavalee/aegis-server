import os, runpy, sqlite3, tarfile, tempfile, time, unittest
from pathlib import Path

lib = runpy.run_path(str(Path(__file__).with_name('export-state.py')))


class State(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / 'root'
        for name in lib['REQUIRED'][1:]:
            self.write(name)
        self.db(lib['REQUIRED'][0])
        self.db('home/aegis/aegis-deployment/history-new/shield.sqlite')
        old = self.db('home/aegis/aegis-deployment/history-old/shield.sqlite')
        os.utime(old, (time.time() - 90000,) * 2)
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

    def names(self):
        with tarfile.open(self.out) as tar:
            return tar.getnames()

    def test_active_history_and_atmosphere_are_included(self):
        self.assertEqual(lib['export'](self.root, self.out), 2)
        names = self.names()
        self.assertIn('state/var/lib/aegis-atmosphere/room.db', names)
        self.assertIn('state/home/aegis/aegis-deployment/history-new/shield.sqlite', names)
        self.assertFalse([n for n in names if 'history-old' in n or n.endswith('-wal')])
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o640)

    def test_missing_required_file_fails_without_output(self):
        (self.root / lib['REQUIRED'][0]).unlink()
        with self.assertRaises(RuntimeError):
            lib['export'](self.root, self.out)
        self.assertFalse(self.out.exists())

    def test_restored_state_is_verified(self):
        verify = runpy.run_path(str(Path(__file__).with_name('verify-state.py')))
        lib['export'](self.root, self.out)
        work = self.out.parent / 'work'
        work.mkdir()
        self.assertEqual(verify['check'](self.out, work)[1], 2)


if __name__ == '__main__':
    unittest.main()
