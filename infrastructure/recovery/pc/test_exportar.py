import contextlib, hashlib, io, shutil, subprocess, tarfile, tempfile, unittest
from pathlib import Path
import exportar as e


@unittest.skipUnless(shutil.which('restic', path=e.PATHS), 'precisa de restic')
class Export(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.source, self.keys, self.state = (self.base / n for n in ('nc', 'keys', 'state'))
        self.source.mkdir()
        self.keys.mkdir()
        self.copy('nextcloud-20261230T051500Z-aaaaaaaa', b'segredo da base')
        self.reserve, e.RESERVE = e.RESERVE, 0
        self.addCleanup(setattr, e, 'RESERVE', self.reserve)

    def copy(self, name, sql):
        folder = self.source / name
        folder.mkdir()
        (folder / 'database.sql').write_bytes(sql)
        (folder / 'html.tar').write_bytes(b'ficheiros')
        (folder / 'SHA256SUMS').write_text(''.join(f'{hashlib.sha256((folder / n).read_bytes()).hexdigest()}  {n}\n' for n in ('database.sql', 'html.tar')))
        return folder

    def export(self, **more):
        with contextlib.redirect_stdout(io.StringIO()) as said:
            return e.export(self.source, self.keys, self.state, **more), said.getvalue()

    def test_the_pc_gets_only_encrypted_data_that_can_be_restored(self):
        problems, said = self.export()
        out = self.state / 'para-o-pc'
        key = (self.keys / 'nextcloud-pc.key').read_text().strip()
        self.assertEqual(problems, [])
        self.assertNotIn(key, said)
        data = (out / 'nextcloud.tar').read_bytes()
        self.assertNotIn(b'segredo da base', data)
        self.assertEqual((out / 'SHA256SUMS').read_text(), f'{hashlib.sha256(data).hexdigest()}  nextcloud.tar\n')
        lab = self.base / 'pc'
        with tarfile.open(out / 'nextcloud.tar') as tar:
            tar.extractall(lab, filter='data')
        subprocess.run([shutil.which('restic', path=e.PATHS), '--no-cache', '-q', '-r', str(lab / 'nextcloud'), '--password-file', str(self.keys / 'nextcloud-pc.key'), 'restore', 'latest', '--target', str(lab / 'reposto')], check=True)
        self.assertEqual(next((lab / 'reposto').rglob('database.sql')).read_bytes(), b'segredo da base')
        self.assertTrue((self.source / 'nextcloud-20261230T051500Z-aaaaaaaa/database.sql').is_file())

    def test_a_damaged_copy_keeps_the_previous_set(self):
        self.export()
        before = (self.state / 'para-o-pc/SHA256SUMS').read_text()
        (self.copy('nextcloud-20261231T051500Z-bbbbbbbb', b'x') / 'html.tar').write_bytes(b'estragado')
        problems, said = self.export()
        self.assertEqual((problems, (self.state / 'para-o-pc/SHA256SUMS').read_text()), (['nextcloud'], before))
        self.assertIn('não está intacta', said)

    def test_too_big_is_refused(self):
        limit, e.MAX = e.MAX, 10
        self.addCleanup(setattr, e, 'MAX', limit)
        self.assertEqual(self.export()[0], ['nextcloud'])


if __name__ == '__main__':
    unittest.main()
