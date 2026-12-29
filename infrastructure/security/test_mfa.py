import base64, contextlib, io, json, tempfile, unittest
from pathlib import Path

import mfa

RFC = base64.b32encode(b'12345678901234567890').decode()
RECORD = 'a' * 32 + ':' + 'b' * 64


class Mfa(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.hash = Path(self.dir.name, 'aegis.hash')
        self.state = Path(self.dir.name, 'state.json')
        self.hash.write_text(RECORD)
        self.state.write_text(json.dumps({'active': 'a', 'previous': 'p'}))

    def tearDown(self):
        self.dir.cleanup()

    def enable(self, right=True, check=lambda _: True):
        out = io.StringIO()

        def ask(_):
            key = out.getvalue().split('Chave: ')[1].split('\n')[0].replace(' ', '')
            good = mfa.code(key, int(mfa.time.time() // 30))
            return good[:3] + ' ' + good[3:] + ' ' if right else f'{(int(good) + 500000) % 1000000:06d}'

        with contextlib.redirect_stdout(out):
            mfa.enable(self.hash, self.state, ask, check)

    def test_rfc_vector(self):
        self.assertEqual(mfa.code(RFC, 1), '287082')

    def test_enable_keeps_inode_and_disable_restores(self):
        inode = self.hash.stat().st_ino
        self.enable()
        self.assertEqual(len(mfa.read(self.hash)), 2)
        with contextlib.redirect_stdout(io.StringIO()):
            mfa.disable(self.hash)
        self.assertEqual(self.hash.read_text(), RECORD + '\n')
        self.assertEqual(self.hash.stat().st_ino, inode)

    def test_wrong_code_changes_nothing(self):
        with self.assertRaises(RuntimeError):
            self.enable(right=False)
        self.assertEqual(self.hash.read_text(), RECORD)

    def test_old_reserve_blocks_enable(self):
        with self.assertRaisesRegex(RuntimeError, 'reserva'):
            self.enable(check=lambda c: c == 'a')
        self.assertEqual(self.hash.read_text(), RECORD)


if __name__ == '__main__':
    unittest.main()
