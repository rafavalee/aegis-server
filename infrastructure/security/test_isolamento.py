import unittest
import isolamento as i


def box(name, project, image='app:1', ip='172.18.0.2', network='x', **host):
    return dict(Name='/' + name, State=dict(Pid=hash(name) % 9999 + 1), Config=dict(Image=image, Env=['A=segredo'], Labels={'com.docker.compose.project': project} if project else None),
                HostConfig={'NetworkMode': network, 'Privileged': False, **host}, Mounts=[], NetworkSettings=dict(Networks={'x': dict(IPAddress=ip)} if network != 'host' else {'host': dict(IPAddress='')}))


class Isolation(unittest.TestCase):
    def judge(self, items, reach):
        boxes = [i.describe(b) for b in items]
        names = {b['pid']: b['name'] for b in boxes}
        ips = {b['ips'][0]: b['name'] for b in boxes if b['ips']}
        return i.judge(boxes, i.matrix(boxes, lambda pid, targets: [(names[pid], ips[ip]) in reach for ip, _ in targets]))

    ITEMS = [box('loja-app-1', 'loja', ip='172.18.0.2'), box('loja-db-1', 'loja', 'mariadb:lts', '172.18.0.3'), box('porta-1', 'porta', ip='172.18.0.4'), box('painel', None, network='host')]

    def test_a_database_reached_from_another_project_is_named(self):
        out = self.judge(self.ITEMS, {('loja-app-1', 'loja-db-1'), ('porta-1', 'loja-db-1')})
        self.assertIn(('REVER', 'porta-1 chega a loja-db-1, que é de outro projeto'), out)
        self.assertFalse(any('loja-app-1' in t for _, t in out))
        self.assertNotIn('segredo', str(out))

    def test_a_good_server_and_powers(self):
        out = self.judge(self.ITEMS, {('loja-app-1', 'loja-db-1')})
        self.assertEqual([l for l, _ in out], ['OK', 'OK', 'VER'])
        strong = box('gestor-1', 'g', ip='172.18.0.9', Privileged=True)
        strong['Mounts'] = [dict(Source='/var/run/docker.sock')]
        self.assertIn('modo privilegiado, socket do Docker', str(self.judge([*self.ITEMS, strong], set())))


if __name__ == '__main__':
    unittest.main()
