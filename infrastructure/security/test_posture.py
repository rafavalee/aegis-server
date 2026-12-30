import collections, json, subprocess, tempfile, unittest
from pathlib import Path

import posture as p

Usage = collections.namedtuple('Usage', 'total used free')
LSBLK = json.dumps(dict(blockdevices=[dict(name='sda', type='disk'), dict(name='loop0', type='loop'), dict(name='sr0', type='rom')]))
PASSED = 'SMART overall-health self-assessment test result: PASSED\n  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       0\n'
UFW = '''Status: active
Default: deny (incoming), allow (outgoing), disabled (routed)
To                         Action      From
22/tcp                     ALLOW IN    192.0.2.0/24
Anywhere on tailscale0     ALLOW IN    Anywhere
'''


def container(name='site', **host):
    return dict(Name='/' + name, Config=dict(Image=host.pop('image', 'nginx:1.27.0')), Mounts=host.pop('mounts', []),
                NetworkSettings=dict(Networks={host.pop('net', 'web'): {}}, Ports=host.pop('ports', {})), HostConfig=dict(RestartPolicy=dict(Name='always'), **host))


def levels(items):
    return {i['id']: i['level'] for i in items}


class Posture(unittest.TestCase):
    def test_a_disk_that_passes_with_bad_sectors_is_not_healthy(self):
        use = Usage(100, 20 * 1024 ** 3, 80 * 1024 ** 3)
        self.assertEqual(levels(p.disks(LSBLK, lambda n: PASSED, use)), {'disk.space': 'ok', 'disk.sda': 'ok'})
        self.assertEqual(levels(p.disks(LSBLK, lambda n: PASSED.replace('-       0', '-       8'), use))['disk.sda'], 'review')
        self.assertEqual(levels(p.disks(LSBLK, lambda n: None, use))['disk.sda'], 'unknown')
        self.assertEqual(levels(p.disks(LSBLK, lambda n: 'Device lacks SMART', use))['disk.sda'], 'unknown')
        self.assertEqual(levels(p.disks(None, lambda n: None, Usage(1, 90 * 1024 ** 3, 10 * 1024 ** 3))), {'disk.space': 'review', 'disk.list': 'unknown'})

    def test_disk_ageing_is_read_from_both_kinds_of_disk(self):
        ata = ('ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE\n'
               '  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       2\n'
               '  9 Power_On_Hours          0x0032   099   099   000    Old_age   Always       -       4321\n'
               '177 Wear_Leveling_Count     0x0013   097   097   000    Pre-fail  Always       -       44\n'
               '190 Airflow_Temperature_Cel 0x0032   062   045   000    Old_age   Always       -       38 (Min/Max 20/55)\n'
               '197 Current_Pending_Sector  0x0032   100   100   000    Old_age   Always       -       1\n')
        self.assertEqual(p.wear(ata), dict(hours=4321, wear=3, bad=3, temperature=38))
        self.assertEqual(p.wear(ata.replace('4321', '4321h+05m+01.2s'))['hours'], 4321)
        nvme = 'Temperature:                        41 Celsius\nPercentage Used:                    7%\nPower On Hours:                     12,345\nMedia and Data Integrity Errors:    0\n'
        self.assertEqual(p.wear(nvme), dict(hours=12345, wear=7, bad=0, temperature=41))
        self.assertEqual(p.wear('Device lacks SMART'), dict(hours=None, wear=None, bad=None, temperature=None))

    def test_database_sizes_come_from_the_folder_each_container_mounts(self):
        items = [container('db', mounts=[dict(Destination='/var/lib/mysql', Source='/v/db')]), container('aegis-release-1', mounts=[dict(Destination='/history', Source='/h')]),
                 container('web', mounts=[dict(Destination='/usr/share', Source='/w')]), container('pg', mounts=[dict(Destination='/var/lib/postgresql/data', Source='/falha')])]
        measure = lambda path: None if path == '/falha' else '4096\t' + path + '\n'
        self.assertEqual(p.storage(items, measure), [dict(name='db', bytes=4096), dict(name='AEGIS, histórico', bytes=4096)])
        self.assertEqual(p.storage(None, measure), [])

    def test_docker_space_and_hardware(self):
        text = '{"Type":"Images","Size":"12.5GB","Reclaimable":"3.1GB (24%)"}\n{"Type":"Build Cache","Size":"0B","Reclaimable":"0B"}\n{"Type":"Outro","Size":"1GB"}\n'
        self.assertEqual(p.docker_space(text), [dict(kind='Imagens', bytes=12500000000, free=3100000000), dict(kind='Cache de construção', bytes=0, free=0)])
        self.assertEqual(p.docker_space(None), [])
        listing = json.dumps(dict(blockdevices=[dict(name='sda', type='disk', size=512110190592, rota=False, serial='SEGREDO')]))
        h = p.hardware(listing, 'processor\t: 0\nmodel name\t: CPU X\nprocessor\t: 1\nmodel name\t: CPU X\n', 'MemTotal:       8000000 kB\n', 'PRETTY_NAME="Debian GNU/Linux 13 (trixie)"\n', '6.12', 'Marca Modelo')
        self.assertEqual((h['cpu'], h['threads'], h['memory'], h['system'], h['drives']), ('CPU X', 2, 8192000000, 'Debian GNU/Linux 13 (trixie)', [dict(name='sda', bytes=512110190592, kind='SSD')]))
        self.assertNotIn('SEGREDO', json.dumps(h))
        self.assertEqual(p.hardware(None, None, None, None, 'k', '')['drives'], [])

    def test_accounts_that_can_log_in_or_become_root(self):
        passwd = 'root:x:0:0:r:/root:/bin/bash\nsync:x:4:65534:s:/bin:/bin/sync\naegis:x:1000:1000:a:/home/aegis:/bin/bash\n'
        good = levels(p.accounts(passwd, 'sudo:x:27:aegis\ndocker:x:990:\n'))
        self.assertEqual(set(good.values()), {'ok'})
        bad = levels(p.accounts(passwd + 'extra:x:0:0:e:/home/e:/bin/sh\n', 'sudo:x:27:aegis,extra\ndocker:x:990:aegis\n'))
        self.assertEqual(set(bad.values()), {'review'})

    def test_ssh_and_firewall(self):
        self.assertEqual(set(levels(p.ssh('permitrootlogin no\npasswordauthentication no\n')).values()), {'ok'})
        self.assertEqual(levels(p.ssh('permitrootlogin prohibit-password\n')), {'ssh.root': 'review', 'ssh.password': 'review'})
        self.assertEqual(set(levels(p.firewall(UFW)).values()), {'ok'})
        self.assertEqual(levels(p.firewall(UFW + '22/tcp                     ALLOW IN    Anywhere\n'))['ufw.ssh'], 'review')
        self.assertEqual(levels(p.firewall('Status: inactive\n')), {'ufw': 'review'})
        self.assertEqual(levels(p.firewall(None)), {'ufw': 'unknown'})

    def test_an_address_from_the_router_is_not_fixed(self):
        address = lambda **k: json.dumps([dict(ifname='wlan0', addr_info=[dict(family='inet', local='192.0.2.8', **k)]), dict(ifname='docker0', addr_info=[dict(family='inet')])])
        route = 'default via 192.0.2.1 dev wlan0 proto dhcp\n'
        self.assertEqual(levels(p.network(address(dynamic=True), route)), {'net.fixed': 'review'})
        self.assertEqual(levels(p.network(address(), route)), {'net.fixed': 'ok'})
        self.assertEqual(levels(p.network(None, None)), {'net.fixed': 'unknown'})

    def test_containers_expose_ports_and_write_to_the_host(self):
        binds = [dict(Type='bind', RW=True, Source='/segredo'), dict(Type='bind', RW=False), dict(Type='volume', RW=True)]
        checks, nets, rows = p.containers([container(mounts=binds, ports={'80/tcp': [dict(HostIp='0.0.0.0', HostPort='80')]}, CapAdd=['CAP_NET_ADMIN'], SecurityOpt=['no-new-privileges:true']),
                                           container('db', image='postgres:latest', ports={'5432/tcp': [dict(HostIp='127.0.0.1', HostPort='5432')], '9/tcp': None})])
        self.assertEqual(levels(checks), {'docker.ports': 'review', 'docker.restart': 'ok'})
        self.assertEqual(nets, [dict(name='web', containers=['db', 'site'])])
        self.assertEqual([(r['writable'], r['caps'], r['locked'], r['pinned']) for r in rows], [(0, [], False, False), (1, ['NET_ADMIN'], True, True)])
        self.assertNotIn('/segredo', json.dumps([checks, nets, rows]))
        self.assertEqual(levels(p.containers(None)[0]), {'docker': 'unknown'})

    def test_versions_restarts_and_image_age(self):
        c = container()
        c.update(Image='sha256:x', RestartCount=4)
        c['Config'].update(Labels={'org.opencontainers.image.version': 'v1.2'}, Env=['SECRET=abc'])
        now = p.calendar.timegm((2026, 12, 30, 12, 0, 0))
        row = p.containers([c], {'sha256:x': '2026-12-20T10:00:00.1Z'}, now)[2][0]
        self.assertEqual((row['version'], row['restarts'], row['days']), ('v1.2', 4, 10))
        c['Config'].update(Labels=None, Env=['NEXTCLOUD_VERSION=35.0.3', 'X=1'])
        self.assertEqual(p.containers([c])[2][0]['version'], '35.0.3')
        c['Config']['Env'] = ['NEXTCLOUD_VERSION=com espaço']
        self.assertIsNone(p.containers([c])[2][0]['version'])
        self.assertEqual([p.age(x, now) for x in ('0001-01-01T00:00:00Z', '1980-01-01T00:00:01Z', None, 'x', '2027-02-01T00:00:00Z')], [None] * 5)

    def test_a_container_that_started_before_the_network_has_no_dns(self):
        items = [dict(Name='/nextcloud-app-1', ResolvConfPath='/x'), dict(Name='/outro', ResolvConfPath='/x')]
        level = lambda text: [i['level'] for i in p.outside(items, lambda path: text)]
        self.assertEqual(level('nameserver 127.0.0.11\n# ExtServers: [host(127.0.0.1) host(::1)]\n'), ['review'])
        self.assertEqual(level('nameserver 127.0.0.11\n# ExtServers: [host(192.0.2.1)]\n'), ['ok'])
        self.assertEqual(level('nameserver 127.0.0.11\n# ExtServers: [192.0.2.1]\n'), ['ok'])
        self.assertEqual(level(None), ['unknown'])
        self.assertEqual(p.outside(None, None), [])

    def test_moving_tags(self):
        for image, fixed in (('pihole/pihole:latest', False), ('redis:alpine', False), ('nextcloud', False), ('mariadb:lts', False), ('localhost:5000/app', False),
                             ('cherie-studio:v0.4.6-x', True), ('a/b@sha256:' + 'a' * 64, True), ('0eb6913e54c0', True), ('portfolio:local', True)):
            self.assertEqual(p.pinned(image), fixed, image)

    def test_credentials_only_show_age(self):
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp, 'k')
            key.write_text('valor-privado')
            key.chmod(0o644)
            out = p.secrets([('Teste', str(key)), ('Em falta', tmp + '/nada')], key.stat().st_mtime + 3 * 86400 + 5)
        self.assertEqual(out, [dict(name='Teste', days=3, open=True)])

    def test_scripts_are_valid_and_the_firewall_arms_its_fuse_first(self):
        here = Path(__file__).parent
        for name in ('install-posture.sh', 'firewall.sh'):
            subprocess.run(['bash', '-n', str(here / name)], check=True)
        text = (here / 'firewall.sh').read_text()
        self.assertLess(text.index('systemd-run'), text.index('ufw default deny'))
        self.assertLess(text.index('to any port 22'), text.index('ufw --force enable'))


if __name__ == '__main__':
    unittest.main()
