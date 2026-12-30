#!/usr/bin/python3
"""Retenção de registos: quanto ocupam e que containers podem crescer sem limite. Só lê tamanhos, nunca o conteúdo."""
import json, os, re, subprocess
from extension import run

GIB = 1024 ** 3


def sh(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=60, check=True, env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'}).stdout


def limited(config):
    kind, options = config.get('Type'), config.get('Config') or {}
    # O driver local roda sozinho. O journald tem o limite do próprio diário.
    return kind in ('none', 'local', 'journald') or 'max-size' in options


def size(path, stat=os.stat):
    try:
        return stat(path).st_size
    except (OSError, TypeError):
        return 0


def journal(text):
    found = re.search(r'take up ([\d.]+)([KMGT])', text)
    return int(float(found[1]) * 1024 ** ('BKMGT'.index(found[2]))) if found else None


def judge(items, diary, measure=size):
    out = []
    if diary is None:
        out.append(('unknown', 'Diário do sistema por confirmar'))
    else:
        out.append(('review', f'Diário do sistema: {diary / GIB:.1f} GiB', 'sudo journalctl --vacuum-size=500M') if diary > 2 * GIB else ('ok', f'Diário do sistema: {diary / GIB:.1f} GiB'))
    rows = sorted(((measure(c.get('LogPath')), c['Name'].lstrip('/')) for c in items), reverse=True)
    total = sum(r[0] for r in rows)
    out.append(('review' if total > 2 * GIB else 'ok', f'Registos dos containers: {total / 1024 ** 2:.0f} MiB' + (f', o maior é {rows[0][1]}' if total else '')))
    free = sorted(c['Name'].lstrip('/') for c in items if not limited(c['HostConfig'].get('LogConfig') or {}))
    if free:
        shown = ', '.join(free[:5]) + (f' e mais {len(free) - 5}' if len(free) > 5 else '')
        out.append(('review', f'Sem limite de registos: {shown}'[:200], 'logging: options: max-size: 10m, max-file: "3" no compose de cada um'))
    else:
        out.append(('ok', 'Todos os containers têm limite de registos'))
    return out


def collect():
    docker = ['docker', '--host=unix:///var/run/docker.sock']
    ids = sh(*docker, 'ps', '-q').split()
    try:
        diary = journal(sh('journalctl', '--disk-usage'))
    except (OSError, subprocess.SubprocessError):
        diary = None
    return judge(json.loads(sh(*docker, 'container', 'inspect', *ids)) if ids else [], diary)


if __name__ == '__main__':
    run('registos', 'Registos', 21600, collect)
