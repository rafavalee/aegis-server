import hashlib, json, os, shutil, stat, tempfile, unittest
from pathlib import Path
from unittest import mock
import backup as b

FAKE = '''#!/usr/bin/python3
import os, sys
from pathlib import Path
a, d = sys.argv[1:], Path(os.environ['FAKE'])
with (d / 'log').open('a') as f: f.write(' '.join(a) + '\\n')
if 'ps' in a: print('' if (d / 'parado').exists() else 'abc123')
elif 'pg_dump' in a: print((d / 'dump').read_text(), end='')
elif 'psql' in a:
    q = a[a.index('-Atc') + 1] if '-Atc' in a else None
    if q is None: (d / 'recebido').write_text(sys.stdin.read())
    elif 'count' in q: print(2)
    elif 'encode' in q: print((d / 'linhas').read_text(), end='')
    else: print(1)
'''


@unittest.skipUnless(shutil.which('restic'), 'precisa de restic')
class Immich(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)
        for n in ('home/library/upload/u/aa', 'home/library/thumbs', 'state', 'fake', 'bin'):
            (self.dir / n).mkdir(parents=True)
        self.photo = self.dir / 'home/library/upload/u/aa/foto [1]*.jpg'
        self.photo.write_bytes(b'imagem' * 1000)
        (self.dir / 'home/library/thumbs/t.webp').write_bytes(b'miniatura')
        (self.dir / 'home/compose.yaml').write_text('name: immich\n')
        (self.dir / 'key').write_text('chave-de-teste\n')
        docker = self.dir / 'bin/docker'
        docker.write_text(FAKE)
        docker.chmod(docker.stat().st_mode | stat.S_IXUSR)
        self.fake = self.dir / 'fake'
        (self.fake / 'dump').write_text("SELECT pg_catalog.set_config('search_path', '', false);\n-- PostgreSQL database dump complete\n")
        (self.fake / 'linhas').write_text(hashlib.sha1(self.photo.read_bytes()).hexdigest() + '|/data/upload/u/aa/' + self.photo.name + '\n')
        patch = mock.patch.dict(b.ENV, PATH=f"{self.dir / 'bin'}:{os.environ['PATH']}", FAKE=str(self.fake), HOME=str(self.dir))
        patch.start()
        self.addCleanup(patch.stop)
        wait = mock.patch.object(b.time, 'sleep')
        wait.start()
        self.addCleanup(wait.stop)
        self.job = b.Backup(self.dir / 'home', self.dir / 'key', self.dir / 'state', self.dir / 'repo', reserve=0)

    def test_copy_then_restore_drill(self):
        self.job.copy()
        self.job.copy()
        self.job.drill()
        s = json.loads((self.dir / 'state/estado.json').read_text())
        self.assertEqual((s['fotografias'], s['amostra']), (2, 1))
        self.assertIn('public, pg_catalog', (self.fake / 'recebido').read_text())
        listed = b.output('restic', '--no-cache', '-r', str(self.dir / 'repo'), '--password-file', str(self.dir / 'key'), 'ls', 'latest')
        self.assertIn('foto [1]*.jpg', listed)
        self.assertNotIn('miniatura', listed)
        self.assertNotIn('thumbs', listed)
        self.assertEqual([p.name for p in (self.dir / 'state/atual').iterdir()], ['compose.yaml'], 'a base não fica em claro no disco')
        self.assertIn('--network none', (self.fake / 'log').read_text())
        self.assertTrue((self.fake / 'log').read_text().splitlines()[-1].endswith(' rm -f ' + (self.fake / 'log').read_text().split('--name ')[1].split()[0]))

    def test_a_photo_that_changed_fails_the_drill(self):
        self.job.copy()
        (self.fake / 'linhas').write_text('0' * 40 + '|/data/upload/u/aa/' + self.photo.name + '\n')
        with self.assertRaisesRegex(RuntimeError, '1 de 1'):
            self.job.drill()
        self.assertNotIn('ensaio', json.loads((self.dir / 'state/estado.json').read_text()))

    def test_a_path_outside_the_library_is_refused(self):
        for bad in ('/etc/passwd', '/data/../../etc/passwd'):
            with self.assertRaisesRegex(RuntimeError, 'fora da biblioteca'):
                self.job.verify([('a', bad)], self.dir)

    def test_failures_leave_no_good_state(self):
        (self.fake / 'dump').write_text('cortado')
        with self.assertRaisesRegex(RuntimeError, 'incompleta'):
            self.job.copy()
        (self.fake / 'parado').touch()
        with self.assertRaisesRegex(RuntimeError, 'não está a correr'):
            self.job.copy()
        self.job.reserve = 1 << 60
        with self.assertRaisesRegex(RuntimeError, 'Espaço insuficiente'):
            self.job.copy()
        self.assertFalse((self.dir / 'state/estado.json').exists())


if __name__ == '__main__':
    unittest.main()
