import shutil, subprocess, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIBRARIES = 'Arduino Wire DHT Adafruit_GFX Adafruit_SSD1306 WiFi WiFiClientSecure PubSubClient Preferences'.split()


@unittest.skipUnless(shutil.which('g++'), 'precisa do g++')
class Firmware(unittest.TestCase):
    """O mesmo .ino que vai para o ESP32, com ecrã, botão, sensor e relógio simulados. Não testa as ligações físicas."""
    def test_screen_button_and_remote_settings(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name in LIBRARIES:
                (work / (name + '.h')).write_text('#include "fake.h"\n')
            (work / 'secrets.h').write_text('#pragma once\n#define WIFI_NAME ""\n#define WIFI_KEY ""\n#define MQTT_KEY ""\nstatic const char ROOT_CA[]="";\n')
            for f in ('fake.h', 'run.cpp'):
                shutil.copy(HERE / 'firmware_test' / f, work)
            shutil.copy(HERE / 'Control.h', work)
            shutil.copy(HERE / 'Atmosphere138.ino', work / 'firmware.cpp')
            subprocess.run(['g++', '-std=c++17', '-w', '-I', str(work), str(work / 'run.cpp'), '-o', str(work / 'run')], check=True)
            r = subprocess.run([str(work / 'run')], capture_output=True, text=True, timeout=60)
        self.assertEqual((r.returncode, [l for l in r.stdout.splitlines() if not l.startswith('PASS')]), (0, []), r.stdout + r.stderr)
        self.assertGreaterEqual(r.stdout.count('PASS'), 20)


if __name__ == '__main__':
    unittest.main()
