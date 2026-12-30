#!/usr/bin/python3 -I
"""Ensaio de restauro do Atmosphere a partir do backup cifrado, sem tocar na produção.
Repõe certificados, credenciais, histórico e coletor numa pasta temporária, arranca um broker em 127.0.0.1 e confirma que
as credenciais repostas entram, que as erradas não, e que o histórico volta a ser servido. Apaga tudo no fim.
Uso: sudo python3 -I atmosphere.py [--json]"""
import importlib.util, json, os, re, shutil, socket, sqlite3, ssl, subprocess, sys, tarfile, tempfile, threading, time, types, urllib.request
from pathlib import Path

REPO = Path('/home/aegis/aegis/recovery/infrastructure/daily-restic')
KEY = Path('/etc/aegis-recovery/infrastructure.key')
NEEDED = ('etc/aegis-atmosphere/ca.crt', 'etc/aegis-atmosphere/reader', 'etc/aegis-atmosphere/control', 'etc/mosquitto/atmosphere/mosquitto.conf',
          'etc/mosquitto/atmosphere/server.crt', 'etc/mosquitto/atmosphere/server.key', 'etc/mosquitto/atmosphere/passwd', 'etc/mosquitto/atmosphere/acl',
          'var/lib/aegis-atmosphere/room.db', 'usr/local/lib/aegis-atmosphere.py')


def restore(repo, key, work):
    """Só o arquivo de estado mais recente. Devolve a pasta e a idade da cópia, em segundos."""
    restic = shutil.which('restic', path='/usr/local/bin:/usr/bin:/home/aegis/.local/bin:/home/aegis/bin')
    if not restic:
        raise RuntimeError('restic não encontrado')
    base = [restic, '--no-cache', '--no-lock', '-r', str(repo), '--password-file', str(key)]
    quiet = dict(check=True, stdin=subprocess.DEVNULL)
    found = json.loads(subprocess.run([*base, 'snapshots', '--json', '--tag', 'infra-daily'], stdout=subprocess.PIPE, **quiet).stdout or '[]')
    if not found:
        raise RuntimeError('Sem cópias da infraestrutura')
    last = max(found, key=lambda s: s['time'])
    subprocess.run([*base, 'restore', last['id'], '--target', str(work / 'copy'), '--include', '/payload/services/state/state.tar.gz'], stdout=subprocess.DEVNULL, **quiet)
    archive = work / 'copy/payload/services/state/state.tar.gz'
    if not archive.is_file():
        raise RuntimeError('A cópia mais recente não inclui o estado')
    with tarfile.open(archive) as tar:
        tar.extractall(work, filter='tar')
    return work / 'state'


def port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def packet(user, password):
    text = lambda s: len(s.encode()).to_bytes(2, 'big') + s.encode()
    flags = 0x02 | (0xC0 if user else 0)
    body = text('MQTT') + bytes([4, flags, 0, 10]) + text('ensaio') + (text(user) + text(password) if user else b'')
    return bytes([0x10, len(body)]) + body


def enter(number, name, ca, user=None, password=None):
    """O broker aceita estas credenciais? O nome no certificado tem de ser o do servidor original."""
    context = ssl.create_default_context(cafile=str(ca))
    context.verify_flags &= ~getattr(ssl, 'VERIFY_X509_STRICT', 0)
    with socket.create_connection(('127.0.0.1', number), 5) as raw, context.wrap_socket(raw, server_hostname=name) as s:
        try:
            s.sendall(packet(user, password))
            reply = s.recv(4)
        except OSError:
            return False
        return len(reply) == 4 and reply[0] == 0x20 and reply[3] == 0


