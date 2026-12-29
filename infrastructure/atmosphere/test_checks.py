import runpy, unittest
from pathlib import Path

here = Path(__file__).parent
mqtt = runpy.run_path(str(here / 'check_mqtt.py'))
rec = runpy.run_path(str(here / 'reconnect.py'))


class Sock:
    def __init__(self, reply):
        self.reply = reply

    def sendall(self, data):
        self.sent = data

    def recv(self, n):
        return self.reply


class Checks(unittest.TestCase):
    def test_connect_packet_and_answers(self):
        packet = mqtt['connect_packet']()
        self.assertEqual((packet[0], packet[1], packet[9]), (0x10, len(packet) - 2, 0x02))
        self.assertEqual(mqtt['connect_packet']('u', 'p')[9], 0xC2)
        self.assertEqual(mqtt['connack'](Sock(b' \x02\x00\x05'), packet), 5)
        self.assertIsNone(mqtt['connack'](Sock(b''), packet))

    def test_broker_restart_passes_only_with_a_new_sample_and_leaves_broker_started(self):
        for new_sample in (True, False):
            clock, calls = [1000.0], []
            def read():
                ts = clock[0] if new_sample and clock[0] > 1010 else 990
                return dict(state='online', subscribed=True, latest=dict(ts=ts))
            def sleep(n):
                clock[0] += n
            ok = rec['broker'](read, lambda cmd, **k: calls.append(cmd[1]), lambda: clock[0], sleep, 60)
            self.assertEqual(ok, new_sample)
            self.assertEqual(calls, ['restart', 'start'])


if __name__ == '__main__':
    unittest.main()
