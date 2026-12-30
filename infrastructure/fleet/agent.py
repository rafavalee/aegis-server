#!/usr/bin/python3 -I
"""Agente de uma máquina: escreve o seu estado em JSON e termina. Só lê. Não recebe argumentos, não abre portas e não executa pedidos."""
import json, os, platform, re, shutil, subprocess, sys, time
from pathlib import Path

ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C'}


def soft(path):
    try:
        return Path(path).read_text(errors='replace')
    except OSError:
        return ''


def times(text):
    v = [int(x) for x in text.splitlines()[0].split()[1:9]]
    return sum(v), v[3] + v[4]


def usage(first, second):
    (a, idle), (b, rest) = times(first), times(second)
    return round(100 * (1 - (rest - idle) / (b - a)), 1) if b > a else None


def memory(text):
    v = dict(re.findall(r'^(\w+):\s+(\d+) kB', text, re.M))
    return dict(total=int(v['MemTotal']) * 1024, used=(int(v['MemTotal']) - int(v['MemAvailable'])) * 1024) if 'MemAvailable' in v else None


def heat(root='/sys/class/thermal'):
    found = [int(t) / 1000 for z in Path(root).glob('thermal_zone*') if (t := soft(z / 'temp').strip()).lstrip('-').isdigit()]
    found = [t for t in found if 0 < t < 130]
    return round(max(found), 1) if found else None


def failed():
    try:
        r = subprocess.run(['systemctl', 'list-units', '--failed', '--plain', '--no-legend'], capture_output=True, text=True, timeout=8, env=ENV, stdin=subprocess.DEVNULL)
        return len(r.stdout.splitlines()) if r.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def collect(wait=1):
    a = soft('/proc/stat')
    time.sleep(wait)
    b, disk = soft('/proc/stat'), shutil.disk_usage('/')
    name = re.search(r'^PRETTY_NAME="?([^"\n]+)', soft('/etc/os-release'), re.M)
    return dict(schema=1, at=int(time.time()), cpu=usage(a, b), memory=memory(soft('/proc/meminfo')), disk=dict(total=disk.used + disk.free, free=disk.free),
                temperature=heat(), uptime=int(float((soft('/proc/uptime') or '0').split()[0])), threads=os.cpu_count(), system=name[1] if name else platform.system(),
                kernel=platform.release(), failed=failed(), reboot=os.path.exists('/run/reboot-required'))


if __name__ == '__main__':
    json.dump(collect(), sys.stdout)
