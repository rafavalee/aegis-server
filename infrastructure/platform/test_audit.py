import datetime, importlib.util, tempfile, unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('audit', Path(__file__).with_name('audit.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class Audit(unittest.TestCase):
    def test_addresses_and_names_are_masked(self):
        text = audit.clean('aa:bb:cc:dd:ee:ff 2001:db8:1:2::1 fe80::1 a@b.pt 9.9.9.9 192.168.1.8 10:45:22 [::]:22 pc.tail1.ts.net')
        self.assertEqual(text, '[mac] [ipv6] [ipv6] [email] [ip público] 192.168.1.8 10:45:22 [::]:22 [tailnet]')

    def test_lines_that_may_hold_a_secret_are_hidden(self):
        for bad in ('PASSWORD=abcdef123', "token: 'abcdef123456'", 'bot 123456789:' + 'A1b2' * 9, 'chave ' + 'a1' * 32, '-----BEGIN PRIVATE KEY-----', 'k=' + 'Ab1' * 14):
            self.assertIn('ocultada', audit.redact(bad), bad)
        for good in ('password=$(cat "$f")', 'restic check --read-data', 'x="$POSTGRES_PASSWORD"', 'ExecStart=/usr/bin/python3 -I /usr/local/lib/aegis-notify/notify.py',
                     'LoadCredential=bot:/etc/aegis-notify/bot'):
            self.assertEqual(audit.redact(good), good)

    def test_retention_counts_what_the_policy_keeps(self):
        first = datetime.date(2026, 12, 1)
        dates = [str(first + datetime.timedelta(n)) + ' 04:00' for n in range(30)]
        kept = audit.keep(dates)
        self.assertTrue(set(dates[-7:]) <= kept)
        self.assertEqual(len(kept), 9)
        self.assertEqual(audit.keep([]), set())

    def test_protected_snapshots_come_from_the_retention_script(self):
        with tempfile.TemporaryDirectory() as d:
            source = Path(d, 'retention.py')
            source.write_text("PINS=['0a1b2c3d']")
            shots = [dict(id='0a1b2c3d' + '0' * 56, tags=['x']), dict(id='1' * 64, tags=['milestone']), dict(id='2' * 64, tags=None)]
            self.assertEqual(audit.pinned(shots, source), {shots[0]['id'], shots[1]['id']})

    def test_code_with_the_home_address_or_inside_an_installer_is_known(self):
        body = 'wait for 192.0.2.108\n' + 'line\n' * 60
        self.assertTrue(audit.published(body.replace('192.0.2.', '192.168.1.').encode(), set(), ['header\n' + body + 'footer']))
        self.assertFalse(audit.published((body + 'changed').encode(), set(), [body]))
    def test_units_written_by_the_extension_installer(self):
        made = audit.templates((Path(audit.__file__).parents[1] / 'extensions/install.sh').read_text())
        self.assertEqual(len(made), 2)
        unit = '[Unit]\nDescription=AEGIS extension ligacao every 15min\n[Timer]\nOnBootSec=2min\nOnUnitInactiveSec=15min\n[Install]\nWantedBy=timers.target\n'
        self.assertTrue(any(m.fullmatch(unit) for m in made))
        self.assertFalse(any(m.fullmatch(unit + 'ExecStart=/bin/sh\n') for m in made))



if __name__ == '__main__':
    unittest.main()
