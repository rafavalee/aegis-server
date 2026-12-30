#!/usr/bin/python3 -I
"""AEGIS · Auditoria do servidor. Só lê: não altera serviços, dados nem configuração.
Uso: sudo python3 -I audit.py [--rapida]
--rapida salta o ensaio de restauro, os testes e a leitura das cópias. Nunca mostra palavras-passe, chaves, MAC, endereços públicos nem conteúdo de ficheiros privados.
As bases SQLite são copiadas para uma pasta temporária e lidas aí. Só escreve os relatórios em ~/auditoria-*."""
import collections, datetime, hashlib, http.client, json, os, re, shutil, sqlite3, subprocess, sys, tempfile, time
from pathlib import Path

HOME = Path('/home/aegis')
DEPLOY = HOME / 'aegis-deployment'
GIT = HOME / 'aegis-github'
LIB = Path('/usr/local/lib')
VAR = Path('/var/lib')
ENV = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/aegis/.local/bin:/home/aegis/bin', 'LC_ALL': 'C', 'HOME': '/root'}
NOW = int(time.time())
DAY = 86400
count = collections.Counter()
lines = []
FAST = '--rapida' in sys.argv
CODE = []


def clean(s):
    s = re.sub(r'\b(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\b', '[mac]', str(s))
    s = re.sub(r'\b[\w.+-]+@[\w-]+\.[\w.]+\b', '[email]', s)
    s = re.sub(r'\b[\w-]+\.[\w-]+\.ts\.net\b', '[tailnet]', s)
    s = re.sub(r'(?i)(?<![\w:.])(?=[0-9a-f:]*:[0-9a-f]*:)(?=[0-9a-f:]*(?:::|(?::[0-9a-f]*){7}))[0-9a-f:]{4,}(?![\w])', '[ipv6]', s)
    def ip(m):
        a, b = int(m[1]), int(m[2])
        private = a in (0, 10, 127) or a == 192 and b == 168 or a == 172 and 16 <= b < 32 or a == 100 and 64 <= b < 128
        return m[0] if private else '[ip público]'
    return re.sub(r'\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b', ip, s)


def out(text=''):
    text = clean(text)
    lines.append(text)
    print(text, flush=True)


def say(mark, point, text):
    count[mark] += 1
    out(f'{mark:<8}{point:<7}{text}')


def ok(good, point, text, bad=None):
    say('OK' if good else 'FALTA', point, text if good or bad is None else bad)


def wait(good, point, text, bad):
    """Só depende de tempo ou de ainda não teres usado a função. Não é uma falha."""
    say('OK' if good else 'ESPERA', point, text if good else bad)


def info(point, text):
    say('VER', point, text)


