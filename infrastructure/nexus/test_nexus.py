"""Só dados sintéticos. Nenhum teste lê ou usa a rede."""
import json, tempfile, unittest
from pathlib import Path

import import_router, neighbors as nx, scan

KEY = bytes(32)
NET = dict(dev='wlan0', gateway='192.168.50.1', mac='02:00:00:00:00:99', own=['192.168.50.9', 'fe80::9'])
ROUTER, TV, PHONE = 'a4:00:00:00:00:01', 'b8:00:00:00:00:02', 'da:00:00:00:00:03'


def row(ip, mac, state='STALE', **age):
    return dict(dst=ip, lladdr=mac, state=[state], **age)


class Neighbors(unittest.TestCase):
    def collect(self, rows, scan=None):
        return {d['ref']: d for d in nx.neighbors(rows, NET, KEY, {'B80000': 'Marca'}, scan)}

    def ref(self, mac):
        return nx.identity(mac, KEY)['ref']

    def test_joins_addresses_and_hides_the_mac(self):
        out = self.collect([row('192.168.50.20', TV, 'REACHABLE', used=9, confirmed=4),
                            row('fe80::2', TV, used=700, confirmed=600), row('192.168.50.1', ROUTER, confirmed=1)])
        tv = out[self.ref(TV)]
        self.assertEqual((tv['ips'], tv['confirmed'], tv['seen'], tv['vendor']), (['192.168.50.20', 'fe80::2'], 4, 4, 'Marca'))
        self.assertTrue(out[self.ref(ROUTER)]['gateway'])
        self.assertTrue(out[self.ref(NET['mac'])]['self'])
        self.assertNotIn(TV, json.dumps(out))

    def test_stale_entry_is_not_proof_of_presence(self):
        d = self.collect([row('192.168.50.30', PHONE)])[self.ref(PHONE)]
        self.assertIsNone(d['confirmed'])
        self.assertTrue(d['private'])
        self.assertIsNone(d['vendor'])

    def test_failed_and_multicast_are_ignored(self):
        out = self.collect([row('192.168.50.40', TV, 'FAILED'), dict(dst='192.168.50.41', state=['INCOMPLETE']),
                            row('224.0.0.1', '01:00:5e:00:00:01', 'STALE')])
        self.assertEqual(len(out), 1)

    def test_scan_adds_unknown_devices(self):
        d = self.collect([], [(TV, '192.168.50.20', 30)])[self.ref(TV)]
        self.assertEqual((d['how'], d['confirmed']), (['scan'], 30))

    def test_old_scan_is_discarded(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, 'scan.json').write_text(json.dumps(dict(at=1000, hosts=[[TV, '192.168.50.20']])))
            self.assertEqual(len(nx.recent_scan(1100, Path(tmp))[1]), 1)
            self.assertEqual(nx.recent_scan(9000, Path(tmp)), (None, []))

    def test_key_is_private_and_stable(self):
        with tempfile.TemporaryDirectory() as tmp:
            first = nx.key(Path(tmp))
            self.assertEqual(first, nx.key(Path(tmp)))
            self.assertEqual(Path(tmp, 'key').stat().st_mode & 0o777, 0o600)

    def test_default_route_picks_the_interface(self):
        net = nx.network([dict(dst='default', gateway='192.168.50.1', dev='wlan0', metric=600)],
                         [dict(ifname='lo', addr_info=[]), dict(ifname='wlan0', address=NET['mac'], addr_info=[dict(local='192.168.50.9')])])
        self.assertEqual((net['dev'], net['own']), ('wlan0', ['192.168.50.9']))


