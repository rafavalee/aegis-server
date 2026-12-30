#!/usr/bin/python3
"""Exemplo: atualizações do Debian. Usa as listas já descarregadas e não acede à Internet."""
import subprocess
from pathlib import Path
from extension import run


def collect(root=Path('/'), command=subprocess.run):
    out = [('review', 'O Debian pede um reinício', 'sudo reboot, durante uma manutenção') if (root / 'run/reboot-required').exists() else ('ok', 'Sem reinício pedido')]
    r = command(['apt-get', '--simulate', '-o', 'Debug::NoLocking=true', 'upgrade'], capture_output=True, text=True, timeout=60, env={'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'LC_ALL': 'C'})
    if r.returncode:
        return out + [('unknown', 'Atualizações por confirmar')]
    rows = [l for l in r.stdout.splitlines() if l.startswith('Inst ')]
    security = sum('security' in l.lower() for l in rows)
    if not rows:
        return out + [('ok', 'Sem atualizações conhecidas')]
    return out + [('review', f'{len(rows)} pacotes por atualizar, {security} de segurança', 'sudo apt update && sudo apt upgrade')]


if __name__ == '__main__':
    run('example', 'Atualizações do Debian', 3600, collect)
