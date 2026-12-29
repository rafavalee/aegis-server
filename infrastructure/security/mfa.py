#!/usr/bin/env python3
"""Liga, desliga e consulta o segundo fator (TOTP) do login do dashboard.

Uso: python3 -I -B mfa.py estado|ligar|desligar
O segredo só aparece no terminal de quem liga. Não copiar essa saída para lado nenhum.
"""
import base64, hashlib, hmac, json, os, re, secrets, struct, subprocess, sys, time
from pathlib import Path

HASH = Path.home() / '.config/aegis/aegis.hash'
STATE = Path.home() / 'aegis-deployment/state.json'
RECORD = re.compile(r'[0-9a-f]{32}:[0-9a-f]{64}')


def code(secret, step):
    mac = hmac.new(base64.b32decode(secret), struct.pack('>Q', step), hashlib.sha1).digest()
    offset = mac[19] & 15
    return f'{(struct.unpack(">I", mac[offset:offset + 4])[0] & 0x7fffffff) % 1_000_000:06d}'


def valid(secret, typed, now=None):
    step = int((time.time() if now is None else now) // 30)
    return any(hmac.compare_digest(code(secret, s), typed) for s in (step - 1, step, step + 1))


def read(path):
    lines = path.read_text().split()
    if not lines or not RECORD.fullmatch(lines[0]) or len(lines) > 2:
        raise RuntimeError('Ficheiro de autenticação inesperado. Sem alterações.')
    return lines


def write(path, lines):
    # Escrita no próprio ficheiro: o container monta este inode, um rename não chegaria lá.
    with path.open('r+') as f:
        f.write('\n'.join(lines) + '\n')
        f.truncate()
        f.flush()
        os.fsync(f.fileno())


def supports(container):
    """O container (mesmo parado) tem o código do segundo fator?"""
    return subprocess.run(['sudo', '-n', 'docker', 'cp', container + ':/app/dashboard/totp.mjs', '-'],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0


def enable(path=HASH, state=STATE, ask=input, check=supports):
    lines = read(path)
    if len(lines) == 2:
        raise RuntimeError('O segundo fator já está ligado.')
    managed = json.loads(state.read_text())
    if not check(managed['active']):
        raise RuntimeError('A versão ativa não suporta o segundo fator. Faz primeiro o deploy.')
    if not managed.get('previous') or not check(managed['previous']):
        raise RuntimeError('A reserva ainda não suporta o segundo fator e o rollback falharia. '
                           'Faz mais um deploy e volta a tentar.')
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    print('\nNa app de autenticação, adiciona uma conta manualmente (tipo "por tempo"):\n')
    print('  Nome:  AEGIS dashboard')
    print('  Chave: ' + ' '.join(secret[i:i + 4] for i in range(0, 32, 4)) + '\n')
    typed = ask('Escreve o código de 6 dígitos que a app mostra: ').replace(' ', '')
    if not valid(secret, typed):
        raise RuntimeError('Código errado. Nada foi ligado.')
    write(path, [lines[0], 'totp:' + secret])
    print('Segundo fator ligado. Vale a partir do próximo login.')


def disable(path=HASH):
    write(path, read(path)[:1])
    print('Segundo fator desligado.')


def main(argv):
    action = argv[1] if len(argv) == 2 else ''
    if action == 'estado':
        print('Segundo fator ' + ('ligado.' if len(read(HASH)) == 2 else 'desligado.'))
    elif action == 'ligar':
        enable()
    elif action == 'desligar':
        disable()
    else:
        raise RuntimeError('Uso: mfa.py estado|ligar|desligar')


if __name__ == '__main__':
    try:
        main(sys.argv)
    except (RuntimeError, OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
