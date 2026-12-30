import pathlib, tempfile, unittest
from unittest import mock
import wifi


class Wifi(unittest.TestCase):
    def run_down(self, minutes):
        s, acts = {}, []
        for m in range(minutes):
            s, what = wifi.decide(s, False, 1000 + m * 60)
            if what != 'nada':
                acts.append((m, what))
        return s, acts

    def test_one_miss_does_nothing(self):
        self.assertEqual(self.run_down(1)[1], [])

    def test_escalates_then_slows_down(self):
        s, acts = self.run_down(60)
        self.assertEqual(acts[0], (1, 'religar'))
        self.assertTrue(all(w == 'recarregar' for _, w in acts[1:]))
        gaps = [b[0] - a[0] for a, b in zip(acts, acts[1:])]
        self.assertEqual(gaps[:4], [3, 5, 10, 15])
        self.assertTrue(all(g == 15 for g in gaps[3:]))

    def test_recovery_is_recorded_and_resets(self):
        s, _ = self.run_down(3)
        s, what = wifi.decide(s, True, 2000)
        self.assertEqual((what, s['misses'], s['tries'], s['since']), ('nada', 0, 0, None))
        self.assertEqual(s['last'], dict(start=1000, end=2000, tries=1))

    def test_clock_going_back_does_not_block(self):
        s = dict(misses=5, tries=2, tried=9000, since=8000)
        self.assertEqual(wifi.decide(s, False, 1000)[1], 'recarregar')

    def test_route(self):
        self.assertEqual(wifi.route('default via 192.168.1.1 dev wlp3s0 proto dhcp metric 3003\n'), ('wlp3s0', '192.168.1.1'))
        self.assertEqual(wifi.route(''), (None, None))

    def test_card_needs_exactly_one(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d)
            (p / 'enp2s0').mkdir()
            self.assertIsNone(wifi.card(p))
            (p / 'wlp3s0/wireless').mkdir(parents=True)
            self.assertEqual(wifi.card(p), 'wlp3s0')
            (p / 'wlx1/wireless').mkdir(parents=True)
            self.assertIsNone(wifi.card(p))

    def test_a_minute_up_then_down(self):
        calls, up = [], [True]
        def sh(*c, limit=20):
            calls.append(c)
            if c[0] == 'ip':
                return 0, 'default via 192.168.1.1 dev wlp3s0 ' if up[0] else ''
            return 0, 'Power save: on' if c[-1] == 'power_save' else ''
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(
                wifi, STATE=pathlib.Path(d) / 'aegis/estado.json', sh=sh, card=lambda: 'wlp3s0',
                driver=lambda d: 'rtl8723be', alive=lambda *a: up[0], print=lambda *a, **k: None, create=True), \
                mock.patch.object(wifi.time, 'sleep'), mock.patch.object(wifi.time, 'time', side_effect=range(1000, 90000, 100)):
            wifi.main()
            self.assertIn(('iw', 'dev', 'wlp3s0', 'set', 'power_save', 'off'), calls)
            up[0] = False
            calls.clear(); wifi.main()
            self.assertFalse([c for c in calls if c[0] in ('ifup', 'ifdown', 'modprobe')])
            wifi.main()
            self.assertEqual([c[0] for c in calls if c[0] != 'ip'], ['ifdown', 'ifup'])
            calls.clear(); wifi.main(); wifi.main()
            self.assertIn(('modprobe', '-r', 'rtl8723be'), calls)


if __name__ == '__main__':
    unittest.main()
