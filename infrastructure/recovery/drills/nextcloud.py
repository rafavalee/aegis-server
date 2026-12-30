#!/usr/bin/python3 -I
"""Ensaio de restauro do Nextcloud a partir da última cópia local, sem tocar na produção.
Importa a base para um MariaDB temporário, sem rede e sem disco próprio, e compara-a com o arquivo de ficheiros:
cada ficheiro que a base conhece tem de estar no arquivo, com o mesmo tamanho. Apaga tudo no fim.
Uso: sudo python3 -I nextcloud.py [--registar]     Com --registar, o resultado aparece no painel de ensaios do dashboard."""
import calendar, hashlib, json, os, re, secrets, subprocess, sys, tarfile, tempfile, time
from pathlib import Path

BACKUPS = Path('/var/backups/aegis-nextcloud')
RESULTS = Path('/var/lib/aegis-recovery-drills')
FOLDER = r'nextcloud-(\d{8}T\d{6}Z)-[a-zA-Z0-9]{8}'
LIVE = 'nextcloud-db-1'
MEMORY = '900m'


def docker(*args, **options):
    return subprocess.run(['/usr/bin/docker', *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, **{'timeout': 60, **options}).stdout


def newest(base):
    found = sorted(p for p in base.iterdir() if re.fullmatch(FOLDER, p.name) and p.is_dir() and not p.is_symlink())
    if not found:
        raise RuntimeError('Sem cópias do Nextcloud')
    made = calendar.timegm(time.strptime(re.fullmatch(FOLDER, found[-1].name)[1], '%Y%m%dT%H%M%SZ'))
    return found[-1], made


def intact(copy):
    text = ''
    for name in ('database.sql', 'html.tar'):
        with (copy / name).open('rb') as f:
            text += f'{hashlib.file_digest(f, "sha256").hexdigest()}  {name}\n'
    return (copy / 'SHA256SUMS').read_text() == text


def archive(path):
    """Tamanhos dos ficheiros das contas, e as duas peças que ligam os ficheiros à base."""
    files, config, version = {}, b'', b''
    with tarfile.open(path, 'r|') as tar:
        for m in tar:
            if not m.isfile():
                continue
            name = os.fsencode(m.name).removeprefix(b'./')
            if name == b'config/config.php':
                config = tar.extractfile(m).read(1 << 20)
            elif name == b'version.php':
                version = tar.extractfile(m).read(1 << 16)
            elif (part := name.split(b'/', 3))[0] == b'data' and len(part) == 4 and part[2] == b'files':
                files[part[1], b'files/' + part[3]] = m.size
    prefix = re.search(rb"'dbtableprefix'\s*=>\s*'([a-zA-Z0-9_]*)'", config)
    release = re.search(rb'\$OC_Version\s*=\s*(?:array\(|\[)\s*([0-9, ]+)', version)
    return files, prefix and prefix[1].decode(), release and '.'.join(release[1].decode().replace(' ', '').strip(',').split(','))


def compare(rows, files):
    """rows: conta em hexadecimal, caminho em hexadecimal, tamanho. Devolve (iguais, em falta, tamanho diferente)."""
    same = lost = changed = 0
    for line in rows.splitlines():
        user, path, size = line.split(b'\t')
        found = files.get((bytes.fromhex(user.decode()), bytes.fromhex(path.decode())))
        if found is None:
            lost += 1
        elif found != int(size):
            changed += 1
        else:
            same += 1
    return same, lost, changed


def drill(copy, made):
    began, checks = time.monotonic(), []
    add = lambda name, ok: checks.append((name, bool(ok)))
    add('Cópia intacta, SHA-256 confirmado', intact(copy))
    files, prefix, release = archive(copy / 'html.tar')
    add('Configuração e versão do Nextcloud no arquivo', prefix is not None and release)
    if not all(ok for _, ok in checks):
        return checks, None, time.monotonic() - began
    image = docker('inspect', '-f', '{{.Image}}', LIVE).decode().strip()
    name, password = 'aegis-ensaio-nextcloud-' + secrets.token_hex(4), secrets.token_hex(24)
    with tempfile.NamedTemporaryFile('w', dir='/run', prefix='aegis-ensaio-') as env:
        # A palavra-passe vai num ficheiro só de root. Nunca aparece na lista de processos.
        env.write(f'MARIADB_RANDOM_ROOT_PASSWORD=1\nMARIADB_DATABASE=ensaio\nMARIADB_USER=ensaio\nMARIADB_PASSWORD={password}\n')
        env.flush()
        docker('run', '-d', '--rm', '--pull', 'never', '--name', name, '--network', 'none', '--memory', MEMORY, '--pids-limit', '256', '--security-opt', 'no-new-privileges:true', '--env-file', env.name, image, timeout=120)
    ask = 'MYSQL_PWD="$MARIADB_PASSWORD" exec mariadb --protocol=tcp -h127.0.0.1 -uensaio --default-character-set=utf8mb4 -NB ensaio'
    sql = lambda text: docker('exec', '-i', name, 'sh', '-c', ask, input=text.encode(), timeout=300)
    try:
        # O arranque usa primeiro um servidor provisório que só fala por ficheiro. Por TCP só responde o definitivo.
        for _ in range(90):
            try:
                if sql('SELECT 1') == b'1\n':
                    break
            except subprocess.SubprocessError:
                time.sleep(1)
        else:
            raise RuntimeError('A base temporária não arrancou')
        with (copy / 'database.sql').open('rb') as dump:
            docker('exec', '-i', name, 'sh', '-c', ask, stdin=dump, timeout=1800)
        add('Base importada sem erros', True)
        p = prefix
        users, tables = (int(x) for x in sql(f"SELECT (SELECT count(*) FROM {p}users),(SELECT count(*) FROM information_schema.tables WHERE table_schema='ensaio')").split())
        add('Contas e tabelas presentes', users > 0 and tables > 50)
        stored = sql(f"SELECT configvalue FROM {p}appconfig WHERE appid='files' AND configkey='installed_version'").strip()
        add('Aplicação de ficheiros registada', stored)
        rows = sql(f"""SELECT hex(substr(s.id,7)),hex(convert(f.path USING utf8mb4)),f.size FROM {p}filecache f JOIN {p}storages s ON s.numeric_id=f.storage
            JOIN {p}mimetypes m ON m.id=f.mimetype WHERE s.id LIKE 'home::%' AND f.path LIKE 'files/%' AND m.mimetype<>'httpd/unix-directory'""")
        same, lost, changed = compare(rows, files)
        add('Todos os ficheiros da base estão no arquivo, com o mesmo tamanho', same and not lost and not changed)
    finally:
        subprocess.run(['/usr/bin/docker', 'rm', '-f', '-v', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    return checks, dict(versao=release, contas=users, tabelas=tables, iguais=same, falta=lost, diferentes=changed), time.monotonic() - began


def record(folder, began, age, ok, seconds):
    """O mesmo formato dos ensaios anteriores. A Chérie não entra neste, por isso o conjunto fica parcial."""
    data = dict(schema=1, scope='same-host-isolated', startedAt=time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime(began)), result='partial' if ok else 'failed',
                elapsedSeconds=round(seconds, 1), tests=dict(nextcloud=dict(result='passed' if ok else 'failed', elapsedSeconds=round(seconds, 1), ageSecondsAtStart=age)))
    path = folder / f"{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(began))}-{secrets.token_hex(4)}.json"
    with open(path, 'x') as f:
        json.dump(data, f)
    return path


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    os.umask(0o077)
    copy, made = newest(BACKUPS)
    began = time.time()
    print('Cópia:', copy.name, flush=True)
    checks, found, seconds = drill(copy, made)
    ok = all(good for _, good in checks) and found is not None
    for name, good in checks:
        print('PASS ' if good else 'FALHA', name)
    if found:
        print(f"Nextcloud {found['versao']}. Contas: {found['contas']}. Tabelas: {found['tabelas']}. Ficheiros iguais: {found['iguais']}, em falta: {found['falta']}, com outro tamanho: {found['diferentes']}.")
    print(f'Tempo em laboratório: {seconds:.0f} s. Idade da cópia: {(began - made) / 3600:.1f} h. Base temporária apagada.')
    if '--registar' in sys.argv:
        RESULTS.mkdir(mode=0o700, exist_ok=True)
        record(RESULTS, began, int(began - made), ok, seconds)
        print('Resultado registado para o dashboard.')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, ValueError, tarfile.TarError, subprocess.SubprocessError) as error:
        sys.exit('FALHOU: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
