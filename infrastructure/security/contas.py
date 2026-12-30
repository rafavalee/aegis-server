#!/usr/bin/env python3
"""Contas só de leitura para o dashboard. A conta principal não é tocada.

Uso: python3 -I -B contas.py listar | criar NOME areas | areas NOME areas | palavra-passe NOME | remover NOME
Áreas, separadas por vírgulas: core atmosphere link pihole apps intel autonomy ensaios
Em vez das áreas podes usar um perfil: convidado (atmosphere), familiar (atmosphere e apps) ou tecnico (tudo menos link e pihole)
"""
import base64, getpass, hashlib, json, re, secrets, sqlite3, subprocess, sys, time
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mfa

AREAS = ('core', 'atmosphere', 'link', 'pihole', 'apps', 'intel', 'autonomy', 'ensaios')
PROFILES = {'convidado': 'atmosphere', 'familiar': 'atmosphere,apps', 'tecnico': 'core,atmosphere,intel,autonomy,ensaios'}
SENSITIVE = {'link': 'quem está em casa e os nomes dos equipamentos', 'pihole': 'os domínios visitados e os incidentes'}
NAME = re.compile('[a-z][a-z0-9_-]{1,23}')
TABLE = """CREATE TABLE IF NOT EXISTS ac_user(name TEXT PRIMARY KEY, password TEXT NOT NULL, secret TEXT,
  areas TEXT NOT NULL, created INTEGER NOT NULL) STRICT"""


def hashed(password):
    if not 16 <= len(password) or len(password.encode()) > 512:
        raise RuntimeError('Usa pelo menos 16 caracteres.')
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, dklen=32, maxmem=64 * 1024 * 1024)
    return salt.hex() + ':' + key.hex()


def areas(text):
    text = PROFILES.get(text.strip().lower(), text)
    chosen = [a.strip().lower() for a in text.split(',') if a.strip()]
    if not chosen or set(chosen) - set(AREAS):
        raise RuntimeError('Áreas possíveis: ' + ' '.join(AREAS))
    return ','.join(a for a in AREAS if a in chosen)


def database(state=mfa.STATE, run=subprocess.run):
    """Base da versão ativa. Confirma que essa versão conhece as contas."""
    active = json.loads(state.read_text())['active']
    if not re.fullmatch('[a-f0-9]{64}', active):
        raise RuntimeError('Estado do CLI inesperado.')
    docker = ['sudo', 'docker', '--host=unix:///var/run/docker.sock']
    if run([*docker, 'cp', active + ':/app/dashboard/accounts.mjs', '-'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        raise RuntimeError('A versão ativa ainda não suporta contas. Faz primeiro o deploy.')
    mounts = json.loads(run([*docker, 'inspect', '--format', '{{json .Mounts}}', active], check=True, stdout=subprocess.PIPE).stdout)
    path = Path(next(m['Source'] for m in mounts if m['Destination'] == '/history')) / 'shield.sqlite'
    if not path.is_file():
        raise RuntimeError('Base de dados ativa não encontrada.')
    return path


def password(ask):
    first = ask('Palavra-passe da conta (pelo menos 16 caracteres, oculta): ')
    if first != ask('Repete: '):
        raise RuntimeError('Não coincidem. Sem alterações.')
    return hashed(first)


def second(ask):
    if ask('Ligar o segundo fator nesta conta? [s/N] ').strip().lower() != 's':
        return None
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    print('\nNa app de autenticação de quem vai usar a conta (tipo "por tempo"):\n')
    print('  Chave: ' + ' '.join(secret[i:i + 4] for i in range(0, 32, 4)) + '\n')
    if not mfa.valid(secret, ask('Código de 6 dígitos que a app mostra: ').replace(' ', '')):
        raise RuntimeError('Código errado. Sem alterações.')
    return secret


def main(argv, path=None, hidden=getpass.getpass, ask=input):
    action, args = argv[1] if len(argv) > 1 else '', argv[2:]
    needs = {'listar': 0, 'criar': 2, 'areas': 2, 'palavra-passe': 1, 'remover': 1}
    if needs.get(action) != len(args):
        raise RuntimeError(__doc__.split('\n\n', 1)[1].strip())
    name = args[0].lower() if args else None
    if name and not NAME.fullmatch(name):
        raise RuntimeError('Nome: 2 a 24 letras minúsculas, números, - ou _, a começar por letra.')
    with closing(sqlite3.connect(path or database(), timeout=10)) as db, db:
        db.execute(TABLE)
        if action == 'listar':
            rows = db.execute('SELECT name,areas,secret IS NOT NULL,created FROM ac_user ORDER BY name').fetchall()
            for n, a, two, created in rows:
                print(f"{n:<24} {a:<40} 2FA {'sim' if two else 'não'}  {time.strftime('%d/%m/%Y', time.localtime(created))}")
            if not rows:
                print('Só existe a conta principal.')
            return
        exists = db.execute('SELECT 1 FROM ac_user WHERE name=?', (name,)).fetchone()
        if bool(exists) == (action == 'criar'):
            raise RuntimeError('Essa conta já existe.' if exists else 'Essa conta não existe.')
        if action in ('criar', 'areas'):
            chosen = areas(args[1])
            for a, what in SENSITIVE.items():
                if a in chosen.split(','):
                    print(f'Atenção: a área {a} mostra {what}.')
        if action == 'criar':
            if db.execute('SELECT count(*) FROM ac_user').fetchone()[0] >= 10:
                raise RuntimeError('Limite de 10 contas.')
            db.execute('INSERT INTO ac_user VALUES (?,?,?,?,?)', (name, password(hidden), second(ask), chosen, int(time.time())))
        elif action == 'areas':
            db.execute('UPDATE ac_user SET areas=? WHERE name=?', (chosen, name))
        elif action == 'palavra-passe':
            db.execute('UPDATE ac_user SET password=? WHERE name=?', (password(hidden), name))
        else:
            db.execute('DELETE FROM ac_user WHERE name=?', (name,))
    print({'criar': 'Conta criada, só de leitura.', 'areas': 'Áreas alteradas. Vale já nas sessões abertas.',
           'palavra-passe': 'Palavra-passe alterada. As sessões dessa conta terminaram.',
           'remover': 'Conta removida. As sessões dessa conta terminaram.'}[action])


if __name__ == '__main__':
    try:
        main(sys.argv)
    except (RuntimeError, OSError, ValueError, KeyError, StopIteration, sqlite3.Error, subprocess.CalledProcessError) as error:
        sys.exit(str(error) or 'Não foi possível concluir. Sem alterações.')