def run(*args, timeout=30):
    """(código, saída). Código None quando o programa não existe ou demora demais."""
    try:
        r = subprocess.run(args, capture_output=True, text=True, errors='replace', timeout=timeout, env=ENV, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout
    except (OSError, subprocess.TimeoutExpired):
        return None, ''


def docker(*args, **k):
    return run('docker', '--host=unix:///var/run/docker.sock', *args, **k)


def unit(name, *keys):
    text = run('systemctl', 'show', name, *sum((['-p', k] for k in keys), []))[1]
    return dict(l.split('=', 1) for l in text.splitlines() if '=' in l)


def when(ts):
    return datetime.datetime.fromtimestamp(ts).strftime('%d/%m %H:%M')


def rows(path, *queries):
    """Lê uma cópia da base, para nunca criar ficheiros ao lado da original."""
    with tempfile.TemporaryDirectory(prefix='aegis-auditoria-') as tmp:
        for end in ('', '-wal'):
            if Path(str(path) + end).is_file():
                shutil.copyfile(str(path) + end, Path(tmp) / ('x' + end))
        db = sqlite3.connect(Path(tmp) / 'x')
        try:
            got = []
            for q in queries:
                try:
                    got.append(db.execute(q).fetchall())
                except sqlite3.OperationalError:
                    got.append(None)
            return got
        finally:
            db.close()


_containers = None
def containers():
    global _containers
    if _containers is None:
        ids = docker('ps', '-q')[1].split()
        _containers = json.loads(docker('container', 'inspect', *ids)[1]) if ids else []
    return _containers


def find(pattern):
    return [c['Name'].lstrip('/') for c in containers() if re.search(pattern, c['Config']['Image'] + ' ' + c['Name'])]


def history():
    key = json.loads((DEPLOY / 'state.json').read_text())['active']
    c = json.loads(docker('container', 'inspect', key)[1])[0]
    return Path(next(m['Source'] for m in c['Mounts'] if m['Destination'] == '/history'))


# ---------------------------------------------------------------- verificações

def trial():
    active = unit('aegis-ensaio.service', 'ActiveState').get('ActiveState')
    ok(active not in ('active', 'activating'), 'V15', 'Ensaio de diagnóstico já não está a correr', 'O ensaio de diagnóstico ainda está a correr')
    log = HOME / 'aegis/ensaios-diagnostico.tsv'
    done = [l.split('\t')[0] for l in log.read_text().splitlines() if l] if log.exists() else []
    ok(set(done) >= {'filtro', 'site', 'rede', 'sobreposto'}, 'V15', 'Falhas registadas: ' + (', '.join(done) or 'nenhuma'))
    ok(bool(find('rafael-vale-portfolio')), 'V15', 'Portfólio reposto e a correr', 'O container do portfólio não está a correr')
    ok(unit('aegis-nexus.timer', 'ActiveState').get('ActiveState') == 'active', 'V15', 'Recolha Nexus reposta', 'A recolha Nexus está parada')
    pi = find('pihole')
    text = docker('exec', pi[0], 'pihole', 'status')[1] if pi else ''
    ok('blocking is enabled' in text.lower(), 'V5', 'Filtragem do Pi-hole ligada', 'A filtragem do Pi-hole não aparece ligada')


def storage():
    code, text = run('lsblk', '-J', '-o', 'NAME,TYPE,FSTYPE,SIZE,MOUNTPOINTS')
    disks = []
    def walk(items, depth=0):
        for d in items:
            points = ' '.join(m for m in d.get('mountpoints') or [] if m)
            if d['type'] not in ('loop', 'rom'):
                info('V1', '  ' * depth + f"{d['name']} · {d['type']} · {d['size']} · {d.get('fstype') or 'sem formato'} · {points or 'sem montagem'}")
                if d['type'] == 'disk':
                    disks.append(d['name'])
            walk(d.get('children', []), depth + 1)
    if code == 0:
        walk(json.loads(text)['blockdevices'])
    use = shutil.disk_usage('/')
    ok(use.used / use.total < .85, 'V1', f'Disco do sistema a {100 * use.used // use.total}%, {use.free // 1024 ** 3} GiB livres')
    for d in disks:
        code, text = run('smartctl', '-H', '/dev/' + d)
        m = re.search(r'(?:overall-health.*?|Health Status): *(\S+)', text)
        if code is None:
            info('V1', 'smartctl não está instalado: saúde do disco por confirmar')
            break
        info('V1', f'Saúde de {d}: ' + (m[1] if m else 'sem resposta'))
    info('V12.10', f'Discos presentes: {len(disks)}. A V12.10 precisa de um disco externo')


def accounts():
    people = [l.split(':') for l in Path('/etc/passwd').read_text().splitlines()]
    login = [p[0] for p in people if not p[6].endswith(('nologin', 'false', 'sync')) and p[0] != 'root']
    ok(login == ['aegis'], 'V1', 'Contas com sessão, além de root: ' + (', '.join(login) or 'nenhuma'), 'Rever contas com sessão: ' + ', '.join(login))
    info('V1', 'Contas com UID 0: ' + ', '.join(p[0] for p in people if p[2] == '0'))
    groups = {l.split(':')[0]: l.split(':')[3] for l in Path('/etc/group').read_text().splitlines()}
    for g in ('sudo', 'docker', 'systemd-journal'):
        info('V1', f'Grupo {g}: ' + (groups.get(g) or 'vazio'))


def reachable(path):
    """Outro utilizador só chega ao ficheiro se puder atravessar todas as pastas até lá."""
    return all(d.stat().st_mode & 0o001 for d in path.parents)


def permissions():
    code, text = run('find', '/etc', '/usr/local', '/opt', '-xdev', '-type', 'f', '-perm', '-0002')
    found = text.split('\n')[:-1]
    ok(not found, 'V1', 'Nada em /etc, /usr/local ou /opt pode ser escrito por todos', f'{len(found)} ficheiros podem ser escritos por todos: ' + ', '.join(found[:5]))
    secret = re.compile(r'(key|token|secret|pass|credential|telegram|analytics|\.env|\.hash)', re.I)
    loose, seen = [], 0
    for base in [*Path('/etc').glob('aegis*'), HOME / '.config/aegis', HOME / 'aegis']:
        for folder, sub, files in os.walk(base):
            sub[:] = [s for s in sub if s not in ('node_modules', '.git', '.next')]
            for f in files:
                p = Path(folder) / f
                if secret.search(f) and p.suffix not in ('.py', '.sh', '.mjs', '.ts', '.tsx', '.js', '.md', '.pub', '.example', '.crt', '.css') and not p.is_symlink():
                    seen += 1
                    if p.stat().st_mode & 0o004 and reachable(p):
                        loose.append(str(p))
    ok(not loose, 'V18.6', f'{seen} ficheiros com nome de segredo, nenhum ao alcance de outros utilizadores', f'{len(loose)} de {seen} com leitura para todos: ' + ', '.join(loose[:8]))


def network():
    data = json.loads(run('ip', '-j', '-4', 'addr', 'show', 'scope', 'global')[1] or '[]')
    for i in data:
        if re.match(r'(docker|br-|veth|tailscale)', i['ifname']):
            continue
        for a in i['addr_info']:
            fixed = not a.get('dynamic')
            ok(fixed, 'V14.0', f"{i['ifname']} {a['local']}: endereço fixo no Debian", f"{i['ifname']} {a['local']}: atribuído por DHCP. Só é permanente com reserva no router")
    info('V2', 'Rota de saída: ' + (run('ip', '-4', 'route', 'show', 'default')[1].strip() or 'nenhuma'))
    code, text = run('ufw', 'status', 'verbose')
    if code is None:
        say('FALTA', 'V2', 'UFW não está instalado')
    else:
        active = 'Status: active' in text
        ok(active, 'V2', 'UFW ativo', 'UFW instalado mas INATIVO')
        if active:
            ok(bool(re.search(r'Default: deny \(incoming\)', text)), 'V2', 'UFW recusa entradas por omissão')
            rules = [re.sub(r' {2,}', ' · ', l.strip()) for l in text.splitlines() if re.search(r'(ALLOW|DENY|LIMIT|REJECT)', l)]
            for l in rules:
                info('V2', 'Regra: ' + l)
            ssh = [l for l in rules if re.match(r'(22|OpenSSH|SSH)\b', l) and 'ALLOW' in l]
            ok(bool(ssh) and not any('Anywhere' in l.split('ALLOW')[1] for l in ssh), 'V2', 'SSH limitado a origens definidas', 'SSH sem limite de origem visível nas regras')
    code, text = run('sshd', '-T')
    conf = dict(l.split(' ', 1) for l in text.splitlines() if ' ' in l)
    ok(conf.get('permitrootlogin') == 'no', 'V2', 'SSH recusa root', 'SSH, permitrootlogin: ' + conf.get('permitrootlogin', 'desconhecido'))
    ok(conf.get('passwordauthentication') == 'no', 'V2', 'SSH recusa palavra-passe', 'SSH, passwordauthentication: ' + conf.get('passwordauthentication', 'desconhecido'))
    ports = set()
    for l in run('ss', '-H', '-l', '-t', '-n')[1].splitlines():
        host, _, port = l.split()[3].rpartition(':')
        if not re.match(r'(127\.|\[::1\]|\[::ffff:127\.)', host):
            ports.add((int(port), host.split('%')[0]))
    info('V2', 'Portas TCP fora de localhost: ' + ', '.join(f'{h}:{p}' for p, h in sorted(ports)))


def docker_checks():
    cs = containers()
    ok(bool(cs), 'V3', f'{len(cs)} containers a correr', 'Não consegui ler os containers')
    nets = collections.defaultdict(list)
    for c in cs:
        for n in c['NetworkSettings']['Networks'] or {}:
            nets[n].append(c['Name'].lstrip('/'))
    for n, names in sorted(nets.items()):
        info('V3', f'Rede {n}: ' + ', '.join(sorted(names)))
    lost = [c['Name'].lstrip('/') for c in cs if c['HostConfig']['RestartPolicy']['Name'] in ('', 'no')]
    ok(not lost, 'V3', 'Todos têm política de reinício', 'Sem política de reinício: ' + ', '.join(lost))
    info('V3', 'Volumes: ' + ', '.join(sorted(v for v in docker('volume', 'ls', '--format', '{{.Name}}')[1].split() if not re.fullmatch(r'[a-f0-9]{64}', v))))
    published = []
    for c in cs:
        for port, binds in (c['NetworkSettings'].get('Ports') or {}).items():
            published += [f"{c['Name'].lstrip('/')} {b['HostPort']}→{port}" for b in binds or [] if b['HostIp'] in ('', '0.0.0.0', '::')]
    published = sorted(set(published))
    ok(not published, 'V8', 'Nenhum container publica portas para toda a rede', 'Publicadas para toda a rede, e o UFW não as trava: ' + ', '.join(published))
    latest = [c['Name'].lstrip('/') for c in cs if not re.search(r'(@sha256:|:[^/]*\d+\.\d+|^(sha256:)?[0-9a-f]{12,64}$|:local$)', c['Config']['Image'])]
    info('V18.8', f'Imagens sem versão fixa: {len(latest)}' + (' · ' + ', '.join(latest) if latest else ''))
    redis = find('redis')
    if redis:
        text = docker('exec', redis[0], 'redis-cli', 'ping')[1]
        ok('PONG' in text or 'NOAUTH' in text, 'V4', 'Redis responde')
    else:
        say('FALTA', 'V4', 'Nenhum container Redis')
    nc = [c for c in containers() if re.search(r'(^|/)nextcloud([:@]|$)', c['Config']['Image'])]
    if nc:
        name = nc[0]['Name'].lstrip('/')
        text = docker('exec', '-u', 'www-data', name, 'php', 'occ', 'config:system:get', 'memcache.locking')[1]
        ok('Redis' in text, 'V4', 'Nextcloud usa o Redis', 'O Nextcloud não indica o Redis para bloqueio de ficheiros')
    text = run('tailscale', 'serve', 'status')[1]
    info('V6', 'Portas HTTPS privadas: ' + (', '.join(sorted(set(re.findall(r'https://[^\s:]+:(\d+)', text)) | ({'443'} if re.search(r'https://[^\s:]+ ', text) else set()))) or 'nenhuma'))


def keep(dates):
    """O que a política documentada conserva: 3 recentes, 7 diárias, 4 semanais e 6 mensais."""
    newest, kept = sorted(dates, reverse=True), set()
    kept.update(newest[:3])
    for size, group in ((7, lambda d: d[:10]), (4, lambda d: datetime.date.fromisoformat(d[:10]).isocalendar()[:2]), (6, lambda d: d[:7])):
        seen = {}
        for d in newest:
            seen.setdefault(group(d), d)
        kept.update(list(seen.values())[:size])
    return kept


def receipts():
    """O PC confirma cada cópia com um recibo que repete o resumo SHA-256 do arquivo."""
    folder = Path(next(m['Source'] for c in containers() for m in c['Mounts'] if m['Destination'] == '/reports'))
    found = sorted(p for p in folder.glob('*pc*.json') if p.is_file())
    ok(bool(found), 'V10.3', f'Recibos do PC: {len(found)}', 'Nenhum recibo do PC no servidor')
    digests = {}
    for name, path in (('Chérie', VAR / 'aegis-cherie-export/cherie-latest.sha256'), ('infraestrutura', HOME / 'aegis/recovery/infrastructure/export/infrastructure-latest.sha256')):
        if path.is_file():
            digests[path.read_text().split()[0]] = name
    matched = set()
    for p in found:
        r = json.loads(p.read_text())
        name = digests.get(r.get('digest'))
        if name:
            matched.add(name)
        at = r.get('at')
        info('V10.3', f"{p.name}: " + (when(at) if isinstance(at, (int, float)) else 'sem data') + (f' · corresponde à cópia atual da {name}' if name else ' · de uma cópia anterior'))
    if NOW - min([(VAR / 'aegis-cherie-export/cherie-latest.sha256').stat().st_mtime if digests else NOW]) > 86400:
        info('V10.3', 'A cópia da Chérie publicada tem mais de um dia')
    for name in ('Chérie', 'infraestrutura'):
        if name not in matched:
            info('V10.3', f'Sem recibo da cópia atual da {name}. É normal antes das 20:15, ou se só existir no PC')


def databases():
    """Quem manda em cada base. As consultas correm dentro do container, com a credencial que ele já tem."""
    pg = find(r'^postgres.*cherie|cherie.*-db-')
    if pg:
        text = docker('exec', pg[0], 'sh', '-c', 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select rolname,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls from pg_roles where rolcanlogin order by 1"')[1]
        roles = [l.split('|') for l in text.splitlines() if l.count('|') == 4]
        ok(bool(roles), 'V11.9', 'PostgreSQL: ' + '; '.join(r[0] + (' administrador' if r[1] == 't' else ' sem administração' if 't' not in r[2:] else ' com criação de contas ou bases') for r in roles), 'Não consegui listar as contas PostgreSQL')
        reader = docker('exec', pg[0], 'sh', '-c', "psql -X -At -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" -c \"select count(*) from information_schema.role_table_grants where grantee='cherie_catalog_reader' and (privilege_type<>'SELECT' or table_name='Customer')\"")[1].strip()
        if reader:
            ok(reader == '0', 'V11.9', 'A conta do catálogo só lê e não acede a clientes', f'A conta do catálogo tem {reader} permissões a mais')
        app = [r for r in roles if r[0] == 'cherie' and r[1] == 't']
        if app:
            info('V11.9', 'A aplicação Chérie usa uma conta administradora da base. Funciona, mas pode mais do que precisa')
    db = [c['Name'].lstrip('/') for c in containers() if re.search(r'mariadb', c['Config']['Image'])]
    if db:
        text = docker('exec', db[0], 'sh', '-c', 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B -e "select u.User,u.Host,u.Super_priv,u.Grant_priv,u.Create_user_priv,coalesce(json_value(g.Priv,\'$.account_locked\'),0) from mysql.user u join mysql.global_priv g on g.User=u.User and g.Host=u.Host where u.User<>\'\' order by 1,2"')[1]
        users = [l.split('\t') for l in text.splitlines() if l.count('\t') == 5]
        ok(bool(users), 'V11.9', 'MariaDB: ' + '; '.join(f"{u[0]}@{u[1]}" + (' administrador' if 'Y' in u[2:5] else ' sem administração') + (', bloqueado' if u[5] not in ('0', 'false') else '') for u in users), 'Não consegui listar as contas MariaDB')
        if any(u[0] == 'root' and u[1] == '%' and u[5] in ('0', 'false') for u in users):
            info('V11.9', 'root da MariaDB aceita outros containers da mesma rede. A porta não está publicada')


SECRET = re.compile(r"""(?ix)(pass(word|wd|phrase)?|secret|token|api[_-]?key|private[_-]?key|credential|bearer|authorization)\s*['"]?\s*[:=]\s*['"]?(?!["']?\s*$)(?!(?:[\w.-]+:)?/)[^\s$('"{]{6,}|-----BEGIN|\b[0-9]{8,10}:[A-Za-z0-9_-]{30,}|\b[a-f0-9]{40,}\b|\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Z])[A-Za-z0-9+/_-]{36,}={0,2}\b""")


def redact(text):
    out_lines = []
    for l in text.splitlines():
        out_lines.append('[linha ocultada: pode ter um segredo]' if SECRET.search(l) else clean(l))
    return '\n'.join(out_lines)


def pinned(shots, source=Path('/usr/local/lib/aegis-infrastructure/retention.py')):
    """Cópias que a limpeza nunca apaga: as marcadas e as escritas à mão em retention.py."""
    pins = set(re.findall(r"'([a-f0-9]{8})'", source.read_text())) if source.is_file() else set()
    return {s['id'] for s in shots if s.get('id') and ('milestone' in (s.get('tags') or []) or s['id'][:8] in pins)}


def published(data, known, texts):
    """Igual ao Git, igual sem o endereço da casa, ou escrito por um instalador que está no Git."""
    if hashlib.sha256(data).hexdigest() in known:
        return True
    text = data.decode(errors='replace').strip()
    plain = lambda t: re.sub(r'\b(?:192\.168\.\d+|192\.0\.2)\.', 'REDE.', t)
    return len(text) > 200 and any(plain(text) in plain(t) for t in texts)


def templates(script):
    """Unidades que um instalador escreve a partir de um modelo. O que ele preenche pode variar numa linha, o resto não."""
    return [re.compile(re.sub(r'\\\$(?:N|L|D|NET|HIDE|2)(?![A-Za-z])', r'[^\\n]*', re.escape(m))) for m in re.findall(r'<<UNIT\n(.*?)^UNIT$', script, re.S | re.M)]


def missing_code():
    """Junta num ficheiro à parte o código que corre no servidor e não está no Git, com as linhas suspeitas ocultadas."""
    known, texts = set(), []
    for q in GIT.rglob('*'):
        if q.is_file() and not {'.git', 'node_modules'} & set(q.parts) and q.suffix in ('', '.py', '.sh', '.mjs', '.service', '.timer', '.conf') and q.stat().st_size < 200000:
            known.add(hashlib.sha256(q.read_bytes()).hexdigest())
            texts.append(q.read_text(errors='replace'))
    source = GIT / 'infrastructure/extensions/install.sh'
    made = templates(source.read_text()) if source.is_file() else []
    found = []
    for base in ('/usr/local/sbin', '/usr/local/bin', '/usr/local/lib', '/usr/local/libexec', '/etc/systemd/system'):
        for p in sorted(Path(base).glob('**/*')) if Path(base).is_dir() else []:
            if p.is_symlink() or not p.is_file() or p.suffix not in ('', '.py', '.sh', '.mjs', '.service', '.timer', '.conf') or re.search(r'packages|node_modules|\.bak|pre-?v?\d', str(p)):
                continue
            if not re.search(r'aegis|cherie|nextcloud|drill|rehears|restore', str(p), re.I) or p.stat().st_size > 200000:
                continue
            data = p.read_bytes()
            if p.name.startswith('aegis-ext-') and any(m.fullmatch(data.decode(errors='replace')) for m in made):
                continue
            if not published(data, known, texts):
                found.append((p, data.decode(errors='replace')))
    ok(not found, 'V12', 'Todo o código instalado está no Git', f'{len(found)} ficheiros instalados não estão no Git ou são diferentes')
    for p, text in found:
        info('V12', str(p))
        CODE.append(f'##### {p}\n{redact(text)}\n')


def reach():
    """Caminho privado até ao Nextcloud e recusas do dashboard sem sessão."""
    text = run('tailscale', 'serve', 'status', '--json')[1]
    try:
        web = json.loads(text or '{}').get('Web', {})
    except ValueError:
        web = {}
    target = next((h for h, v in web.items() if any(str(x.get('Proxy', '')).endswith(':8080') for x in v.get('Handlers', {}).values())), None)
    if target:
        code, body = run('curl', '-sS', '--max-time', '10', '--noproxy', '*', '--resolve', target.split(':')[0] + ':' + (target.split(':') + ['443'])[1] + ':' + run('tailscale', 'ip', '-4')[1].strip(), 'https://' + target + '/status.php')
        ok('"installed":true' in body.replace(' ', ''), 'V4', 'Nextcloud responde pelo endereço privado da tailnet', 'O Nextcloud não respondeu pelo endereço privado')
    else:
        say('FALTA', 'V4', 'O Nextcloud não está publicado na tailnet')
    funnel = json.loads(text or '{}').get('AllowFunnel') if text.strip().startswith('{') else None
    ok(not any((funnel or {}).values()), 'V8', 'Nenhuma porta da tailnet está aberta à Internet', 'O Tailscale Funnel está a abrir portas à Internet')
    for path in ('/api/shield/incidents', '/api/vault/estado', '/api/shield/servidor'):
        con = http.client.HTTPConnection('127.0.0.1', 8110, timeout=5)
        try:
            con.request('GET', path)
            status = con.getresponse().status
        except OSError:
            status = 'nada'
        finally:
            con.close()
        ok(status == 401, 'V7', f'{path} recusa sem sessão', f'{path} respondeu {status} sem sessão')


def posture():
    p = VAR / 'aegis-shield/posture.json'
    if not p.is_file():
        return say('FALTA', 'V1', 'Coletor do estado do servidor por instalar. Vem no patch')
    d = json.loads(p.read_text())
    ok(NOW - d['at'] < 7200, 'V1', 'Coletor do estado do servidor atual', 'Coletor do estado do servidor parado')
    good = sum(c['level'] == 'ok' for c in d['checks'])
    info('V1-3', f"{good} de {len(d['checks'])} verificações certas. O detalhe está em Shield, Servidor. A rever: " + ('; '.join(c['text'] for c in d['checks'] if c['level'] != 'ok') or 'nada'))
    loose = [c['name'] for c in d['containers'] if c['writable'] and not c['readonly']]
    info('V11.4', f"Containers com escrita no servidor e raiz gravável: {', '.join(loose) or 'nenhum'}")
    info('V11.4', 'Sem no-new-privileges: ' + (', '.join(c['name'] for c in d['containers'] if not c['locked']) or 'nenhum'))
    old = [f"{s['name']} há {s['days']} dias" for s in d['secrets']]
    info('V11.9', 'Idade das credenciais: ' + ', '.join(old))


def diagnosis():
    saved = sorted(HOME.glob('aegis-patch/*/medicao.txt'))
    if saved:
        text = saved[-1].read_text()
        info('V15', 'Medição feita antes do patch, em ' + when(saved[-1].stat().st_mtime))
    else:
        script, log = GIT / 'experiments/diagnosis/medir.mjs', HOME / 'aegis/ensaios-diagnostico.tsv'
        if not script.is_file() or not log.is_file():
            return say('FALTA', 'V11.9', 'Ensaio de diagnóstico por medir')
        key = json.loads((DEPLOY / 'state.json').read_text())['active']
        r = subprocess.run(['docker', '--host=unix:///var/run/docker.sock', 'exec', '-i', '-e', 'ENSAIOS=' + log.read_text(), key, 'node', '--input-type=module', '-'],
                           input=script.read_text(), capture_output=True, text=True, timeout=60, env=ENV)
        text = r.stdout
    ok('Ensaios:' in text, 'V11.9', 'Diagnóstico medido contra causas conhecidas', 'A medição não terminou')
    for l in text.splitlines():
        out('      ' + l)


def restore():
    if FAST:
        return info('V12.11', 'Ensaio de restauro saltado')
    script = GIT / 'infrastructure/recovery/drills/atmosphere.py'
    if not script.is_file():
        return say('FALTA', 'V12.11', 'Ensaio do Atmosphere por instalar. Vem no patch')
    code, text = run('/usr/bin/python3', '-I', str(script), '--json', timeout=300)
    if not text.strip():
        return say('ERRO', 'V12.11', 'O ensaio de restauro do Atmosphere não terminou')
    d = json.loads(text)
    for c in d['checks']:
        ok(c['ok'], 'V12.11', c['name'])
    if d.get('ok'):
        info('V12.11', f"Reposto em {d['seconds']} s, em laboratório. A cópia perdia {d['ageSeconds'] / 3600:.1f} h de leituras")


def suites():
    if FAST:
        return info('1.0', 'Testes saltados')
    for folder in sorted({p.parent for p in GIT.glob('infrastructure/**/test_*.py')} | {GIT / 'dashboard'}):
        r = subprocess.run(['runuser', '-u', 'aegis', '--', 'env', 'PYTHONDONTWRITEBYTECODE=1', 'python3', '-B', '-m', 'unittest', 'discover', '-p', 'test_*.py'],
                           cwd=folder, capture_output=True, text=True, timeout=300, stdin=subprocess.DEVNULL)
        done = re.search(r'Ran (\d+) tests?', r.stderr)
        last = r.stderr.strip().splitlines()[-1] if r.stderr.strip() else 'sem resposta'
        ok(r.returncode == 0 and done and done[1] != '0', '1.0', f"{folder.relative_to(GIT)}: {done[1] if done else 0} testes, {last}", f'{folder.relative_to(GIT)}: {last}')


def cli():
    code, text = run('runuser', '-u', 'aegis', '--', '/usr/local/bin/aegis', 'version')
    info('V10.3', text.strip() or 'CLI sem resposta')
    code, text = run('runuser', '-u', 'aegis', '--', '/usr/local/bin/aegis', 'doctor', timeout=60)
    if code is None or not text:
        return info('V10.3', 'aegis doctor não correu daqui. Corre à mão: aegis doctor')
    ok(code == 0 and 'sem avisos' in text, 'V10.3', 'aegis doctor sem avisos', 'aegis doctor com avisos')
    for l in text.splitlines():
        out('      ' + l)


def backups():
    text = run('systemctl', 'list-units', '--all', '--type=timer', '--no-legend', '--plain')[1]
    timers = sorted(set(re.findall(r'^\s*(\S*(?:aegis|cherie)\S*)\.timer', text, re.M)))
    for n in timers:
        t, s = unit(n + '.timer', 'ActiveState', 'LastTriggerUSec'), unit(n + '.service', 'Result', 'ExecStart')
        good = t.get('ActiveState') == 'active' and s.get('Result') == 'success'
        ok(good, 'V10', f"{n}: ativo, última com sucesso ({t.get('LastTriggerUSec') or 'ainda não desde o arranque'})",
           f"{n}: {t.get('ActiveState')}, resultado {s.get('Result')} ({t.get('LastTriggerUSec') or 'ainda não desde o arranque'})")
    if 'cherie-backup' in timers:
        info('V10.3', 'O trabalho antigo cherie-backup ainda existe. Falta decidir se fica')
    for n in ('aegis-nextcloud-backup',) + tuple(t for t in timers if 'drill' in t or 'ensaio' in t):
        paths = re.findall(r'(/(?:usr/local|home/aegis|opt)/[^\s;,]+)', unit(n + '.service', 'ExecStart').get('ExecStart', ''))
        for p in sorted(set(paths)):
            p = Path(p)
            same = any(q.is_file() and q.stat().st_size == p.stat().st_size and q.read_bytes() == p.read_bytes() for q in GIT.rglob('*' + p.suffix) if '.git' not in q.parts and 'node_modules' not in q.parts) if p.is_file() and GIT.is_dir() else False
            ok(same, 'V12', f'{n}: {p} está no Git', f'{n}: {p} não está no Git')
    folder = VAR / 'aegis-recovery-drills'
    tests = sorted(folder.glob('*.json')) if folder.is_dir() else []
    ok(bool(tests), 'V12.8', f'{len(tests)} ensaios de restauro guardados', 'Nenhum ensaio de restauro guardado')
    for p in tests[-3:]:
        d = json.loads(p.read_text())
        info('V12.8', f"{str(d.get('startedAt'))[:16]} · {d.get('result')} · " + ', '.join(f"{k}: {v.get('result')}" for k, v in (d.get('tests') or {}).items()))
    for name, repo, key in (('Infraestrutura', HOME / 'aegis/recovery/infrastructure/daily-restic', '/etc/aegis-recovery/infrastructure.key'),
                            ('Chérie', VAR / 'aegis-cherie-backup/restic', '/etc/aegis-recovery/cherie-restic.password')):
        code, text = run('restic', '--no-cache', '--no-lock', '-r', str(repo), '--password-file', key, 'snapshots', '--json', timeout=120)
        if code != 0:
            say('ERRO', 'V10.1', name + ': não consegui listar as cópias')
            continue
        shots = json.loads(text) or []
        dates = sorted(s['time'][:16].replace('T', ' ') for s in shots)
        fixed = pinned(shots)
        ok(bool(dates), 'V10.1', f'{name}: {len(dates)} cópias, de {dates[0]} a {dates[-1]}' if dates else name, name + ': sem cópias')
        kept = set(keep(dates))
        extra = sum(1 for s in shots if s['time'][:16].replace('T', ' ') not in kept and s.get('id') not in fixed)
        ok(extra <= 3, 'V10.1', f'{name}: retenção dentro da política, com {len(fixed)} cópias protegidas', f'{name}: {extra} cópias acima da política (3 recentes, 7 dias, 4 semanas, 6 meses). Já sem contar as protegidas')
        by = collections.Counter(d[:10] for d in dates)
        info('V10.1', f'{name}, cópias por dia: ' + ', '.join(f'{k[8:]}/{k[5:7]}={v}' for k, v in sorted(by.items())))
    text = run('journalctl', '-u', 'aegis-infrastructure-backup', '-u', 'aegis-cherie-backup', '--since=-10days', '--no-pager', '-o', 'cat')[1]
    n = len(re.findall(r'(?i)(?:keep \d+ snapshots|remove \d+ snapshots|snapshots have been removed|PASS \S+ automatic retention)', text))
    ok(n > 0, 'V10.1', f'Limpeza agendada vista no diário ({n} linhas)', 'Nenhuma limpeza agendada no diário dos últimos 10 dias')


def installed():
    pairs = {'V11.7': ('aegis-notify/notify.py', 'infrastructure/notifications/notify.py'), 'V11.8': ('aegis-access/access.py', 'infrastructure/access/access.py'),
             'V14.1': ('aegis-nexus/neighbors.py', 'infrastructure/nexus/neighbors.py'), 'V11.6': ('aegis-shield/edge.py', 'dashboard/edge.py'),
             'V11.4': ('aegis-shield/docker-report.py', 'dashboard/docker-report.py'), 'V11.5': ('aegis-shield/perimeter.py', 'dashboard/perimeter.py'),
             'V13': ('aegis-atmosphere.py', 'infrastructure/atmosphere/collector.py'), 'V14.9': ('aegis-infrastructure/export-state.py', 'infrastructure/recovery/state/export-state.py')}
    for point, (a, b) in pairs.items():
        a, b = LIB / a, GIT / b
        if not a.is_file() or not b.is_file():
            say('FALTA', point, f'{a if not a.is_file() else b}: não encontrado')
        else:
            ok(a.read_bytes() == b.read_bytes(), point, f'{a.name}: igual ao Git', f'{a.name}: diferente do que está em ~/aegis-github')
    notify = LIB / 'aegis-notify/notify.py'
    if notify.is_file():
        found = re.findall(r"(?i)['\"][^'\"]*(?:humidade|temperatura do quarto|luminosidade)[^'\"]*['\"]", notify.read_text())
        ok(not found, 'V13.9', 'O emissor do Telegram instalado não tem textos sobre o quarto', 'O emissor do Telegram tem textos sobre o quarto')


def telegram():
    done, meta = rows(VAR / 'aegis-notify/outbox.sqlite', 'SELECT k,t FROM sent', 'SELECT started,n,last FROM meta')
    if not meta:
        return say('FALTA', 'V11.7', 'Sem registo de envios')
    started, n, last = meta[0]
    ok(bool(last), 'V11.7', f"{n} mensagens aceites pelo Telegram desde {when(started)}, a última {when(last or started)}")
    kinds = collections.Counter('resumo diário' if k.startswith('daily-') else 'encerramento' if k.endswith('-') else 'agravamento' if k.endswith('!') else
                                'incidente' if re.fullmatch('[0-9a-f-]{36}', k) else 'Docker' for k, t in done)
    ok(kinds['incidente'] > 0, 'V11.7', 'Avisos enviados nos últimos 30 dias: ' + ', '.join(f'{k} {v}' for k, v in kinds.items()))
    today = dict(done).get('daily-' + str((NOW // DAY - 1) * DAY))
    if today or NOW % DAY >= 8 * 3600 + 600:
        ok(bool(today), 'V13.9', 'Resumo de hoje enviado às ' + when(today or 0)[-5:] + '. Confirma no telemóvel que não fala do quarto', 'O resumo de hoje ainda não foi enviado')
    else:
        info('V13.9', 'O resumo de hoje só sai a partir das 8h')


def shield():
    folder = history()
    host = rows(folder / 'host.sqlite', 'SELECT min(ts),max(ts),count(*) FROM host_samples')[0]
    first, last, n = host[0]
    ok(NOW - last / 1000 < 300, 'V7', f'Histórico do servidor: {n} leituras em {(last - first) / DAY / 1000:.1f} dias', 'O histórico do servidor não está a ser escrito')
    long, = rows(folder / 'host.sqlite', 'SELECT count(*),min(hour),max(hour) FROM host_hours')
    if long is None:
        say('ESPERA', 'V15.1', 'Médias por hora: vêm com o segundo patch')
    else:
        ok(long[0][2] is not None and NOW // 3600 - long[0][2] <= 2, 'V15.1', f'{long[0][0]} horas de médias, atuais', f'{long[0][0]} horas de médias, sem as mais recentes')
        info('V15.1', 'Comparações: 7 dias com ' + str(min(100, 100 * long[0][0] // 168)) + '% das horas, 30 dias com ' + str(min(100, 100 * long[0][0] // 720)) + '%')
    more = rows(folder / 'shield.sqlite', 'SELECT count(*) FROM nx_type', 'SELECT count(*) FROM st_delivery', 'SELECT count(*),max(finish) FROM st_window', 'SELECT body FROM st_value')
    if more[2] is not None:
        cap = rows(folder / 'shield.sqlite', 'SELECT count(DISTINCT day),count(DISTINCT name) FROM cp_size', 'SELECT name,hours,wear,bad,temperature FROM cp_disk WHERE day=(SELECT max(day) FROM cp_disk)')
        if cap[0] is not None:
            wait(cap[0][0][1] > 0, 'V15.4', f'{cap[0][0][1]} bases medidas em {cap[0][0][0]} dias', 'Ainda sem tamanhos de bases. A primeira medição demora até 10 minutos')
            for d in cap[1] or []:
                info('V15.4', f'Disco {d[0]}: {d[1]} h ligado, desgaste {d[2]}, setores ou erros {d[3]}, {d[4]} °C')
        wait(more[0][0][0] > 0, 'V14.8', f'{more[0][0][0]} tipos de equipamento escolhidos por ti', 'Nenhum tipo escolhido por ti. Há palpites automáticos')
        wait(more[1][0][0] > 0, 'V17.5', f'{more[1][0][0]} entregas do Telegram registadas', 'Ainda sem entregas registadas')
        wait(more[2][0][0] > 0, 'V17.6', f'{more[2][0][0]} manutenções registadas', 'Nunca usaste o modo de manutenção')
        if more[3]:
            p = json.loads(more[3][0][0])
            info('V17.5', 'Avisos silenciados: ' + (', '.join(p['muted']) or 'nenhum') + ('' if not p['quiet'] else f" · silêncio das {p['quiet']['from']} h às {p['quiet']['to']} h") + (' · AUTONOMY SUSPENSA' if p['suspended'] else ''))
    q = rows(folder / 'shield.sqlite',
             'SELECT count(*),min(day),sum(opened),sum(slots) FROM shield_days', 'SELECT kind,count(*) FROM access_v1 GROUP BY kind',
             "SELECT CASE WHEN instr(rule,'.') THEN substr(rule,1,instr(rule,'.')-1) ELSE rule END g,count(*) FROM iq_episode GROUP BY g",
             'SELECT rule,count(*) FROM iq_episode GROUP BY rule', 'SELECT kind,day FROM iq_report ORDER BY day', 'SELECT verdict,count(*) FROM au_log GROUP BY verdict',
             'SELECT at FROM au_seen', 'SELECT kind,count(*) FROM nx_device GROUP BY kind', 'SELECT source,count(*) FROM nx_identity GROUP BY source',
             'SELECT trust,count(*) FROM nx_class GROUP BY trust', 'SELECT count(*) FROM nx_class WHERE name IS NOT NULL', 'SELECT count(*) FROM nx_class WHERE same IS NOT NULL',
             'SELECT kind,count(*) FROM nx_event GROUP BY kind', 'SELECT count(*) FROM (SELECT device FROM nx_address GROUP BY device HAVING count(*)>1)',
             'SELECT count(DISTINCT device) FROM nx_identity WHERE private=1', 'SELECT count(*),min(hour),sum(peak) FROM nx_count', 'SELECT count(*),sum(alert) FROM nx_class WHERE alert=1 OR track=1',
             "SELECT count(*) FROM nx_device WHERE kind='fisico' AND seen<" + str(NOW - DAY), 'SELECT source,ok FROM nx_source', 'SELECT count(*) FROM ac_user')
    days, web, areas, rules, reports, auto, seen, kinds, sources, trust, named, joined, events, moved, private, hours, alert, old, fresh, users = q
    text = lambda r: ', '.join(f'{a} {b}' for a, b in r) if r else 'nenhum'
    if days and days[0][0]:
        wait(days[0][0] >= 30, 'V11.9', f'{days[0][0]} dias de histórico de incidentes', f'{days[0][0]} dias de histórico: os 30 dias ainda não estão completos')
    ok(bool(web), 'V11.8', 'Sessões web em 7 dias: ' + text(web))
    ok(bool(areas), 'V15', 'Incidentes guardados por área: ' + text(areas))
    rules = dict(rules or [])
    wait(any(k.startswith('access.devices') for k in rules), 'V14.6', f"Avisos de equipamento novo: {rules.get('access.devices')}", 'Ainda não houve nenhum aviso de equipamento novo')
    wait(any(k.startswith('edge.peak') for k in rules), 'V11.6', 'Picos de tráfego detetados: ' + str(sum(v for k, v in rules.items() if k.startswith('edge.peak'))), 'Nenhum pico detetado')
    daily = [d for k, d in reports or [] if k == 'diario']
    wait(bool(daily), 'V15.5', 'Relatórios diários: ' + ', '.join(daily[-5:]), 'Ainda não existe nenhum relatório diário')
    wait(any(k == 'semanal' for k, d in reports or []), 'V15.5', 'Relatório semanal criado', 'Ainda sem relatório semanal. Só sai à segunda-feira')
    wait(bool(auto), 'V17.1', 'Decisões simuladas: ' + text(auto), 'Ainda sem decisões simuladas')
    wait(bool(seen), 'V17.5', 'Avisos marcados como lidos pelo menos uma vez', 'Nunca carregaste em marcar como lido')
    if kinds is None:
        return say('FALTA', 'V14', 'Sem tabelas do Nexus')
    info('V14.1', 'Equipamentos: ' + text(kinds) + ' · por fonte: ' + text(sources))
    for s, at in fresh or []:
        info('V14.1', f"Fonte {s}: " + (when(at) if at else 'sem leituras'))
    wait(named[0][0] > 0, 'V14.3', f'{named[0][0]} nomes dados por ti', 'Nenhum nome dado por ti nesta base')
    wait(any(k in ('trusted', 'known', 'guest') for k, v in trust or []), 'V14.3', 'Classificação: ' + text(trust), 'Nenhum equipamento classificado')
    wait(joined[0][0] > 0, 'V14.3', f'{joined[0][0]} identidades associadas', 'Nenhuma identidade associada à mão')
    wait(alert is not None and (alert[0][0] or 0) > 0, 'V14.4', f"{(alert or [[0]])[0][0]} equipamentos com histórico ou aviso ligado", 'Nenhum equipamento com histórico ligado')
    wait(bool(events), 'V14.4', 'Linha temporal: ' + text(events), 'Linha temporal vazia')
    wait(moved[0][0] > 0, 'V14.7', f'{moved[0][0]} equipamentos mudaram de IP e mantiveram a identidade', 'Ainda não se viu nenhuma mudança de IP')
    info('V14.7', f'{private[0][0]} equipamentos com endereço aleatório · {old[0][0]} físicos sem sinal há mais de 24 h')
    wait(hours[0][0] >= 24, 'V14.5', f'{hours[0][0]} horas de contagem', f'{hours[0][0]} horas de contagem. São precisas 24')
    info('V16.5', f'Contas de leitura: {users[0][0] if users else 0}')


def access():
    d = json.loads((VAR / 'aegis-edge/public/access.json').read_text())
    ok(NOW - d['at'] < 300, 'V11.8', 'Recolha de acessos atual', 'Recolha de acessos parada')
    t = (d.get('journal') or {}).get('totals')
    names = dict(sshOK='SSH aceites', sshFail='SSH recusados', sudoOpen='sessões sudo', sudoFail='sudo recusados')
    ok(bool(t), 'V11.8', 'Últimas 24 h: ' + ', '.join(f'{names[k]} {v}' for k, v in (t or {}).items()), 'Sem leitura do diário')
    peers = (d.get('tail') or {}).get('peers')
    ok(bool(peers), 'V11.8', f"Tailscale: {len(peers or [])} dispositivos, {sum(p['online'] for p in peers or [])} ligados")
    r = json.loads((VAR / 'aegis-edge/public/report.json').read_text())
    ok(NOW - r['at'] < 900, 'V11.5', 'Relatório dos sites atual', 'Relatório dos sites antigo')
    info('V11.5', 'HTTP dos sites: ' + ', '.join(str(p.get('code', '?')) for p in r['probes']))
    ok(all('total' in w for w in r['waf']), 'V11.5', 'Eventos de segurança Cloudflare: ' + ', '.join(str(w.get('total', '?')) for w in r['waf']), 'Eventos de segurança Cloudflare sem resposta')


def atmosphere():
    q = rows(VAR / 'aegis-atmosphere/room.db', 'SELECT min(ts),max(ts),count(*),count(t),count(adc) FROM samples')[0]
    first, last, n, valid, light = q[0]
    ok(NOW - last < 300, 'V13', f'Sensor a enviar. {n} leituras em {(last - first) / DAY:.1f} dias, {100 * valid / n:.1f}% válidas', f'Última leitura do sensor: {when(last)}')
    ok(light > 0, 'V13', f'Luminosidade em {light} leituras')
    p = VAR / 'aegis-atmosphere/settings.json'
    wait(p.is_file(), 'V13.8', 'Definições do ESP32 guardadas em ' + (when(p.stat().st_mtime) if p.is_file() else ''), 'Ainda não há definições guardadas')


def system():
    failed = [l.split()[0] for l in run('systemctl', 'list-units', '--state=failed', '--no-legend', '--plain')[1].splitlines() if l.split()]
    ok(not failed, 'V1', 'Nenhum serviço em falha', 'Serviços em falha: ' + ', '.join(failed))
    info('1.0', 'Ligado desde ' + run('uptime', '-s')[1].strip())
    text = run('apt-get', '-s', '-o', 'Debug::NoLocking=true', 'upgrade', timeout=60)[1]
    pending = [l for l in text.splitlines() if l.startswith('Inst ')]
    security = sum('security' in l.lower() for l in pending)
    ok(not security, 'V17.4', f'Sem atualizações de segurança pendentes. Outras: {len(pending)}', f'{security} atualizações de segurança pendentes')


MANUAL = '''
A CONFIRMAR COM OS OLHOS (o script não consegue)
  V7      Dashboard no teu telemóvel: todas as páginas cabem no ecrã
  V9      Ctrl+K: procura um equipamento pelo nome e um container
  V13     OLED: roda as páginas; o botão desliga e liga o ecrã
  V13.8   Atmosphere: muda o brilho, guarda e espera por Confirmado
  V13.9   Atmosphere: calibra a luz, escuro e depois claro
  V13.9   Telegram: o resumo de hoje não fala do quarto
  V14     Link: junta um equipamento repetido e filtra por tipo
  V15.5   Intelligence: abre o relatório diário de hoje e os Períodos
  V16.1   Link, Aplicações: marca um favorito e confirma os estados
  V16.2   Vault: procura um ficheiro, abre uma imagem, descarrega-a e vê as versões
  V17     Avisos, Preferências: inicia e termina uma manutenção
  V17.4   Autonomy: confirma as datas do calendário de manutenção
  V18.4   Telemóvel: instala o AEGIS no ecrã principal
'''

SECTIONS = [('CLI', cli), ('Ensaio de ontem', trial), ('Medição do diagnóstico', diagnosis), ('Estado do servidor', posture), ('Armazenamento', storage), ('Contas', accounts),
            ('Permissões', permissions), ('Rede, firewall e SSH', network), ('Docker e serviços', docker_checks), ('Acesso privado', reach), ('Bases de dados', databases),
            ('Backups e restauros', backups), ('Recibos do PC', receipts), ('Ensaio de restauro do Atmosphere', restore), ('Código instalado', installed),
            ('Código que falta no Git', missing_code), ('Telegram', telegram), ('Dashboard, Shield e Nexus', shield), ('Acessos e sites', access), ('Atmosphere', atmosphere),
            ('Testes', suites), ('Sistema', system)]


def write(name, text):
    owner = HOME.stat()
    dest = HOME / name
    fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(text)
        os.fchown(f.fileno(), owner.st_uid, owner.st_gid)
    print('Guardado em', dest)


def main():
    if os.geteuid():
        sys.exit('Corre com sudo: sudo python3 -I ' + Path(__file__).name)
    os.umask(0o077)
    out('AEGIS · auditoria de ' + datetime.datetime.now().strftime('%d/%m/%Y %H:%M') + ' · só leitura')
    for name, check in SECTIONS:
        out('\n' + name.upper())
        try:
            check()
        except Exception as error:  # Uma secção que falha não esconde as outras.
            say('ERRO', '', f'Secção interrompida: {type(error).__name__}, linha {error.__traceback__.tb_next.tb_lineno if error.__traceback__.tb_next else "?"}')
    out(MANUAL)
    out('RESUMO  ' + ' · '.join(f'{k} {count[k]}' for k in ('OK', 'FALTA', 'ESPERA', 'VER', 'ERRO')))
    if HOME.is_dir():
        stamp = time.strftime('%Y%m%d-%H%M%S')
        write(f'auditoria-{stamp}.txt', '\n'.join(lines) + '\n')
        if CODE:
            write(f'auditoria-{stamp}-codigo.txt', 'Código instalado que não está no Git. Confirma que não há segredos antes de partilhar.\n\n' + '\n'.join(CODE))


if __name__ == '__main__':
    main()
