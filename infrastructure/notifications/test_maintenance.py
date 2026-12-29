import tempfile, unittest
from pathlib import Path

import maintenance as m


class Maintenance(unittest.TestCase):
    def test_newer_kernel(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, 'vmlinuz-6.12.9+deb13-amd64').touch()
            self.assertIsNone(m.reboot('6.12.9+deb13-amd64', Path(d)))
            Path(d, 'vmlinuz-6.12.10+deb13-amd64').touch()
            self.assertIn('Reinício', m.reboot('6.12.9+deb13-amd64', Path(d)))

    def test_only_security_updates_warn(self):
        plain = 'Inst a [1] (2 Debian:13.1/stable [amd64])\n'
        self.assertIsNone(m.updates(plain))
        secure = 'Inst b [1] (2 Debian-Security:13/stable-security [amd64])\n'
        self.assertTrue(m.updates(plain + secure).endswith(': 1'))

    def test_failed_services_name_only_aegis_units(self):
        text = m.services('aegis-edge.service loaded failed\nprivate-thing.service loaded failed\n')
        self.assertEqual(text, 'Serviços com falha: 2 (aegis-edge.service)')
        self.assertIsNone(m.services(''))

    def test_disk_threshold(self):
        self.assertIsNone(m.disk((100, 50, 50)))
        self.assertEqual(m.disk((100, 90, 10)), 'Disco do sistema a 90%')

    def test_a_broken_check_is_reported_not_hidden(self):
        def broken():
            raise OSError()
        text = m.report((('disco', lambda: None), ('certificado MQTT', broken)))
        self.assertIn('nada a fazer', text)
        self.assertIn('Não verificado: certificado MQTT', text)


if __name__ == '__main__':
    unittest.main()
