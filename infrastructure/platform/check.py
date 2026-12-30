#!/usr/bin/env python3
"""Diz se este Debian está pronto para o AEGIS, o que já existe e o passo seguinte. Só lê.

Uso: python3 -I -B check.py [--todos]
"""
import json, os, platform, shutil, socket, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OK, MISSING, WARN = 'OK', 'FALTA', 'AVISO'


def run(*args):
    try:
        return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        return None


class Host:
    """Tudo o que se lê do servidor passa por aqui, para os testes o poderem substituir."""
    home = Path.home()

    def command(self, name):
        return shutil.which(name, path='/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin:' + str(self.home / '.local/bin')) is not None

    def exists(self, path, root=False):
        full = path.replace('~', str(self.home), 1)
        if root:  # Só confirma que o ficheiro existe e não está vazio. Nunca lê o conteúdo.
            r = run('sudo', '-n', 'test', '-s', full)
            return None if r is None else r.returncode == 0
        try:
            return Path(full).exists()
        except PermissionError:
            return None

    def unit(self, name, state='active'):
        r = run('systemctl', 'is-' + state, name)
        return bool(r) and r.stdout.strip() == state

    def containers(self):
        r = run('sudo', '-n', 'docker', 'ps', '--format', '{{.Names}}')
        return r.stdout.split() if r and r.returncode == 0 else None

    def facts(self):
        release = dict(l.split('=', 1) for l in Path('/etc/os-release').read_text().splitlines() if '=' in l)
        memory = int(Path('/proc/meminfo').read_text().split()[1]) / 1024 ** 2
        clock = run('timedatectl', 'show', '-p', 'NTPSynchronized', '--value')
        return dict(system=release.get('ID', '').strip('"') + ' ' + release.get('VERSION_ID', '').strip('"'), machine=platform.machine(), memory=memory,
                    disk=shutil.disk_usage('/').free / 1024 ** 3, host=socket.gethostname().split('.')[0], uid=os.getuid(), gid=os.getgid(),
                    user=self.home.name, clock=bool(clock) and clock.stdout.strip() == 'yes', python=sys.version_info[:2])


def base(f):
    yield OK if f['system'] == 'debian 13' else WARN, 'Sistema: ' + f['system'] + ('' if f['system'] == 'debian 13' else '. Só foi testado em Debian 13.')
    yield OK if f['machine'] == 'x86_64' else WARN, 'Processador: ' + f['machine']
    yield OK if f['memory'] >= 3.5 else WARN, f"Memória: {f['memory']:.1f} GiB" + ('' if f['memory'] >= 3.5 else '. Recomendado: 4 GiB.')
    yield OK if f['disk'] >= 20 else WARN, f"Disco livre: {f['disk']:.0f} GiB" + ('' if f['disk'] >= 20 else '. Recomendado: 20 GiB.')
    yield OK if f['clock'] else WARN, 'Relógio ' + ('sincronizado' if f['clock'] else 'por sincronizar. O segundo fator depende da hora certa.')
    yield OK if f['python'] >= (3, 11) else MISSING, 'Python %d.%d' % f['python']
    # O CLI recusa correr noutras condições.
    yield OK if f['host'] == 'aegis-server' else MISSING, 'Nome do servidor: ' + f['host'] + ('' if f['host'] == 'aegis-server' else '. sudo hostnamectl set-hostname aegis-server')
    good = (f['user'], f['uid'], f['gid']) == ('aegis', 1000, 1000)
    yield OK if good else MISSING, f"Utilizador: {f['user']} ({f['uid']}:{f['gid']})" + ('' if good else '. Tem de ser aegis, com UID e GID 1000.')


def inspect(component, host, running):
    """Lista do que falta. None num item: não foi possível confirmar."""
    lacks, unsure = [], []
    note = lambda found, text: lacks.append(text) if found is False else unsure.append(text) if found is None else None
    for c in component.get('commands', []):
        note(host.command(c), 'comando ' + c)
    for f in component.get('files', []):
        # "a|b": nomes diferentes do mesmo ficheiro, conforme a época da instalação.
        names = f.split('|')
        found = [host.exists(n) for n in names]
        note(True if True in found else None if None in found else False, names[0])
    for f in component.get('secrets', []):
        note(host.exists(f, True), f)
    for u in component.get('units', []):
        note(host.unit(u, component.get('unit_state', 'active')), u)
    for c in component.get('containers', []):
        note(None if running is None else any(n.startswith(c) for n in running), 'container ' + c)
    return lacks, unsure


def ordered(components):
    done, out, left = set(), [], list(components)
    while left:
        ready = [c for c in left if set(c['after']) <= done]
        if not ready:
            raise ValueError('Dependências em ciclo ou desconhecidas: ' + ', '.join(c['id'] for c in left))
        out += ready
        done |= {c['id'] for c in ready}
        left = [c for c in left if c not in ready]
    return out


def report(host, everything=False):
    components = ordered(json.loads((HERE / 'components.json').read_text()))
    lines, missing, installed = ['Servidor'], 0, set()
    for state, text in base(host.facts()):
        missing += state == MISSING
        lines.append(f'  {state:<6} {text}')
    running, following = host.containers(), None
    lines.append('\nComponentes')
    for c in components:
        if not any(c.get(k) for k in ('commands', 'files', 'secrets', 'units', 'containers')):
            installed.add(c['id'])
            lines.append(f"  rever  {c['name']}: {c['install']}")
            continue
        lacks, unsure = inspect(c, host, running)
        if not lacks and not unsure:
            installed.add(c['id'])
            lines.append(f"  {OK:<6} {c['name']}")
            continue
        optional = c.get('optional', False)
        state = WARN if not lacks else 'opção' if optional else MISSING
        missing += state == MISSING
        if state == 'opção' and not everything:
            lines.append(f"  {state:<6} {c['name']}")
            continue
        lines.append(f"  {state:<6} {c['name']}: " + ('falta ' + ', '.join(lacks) if lacks else 'por confirmar ' + ', '.join(unsure)))
        if c.get('gap'):
            lines.append('         Lacuna: ' + c['gap'])
        if state == MISSING and following is None and set(c['after']) <= installed:
            following = c
    lines.append('')
    if following:
        lines += ['Passo seguinte: ' + following['name'], '  ' + following['install']]
    elif missing:
        lines.append('Corrige primeiro o que falta no servidor.')
    else:
        lines.append('Tudo o que é obrigatório está instalado. Confirma com: aegis doctor')
    return '\n'.join(lines), 1 if missing else 0


if __name__ == '__main__':
    if sys.argv[1:] not in ([], ['--todos']):
        sys.exit(__doc__.split('\n\n', 1)[1].strip())
    if run('sudo', '-n', 'true') is None or run('sudo', '-n', 'true').returncode:
        print('Sem sudo ativo, alguns pontos ficam por confirmar. Corre antes: sudo -v\n')
    text, code = report(Host(), sys.argv[1:] == ['--todos'])
    print(text)
    sys.exit(code)
