import importlib.util, os, shutil, sqlite3, subprocess, sys, tarfile, tempfile, time, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ATMOSPHERE = HERE.parents[1] / 'atmosphere'


def load(path):
    spec = importlib.util.spec_from_file_location(path.stem + '_lab', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


drill = load(HERE / 'atmosphere.py')
TOOLS = all(shutil.which(c, path='/usr/sbin:/usr/bin:/bin') for c in ('openssl', 'mosquitto', 'mosquitto_passwd'))
RESTIC = shutil.which('restic')


@unittest.skipUnless(TOOLS, 'precisa de openssl e mosquitto')
class Drill(unittest.TestCase):
    """Broker verdadeiro, com certificados gerados para o teste."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        new, state = self.work / 'new', self.work / 'state'
        load(ATMOSPHERE / 'provision.py').provision('192.168.50.9', new)
        for name in drill.NEEDED:
            (state / name).parent.mkdir(parents=True, exist_ok=True)
        for name in ('ca.crt', 'reader', 'control'):
            shutil.copy(new / name, state / 'etc/aegis-atmosphere')
        for name in ('mosquitto.conf', 'server.crt', 'server.key', 'passwd', 'acl'):
            shutil.copy(new / name, state / 'etc/mosquitto/atmosphere')
        shutil.copy(new / 'collector.py', state / 'usr/local/lib/aegis-atmosphere.py')
        db = sqlite3.connect(state / 'var/lib/aegis-atmosphere/room.db')
        db.execute('CREATE TABLE samples(ts INTEGER PRIMARY KEY, t REAL, h REAL, adc INTEGER, rssi INTEGER, uptime INTEGER)')
        now = int(time.time())
        db.executemany('INSERT INTO samples VALUES(?,20,50,2000,-60,1)', [(now - 3600 - i * 30,) for i in range(100)])
        db.commit()
        db.close()
        self.state = state

    def result(self):
        return drill.drill(self.work, load=lambda work: self.state)

    def test_restored_certificates_credentials_and_history_work(self):
        r = self.result()
        self.assertEqual([c['name'] for c in r['checks'] if not c['ok']], [])
        self.assertTrue(r['ok'])
        self.assertEqual(r['samples'], 100)
        self.assertTrue(3500 < r['ageSeconds'] < 3700)

    def test_a_copy_without_the_key_or_with_another_password_fails(self):
        reader = self.state / 'etc/aegis-atmosphere/reader'
        reader.write_text('outra\n')
        r = self.result()
        self.assertEqual([c['name'] for c in r['checks'] if not c['ok']], ['Certificado reposto válido e credencial do coletor aceite'])
        (self.state / 'etc/mosquitto/atmosphere/server.key').unlink()
        r = self.result()
        self.assertEqual((r['ok'], r['missing']), (False, ['etc/mosquitto/atmosphere/server.key']))

    @unittest.skipUnless(RESTIC, 'precisa do restic')
    def test_reads_the_newest_encrypted_copy_without_writing_to_it(self):
        source, repo, key = self.work / 'source', self.work / 'repo', self.work / 'key'
        target = source / 'payload/services/state'
        target.mkdir(parents=True)
        key.write_text('ensaio\n')
        run = lambda *a, **k: subprocess.run([RESTIC, '--no-cache', '-r', str(repo), '--password-file', str(key), *a], check=True, stdout=subprocess.DEVNULL, **k)
        run('init')
        for content in ('antigo', None):
            with tarfile.open(target / 'state.tar.gz', 'w:gz') as tar:
                tar.add(self.state if content is None else key, arcname='state')
            run('backup', '--tag', 'infra-daily', 'payload', cwd=source)
            time.sleep(1.1)
        before = sorted((str(p), p.stat().st_mtime_ns) for p in repo.rglob('*'))
        lab = self.work / 'lab'
        lab.mkdir()
        self.assertTrue(drill.drill(lab, load=lambda work: drill.restore(repo, key, work))['ok'])
        self.assertEqual(before, sorted((str(p), p.stat().st_mtime_ns) for p in repo.rglob('*')))


if __name__ == '__main__':
    unittest.main()
