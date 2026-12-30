#!/usr/bin/python3 -I
"""Root. Backup cifrado das fotografias e da base do Immich, e ensaio de restauro isolado.
Uso: backup.py copiar | ensaiar | estado"""
import fcntl, hashlib, json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

HOME = Path('/home/aegis/aegis/immich')
CONF = Path('/etc/aegis-recovery/immich.json')
KEY = Path('/etc/aegis-recovery/immich.key')
STATE = Path('/var/lib/aegis-immich')
ORIGINALS = ('library', 'upload', 'profile')  # O resto, miniaturas e vídeos convertidos, volta a ser gerado.
IMAGE = 'ghcr.io/immich-app/postgres:19-vectorchord1.5.0'
RESERVE = 40 * 1024 ** 3
DOCKER = ['docker', '--host=unix:///var/run/docker.sock']
ENV = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/root', 'LC_ALL': 'C.UTF-8'}


def run(*args, **kw):
    return subprocess.run(args, check=True, env=ENV, **{'stdin': subprocess.DEVNULL, **kw})


def output(*args):
    return run(*args, stdout=subprocess.PIPE, text=True).stdout


def size(folder):
    return sum(f.lstat().st_size for f in folder.rglob('*') if f.is_file() and not f.is_symlink()) if folder.is_dir() else 0