def broker(state, work, number):
    folder = state / 'etc/mosquitto/atmosphere'
    text = (folder / 'mosquitto.conf').read_text()
    address = re.search(r'^listener 8883 ([0-9.]+)\s*$', text, re.M)
    if not address:
        raise RuntimeError('Configuração do broker diferente do esperado')
    text = text.replace(address[0], f'listener {number} 127.0.0.1').replace('/etc/mosquitto/atmosphere', str(folder))
    lab = work / 'broker.conf'
    lab.write_text(text + ('\nuser root\n' if os.geteuid() == 0 else '\n'))
    return address[1], subprocess.Popen(['/usr/sbin/mosquitto', '-c', str(lab)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def history(state, number):
    """Corre o coletor reposto, sem o ligar ao broker, e pede-lhe o histórico."""
    for name in ('paho', 'paho.mqtt', 'paho.mqtt.client'):
        sys.modules.setdefault(name, types.ModuleType(name))
    sys.modules['paho'].mqtt, sys.modules['paho.mqtt'].client = sys.modules['paho.mqtt'], sys.modules['paho.mqtt.client']
    spec = importlib.util.spec_from_file_location('coletor_reposto', state / 'usr/local/lib/aegis-atmosphere.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.DB = str(state / 'var/lib/aegis-atmosphere/room.db')
    module.BASE = state / 'etc/aegis-atmosphere'
    server = module.Server(('127.0.0.1', number), module.API)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with direct.open(f'http://127.0.0.1:{number}/history/90d', timeout=10) as r:
            return json.load(r)['rows']
    finally:
        server.shutdown()
        server.server_close()


def drill(work, load=lambda work: restore(REPO, KEY, work)):
    began, now, checks = time.monotonic(), time.time(), []
    add = lambda name, ok: checks.append(dict(name=name, ok=bool(ok)))
    state = load(work)
    lost = [n for n in NEEDED if not (state / n).is_file()]
    add('Certificados, credenciais, histórico e coletor na cópia', not lost)
    if lost:
        return dict(ok=False, checks=checks, missing=lost)
    ca, db = state / 'etc/aegis-atmosphere/ca.crt', state / 'var/lib/aegis-atmosphere/room.db'
    con = sqlite3.connect(db)
    try:
        add('Histórico íntegro', con.execute('PRAGMA integrity_check').fetchall() == [('ok',)])
        total, last = con.execute('SELECT count(*),max(ts) FROM samples').fetchone()
    finally:
        con.close()
    number = port()
    address, process = broker(state, work, number)
    try:
        for _ in range(100):
            try:
                socket.create_connection(('127.0.0.1', number), 1).close()
                break
            except OSError:
                if process.poll() is not None:
                    raise RuntimeError('O broker reposto não arrancou') from None
                time.sleep(0.1)
        reader = (state / 'etc/aegis-atmosphere/reader').read_text().strip()
        add('Certificado reposto válido e credencial do coletor aceite', enter(number, address, ca, 'collector', reader))
        add('Credencial errada recusada', not enter(number, address, ca, 'collector', 'errada-de-proposito'))
        add('Ligação anónima recusada', not enter(number, address, ca))
    finally:
        process.terminate()
        try:
            process.wait(10)
        except subprocess.TimeoutExpired:
            process.kill()
    rows = history(state, port())
    add('Histórico servido pelo coletor reposto', bool(rows) and sum(r['total'] for r in rows) > 0)
    return dict(ok=all(c['ok'] for c in checks), checks=checks, seconds=round(time.monotonic() - began, 1), samples=total, ageSeconds=max(0, int(now - last)) if last else None)


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    os.umask(0o077)
    with tempfile.TemporaryDirectory(dir='/var/tmp', prefix='aegis-ensaio-') as tmp:
        result = drill(Path(tmp))
    if '--json' in sys.argv:
        print(json.dumps(result, ensure_ascii=False))
    else:
        for c in result['checks']:
            print('PASS ' if c['ok'] else 'FALHA', c['name'])
        if 'seconds' in result:
            print(f"Tempo de reposição em laboratório: {result['seconds']} s. Leituras: {result['samples']}. Idade da última leitura: {(result['ageSeconds'] or 0) / 3600:.1f} h.")
    sys.exit(0 if result['ok'] else 1)


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, ValueError, KeyError, sqlite3.Error, tarfile.TarError, subprocess.CalledProcessError) as error:
        sys.exit('FALHOU: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
