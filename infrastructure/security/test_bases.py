import unittest
import bases as b


def box(image, env=(), host='127.0.0.1'):
    return dict(Id='x', Name='/db', Config=dict(Image=image, Env=list(env)), NetworkSettings=dict(Ports={'1/tcp': [dict(HostIp=host, HostPort='1')], '2/tcp': None}))


class Bases(unittest.TestCase):
    levels = staticmethod(lambda rows: [r[0] for r in rows])

    def test_postgres(self):
        def sh(*a):
            return '' if 'hba' in a[-1] else 'app|f|f|f|f|t\nchefe|t|t|t|t|t\nleitor|f|f|f|f|f\n'
        self.assertEqual(self.levels(b.review(box('postgres:17'), sh)), ['OK', 'VER', 'OK', 'OK'])
        bad = lambda *a: 'host|172.16.0.0|trust\n' if 'hba' in a[-1] else 'app|f|t|f|f|t\n'
        self.assertEqual(self.levels(b.review(box('ghcr.io/x/postgres:19', host='0.0.0.0'), bad)), ['REVER', 'OK', 'REVER', 'REVER'])

    def test_mariadb(self):
        users = 'root\tlocalhost\tY\tY\tY\t0\nnextcloud\t%\tN\tN\tN\t0\nmariadb.sys\tlocalhost\tN\tN\tN\t1\n'
        env = ['MARIADB_ROOT_PASSWORD=segredo']
        calls = []

        def sh(*a):
            calls.append(' '.join(a))
            return users
        self.assertEqual(self.levels(b.review(box('mariadb:lts', env), sh)), ['OK'] * 4)
        self.assertNotIn('segredo', calls[0])
        users = 'root\t%\tY\tY\tY\t0\nnextcloud\t%\tN\tN\tY\t1\n'
        self.assertEqual(self.levels(b.review(box('mariadb:lts', env), lambda *a: users)), ['OK', 'REVER', 'REVER', 'REVER'])

    def test_no_answer_is_never_ok(self):
        self.assertEqual(b.review(box('mariadb:lts'), lambda *a: None)[1][0], '?')
        self.assertEqual(b.review(box('postgres'), lambda *a: None)[1][0], '?')


if __name__ == '__main__':
    unittest.main()
