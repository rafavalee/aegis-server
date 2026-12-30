#!/usr/bin/python3 -I
"""Cria certificados, credenciais e configuração novos para o Atmosphere, numa pasta vazia.
Uso: provision.py IP PASTA [PASTA_FINAL_DO_BROKER]. Não instala nada. O install-new.sh trata do resto."""
import ipaddress, os, re, secrets, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COLLECTOR_IP = re.compile(r"^IP='[0-9.]+'$", re.M)


def openssl(*args, cwd):
    subprocess.run(['openssl', *args], cwd=cwd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def address(text):
    ip = ipaddress.IPv4Address(text)
    if not (ip.is_private or ip.is_loopback) or ip.is_unspecified:
        raise ValueError('Usa o IPv4 privado do servidor.')
    return str(ip)


def provision(ip, out, final='/etc/mosquitto/atmosphere'):
    ip, out = address(ip), Path(out)
    os.umask(0o077)
    out.mkdir(mode=0o700, exist_ok=True)
    if any(out.iterdir()):
        raise ValueError('A pasta de destino tem de estar vazia.')
    # RSA 2048 e campos explícitos: aceites pelo ESP32 e pelo Python recente.
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-keyout', 'ca.key', '-out', 'ca.crt', '-subj', '/CN=AEGIS Atmosphere CA',
            '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', cwd=out)
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=' + ip, cwd=out)
    (out / 'ext').write_text(f'subjectAltName=IP:{ip}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n'
                             'extendedKeyUsage=serverAuth\nauthorityKeyIdentifier=keyid\n')
    openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '825', '-sha256',
            '-extfile', 'ext', '-out', 'server.crt', cwd=out)
    reader, device = secrets.token_hex(24), secrets.token_hex(24)
    (out / 'reader').write_text(reader + '\n')
    (out / 'device').write_text(device + '\n')
    (out / 'control').write_text(secrets.token_hex(32) + '\n')
    # Pelo ficheiro, para as palavras-passe nunca aparecerem na lista de processos.
    (out / 'passwd').write_text(f'collector:{reader}\nbedroom:{device}\n')
    subprocess.run(['mosquitto_passwd', '-U', str(out / 'passwd')], check=True, stdout=subprocess.DEVNULL)
    if reader in (out / 'passwd').read_text():
        raise RuntimeError('O ficheiro de palavras-passe não ficou cifrado.')
    (out / 'mosquitto.conf').write_text((HERE / 'mosquitto.conf.template').read_text().replace('@IP@', ip).replace('@DIR@', str(final)))
    (out / 'acl').write_text((HERE / 'acl').read_text())
    source = (HERE / 'collector.py').read_text()
    if len(COLLECTOR_IP.findall(source)) != 1:
        raise RuntimeError('O coletor mudou de forma. Revê o IP à mão.')
    (out / 'collector.py').write_text(COLLECTOR_IP.sub(f"IP='{ip}'", source))
    certificate = (out / 'ca.crt').read_text()
    (out / 'secrets.h').write_text('#pragma once\n#define WIFI_NAME "PREENCHE"\n#define WIFI_KEY "PREENCHE"\n#define MQTT_KEY "' + device +
                                   '"\nstatic const char ROOT_CA[] = R"PEM(' + certificate + ')PEM";\n')


if __name__ == '__main__':
    try:
        provision(*sys.argv[1:])
    except TypeError:
        sys.exit(__doc__)
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        sys.exit('Falhou: ' + str(error))
