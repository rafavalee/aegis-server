#!/usr/bin/python3 -I
"""Servidor central: pede o estado a cada máquina por SSH e publica-o para o dashboard. Uma máquina parada não atrasa as outras."""
import concurrent.futures, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path

ETC = Path('/etc/aegis-fleet')
DEST = Path('/var/lib/aegis-shield/frota.json')
NAME = re.compile('[a-z][a-z0-9-]{0,30}')
ADDRESS = re.compile(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}')
LIMIT = 16384


def machines(path):
    rows = json.loads(path.read_text())
    if not isinstance(rows, list) or len(rows) > 20 or len({r['name'] for r in rows}) != len(rows):
        raise ValueError('Lista de máquinas inválida')
    for r in rows:
        if set(r) != {'name', 'address', 'port'} or not NAME.fullmatch(r['name']) or not ADDRESS.fullmatch(r['address']) or type(r['port']) is not int or not 0 < r['port'] < 65536:
            raise ValueError('Máquina inválida')
    return rows


def command(m, etc):
    # Sem a chave do servidor já confirmada, não liga. Nada da configuração SSH do sistema muda isto.
    return ['ssh', '-F', '/dev/null', '-T', '-i', str(etc / 'chave'), '-p', str(m['port']), '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(etc / 'conhecidas'),
            '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2', '-o', 'ClearAllForwardings=yes', 'aegis-agent@' + m['address']]


def ask(m, etc=ETC, run=subprocess.run):
    try:
        r = run(command(m, etc), capture_output=True, timeout=25, stdin=subprocess.DEVNULL, env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'})
        if r.returncode:
            text = r.stderr.decode(errors='replace')
            why = 'A identidade da máquina mudou' if 'HOST IDENTIFICATION' in text or 'Host key verification' in text else 'Chave recusada' if 'Permission denied' in text else 'Sem ligação'
            return dict(name=m['name'], error=why, data=None)
        if len(r.stdout) > LIMIT:
            return dict(name=m['name'], error='Resposta inválida', data=None)
        data = json.loads(r.stdout)
        if not isinstance(data, dict) or data.get('schema') != 1:
            raise ValueError()
        return dict(name=m['name'], error=None, data=data)
    except subprocess.TimeoutExpired:
        return dict(name=m['name'], error='Sem ligação', data=None)
    except ValueError:
        return dict(name=m['name'], error='Resposta inválida', data=None)


def main():
    rows = machines(ETC / 'maquinas.json')
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        found = list(pool.map(ask, rows))
    with tempfile.NamedTemporaryFile('w', dir=DEST.parent, delete=False) as f:
        json.dump(dict(schema=1, at=int(time.time()), machines=found), f, ensure_ascii=False, allow_nan=False)
        os.fchmod(f.fileno(), 0o640)
        os.fchown(f.fileno(), 0, 1000)
    os.replace(f.name, DEST)
    print('Máquinas:', len(found), '· com resposta:', sum(m['error'] is None for m in found))


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit('Falhou: ' + type(error).__name__)
