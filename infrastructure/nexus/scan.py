"""Descoberta ativa, opcional e desligada por defeito. Pergunta quem está presente na rede de casa.
Usa nmap -sn: não analisa portas nem serviços. Recusa correr noutra rede."""
import ipaddress, json, re, subprocess, sys, time
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import neighbors as nx

HOME = Path('/etc/aegis-nexus/home.json')


def subnet(gateway, own):
    """A /24 privada que contém o servidor e o gateway."""
    for address in own:
        if ':' in address:
            continue
        net = ipaddress.ip_network(address + '/24', strict=False)
        if ipaddress.ip_address(gateway) in net and net.is_private and not net.is_loopback and not net.is_link_local:
            return str(net)
    raise RuntimeError('Só são aceites redes privadas /24.')


def place(net, rows, secret):
    """Identifica a rede pelo endereço e pelo router, para não a confundir com outra igual."""
    mac = next((str(r.get('lladdr', '')).lower() for r in rows if r.get('dst') == net['gateway'] and r.get('lladdr')), '')
    if not nx.usable(mac):
        raise RuntimeError('O router ainda não é conhecido pelo servidor.')
    return dict(dev=net['dev'], network=subnet(net['gateway'], net['own']), gateway=net['gateway'], router=nx.identity(mac, secret)['ref'])


def command(where):
    return ['/usr/bin/nmap', '--privileged', '-sn', '-PR', '--dns-servers', where['gateway'], '--max-retries', '2', '--max-rate', '50',
            '--host-timeout', '10s', '-e', where['dev'], '-oX', '-', where['network']]


def label(name, mac):
    """Nome que o router dá ao equipamento, sem o domínio. Corta o que repita o MAC."""
    name = str(name or '').split('.')[0]
    pairs = mac.split(':')
    for part in (pairs, pairs[3:]):
        found = re.search('[-_:]?'.join(part), name, re.I)
        if found:
            name = name[:found.start()]
    name = name.strip(' -_:')
    return name[:60] if re.fullmatch(r"[\w .'-]+", name) else None


def parse(xml, where):
    net, hosts = ipaddress.ip_network(where['network']), []
    for host in ET.fromstring(xml).iter('host'):
        status = host.find('status')
        if status is None or status.get('state') != 'up':
            continue
        found = {a.get('addrtype'): a.get('addr', '') for a in host.iter('address')}
        mac, address = found.get('mac', '').lower(), found.get('ipv4', '')
        if nx.usable(mac) and re.fullmatch(r'[0-9.]{7,15}', address) and ipaddress.ip_address(address) in net:
            names = host.find('hostnames/hostname')
            hosts.append([mac, address, label(None if names is None else names.get('name'), mac)])
    return hosts[:254]


def current():
    net = nx.network(nx.ip('route', 'show', 'default'), nx.ip('addr', 'show'))
    return place(net, nx.ip('-s', 'neigh', 'show', 'dev', net['dev']), nx.key())


def main(argv):
    here = current()
    if argv[1:] == ['onde']:
        print(json.dumps(here))
        return
    if json.loads(HOME.read_text()) != here:
        raise RuntimeError('Rede diferente da autorizada. Nada foi enviado.')
    output = subprocess.run(command(here), check=True, capture_output=True, text=True, timeout=240).stdout
    hosts = parse(output, here)
    nx.save(nx.ROOT / 'scan.json', dict(at=int(time.time()), hosts=hosts))
    print('Nexus ·', len(hosts), 'equipamentos responderam')


if __name__ == '__main__':
    try:
        main(sys.argv)
    except RuntimeError as error:
        sys.exit(str(error))
