#!/usr/bin/python3 -I
"""Root. Junta num arquivo o estado que o backup diário não lia: histórico ativo do
dashboard, coletores, Atmosphere e Mosquitto. O resultado segue para o repositório cifrado."""
import json, os, re, shutil, sqlite3, stat, subprocess, sys, tarfile, tempfile, time, grp
from pathlib import Path

ETC = ['aegis-atmosphere', 'aegis-edge', 'aegis-perimeter', 'aegis-notify', 'aegis-notify-daily', 'aegis-nexus', 'mosquitto']
STATE = ['aegis-atmosphere', 'aegis-access', 'aegis-nexus', 'aegis-notify', 'aegis-edge', 'aegis-shield', 'aegis-recovery-drills']
CODE = ['usr/local/lib', 'usr/local/libexec', 'usr/local/sbin', 'usr/local/bin', 'etc/systemd/system']
REQUIRED = ['var/lib/aegis-atmosphere/room.db', 'etc/aegis-atmosphere/ca.crt', 'etc/mosquitto/atmosphere/acl']
LIMIT = 1 << 30


def mounted(key):
    """Pasta que o container ativo tem montada em /history, segundo o Docker."""
    done = subprocess.run(['/usr/bin/docker', '--host=unix:///var/run/docker.sock', 'container', 'inspect', key],
                          capture_output=True, text=True, timeout=20)
    if done.returncode:
        raise RuntimeError('O Docker não encontrou a versão ativa do dashboard')
    return next(m['Source'] for m in json.loads(done.stdout)[0]['Mounts'] if m['Destination'] == '/history')


def active_history(deploy, find=mounted):
    """Uma preview também escreve. Só a montagem da versão ativa diz qual é o histórico certo."""
    try:
        key = json.loads((deploy / 'state.json').read_text())['active']
        if not re.fullmatch(r'[a-f0-9]{64}', key):
            raise ValueError()
        folder = deploy / Path(find(key)).name
        if not folder.name.startswith('history-'):
            raise ValueError()
    except (OSError, ValueError, KeyError, TypeError, IndexError, StopIteration, subprocess.SubprocessError):
        raise RuntimeError('Sem a pasta de histórico da versão ativa') from None
    if folder.is_symlink() or not (folder / 'shield.sqlite').is_file():
        raise RuntimeError('Sem histórico ativo do dashboard')
    written = max(f.stat().st_mtime for f in folder.glob('shield.sqlite*'))
    if time.time() - written > 3600:
        raise RuntimeError('O histórico ativo não é escrito há mais de uma hora')
    return folder


def sources(root, find=mounted):
    deploy = root / 'home/aegis/aegis-deployment'
    lost = [p for p in REQUIRED if not (root / p).is_file()]
    if lost:
        raise RuntimeError('Faltam ficheiros esperados: ' + ', '.join(lost))
    found = [root / 'etc' / n for n in ETC] + [root / 'var/lib' / n for n in STATE]
    for folder in CODE:
        found += sorted((root / folder).glob('aegis*'))
    found += [active_history(deploy, find), deploy / 'state.json', deploy / 'history.jsonl']
    return [p for p in found if p.exists() or p.is_symlink()]


def copy_db(src, dst):
    a = sqlite3.connect(src.resolve().as_uri() + '?mode=ro', uri=True, timeout=10)
    b = sqlite3.connect(dst)
    try:
        a.backup(b)
        b.execute('PRAGMA journal_mode=DELETE').fetchone()
        if b.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise RuntimeError('SQLite inválido: ' + src.name)
    finally:
        a.close()
        b.close()


def stage(root, out, find=mounted):
    databases, total = 0, 0
    for top in sources(root, find):
        files = [top] if top.is_symlink() or top.is_file() else sorted(top.rglob('*'))
        for f in files:
            info = f.lstat()
            dst = out / f.relative_to(root)
            if stat.S_ISLNK(info.st_mode):
                dst.parent.mkdir(parents=True, exist_ok=True)
                os.symlink(os.readlink(f), dst)
            elif stat.S_ISREG(info.st_mode) and not f.name.endswith(('-wal', '-shm', '-journal')):
                total += info.st_size
                if total > LIMIT:
                    raise RuntimeError('Mais de 1 GiB de estado. Rever antes de continuar.')
                dst.parent.mkdir(parents=True, exist_ok=True)
                with f.open('rb') as h:
                    is_db = h.read(16) == b'SQLite format 3\x00'
                if is_db:
                    copy_db(f, dst)
                    databases += 1
                else:
                    shutil.copy2(f, dst)
    return databases


def export(root, target, gid=None, find=mounted):
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        data = Path(tmp) / 'state'
        data.mkdir()
        databases = stage(root, data, find)
        partial = Path(tmp) / 'state.tar.gz'
        with tarfile.open(partial, 'w:gz', compresslevel=1) as tar:
            tar.add(data, arcname='state')
        os.chmod(partial, 0o640)
        if gid is not None:
            os.chown(partial, 0, gid)
        os.replace(partial, target)
    return databases


if __name__ == '__main__':
    os.umask(0o077)
    folder = Path('/run/aegis-state-export')
    try:
        folder.mkdir(mode=0o750, exist_ok=True)
        os.chmod(folder, 0o750)
        gid = grp.getgrnam('aegis').gr_gid
        os.chown(folder, 0, gid)
        print('Estado exportado. SQLite:', export(Path('/'), folder / 'state.tar.gz', gid))
    except (KeyError, OSError, RuntimeError, sqlite3.Error) as error:
        sys.exit('Exportação do estado falhou: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
