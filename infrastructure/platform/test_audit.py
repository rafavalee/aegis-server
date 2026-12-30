import datetime, importlib.util, unittest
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


if __name__ == '__main__':
    unittest.main()
