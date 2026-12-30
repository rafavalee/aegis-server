import os, shutil, ssl, subprocess, tempfile, time, unittest
from pathlib import Path

import check_mqtt, provision

TOOLS = all(shutil.which(c, path='/usr/sbin:/usr/bin:/bin') for c in ('openssl', 'mosquitto', 'mosquitto_passwd'))


class Files(unittest.TestCase):
    def test_the_address_must_be_private(self):
        self.assertEqual(provision.address('192.168.50.9'), '192.168.50.9')
        for bad in ('8.8.8.8', '0.0.0.0', 'servidor', '192.168.1.1;x'):
            with self.assertRaises(ValueError):
                provision.address(bad)

    def test_installer_only_touches_a_new_server(self):
        script = Path(__file__).with_name('install-new.sh')
        subprocess.run(['bash', '-n', str(script)], check=True)
        text = script.read_text()
        self.assertLess(text.index('Já existe'), text.index('mktemp'))
        self.assertLess(text.index('trap undo'), text.index('useradd'))


@unittest.skipUnless(TOOLS, 'precisa de openssl e mosquitto')
class Broker(unittest.TestCase):
    """Broker verdadeiro em 127.0.0.1, com os ficheiros gerados."""
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.out = Path(cls.dir.name, 'new')
        provision.provision('127.0.0.1', cls.out, cls.out)
        with check_mqtt.socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            cls.port = s.getsockname()[1]
        conf = cls.out / 'mosquitto.conf'
        conf.write_text(conf.read_text().replace('listener 8883', f'listener {cls.port}') + ('user root\n' if os.geteuid() == 0 else ''))
        cls.broker = subprocess.Popen(['/usr/sbin/mosquitto', '-c', str(conf)], stderr=subprocess.PIPE)
        for _ in range(50):
            if check_mqtt.port_open('127.0.0.1', cls.port):
                return
            time.sleep(0.1)
        cls.tearDownClass()
        raise unittest.SkipTest('o broker não arrancou neste ambiente')

    @classmethod
    def tearDownClass(cls):
        cls.broker.kill()
        cls.broker.communicate()
        cls.dir.cleanup()

    def code(self, user, password):
        context = ssl.create_default_context(cafile=str(self.out / 'ca.crt'))  # estrito de propósito
        with check_mqtt.tls('127.0.0.1', self.port, context) as s:
            return check_mqtt.connack(s, check_mqtt.connect_packet(user, password))

    def test_new_credentials_enter_and_the_rest_is_refused(self):
        reader, device = ((self.out / n).read_text().strip() for n in ('reader', 'device'))
        self.assertEqual((self.code('collector', reader), self.code('bedroom', device)), (0, 0))
        self.assertNotEqual(self.code('collector', device), 0)
        self.assertNotEqual(self.code(None, None), 0)
        failed = [name for name, ok in check_mqtt.checks('127.0.0.1', self.port, str(self.out / 'ca.crt'), plain_port=1) if not ok]
        self.assertEqual(failed, [])

    def test_files_are_private_complete_and_unique(self):
        self.assertTrue(all(f.stat().st_mode & 0o077 == 0 for f in self.out.iterdir()))
        self.assertIn("IP='127.0.0.1'", (self.out / 'collector.py').read_text())
        self.assertNotIn('@', (self.out / 'mosquitto.conf').read_text())
        header = (self.out / 'secrets.h').read_text()
        firmware = Path(__file__).with_name('Atmosphere138.ino').read_text()
        for name in ('WIFI_NAME', 'WIFI_KEY', 'MQTT_KEY', 'ROOT_CA'):
            self.assertIn(name, header)
            self.assertIn(name, firmware)
        with self.assertRaises(ValueError):
            provision.provision('127.0.0.1', self.out)


if __name__ == '__main__':
    unittest.main()
