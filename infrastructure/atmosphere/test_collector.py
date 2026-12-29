import importlib.util, json, sys, tempfile, time, types, unittest
from pathlib import Path

# O coletor só usa o cliente MQTT em execução. Os testes não precisam de paho.
paho = types.ModuleType('paho')
paho.mqtt = types.ModuleType('paho.mqtt')
paho.mqtt.client = types.ModuleType('paho.mqtt.client')
sys.modules.update({'paho': paho, 'paho.mqtt': paho.mqtt, 'paho.mqtt.client': paho.mqtt.client})
SOURCE = Path(__file__).with_name('collector.py')
CUSTOM = [2, 40, 8, 7, 22, 8, 20, 24, 40, 60, -15, 3, 200, 3900]


class Sent:
    def __init__(self): self.out = []
    def publish(self, topic, wire): self.out.append(wire)


class Collector(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.load()

    def load(self):
        spec = importlib.util.spec_from_file_location('collector_under_test', SOURCE)
        self.c = c = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(c)
        c.DB = str(self.dir / 'room.db')
        c.m = Sent()
        c.online.set()
        c.init()
        c.load_cfg()

    def ack(self, revision, values, saved=1):
        cols = ['13.8', revision, *values, 1, 2000, saved]
        self.c.record_ack(','.join(map(str, cols)).encode())

    def store(self, data):
        (self.dir / 'settings.json').write_text(data)

    def test_invalid_settings_do_not_stop_startup(self):
        for body in ('', '{', '{}', '[3,1]', '5'):
            self.store(body)
            self.load()
            self.assertEqual(self.c.desired, [0] + self.c.DEFAULT)
        self.assertTrue(list(self.dir.glob('settings.corrupt-*.json')))

    def test_nothing_is_sent_before_the_device_answers(self):
        self.c.transmit()
        self.assertEqual(self.c.m.out, [])

    def test_lost_settings_are_recovered_from_device(self):
        self.ack(7, CUSTOM)
        self.c.transmit()
        self.assertEqual(self.c.desired, [7] + CUSTOM)
        self.assertEqual(json.loads((self.dir / 'settings.json').read_text()), [7] + CUSTOM)
        self.assertTrue(self.c.config()['confirmed'])

    def test_older_settings_never_overwrite_newer_device(self):
        self.store(json.dumps([2] + self.c.DEFAULT))
        self.load()
        self.ack(7, CUSTOM)
        self.assertEqual(self.c.desired, [7] + CUSTOM)

    def test_newer_settings_are_sent_to_device(self):
        self.store(json.dumps([8] + CUSTOM))
        self.load()
        self.ack(7, self.c.DEFAULT)
        self.c.transmit()
        self.assertEqual(self.c.m.out, [','.join(map(str, [8] + CUSTOM))])

    def test_unsaved_device_state_is_not_adopted(self):
        self.ack(7, CUSTOM, saved=0)
        self.assertEqual(self.c.desired[0], 0)

    def test_limits_survive_restart_with_device_offline(self):
        self.store(json.dumps([7] + CUSTOM))
        self.load()
        self.assertEqual(self.c.config()['applied'], CUSTOM)
        self.assertFalse(self.c.config()['confirmed'])

    def test_history_ignores_clock_ahead(self):
        now = 1800000059
        sample = dict(t=21, h=50, adc=1, rssi=-50, uptime=1)
        for ts in (now - 30, now + 1):
            self.assertTrue(self.c.ingest(json.dumps(dict(sample, ts=ts)).encode(), now))
        self.assertEqual(sum(r['total'] for r in self.c.history(now, 24)['rows']), 1)


if __name__ == '__main__':
    unittest.main()
