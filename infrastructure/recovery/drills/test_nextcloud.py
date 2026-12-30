import importlib.util, io, tarfile, tempfile, unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('ensaio_nextcloud', Path(__file__).with_name('nextcloud.py'))
drill = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drill)


class Nextcloud(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)

    def tar(self, files):
        path = self.base / 'html.tar'
        with tarfile.open(path, 'w') as tar:
            for name, data in files.items():
                item = tarfile.TarInfo(name)
                item.size = len(data)
                tar.addfile(item, io.BytesIO(data))
        return path

    def test_files_and_database_are_compared_by_account_path_and_size(self):
        files, prefix, version = drill.archive(self.tar({
            './config/config.php': b"<?php $CONFIG = array ( 'dbtableprefix' => 'oc_', );", './version.php': b'<?php $OC_Version = array(35,0,3,1);',
            './data/ana/files/Olá ção.txt': b'12345', './data/ana/files/a/b': b'1', './data/ana/files_versions/a/b.v1': b'1', './data/nextcloud.log': b'x'}))
        self.assertEqual((prefix, version, len(files)), ('oc_', '35.0.3.1', 2))
        row = lambda user, path, size: b'\t'.join((user.encode().hex().encode(), path.encode().hex().upper().encode(), str(size).encode())) + b'\n'
        good = row('ana', 'files/Olá ção.txt', 5) + row('ana', 'files/a/b', 1)
        self.assertEqual(drill.compare(good, files), (2, 0, 0))
        self.assertEqual(drill.compare(good + row('rui', 'files/a/b', 1) + row('ana', 'files/a/b', 2), files), (2, 1, 1))
        self.assertEqual(drill.compare(b'', files), (0, 0, 0))

    def test_only_complete_copies_count_and_a_change_is_noticed(self):
        for name in ('nextcloud-20261229T051500Z-aaaaaaaa', 'nextcloud-20261230T051500Z-bbbbbbbb', '.partial-zzzzzzzz', 'outra'):
            (self.base / name).mkdir()
        copy, made = drill.newest(self.base)
        self.assertEqual((copy.name[-8:], made), ('bbbbbbbb', 1798607700))
        for name in ('database.sql', 'html.tar'):
            (copy / name).write_bytes(b'x')
        sha = '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881'
        (copy / 'SHA256SUMS').write_text(f'{sha}  database.sql\n{sha}  html.tar\n')
        self.assertTrue(drill.intact(copy))
        (copy / 'html.tar').write_bytes(b'y')
        self.assertFalse(drill.intact(copy))


if __name__ == '__main__':
    unittest.main()
