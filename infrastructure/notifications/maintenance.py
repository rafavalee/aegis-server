"""Verificações de manutenção preventiva. Só leitura: não instala, não reinicia, não corrige."""
import os, re, shutil, subprocess
from pathlib import Path

BROKER = '192.168.1.108:8883'


def run(args, data=None, timeout=8):
    return subprocess.run(args, input=data, capture_output=True, text=True, timeout=timeout,
                          env={'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C'})


def version(name):
    return [int(x) for x in re.findall(r'\d+', name)]


def reboot(running=None, boot=Path('/boot')):
    running = running or os.uname().release
    installed = [p.name[len('vmlinuz-'):] for p in boot.glob('vmlinuz-*')]
    if not installed:
        raise ValueError()
    if max(map(version, installed)) > version(running):
        return 'Reinício pendente: há um kernel mais recente instalado'


def updates(output=None):
    if output is None:
        result = run(['apt-get', '-s', '-o', 'Debug::NoLocking=true', 'upgrade'], timeout=12)
        if result.returncode:
            raise ValueError()
        output = result.stdout
    pending = [line for line in output.splitlines() if line.startswith('Inst ')]
    security = sum('-security' in line or 'Debian-Security' in line for line in pending)
    if security:
        return f'Atualizações de segurança por instalar: {security}'


def services(output=None):
    if output is None:
        result = run(['systemctl', 'list-units', '--state=failed', '--no-legend', '--plain'])
        if result.returncode:
            raise ValueError()
        output = result.stdout
    failed = [line.split()[0] for line in output.splitlines() if line.split()]
    if failed:
        ours = sorted(x for x in failed if re.fullmatch(r'aegis-[a-z0-9-]+\.(service|timer)', x))[:5]
        return f'Serviços com falha: {len(failed)}' + (' (' + ', '.join(ours) + ')' if ours else '')


def disk(usage=None):
    total, used, free = usage or shutil.disk_usage('/')
    percent = round(100 * used / (used + free))
    if percent >= 85:
        return f'Disco do sistema a {percent}%'


def certificate(days=30):
    served = run(['openssl', 's_client', '-connect', BROKER], data='')
    pem = re.search(r'-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----', served.stdout, re.S)
    if not pem:
        raise ValueError()
    check = run(['openssl', 'x509', '-noout', '-checkend', str(days * 86400)], data=pem.group(0) + '\n')
    if 'will expire' in check.stdout and 'will not expire' not in check.stdout:
        return f'Certificado MQTT expira em menos de {days} dias'
    if check.returncode:
        raise ValueError()


CHECKS = (('kernel', reboot), ('atualizações', updates), ('serviços', services),
          ('disco', disk), ('certificado MQTT', certificate))


def report(checks=CHECKS):
    warnings, unknown = [], []
    for name, check in checks:
        try:
            text = check()
            if text:
                warnings.append(text)
        except Exception:
            unknown.append(name)
    lines = ['Manutenção: ' + ('nada a fazer' if not warnings else f'{len(warnings)} aviso(s)')]
    lines += ['- ' + text for text in warnings]
    if unknown:
        lines.append('Não verificado: ' + ', '.join(unknown))
    return ''.join('\n' + line for line in lines)
