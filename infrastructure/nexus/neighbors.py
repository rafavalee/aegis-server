"""Coletor Nexus. Lê os vizinhos que o Debian já conhece (ARP e NDP). Não envia nada à rede.
O MAC completo nunca sai deste processo: segue uma referência opaca, o fabricante e o último par."""
import hashlib, hmac, ipaddress, json, os, re, secrets, subprocess, tempfile, time
from pathlib import Path

ROOT = Path('/var/lib/aegis-nexus')
PUBLIC = Path('/var/lib/aegis-edge/public/nexus.json')
VENDORS = Path('/usr/share/nmap/nmap-mac-prefixes')
MAC = re.compile(r'(?:[0-9a-f]{2}:){5}[0-9a-f]{2}')
STATES = {'REACHABLE', 'STALE', 'DELAY', 'PROBE'}


def save(dest, data):
    with tempfile.NamedTemporaryFile('w', dir=dest.parent, delete=False) as f:
        json.dump(data, f, separators=(',', ':'))
    os.replace(f.name, dest)


def key(root=ROOT):
    path = root / 'key'
    try:
        value = path.read_text().strip()
    except FileNotFoundError:
        value = secrets.token_hex(32)
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
            f.write(value)
    if not re.fullmatch('[0-9a-f]{64}', value):
        raise ValueError('Chave inválida')
    return bytes.fromhex(value)


def usable(mac):
    # Exclui difusão, multicast e endereços vazios.
    return bool(isinstance(mac, str) and MAC.fullmatch(mac) and mac != '00:00:00:00:00:00' and not int(mac[:2], 16) & 1)


def identity(mac, secret, vendors=None):
    private = bool(int(mac[:2], 16) & 2)
    return dict(ref=hmac.new(secret, mac.encode(), hashlib.sha256).hexdigest()[:12], end=mac[-2:],
                private=private, vendor=None if private else (vendors or {}).get(mac[:8].replace(':', '').upper()))


def vendor_names(path=VENDORS):
    # Só existe quando o nmap está instalado. Sem ele, o fabricante fica por identificar.
    try:
        rows = (line.rstrip('\n').partition(' ') for line in path.open(errors='replace') if line[:1] != '#')
        return {k: v[:60] for k, _, v in rows if re.fullmatch('[0-9A-F]{6}', k) and v}
    except OSError:
        return {}


def network(routes, addresses):
    """Interface da rota predefinida, gateway e endereços próprios dessa interface."""
    route = min((r for r in routes if r.get('gateway') and r.get('dev')), key=lambda r: r.get('metric', 0))
    link = next(a for a in addresses if a.get('ifname') == route['dev'])
    own = [a['local'] for a in link.get('addr_info', []) if a.get('local')]
    return dict(dev=route['dev'], gateway=route['gateway'], mac=link.get('address'), own=own)


def neighbors(rows, net, secret, vendors, scan=None):
    found = {}

    def add(mac, ip, confirmed, seen, how):
        if not usable(mac):
            return
        try:
            ip = str(ipaddress.ip_address(ip))
        except ValueError:
            return
        item = found.setdefault(mac, dict(identity(mac, secret, vendors), ips=[], confirmed=None, seen=None, how=[]))
        if ip not in item['ips'] and len(item['ips']) < 8:
            item['ips'].append(ip)
        for name, age in (('confirmed', confirmed), ('seen', seen)):
            if age is not None and (item[name] is None or age < item[name]):
                item[name] = age
        if how not in item['how']:
            item['how'].append(how)
        if ip == net['gateway']:
            item['gateway'] = True

    age = lambda v: v if type(v) == int and v >= 0 else None
    for r in rows:
        state = set(r.get('state') or [])
        if not state & STATES or not r.get('dst'):
            continue
        confirmed = age(r.get('confirmed'))
        if confirmed is None and 'REACHABLE' in state:
            confirmed = 0
        seen = min((x for x in (confirmed, age(r.get('used'))) if x is not None), default=None)
        add(str(r.get('lladdr', '')).lower(), r['dst'], confirmed, seen, 'ndp' if ':' in r['dst'] else 'arp')
    for mac, ip, seconds, *name in scan or []:
        add(mac, ip, seconds, seconds, 'scan')
        if mac in found and name and name[0]:
            found[mac]['name'] = name[0]
    for ip in net['own']:
        add(net['mac'], ip, 0, 0, 'local')
    if net['mac'] in found:
        found[net['mac']]['self'] = True
    return sorted(found.values(), key=lambda d: d['ref'])[:256]


def recent_scan(now, root=ROOT):
    try:
        s = json.loads((root / 'scan.json').read_text())
        seconds = now - s['at']
        if 0 <= seconds <= 1800:
            return s['at'], [(m, i, seconds, *name) for m, i, *name in s['hosts']]
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None, []


def ip(*args):
    return json.loads(subprocess.check_output(['/usr/sbin/ip', '-j', *args], timeout=8, stderr=subprocess.DEVNULL) or b'[]')


def main():
    now = int(time.time())
    net = network(ip('route', 'show', 'default'), ip('addr', 'show'))
    scanned, hosts = recent_scan(now)
    devices = neighbors(ip('-s', 'neigh', 'show', 'dev', net['dev']), net, key(), vendor_names(), hosts)
    save(PUBLIC, dict(at=now, scan=scanned, devices=devices))
    print('Nexus ·', len(devices), 'equipamentos conhecidos pelo servidor')


if __name__ == '__main__':
    main()
