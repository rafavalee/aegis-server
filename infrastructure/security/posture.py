#!/usr/bin/python3 -I
"""Root. Estado do servidor que o dashboard não consegue ver: discos, contas, SSH, firewall, rede e containers.
Só lê. Publica nomes, contagens e estados. Nunca publica segredos, números de série, MAC nem endereços públicos."""
import calendar, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

DEST = Path('/var/lib/aegis-shield/posture.json')
ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C'}
NOBODY = ('nologin', 'false', 'sync')
# Nome apresentado e ficheiro. Só interessa há quanto tempo foi escrito.
SECRETS = [('Pi-hole, aplicação', '/home/aegis/.config/aegis/pihole.password'), ('Nextcloud, aplicação', '/home/aegis/.config/aegis/nextcloud.credentials'),
           ('Telegram', '/etc/aegis-notify/bot'), ('Cloudflare, túneis', '/etc/aegis-perimeter/cf'), ('Cloudflare, analytics', '/etc/aegis-edge/analytics'),
           ('Recuperação, infraestrutura', '/etc/aegis-recovery/infrastructure.key'), ('Recuperação, Chérie', '/etc/aegis-recovery/cherie-restic.password'),
           ('Atmosphere, controlo', '/etc/aegis-atmosphere/control')]


def run(*args, timeout=20):
    """Saída do comando, ou None se não existir, falhar ou demorar."""
    try:
        r = subprocess.run(args, capture_output=True, text=True, errors='replace', timeout=timeout, env=ENV, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 or args[0] == 'smartctl' else None


def item(id, area, ok, good, bad=None, how=None):
    """ok: True, False ou None quando não foi possível confirmar."""
    return dict(id=id, area=area, level='unknown' if ok is None else 'ok' if ok else 'review', text=bad if ok is False and bad is not None else good, how=None if ok else how)


def disks(listing, health, usage):
    out = []
    percent = round(100 * usage.used / (usage.used + usage.free))
    out.append(item('disk.space', 'Armazenamento', percent < 85, f'Disco do sistema a {percent}%, {usage.free // 1024 ** 3} GiB livres'))
    names = [d['name'] for d in physical(listing)]
    for name in names:
        text = health(name)
        if text is None:
            out.append(item('disk.' + name, 'Armazenamento', None, f'Saúde de {name} por confirmar', how='sudo apt install --no-install-recommends smartmontools'))
            continue
        found = re.search(r'(?:self-assessment test result|SMART Health Status): *(\w+)', text)
        # O valor bruto é a última coluna. Setores realocados ou pendentes contam mesmo com o teste global positivo.
        raw = {k: int(m[1]) for k in ('Reallocated_Sector_Ct', 'Current_Pending_Sector', 'Offline_Uncorrectable') if (m := re.search(k + r'.* (\d+)(?: \(.*\))?$', text, re.M))}
        media = re.search(r'Media and Data Integrity Errors: *([\d,]+)', text)
        bad = sum(raw.values()) + (int(media[1].replace(',', '')) if media else 0)
        ok = None if not found else found[1] in ('PASSED', 'OK') and not bad
        out.append(item('disk.' + name, 'Armazenamento', ok, f'Saúde de {name}: ' + ('sem erros' if ok else 'por confirmar'), f'Saúde de {name}: {found[1] if found else "?"}, {bad} setores ou erros', f'sudo smartctl -a /dev/{name}'))
    if not names:
        out.append(item('disk.list', 'Armazenamento', None, 'Lista de discos por confirmar'))
    return out


def accounts(passwd, group):
    people = [l.split(':') for l in passwd.splitlines() if l.count(':') == 6]
    groups = {l.split(':')[0]: [x for x in l.split(':')[3].split(',') if x] for l in group.splitlines() if l.count(':') == 3}
    login = sorted(p[0] for p in people if p[0] != 'root' and not p[6].endswith(NOBODY))
    zero = [p[0] for p in people if p[2] == '0']
    return [item('user.login', 'Contas', login == ['aegis'], 'Só a conta aegis pode iniciar sessão', 'Contas com sessão: ' + ', '.join(login), "getent passwd | grep -vE 'nologin|false|sync'"),
            item('user.root', 'Contas', zero == ['root'], 'Só root tem UID 0', 'Mais do que uma conta com UID 0: ' + ', '.join(zero)),
            item('user.sudo', 'Contas', groups.get('sudo', []) == ['aegis'], 'Só aegis pertence ao grupo sudo', 'Grupo sudo: ' + (', '.join(groups.get('sudo', [])) or 'vazio')),
            item('user.docker', 'Contas', not groups.get('docker'), 'Ninguém pertence ao grupo docker', 'Grupo docker, equivale a root: ' + ', '.join(groups.get('docker', [])))]


def ssh(text):
    if text is None:
        return [item('ssh', 'SSH', None, 'Configuração do SSH por confirmar')]
    conf = dict(l.split(' ', 1) for l in text.splitlines() if ' ' in l)
    how = 'sudo sshd -T | grep -E "permitroot|passwordauth"'
    return [item('ssh.root', 'SSH', conf.get('permitrootlogin') == 'no', 'Recusa entradas de root', 'Aceita root: ' + conf.get('permitrootlogin', '?'), how),
            item('ssh.password', 'SSH', conf.get('passwordauthentication') == 'no', 'Recusa palavras-passe', 'Aceita palavras-passe', how)]


def firewall(text):
    if text is None:
        return [item('ufw', 'Firewall', None, 'UFW por confirmar', how='sudo ufw status verbose')]
    if 'Status: active' not in text:
        return [item('ufw', 'Firewall', False, '', 'UFW inativo', 'infrastructure/security/firewall.sh')]
    rules = [l for l in text.splitlines() if re.search(r'\b(ALLOW|LIMIT)\b', l)]
    # Uma regra sem porta, como a do Tailscale, também abre o SSH, mas só na sua interface.
    wide = [l for l in rules if re.match(r'(22(/tcp)?|OpenSSH|SSH)\s', l) and re.split(r'(?:ALLOW|LIMIT)(?: IN)?', l)[1].strip().startswith('Anywhere')]
    return [item('ufw', 'Firewall', True, 'UFW ativo'),
            item('ufw.default', 'Firewall', 'Default: deny (incoming)' in text, 'Recusa entradas por omissão', 'Aceita entradas por omissão', 'sudo ufw default deny incoming'),
            item('ufw.ssh', 'Firewall', not wide, 'SSH sem regra aberta a qualquer origem', 'SSH aberto a qualquer origem', 'sudo ufw status numbered')]


def network(addresses, route):
    try:
        device = re.search(r'\bdev (\S+)', route)[1]
        found = [a for i in json.loads(addresses) if i.get('ifname') == device for a in i.get('addr_info', []) if a.get('family', 'inet') == 'inet']
        fixed = bool(found) and not any(a.get('dynamic') for a in found)
        return [item('net.fixed', 'Rede', fixed, 'Endereço fixo no Debian', 'Endereço dado pelo router. Só é permanente com uma reserva', 'Reserva o IP do servidor na página do router')]
    except (TypeError, ValueError, KeyError):
        return [item('net.fixed', 'Rede', None, 'Endereço por confirmar')]


def version(c):
    """A versão que a imagem diz ter. Muitas não dizem."""
    text = (c['Config'].get('Labels') or {}).get('org.opencontainers.image.version') or next((e.split('=', 1)[1] for e in c['Config'].get('Env') or [] if re.match(r'(NEXTCLOUD|MARIADB|PG|REDIS|NODE|NGINX|CADDY)_VERSION=', e)), None)
    return text if text and re.fullmatch(r'[A-Za-z0-9.:_+~-]{1,40}', text) else None


def writable(c):
    """Pastas do servidor onde um container pode escrever, fora dos volumes do Docker."""
    return sum(1 for m in c.get('Mounts', []) if m.get('RW') and m.get('Type') == 'bind')


def age(stamp, now):
    """Dias desde uma data do Docker. As datas do ano 1 ou no futuro querem dizer que não se sabe."""
    found = re.match(r'(\d{4})-(\d\d)-(\d\d)', stamp or '')
    if not found or found[1] < '2000':
        return None
    days = int((now - calendar.timegm((int(found[1]), int(found[2]), int(found[3]), 0, 0, 0))) // 86400)
    return days if days >= 0 else None


def containers(items, images=None, now=0):
    if items is None:
        return [item('docker', 'Docker', None, 'Containers por confirmar')], [], []
    nets, rows, wide = {}, [], []
    for c in items:
        name, host = c['Name'].lstrip('/'), c['HostConfig']
        for n in (c['NetworkSettings'].get('Networks') or {}):
            nets.setdefault(n, []).append(name)
        ports = sorted({b['HostPort'] + '/' + p.split('/')[1] for p, binds in (c['NetworkSettings'].get('Ports') or {}).items() for b in binds or [] if b['HostIp'] in ('', '0.0.0.0', '::')})
        if ports:
            wide.append(name + ' ' + ', '.join(ports))
        rows.append(dict(name=name, writable=writable(c), readonly=bool(host.get('ReadonlyRootfs')), caps=sorted(x.removeprefix('CAP_') for x in host.get('CapAdd') or []),
                         locked=any('no-new-privileges' in x and not x.endswith('false') for x in host.get('SecurityOpt') or []), pinned=pinned(c['Config'].get('Image', '')),
                         restarts=int(c.get('RestartCount') or 0), version=version(c), days=age((images or {}).get(c.get('Image')), now)))
    lost = [c['Name'].lstrip('/') for c in items if c['HostConfig'].get('RestartPolicy', {}).get('Name') in ('', 'no', None)]
    out = [item('docker.ports', 'Docker', not wide, 'Nenhuma porta aberta a toda a rede', 'Abertas a toda a rede, sem passar no UFW: ' + '; '.join(wide), 'Publica a porta só em 127.0.0.1 ou no IP necessário'),
           item('docker.restart', 'Docker', not lost, 'Todos voltam depois de um arranque', 'Não voltam sozinhos: ' + ', '.join(lost))]
    return out, [dict(name=n, containers=sorted(v)) for n, v in sorted(nets.items())], sorted(rows, key=lambda r: r['name'])


def outside(items, read, names=('nextcloud-app-1',)):
    """Um container que arranca antes da rede fica sem DNS até reiniciar. Só interessa nos que precisam da Internet."""
    out = []
    for c in items or []:
        name = c['Name'].lstrip('/')
        if name in names:
            found = re.search(r'^# ExtServers: \[(?:host\()?([^\])]+)', read(c.get('ResolvConfPath') or '') or '', re.M)
            lost = bool(found) and found[1].startswith(('127.', '::1'))
            out.append(item('docker.dns.' + name, 'Docker', None if not found else not lost, name + (' chega à Internet pelo nome' if found else ': DNS por confirmar'), name + ' arrancou sem DNS e não recebe atualizações', 'bash infrastructure/platform/dns/install.sh instalar'))
    return out


def pinned(image):
    """Uma etiqueta móvel, como latest, muda sem aviso numa atualização."""
    if '@sha256:' in image or re.fullmatch(r'(sha256:)?[0-9a-f]{12,64}', image):
        return True
    tag = image.rsplit('/', 1)[-1].partition(':')[2]
    return bool(re.search(r'\d+\.\d+', tag)) or tag == 'local'


def wear(text):
    """Horas, desgaste, setores defeituosos e temperatura. Cada fabricante diz o que quer: o que falta fica por saber."""
    def last(pattern):
        found = re.search(pattern, text or '', re.M)
        return int(found[1].replace(',', '')) if found else None
    raw = lambda name: last(r'^ *\d+ ' + name + r'\s.*?\s(\d+)(?:h\+.*| \(.*\))?$')
    bad = [v for v in (raw('Reallocated_Sector_Ct'), raw('Current_Pending_Sector'), raw('Offline_Uncorrectable'), last(r'^Media and Data Integrity Errors: *([\d,]+)')) if v is not None]
    left = last(r'^ *\d+ (?:Wear_Leveling_Count|SSD_Life_Left|Media_Wearout_Indicator|Percent_Lifetime_Remain)\s+0x\w+\s+(\d+)')
    used = last(r'^Percentage Used: *(\d+)%')
    if used is None and left is not None and left <= 100:
        used = 100 - left
    hot = last(r'^Temperature: *(\d+) Celsius')
    if hot is None:
        # O valor pode vir seguido de mínimos e máximos entre parênteses.
        hot = last(r'^ *\d+ (?:Temperature_Celsius|Airflow_Temperature_Cel)\s+0x\w+\s+\d+\s+\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+(\d+)')
    hours = raw('Power_On_Hours')
    return dict(hours=last(r'^Power On Hours: *([\d,]+)') if hours is None else hours, wear=used, bad=sum(bad) if bad else None, temperature=hot)


def physical(listing):
    return [d for d in (json.loads(listing)['blockdevices'] if listing else []) if d.get('type') == 'disk' and re.fullmatch(r'(sd[a-z]|nvme\d+n\d+|vd[a-z])', d['name'])]


DATA = ('/var/lib/postgresql', '/var/lib/mysql', '/history')


def storage(items, measure):
    """Tamanho das bases de dados, pela pasta que cada container monta."""
    out = []
    for c in items or []:
        name = c['Name'].lstrip('/')
        for m in c.get('Mounts', []):
            if m.get('Destination', '').startswith(DATA) and m.get('Source', '').startswith('/'):
                text = measure(m['Source'])
                if text and text.split()[0].isdigit():
                    # O nome do container do dashboard muda a cada versão.
                    out.append(dict(name='AEGIS, histórico' if m['Destination'] == '/history' else name, bytes=int(text.split()[0])))
                break
    return out


UNITS = dict(B=1, kB=1e3, KB=1e3, MB=1e6, GB=1e9, TB=1e12)


def docker_space(text):
    names = {'Images': 'Imagens', 'Containers': 'Containers', 'Local Volumes': 'Volumes', 'Build Cache': 'Cache de construção'}
    def size(s):
        found = re.match(r'([\d.]+) ?([kKMGT]?B)', s or '')
        return int(float(found[1]) * UNITS[found[2]]) if found else None
    rows = [json.loads(l) for l in (text or '').splitlines() if l.startswith('{')]
    return [dict(kind=names[r['Type']], bytes=size(r.get('Size')), free=size(r.get('Reclaimable'))) for r in rows if r.get('Type') in names and size(r.get('Size')) is not None]


def hardware(listing, cpuinfo, meminfo, release, kernel, model):
    """Sem números de série nem identificadores únicos."""
    pick = lambda p, t: (m[1].strip() if (m := re.search(p, t or '', re.M)) else None)
    memory = pick(r'^MemTotal:\s+(\d+) kB', meminfo)
    return dict(model=model or None, cpu=pick(r'^model name\s*: (.+)$', cpuinfo), threads=len(re.findall(r'^processor\s*:', cpuinfo or '', re.M)) or None, memory=int(memory) * 1024 if memory else None,
                system=pick(r'^PRETTY_NAME="?([^"\n]+)', release), kernel=kernel,
                drives=[dict(name=d['name'], bytes=int(d['size']), kind='HDD' if d.get('rota') in (True, '1') else 'SSD') for d in physical(listing) if str(d.get('size', '')).isdigit()])


def soft(path):
    try:
        return Path(path).read_text(errors='replace').strip()
    except OSError:
        return None


def secrets(files, now):
    out = []
    for name, path in files:
        try:
            info = os.stat(path)
        except OSError:
            continue
        out.append(dict(name=name, days=max(0, int((now - info.st_mtime) // 86400)), open=bool(info.st_mode & 0o004)))
    return out


def collect():
    ids = (run('docker', '--host=unix:///var/run/docker.sock', 'ps', '-q', '--no-trunc') or '').split()
    raw = run('docker', '--host=unix:///var/run/docker.sock', 'container', 'inspect', *ids) if ids else None
    items = json.loads(raw) if raw else None
    found = sorted({c['Image'] for c in items or []})
    raw = run('docker', '--host=unix:///var/run/docker.sock', 'image', 'inspect', *found) if found else None
    images = {i['Id']: i.get('Created') for i in json.loads(raw)} if raw else {}
    checks, nets, rows = containers(items, images, time.time())
    keys = secrets(SECRETS, time.time())
    leaked = [k['name'] for k in keys if k['open']]
    health = lambda name: run('smartctl', '-H', '-A', '/dev/' + name) if shutil.which('smartctl', path=ENV['PATH']) else None
    listing = run('lsblk', '-J', '-b', '-o', 'NAME,TYPE,SIZE,ROTA')
    seen = {d['name']: health(d['name']) for d in physical(listing)}
    checks = [*disks(listing, seen.get, shutil.disk_usage('/')),
              *accounts(Path('/etc/passwd').read_text(), Path('/etc/group').read_text()), *ssh(run('sshd', '-T')), *firewall(run('ufw', 'status', 'verbose')),
              *network(run('ip', '-j', '-4', 'addr'), run('ip', '-4', 'route', 'show', 'default')), *checks, *outside(items, soft),
              item('secrets', 'Credenciais', not leaked if keys else None, 'Nenhuma credencial pode ser lida por todos' if keys else 'Credenciais por confirmar', 'Legíveis por todos: ' + ', '.join(leaked))]
    du = lambda path: run('nice', '-n', '19', 'du', '-sxB1', '--', path, timeout=25)
    model = ' '.join(x for x in (soft('/sys/class/dmi/id/sys_vendor'), soft('/sys/class/dmi/id/product_name')) if x)[:120]
    return dict(schema=1, at=int(time.time()), checks=checks, networks=nets, containers=rows, storage=storage(items, du),
                disks=[dict(name=n, **wear(t)) for n, t in seen.items() if t], docker=docker_space(run('docker', '--host=unix:///var/run/docker.sock', 'system', 'df', '--format', '{{json .}}', timeout=30)),
                hardware=hardware(listing, soft('/proc/cpuinfo'), soft('/proc/meminfo'), soft('/etc/os-release'), os.uname().release, model), secrets=[dict(name=k['name'], days=k['days']) for k in keys])


def main():
    data = json.dumps(collect(), ensure_ascii=False, allow_nan=False)
    with tempfile.NamedTemporaryFile('w', dir=DEST.parent, delete=False) as f:
        f.write(data)
        os.fchmod(f.fileno(), 0o640)
        os.fchown(f.fileno(), 0, 1000)  # O grupo que o dashboard usa, como no inventário Docker.
    os.replace(f.name, DEST)
    print('Estado do servidor publicado.')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (OSError, ValueError, KeyError) as error:
        sys.exit('Falhou: ' + type(error).__name__)
