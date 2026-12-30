#!/usr/bin/python3
"""Validade dos certificados: os três sites, o acesso privado e o MQTT. Confirma também que cada nome é aceite."""
import json, re, socket, ssl, subprocess, time
from pathlib import Path
from extension import run

SITES = ['rafaelvale.dev', 'share.rafaelvale.dev', 'cheriejewelrystore.com']
MQTT = Path('/etc/mosquitto/atmosphere/server.crt')
WARN = 14


def remote(name, address=None):
    """Falha se o certificado estiver expirado, for de outro nome ou de uma autoridade desconhecida."""
    with socket.create_connection((address or name, 443), 10) as s, ssl.create_default_context().wrap_socket(s, server_hostname=name) as t:
        return ssl.cert_time_to_seconds(t.getpeercert()['notAfter'])


def file(path):
    text = subprocess.run(['openssl', 'x509', '-noout', '-enddate', '-in', str(path)], capture_output=True, text=True, timeout=10, check=True, env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'}).stdout
    return ssl.cert_time_to_seconds(re.search('notAfter=(.+)', text)[1].strip())


def tailnet():
    me = json.loads(subprocess.run(['tailscale', 'status', '--json'], capture_output=True, text=True, timeout=10, check=True, env={'PATH': '/usr/bin:/bin'}).stdout)['Self']
    return me['DNSName'].rstrip('.'), next(a for a in me['TailscaleIPs'] if ':' not in a)


def judge(label, read, now):
    try:
        days = int((read() - now) // 86400)
    except ssl.SSLCertVerificationError as error:
        return 'review', f'{label}: certificado recusado, {re.split("[,']", error.verify_message)[0]}'[:200]
    except (OSError, ValueError, KeyError, TypeError, StopIteration, subprocess.SubprocessError):
        return 'unknown', f'{label}: por confirmar'
    if days < 0:
        return 'review', f'{label}: expirou há {-days} dias'
    return ('review' if days < WARN else 'ok'), f'{label}: válido mais {days} dias'


def collect():
    now = time.time()
    # O nome da tailnet é privado e nunca entra no texto.
    return [judge(s, lambda s=s: remote(s), now) for s in SITES] + [judge('Acesso privado', lambda: remote(*tailnet()), now), judge('MQTT do Atmosphere', lambda: file(MQTT), now)]


if __name__ == '__main__':
    run('certificados', 'Certificados', 43200, collect)
