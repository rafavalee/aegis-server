#!/usr/bin/python3 -I
"""Confirma que o broker recusa o que deve recusar. Não usa nem lê palavras-passe.
Uso: sudo python3 -I check_mqtt.py"""
import os, re, secrets, socket, ssl, sys
from pathlib import Path

CA = '/etc/aegis-atmosphere/ca.crt'
COLLECTOR = Path('/usr/local/lib/aegis-atmosphere.py')


def connect_packet(user=None, password=None):
    def text(s):
        b = s.encode()
        return len(b).to_bytes(2, 'big') + b
    flags = 0x02 | (0x80 if user else 0) | (0x40 if password else 0)
    body = text('MQTT') + bytes([4, flags, 0, 10]) + text('aegis-check-' + secrets.token_hex(3))
    body += (text(user) if user else b'') + (text(password) if password else b'')
    return bytes([0x10, len(body)]) + body


def connack(sock, packet):
    """Devolve o código do CONNACK, ou None se o broker fechar sem responder."""
    try:
        sock.sendall(packet)
        reply = sock.recv(4)
    except (OSError, ssl.SSLError):
        return None
    return reply[3] if len(reply) == 4 and reply[0] == 0x20 else None


def port_open(host, port):
    try:
        socket.create_connection((host, port), 3).close()
        return True
    except OSError:
        return False


def tls(host, port, context):
    raw = socket.create_connection((host, port), 5)
    try:
        return context.wrap_socket(raw, server_hostname=host)
    except BaseException:
        raw.close()
        raise


def checks(host, port, ca, plain_port=1883):
    trusted = ssl.create_default_context(cafile=ca)
    # O Python 3.13 é mais estrito que o coletor e o ESP32 com os campos de uma CA privada.
    trusted.verify_flags &= ~getattr(ssl, 'VERIFY_X509_STRICT', 0)
    results = []
    def add(name, ok):
        results.append((name, bool(ok)))
    add('Porta MQTT sem TLS fechada', not port_open(host, plain_port) and not port_open('127.0.0.1', plain_port))
    with tls(host, port, trusted) as s:
        add('TLS 1.2 ou superior com o certificado próprio', s.version() in ('TLSv1.2', 'TLSv1.3'))
    try:
        with tls(host, port, ssl.create_default_context()):
            add('Certificado recusado sem a CA do AEGIS', False)
    except ssl.SSLCertVerificationError:
        add('Certificado recusado sem a CA do AEGIS', True)
    with socket.create_connection((host, port), 5) as s:
        s.settimeout(5)
        add('Ligação sem cifra recusada', connack(s, connect_packet()) != 0)
    for name, packet in (('Ligação anónima recusada', connect_packet()),
                         ('Credenciais erradas recusadas', connect_packet('check-' + secrets.token_hex(4), secrets.token_hex(12)))):
        with tls(host, port, trusted) as s:
            add(name, connack(s, packet) != 0)
    return results


def main():
    found = re.search(r"^IP='([0-9.]+)'$", COLLECTOR.read_text(), re.M)
    if not found:
        sys.exit('Endereço do broker não encontrado no coletor.')
    results = checks(found[1], 8883, CA)
    for name, ok in results:
        print('PASS ' if ok else 'FALHA', name)
    sys.exit(0 if all(ok for _, ok in results) else 1)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ssl.SSLError) as error:
        sys.exit('Teste não concluído: ' + type(error).__name__)
