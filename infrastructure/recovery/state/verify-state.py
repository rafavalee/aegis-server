#!/usr/bin/python3 -I
"""Root. Restaura o último backup diário para uma pasta temporária e verifica o estado.
Só lê o repositório (--no-lock). Não escreve em serviços nem em dados de produção."""
import os, runpy, shutil, sqlite3, subprocess, sys, tarfile, tempfile
from pathlib import Path

REPO = Path('/home/aegis/aegis/recovery/infrastructure/daily-restic')
KEY = Path('/etc/aegis-recovery/infrastructure.key')
REQUIRED = runpy.run_path(str(Path(__file__).with_name('export-state.py')))['REQUIRED']


def check(archive, work):
    """Extrai state.tar.gz e devolve (ficheiros, bases SQLite). Falha se faltar algo."""
    with tarfile.open(archive) as tar:
        tar.extractall(work, filter='tar')
    state = work / 'state'
    lost = [p for p in REQUIRED if not (state / p).is_file()]
    if not list(state.glob('home/aegis/aegis-deployment/history-*/shield.sqlite')):
        lost.append('histórico do Shield')
    if lost:
        raise RuntimeError('Faltam: ' + ', '.join(lost))
    files = [f for f in state.rglob('*') if f.is_file() and not f.is_symlink()]
    databases = 0
    for f in files:
        with f.open('rb') as h:
            if h.read(16) != b'SQLite format 3\x00':
                continue
        db = sqlite3.connect(f.as_uri() + '?mode=ro', uri=True)
        try:
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise RuntimeError('SQLite inválido: ' + f.name)
        finally:
            db.close()
        databases += 1
    return len(files), databases


def main(repo=REPO, key=KEY):
    restic = shutil.which('restic') or shutil.which('restic', path='/usr/local/bin:/home/aegis/.local/bin:/home/aegis/bin')
    if not restic:
        sys.exit('restic não encontrado.')
    with tempfile.TemporaryDirectory(dir='/var/tmp') as tmp:
        work = Path(tmp)
        subprocess.run([restic, '--no-cache', '--no-lock', '-r', str(repo), '--password-file', str(key),
                        'restore', 'latest', '--tag', 'infra-daily', '--target', str(work / 'restored')],
                       check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        archive = work / 'restored/payload/services/state/state.tar.gz'
        if not archive.is_file():
            sys.exit('FALHOU: o último backup não contém o estado.')
        files, databases = check(archive, work)
    print(f'PASS: estado restaurado e verificado. Ficheiros: {files} SQLite: {databases}. Cópia temporária apagada.')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (OSError, RuntimeError, sqlite3.Error, tarfile.TarError, subprocess.CalledProcessError) as error:
        sys.exit('FALHOU: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