class Backup:
    def __init__(self, home=HOME, key=KEY, state=STATE, repo=None, reserve=RESERVE):
        self.home, self.key, self.state, self.reserve = home, key, state, reserve
        self.repo = Path(repo or json.loads(CONF.read_text())['repositorio'])

    def restic(self, *args, **kw):
        return run('restic', '--cache-dir', str(self.state / 'cache'), '-r', str(self.repo), '--password-file', str(self.key), *args, **kw)

    def container(self, service):
        found = output(*DOCKER, 'ps', '-q', '--filter', 'label=com.docker.compose.project=immich', '--filter', 'label=com.docker.compose.service=' + service).split()
        if len(found) != 1:
            raise RuntimeError(f'O container {service} do Immich não está a correr')
        return found[0]

    def room(self):
        """Num disco partilhado com o servidor, encher tudo seria pior do que falhar uma cópia."""
        new = size(self.home / 'library') - size(self.repo) if self.repo.is_dir() else size(self.home / 'library')
        free = shutil.disk_usage(self.repo if self.repo.is_dir() else self.repo.parent).free
        if free - max(new, 0) < self.reserve:
            raise RuntimeError(f'Espaço insuficiente: {free // 1024 ** 3} GiB livres e cerca de {max(new, 0) // 1024 ** 3} GiB por copiar')

    def dump(self, target):
        """Primeiro a base e depois os ficheiros: assim a base nunca fala de um ficheiro que a cópia não tem."""
        with target.open('wb') as f:
            run(*DOCKER, 'exec', self.container('database'), 'pg_dump', '--clean', '--if-exists', '--dbname=immich', '--username=immich', stdout=f)
        with target.open('rb') as f:
            f.seek(max(0, target.stat().st_size - 400))
            if b'PostgreSQL database dump complete' not in f.read():
                raise RuntimeError('A cópia da base ficou incompleta')

    def copy(self):
        self.room()
        if not (self.repo / 'config').is_file():
            self.repo.mkdir(mode=0o700, parents=True, exist_ok=True)
            self.restic('init', stdout=subprocess.DEVNULL)
        with tempfile.TemporaryDirectory(dir=self.state) as tmp:
            sql = Path(tmp) / 'immich.sql'
            self.dump(sql)
            shutil.copy2(self.home / 'compose.yaml', tmp)
            folders = [str(self.home / 'library' / n) for n in ORIGINALS if (self.home / 'library' / n).is_dir()]
            # Caminho fixo dentro da cópia, para cada cópia só guardar o que mudou.
            fixed = self.state / 'atual'
            fixed.mkdir(mode=0o700, exist_ok=True)
            for f in Path(tmp).iterdir():
                os.replace(f, fixed / f.name)
            self.restic('backup', '--quiet', '--tag', 'immich', str(fixed), *folders)
            (fixed / 'immich.sql').unlink()
        self.restic('forget', '--quiet', '--tag', 'immich', '--group-by', 'tags', '--keep-daily', '7', '--keep-weekly', '4', '--keep-monthly', '3', '--prune')
        # Uma parte dos dados por dia. Ao fim de duas semanas, foi quase tudo lido.
        self.restic('check', '--quiet', '--read-data-subset', f'{time.gmtime().tm_yday % 14 + 1}/14')
        self.publish(copia=int(time.time()), bytes=size(self.repo))
        print('Fotografias e base copiadas e verificadas.')

    def publish(self, **news):
        path = self.state / 'estado.json'
        try:
            old = json.loads(path.read_text())
        except (OSError, ValueError):
            old = {}
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps({**old, **news}))
        os.replace(tmp, path)

    def drill(self, sample=50):
        """Repõe a última cópia numa base sem rede e confirma que cada fotografia escolhida existe e está intacta."""
        name = 'aegis-ensaio-immich-' + os.urandom(4).hex()
        with tempfile.TemporaryDirectory(dir=self.state) as tmp:
            work = Path(tmp)
            self.restic('restore', 'latest', '--quiet', '--tag', 'immich', '--target', str(work), '--include', str(self.state / 'atual'))
            sql = work / str(self.state / 'atual').lstrip('/') / 'immich.sql'
            run(*DOCKER, 'run', '-d', '--rm', '--name', name, '--network', 'none', '--memory', '1g', '-e', 'POSTGRES_USER=immich', '-e', 'POSTGRES_DB=immich', '-e', 'POSTGRES_PASSWORD=' + os.urandom(12).hex(), IMAGE, stdout=subprocess.DEVNULL)
            try:
                psql = [*DOCKER, 'exec', '-i', name, 'psql', '--username=immich', '--dbname=immich', '-X', '--set', 'ON_ERROR_STOP=on']
                self.wait(psql)
                # A correção do search_path é a do guia oficial do Immich.
                text = sql.read_text().replace("SELECT pg_catalog.set_config('search_path', '', false);", "SELECT pg_catalog.set_config('search_path', 'public, pg_catalog', true);")
                run(*psql, '-q', '--single-transaction', input=text, text=True, stdin=None, stdout=subprocess.DEVNULL)
                total = int(output(*psql, '-Atc', 'SELECT count(*) FROM asset').strip())
                rows = [l.split('|', 1) for l in output(*psql, '-Atc', f"""SELECT encode(checksum,'hex'),"originalPath" FROM asset WHERE NOT "isExternal" AND "checksumAlgorithm"='sha1' ORDER BY random() LIMIT {int(sample)}""").splitlines()]
            finally:
                subprocess.run([*DOCKER, 'rm', '-f', name], env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            bad = self.verify(rows, work)
        if bad:
            raise RuntimeError(f'{len(bad)} de {len(rows)} fotografias da amostra não voltaram iguais')
        self.publish(ensaio=int(time.time()), fotografias=total, amostra=len(rows))
        print(f'Restauro ensaiado: base com {total} fotografias e vídeos, {len(rows)} confirmados byte a byte.')

    def wait(self, psql):
        # A imagem reinicia a base uma vez no primeiro arranque: uma só resposta não chega.
        good = 0
        for _ in range(90):
            good = good + 1 if subprocess.run([*psql, '-Atc', 'SELECT 1'], env=ENV, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0 else 0
            if good == 4:
                return
            time.sleep(1)
        raise RuntimeError('A base do ensaio não arrancou')

    def verify(self, rows, work):
        paths = []
        for digest, inside in rows:
            if not inside.startswith('/data/') or '..' in Path(inside).parts:
                raise RuntimeError('A base refere um ficheiro fora da biblioteca')
            paths.append((digest, self.home / 'library' / inside.removeprefix('/data/')))
        if paths:
            # A lista vai num ficheiro: um nome de fotografia não pode ser lido como opção nem como padrão.
            escape = lambda p: ''.join('\\' + c if c in '\\*?[]' else c for c in str(p))
            listing = work / 'lista'
            listing.write_text('\n'.join(escape(p) for _, p in paths))
            self.restic('restore', 'latest', '--quiet', '--tag', 'immich', '--target', str(work), '--include-file', str(listing))
        bad = []
        for digest, path in paths:
            copy = work / str(path).lstrip('/')
            if not copy.is_file():
                bad.append(path)
                continue
            with copy.open('rb') as f:
                if hashlib.file_digest(f, 'sha1').hexdigest() != digest:
                    bad.append(path)
        return bad


def main(argv):
    if len(argv) != 2 or argv[1] not in ('copiar', 'ensaiar', 'estado'):
        sys.exit(__doc__)
    if argv[1] == 'estado':
        s = json.loads((STATE / 'estado.json').read_text())
        when = lambda k: time.strftime('%d/%m/%Y %H:%M', time.localtime(s[k])) if k in s else 'nunca'
        print('Última cópia:', when('copia'), '· Último ensaio:', when('ensaio'), '· Repositório:', s.get('bytes', 0) // 1024 ** 2, 'MiB')
        return
    job = Backup()
    with open(STATE / 'trinco', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        job.copy() if argv[1] == 'copiar' else job.drill()


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main(sys.argv)
    except BlockingIOError:
        sys.exit('Já há uma cópia ou um ensaio a correr.')
    except (RuntimeError, OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit('Falhou: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
