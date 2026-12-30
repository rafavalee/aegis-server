#!/usr/bin/python3 -I
"""Root. Restaura o último backup diário para uma pasta temporária e verifica o estado.
Só lê o repositório (--no-lock). Não escreve em serviços nem em dados de produção."""
import json, os, re, runpy, shutil, sqlite3, subprocess, sys, tarfile, tempfile, time
from pathlib import Path

REPO = Path('/home/aegis/aegis/recovery/infrastructure/daily-restic')
KEY = Path('/etc/aegis-recovery/infrastructure.key')
REQUIRED = runpy.run_path(str(Path(__file__).with_name('export-state.py')))['REQUIRED']


def tables(path, wanted):
    """Abre a base, confirma que está inteira e que cada tabela pedida existe. Devolve as linhas de cada uma."""
    with path.open('rb') as f:
        if f.read(16) != b'SQLite format 3\x00':
            raise RuntimeError('Não é uma base SQLite: ' + path.name)
    db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
    try:
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise RuntimeError('SQLite inválido: ' + path.name)
        names = {n for (n,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        lost = [t for t in wanted if t not in names]
        if lost:
            raise RuntimeError(f'{path.name} sem as tabelas: ' + ', '.join(lost))
        return {t: db.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0] for t in wanted}
    except sqlite3.DatabaseError:
        raise RuntimeError('SQLite inválido: ' + path.name) from None
    finally:
        db.close()


def certificate(path):
    if subprocess.run(['openssl', 'x509', '-in', str(path), '-noout', '-checkend', '0'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        raise RuntimeError('Certificado ilegível ou fora do prazo: ' + path.name)


def active(state):
    """A pasta de histórico da cópia. O exportador só guarda a da versão ativa."""
    found = [p for p in state.glob('home/aegis/aegis-deployment/history-*') if (p / 'shield.sqlite').is_file()]
    if len(found) != 1:
        raise RuntimeError(f'Esperava um histórico do dashboard e encontrei {len(found)}')
    return found[0]


def check(archive, work):
    """Extrai state.tar.gz e devolve (ficheiros, bases SQLite). Falha se faltar algo ou se o conteúdo não servir.
    Existir não chega: um ficheiro vazio com o nome certo já passou por uma cópia boa."""
    with tarfile.open(archive) as tar:
        tar.extractall(work, filter='tar')
    state = work / 'state'
    lost = [p for p in REQUIRED if not (state / p).is_file()]
    if lost:
        raise RuntimeError('Faltam: ' + ', '.join(lost))
    history = active(state)
    empty = [p for p in REQUIRED if not (state / p).stat().st_size]
    if empty:
        raise RuntimeError('Vazios: ' + ', '.join(empty))
    if not tables(state / 'var/lib/aegis-atmosphere/room.db', ['samples'])['samples']:
        raise RuntimeError('O histórico do quarto não tem leituras')
    if not tables(history / 'shield.sqlite', ['shield_v1'])['shield_v1']:
        raise RuntimeError('O histórico do Shield está vazio')
    if (history / 'host.sqlite').exists():
        tables(history / 'host.sqlite', ['host_samples'])
    certificate(state / 'etc/aegis-atmosphere/ca.crt')
    try:
        key = json.loads((state / 'home/aegis/aegis-deployment/state.json').read_text())['active']
        if not re.fullmatch('[a-f0-9]{64}', key):
            raise ValueError()
    except (OSError, ValueError, KeyError, TypeError):
        raise RuntimeError('Registo da versão ativa em falta ou ilegível') from None
    broker = state / 'etc/mosquitto/atmosphere/mosquitto.conf'
    if broker.exists() and not re.search(r'^listener \d+', broker.read_text(errors='replace'), re.M):
        raise RuntimeError('Configuração do broker sem listener')
    # Com a recolha do Nexus instalada, a cópia tem de trazer equipamentos.
    if (state / 'var/lib/aegis-nexus').is_dir() or (state / 'etc/systemd/system/aegis-nexus.service').exists():
        if not tables(history / 'shield.sqlite', ['nx_device', 'nx_identity', 'nx_event', 'nx_source'])['nx_device']:
            raise RuntimeError('O Nexus está instalado e a cópia não tem equipamentos')
    files, databases = [f for f in state.rglob('*') if f.is_file() and not f.is_symlink()], 0
    for f in files:
        with f.open('rb') as h:
            real = h.read(16) == b'SQLite format 3\x00'
        # Uma base vazia pode ainda não ter sido usada. Uma com outro conteúdo está estragada.
        if real or (f.suffix in ('.db', '.sqlite', '.sqlite3') and f.stat().st_size):
            tables(f, [])
            databases += 1
    return len(files), databases


def nexus(work):
    """O que a cópia guardou do Nexus: equipamentos, identidades, acontecimentos e a última leitura. Só contagens, sem nomes."""
    path = max((work / 'state').glob('home/aegis/aegis-deployment/history-*/shield.sqlite'))
    db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
    try:
        names = {n for (n,) in db.execute('SELECT name FROM sqlite_master')}
        if not {'nx_device', 'nx_identity', 'nx_event', 'nx_source'} <= names:
            return None
        devices, identities, events = (db.execute('SELECT count(*) FROM ' + t).fetchone()[0] for t in ('nx_device', 'nx_identity', 'nx_event'))
        last = db.execute('SELECT max(ok) FROM nx_source').fetchone()[0]
    finally:
        db.close()
    return devices, identities, events, last, (work / 'state/var/lib/aegis-nexus').is_dir()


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
        found = nexus(work)
    if found:
        devices, identities, events, last, files_too = found
        age = f'{(time.time() - last) / 3600:.1f} h' if last else 'sem leituras'
        print(f'Nexus na cópia: {devices} equipamentos, {identities} identidades, {events} acontecimentos. Última leitura há {age}. Recolha: {"incluída" if files_too else "em falta"}.')
    else:
        print('AVISO: a cópia não tem dados do Nexus.')
    print(f'PASS: estado restaurado e verificado. Ficheiros: {files} SQLite: {databases}. Cópia temporária apagada.')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (OSError, RuntimeError, sqlite3.Error, tarfile.TarError, subprocess.CalledProcessError) as error:
        sys.exit('FALHOU: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
