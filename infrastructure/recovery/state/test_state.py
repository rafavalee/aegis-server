import json, os, runpy, sqlite3, subprocess, tarfile, tempfile, time, unittest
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
        c.executescript('CREATE TABLE samples(ts);INSERT INTO samples VALUES(1)' if name.endswith('room.db') else 'CREATE TABLE shield_v1(id);INSERT INTO shield_v1 VALUES(1)')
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

    NEXUS = ('CREATE TABLE nx_device(id);CREATE TABLE nx_identity(ref);CREATE TABLE nx_event(at);CREATE TABLE nx_source(source,ok);'
             "INSERT INTO nx_device VALUES(1),(2);INSERT INTO nx_identity VALUES('a');INSERT INTO nx_source VALUES('lan',900),('dns',NULL)")

    def verify(self):
        """Exporta, extrai e verifica, como no comando verdadeiro. O certificado de teste é verdadeiro."""
        self.export()
        verify, work = runpy.run_path(str(Path(__file__).with_name('verify-state.py'))), Path(tempfile.mkdtemp(dir=self.out.parent))
        return verify['check'](self.out, work), verify['nexus'](work)

    def good(self, days='30'):
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=t', '-days', days, '-keyout', '/dev/null',
                        '-out', str(self.root / 'etc/aegis-atmosphere/ca.crt')], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def script(self, text):
        c = sqlite3.connect(self.root / 'home/aegis/aegis-deployment/history-new/shield.sqlite')
        c.executescript(text)
        c.close()

    def test_restored_state_is_verified(self):
        self.good()
        (files, databases), nexus = self.verify()
        self.assertEqual((databases, nexus), (2, None))

    def test_the_restored_nexus_is_counted(self):
        self.good()
        self.script(self.NEXUS)
        self.write('var/lib/aegis-nexus/devices.json')
        self.assertEqual(self.verify()[1], (2, 1, 0, 900, True))

    def broken(self, text):
        with self.assertRaisesRegex(RuntimeError, text):
            self.verify()

    def test_empty_files_with_the_right_names_do_not_pass(self):
        # O caso encontrado na revisão externa de 30 de dezembro: quatro ficheiros vazios davam PASS.
        work = self.out.parent / 'vazio'
        names = [*lib['REQUIRED'], 'home/aegis/aegis-deployment/history-new/shield.sqlite']
        with tarfile.open(self.out, 'w:gz') as tar:
            for name in names:
                tar.addfile(tarfile.TarInfo('state/' + name))
        work.mkdir()
        with self.assertRaisesRegex(RuntimeError, 'Vazios'):
            runpy.run_path(str(Path(__file__).with_name('verify-state.py')))['check'](self.out, work)

    def test_wrong_content_is_named(self):
        self.good()
        room, shield = self.root / lib['REQUIRED'][0], self.root / 'home/aegis/aegis-deployment/history-new/shield.sqlite'
        good = room.read_bytes()
        room.write_bytes(b'isto nao e uma base' * 40)
        self.broken('Não é uma base SQLite: room.db')
        room.write_bytes(good)
        c = sqlite3.connect(room); c.execute('DELETE FROM samples'); c.commit(); c.close()
        self.broken('não tem leituras')
        room.write_bytes(good)
        self.script('ALTER TABLE shield_v1 RENAME TO outra')
        self.broken('sem as tabelas: shield_v1')
        self.script('ALTER TABLE outra RENAME TO shield_v1')
        self.write('var/lib/aegis-access/estragada.sqlite')
        self.broken('estragada')

    def test_an_installed_nexus_must_be_in_the_copy(self):
        self.good()
        self.write('var/lib/aegis-nexus/devices.json')
        self.broken('sem as tabelas: nx_device')
        self.script(self.NEXUS + ';DELETE FROM nx_device')
        self.broken('não tem equipamentos')

    def test_certificate_and_active_version_are_checked(self):
        self.broken('Certificado ilegível')
        self.good()
        self.write('etc/mosquitto/atmosphere/mosquitto.conf')
        self.broken('sem listener')


if __name__ == '__main__':
    unittest.main()
