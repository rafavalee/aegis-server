#!/usr/bin/python3 -I
"""Root. Ensaio de todas as cópias, uma de cada vez, sem tocar na produção: Nextcloud, Chérie, Immich e Atmosphere.
Regista o resultado para o dashboard. Uma cópia que não se consegue repor faz falhar o serviço, e isso aparece no resumo diário do Telegram.
Uso: sudo python3 -I ensaio.py"""
import importlib.util, json, os, secrets, shutil, subprocess, sys, time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESULTS = Path('/var/lib/aegis-recovery-drills')
CHERIE = ('/var/lib/aegis-cherie-backup/restic', '/etc/aegis-recovery/cherie-restic.password', 'cherie-full')
IMMICH = Path('/usr/local/lib/aegis-immich/backup.py')
PATHS = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/aegis/.local/bin'


def load(name):
    spec = importlib.util.spec_from_file_location('ensaio_' + name, HERE / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sh(*args, timeout=1800):
    return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout, env={'PATH': PATHS, 'HOME': '/root', 'LC_ALL': 'C.UTF-8'})


def moment(text):
    """O restic escreve nanossegundos, que o Python não lê."""
    zone = text[-6:] if text[-6] in '+-' else '+00:00'
    return datetime.fromisoformat(text[:19] + zone).timestamp()


def copied(repo, key, tag):
    """Quando foi feita a cópia mais recente."""
    tool = shutil.which('restic', path=PATHS)
    if not tool:
        raise RuntimeError('restic não encontrado')
    r = subprocess.run([tool, '--no-cache', '--no-lock', '-r', str(repo), '--password-file', str(key), 'snapshots', '--json', '--tag', tag],
                       stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=120, check=True)
    times = [moment(s['time']) for s in json.loads(r.stdout or '[]') or []]
    if not times:
        raise RuntimeError('Sem cópias com a etiqueta ' + tag)
    return max(times)


def nextcloud():
    lab = load('nextcloud')
    copy, made = lab.newest(lab.BACKUPS)
    checks, found, _ = lab.drill(copy, made)
    return all(ok for _, ok in checks) and found is not None, made


def cherie():
    made = copied(*CHERIE)
    return sh('/bin/bash', str(HERE / 'verify-v3.sh')).returncode == 0, made


def immich():
    repo = json.loads(Path('/etc/aegis-recovery/immich.json').read_text())['repositorio']
    made = copied(repo, '/etc/aegis-recovery/immich.key', 'immich')
    return sh('/usr/bin/python3', '-I', '-B', str(IMMICH), 'ensaiar').returncode == 0, made


def atmosphere():
    r = sh('/usr/bin/python3', '-I', '-B', str(HERE / 'atmosphere.py'), '--json')
    v = json.loads(r.stdout.strip().splitlines()[-1])
    return r.returncode == 0 and v['ok'] is True, time.time() - (v.get('ageSeconds') or 0)


def plan(exists=lambda p: Path(p).exists()):
    parts = [('nextcloud', nextcloud), ('cherie', cherie)]
    optional = [('immich', immich, IMMICH), ('atmosphere', atmosphere, '/usr/local/lib/aegis-atmosphere.py')]
    return parts + [(n, f) for n, f, p in optional if exists(p)]


def rehearse(parts, clock=time.time):
    began, tests = clock(), {}
    for name, part in parts:
        start = clock()
        try:
            ok, made = part()
        except (OSError, RuntimeError, ValueError, KeyError, IndexError, TypeError, subprocess.SubprocessError) as error:
            ok, made = False, None
            print(name, '·', str(error) if isinstance(error, RuntimeError) else type(error).__name__, flush=True)
        seconds = round(clock() - start, 1)
        tests[name] = dict(result='passed' if ok else 'failed', elapsedSeconds=seconds, ageSecondsAtStart=None if made is None else max(0, int(start - made)))
        print('PASS ' if ok else 'FALHA', name, seconds, 's', flush=True)
    good = all(t['result'] == 'passed' for t in tests.values())
    return dict(schema=1, scope='same-host-isolated', startedAt=time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime(began)),
                result='passed' if good else 'failed', elapsedSeconds=round(clock() - began, 1), tests=tests)


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    os.umask(0o077)
    data = rehearse(plan())
    RESULTS.mkdir(mode=0o700, exist_ok=True)
    stamp = datetime.fromisoformat(data['startedAt']).strftime('%Y%m%dT%H%M%SZ')
    with open(RESULTS / f'{stamp}-{secrets.token_hex(4)}.json', 'x') as f:
        json.dump(data, f)
    good = data['result'] == 'passed'
    print('Ensaio completo em', data['elapsedSeconds'], 's:', 'todas as cópias se conseguem repor.' if good else 'há uma cópia a rever.')
    sys.exit(0 if good else 1)


if __name__ == '__main__':
    main()
