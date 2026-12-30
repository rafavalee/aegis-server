#!/usr/bin/python3 -I
"""Root. Prepara as cópias que o PC vem buscar: Nextcloud, num repositório cifrado próprio, e o repositório do Immich, que já o é.
O PC só recebe ficheiros cifrados. As chaves ficam em /etc/aegis-recovery e tens de as guardar fora do servidor.
Uso: sudo python3 -I exportar.py"""
import fcntl, hashlib, json, os, pwd, re, secrets, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

NEXTCLOUD = Path('/var/backups/aegis-nextcloud')
KEYS = Path('/etc/aegis-recovery')
STATE = Path('/var/lib/aegis-pc')
FOLDER = r'nextcloud-\d{8}T\d{6}Z-[a-zA-Z0-9]{8}'
MAX = 20 * 1024 ** 3
RESERVE = 40 * 1024 ** 3
PATHS = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/aegis/.local/bin'


def restic(repo, key, *args):
    tool = shutil.which('restic', path=PATHS)
    if not tool:
        raise RuntimeError('restic não encontrado')
    subprocess.run([tool, '--no-cache', '--quiet', '-r', str(repo), '--password-file', str(key), *args], check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, env={'PATH': PATHS, 'HOME': '/root'}, timeout=3600)


def size(folder):
    return sum(f.stat().st_size for f in folder.rglob('*') if f.is_file())


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def nextcloud(source, keys, state):
    """A última cópia local, confirmada antes de entrar no repositório."""
    found = sorted(p for p in source.iterdir() if re.fullmatch(FOLDER, p.name) and p.is_dir() and not p.is_symlink())
    if not found:
        raise RuntimeError('Sem cópias do Nextcloud')
    copy = found[-1]
    if (copy / 'SHA256SUMS').read_text() != ''.join(f'{digest(copy / n)}  {n}\n' for n in ('database.sql', 'html.tar')):
        raise RuntimeError('A última cópia do Nextcloud não está intacta')
    key, repo = keys / 'nextcloud-pc.key', state / 'nextcloud'
    if not key.exists():
        with open(os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
            f.write(secrets.token_hex(32) + '\n')
        print(f'Criei uma chave nova. Guarda-a fora do servidor, sem a colar no chat:  sudo cat {key}')
    if not (repo / 'config').is_file():
        restic(repo, key, 'init')
    # Um caminho fixo, para cada cópia só acrescentar o que mudou.
    fixed = state / 'atual'
    shutil.rmtree(fixed, ignore_errors=True)
    fixed.mkdir(mode=0o700)
    try:
        for n in ('database.sql', 'html.tar', 'SHA256SUMS'):
            os.link(copy / n, fixed / n) if os.stat(copy).st_dev == os.stat(state).st_dev else shutil.copy2(copy / n, fixed / n)
        restic(repo, key, 'backup', '--tag', 'nextcloud-pc', str(fixed))
    finally:
        shutil.rmtree(fixed, ignore_errors=True)
    restic(repo, key, 'forget', '--tag', 'nextcloud-pc', '--group-by', 'tags', '--keep-daily', '3', '--prune')
    restic(repo, key, 'check', '--read-data')
    return repo


def pack(repo, name, out, group):
    if size(repo) > MAX:
        raise RuntimeError(f'{name}: mais de {MAX // 1024 ** 3} GiB. Precisa de um disco externo, não desta via')
    if shutil.disk_usage(out).free - size(repo) < RESERVE:
        raise RuntimeError('Espaço livre insuficiente no servidor')
    with tempfile.NamedTemporaryFile(dir=out, prefix='.', delete=False) as f:
        partial = Path(f.name)
    try:
        with tarfile.open(partial, 'w') as tar:
            tar.add(repo, arcname=name)
        os.chmod(partial, 0o640)
        if group is not None:
            os.chown(partial, 0, group)
        os.replace(partial, out / (name + '.tar'))
    finally:
        partial.unlink(missing_ok=True)


def export(source=NEXTCLOUD, keys=KEYS, state=STATE, immich=None, group=None):
    out = state / 'para-o-pc'
    for folder, mode in ((state, 0o750), (out, 0o750)):
        folder.mkdir(mode=mode, exist_ok=True)
        os.chmod(folder, mode)
        if group is not None:
            os.chown(folder, 0, group)
    problems = []
    parts = [('nextcloud', lambda: nextcloud(source, keys, state))] + ([('immich', lambda: immich)] if immich else [])
    for name, make in parts:
        try:
            pack(make(), name, out, group)
            print('Pronta para o PC:', name)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            problems.append(name)
            print(f'FALHOU {name}:', str(error) if isinstance(error, RuntimeError) else type(error).__name__)
    # O recibo é o último: enquanto não muda, o PC continua a ver o conjunto anterior.
    text = ''.join(f'{digest(p)}  {p.name}\n' for p in sorted(out.glob('*.tar')))
    tmp = out / '.SHA256SUMS'
    tmp.write_text(text)
    os.chmod(tmp, 0o640)
    if group is not None:
        os.chown(tmp, 0, group)
    os.replace(tmp, out / 'SHA256SUMS')
    return problems


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    os.umask(0o077)
    group, immich = pwd.getpwnam('aegis').pw_gid, None
    try:
        immich = Path(json.loads((KEYS / 'immich.json').read_text())['repositorio'])
    except (OSError, ValueError, KeyError):
        pass
    STATE.mkdir(mode=0o750, exist_ok=True)
    with open(STATE / '.trinco', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        sys.exit(1 if export(immich=immich if immich and (immich / 'config').is_file() else None, group=group) else 0)


if __name__ == '__main__':
    main()
