import socket, struct, threading, unittest
import ligacao as l, registos as r


class Included(unittest.TestCase):
    def test_link_quality(self):
        self.assertEqual(l.gateway('default via 192.0.2.1 dev wlan0 proto dhcp\n'), ('192.0.2.1', 'wlan0'))
        self.assertIsNone(l.gateway(''))
        good = '20 packets transmitted, 20 received, 0% packet loss, time 3800ms\nrtt min/avg/max/mdev = 1.0/2.5/9.0/1.2 ms\n'
        self.assertEqual(l.echo(good), (0.0, 2.5, 9.0, 1.2))
        self.assertEqual(l.judge('Router', *l.echo(good))[0], 'ok')
        self.assertEqual(l.judge('Router', *l.echo(good.replace('0% packet', '5% packet')))[0], 'review')
        self.assertIn('não responde', l.judge('Router', *l.echo('20 packets transmitted, 0 received, 100% packet loss'))[1])

    def test_dns_with_a_real_socket(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.bind(('127.0.0.1', 0))
            s.settimeout(5)

            def serve():
                for wrong in (False, True):
                    data, who = s.recvfrom(512)
                    s.sendto((struct.pack('>H', struct.unpack('>H', data[:2])[0] ^ 1) if wrong else data[:2]) + data[2:], who)
            t = threading.Thread(target=serve)
            t.start()
            port = s.getsockname()[1]
            self.assertGreater(l.ask('127.0.0.1', port), 0)
            with self.assertRaises(OSError):
                l.ask('127.0.0.1', port)
            t.join()
        self.assertEqual(l.dns('x', 5, lambda a: 4.0), ('ok', 'DNS: 5 de 5 respostas, 4 ms'))

        def dead(a):
            raise TimeoutError()
        self.assertEqual(l.dns('x', 3, dead)[0], 'review')

    def test_logs(self):
        box = lambda name, kind='json-file', **o: dict(Name='/' + name, LogPath='/' + name, HostConfig=dict(LogConfig=dict(Type=kind, Config=o)))
        out = r.judge([box('a', **{'max-size': '10m'}), box('b'), box('c', 'local')], 3 * r.GIB, lambda p: 1024 ** 2)
        self.assertEqual([x[0] for x in out], ['review', 'ok', 'review'])
        self.assertIn('Sem limite de registos: b', out[2][1])
        self.assertEqual([x[0] for x in r.judge([], None)], ['unknown', 'ok', 'ok'])
        self.assertEqual(r.journal('Archived and active journals take up 1.5G in the file system.'), int(1.5 * r.GIB))
        many = r.judge([box('container-com-nome-comprido-' + str(i) * 9) for i in range(9)], 0, lambda p: 0)
        self.assertLessEqual(max(len(x[1]) for x in many), 200)


if __name__ == '__main__':
    unittest.main()