class Scan(unittest.TestCase):
    def test_only_private_24(self):
        self.assertEqual(scan.subnet('192.168.50.1', ['fe80::9', '192.168.50.9']), '192.168.50.0/24')
        for gateway, own in (('8.8.8.1', '8.8.8.9'), ('192.168.51.1', '192.168.50.9'), ('169.254.1.1', '169.254.1.9')):
            with self.assertRaises(RuntimeError):
                scan.subnet(gateway, [own])

    def test_same_addresses_behind_another_router_is_another_place(self):
        home = scan.place(NET, [row('192.168.50.1', ROUTER)], KEY)
        self.assertNotEqual(home, scan.place(NET, [row('192.168.50.1', TV)], KEY))

    def test_never_asks_for_ports(self):
        args = scan.command(dict(dev='wlan0', network='192.168.50.0/24', gateway='192.168.50.1'))
        self.assertIn('-sn', args)
        self.assertFalse([a for a in args if a.startswith(('-p', '-sS', '-sV', '-A', '-O', '--script'))])

    def test_wrong_network_sends_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp, 'home.json')
            home.write_text('{"network":"192.168.1.0/24"}')
            old = scan.HOME, scan.current, scan.subprocess.run
            scan.HOME, scan.current = home, lambda: dict(network='192.168.50.0/24')
            scan.subprocess.run = lambda *a, **k: self.fail('não devia correr')
            try:
                with self.assertRaisesRegex(RuntimeError, 'diferente'):
                    scan.main(['scan.py'])
            finally:
                scan.HOME, scan.current, scan.subprocess.run = old

    def test_parse_keeps_only_hosts_inside_the_network(self):
        xml = ''.join(f'<host><status state="{s}"/><address addr="{i}" addrtype="ipv4"/><address addr="{m.upper()}" addrtype="mac"/></host>'
                      for s, i, m in (('up', '192.168.50.20', TV), ('down', '192.168.50.21', PHONE), ('up', '10.0.0.1', ROUTER)))
        self.assertEqual(scan.parse('<nmaprun>' + xml + '</nmaprun>', dict(network='192.168.50.0/24')), [[TV, '192.168.50.20', None]])

    def test_names_come_from_the_router_without_the_mac(self):
        mac = 'aa:bb:cc:12:34:56'
        for raw, want in (('Sala-TV.home', 'Sala-TV'), ('esp32-123456.home', 'esp32'),
                          ('DIY-aa-bb-cc-12-34-56-0000.home', 'DIY'), ('aabbcc123456', None), ('<b>.home', None), (None, None)):
            self.assertEqual(scan.label(raw, mac), want, raw)
        where = dict(dev='wlan0', network='192.168.50.0/24', gateway='192.168.50.1')
        args = scan.command(where)
        self.assertEqual(args[args.index('--dns-servers') + 1], '192.168.50.1')
        xml = ('<nmaprun><host><status state="up"/><address addr="192.168.50.20" addrtype="ipv4"/>'
               f'<address addr="{TV}" addrtype="mac"/><hostnames><hostname name="Sala-TV.home"/></hostnames></host></nmaprun>')
        hosts = scan.parse(xml, where)
        found = nx.neighbors([], NET, KEY, {}, [(m, i, 5, n) for m, i, n in hosts])
        self.assertEqual([d['name'] for d in found if 'name' in d], ['Sala-TV'])


class Router(unittest.TestCase):
    def test_import(self):
        rows = import_router.read(['Nome,MAC,IP,Ligacao\n', f'TV,{TV.replace(":", "").upper()},192.168.50.20,Wi-Fi 5 GHz\n'], KEY, {})
        self.assertEqual((rows[0]['name'], rows[0]['ref']), ('TV', nx.identity(TV, KEY)['ref']))
        self.assertNotIn(TV, json.dumps(rows))

    def test_bad_rows_name_the_line(self):
        for line in ('TV,zz,192.168.50.20,\n', f'TV,{TV},999.1.1.1,\n'):
            with self.assertRaisesRegex(RuntimeError, 'Linha 2'):
                import_router.read(['nome,mac,ip,ligacao\n', line], KEY, {})


if __name__ == '__main__':
    unittest.main()
