#!/usr/bin/python3 -I
"""Root. Revê quem pode o quê nas bases de dados do Docker. Só lê catálogos de contas, nunca dados nem palavras-passe.
Uso: sudo python3 -I bases.py"""
import json, os, subprocess, sys

DOCKER = ['docker', '--host=unix:///var/run/docker.sock']
ENV = {'PATH': '/usr/bin:/bin', 'LC_ALL': 'C.UTF-8'}
PG_ROLES = "SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1"
PG_TRUST = "SELECT type,address,auth_method FROM pg_hba_file_rules WHERE auth_method IN ('trust','password') AND type<>'local' AND coalesce(address,'') NOT IN ('127.0.0.1','::1')"
# Uma conta bloqueada não entra. No MariaDB o bloqueio está em global_priv, e por isso a consulta corre primeiro com ele.
MY_USERS = "SELECT User,Host,Super_priv,Grant_priv,File_priv,authentication_string='' FROM mysql.user"
MY_OPEN = MY_USERS + " JOIN mysql.global_priv USING(Host,User) WHERE coalesce(JSON_VALUE(Priv,'$.account_locked'),0)<>1"


def run(*args, runner=subprocess.run):
    r = runner(args, capture_output=True, text=True, timeout=30, env=ENV, stdin=subprocess.DEVNULL)
    return r.stdout if r.returncode == 0 else None


def rows(text, sep):
    return [l.split(sep) for l in text.splitlines() if l]


def postgres(name, roles, trust):
    out = []
    login = [r for r in roles if r[5] == 't']
    supers = [r[0] for r in login if r[1] == 't']
    # A imagem oficial cria sempre um superutilizador. O problema é a aplicação ligar-se com ele.
    out.append(('VER' if supers else 'OK', f'{name}: superutilizadores com entrada: {", ".join(supers) or "nenhum"}. Confirma que a aplicação não usa essa conta'))
    extra = [r[0] for r in login if r[1] != 't' and 't' in r[2:5]]
    out.append(('REVER' if extra else 'OK', f'{name}: ' + (f'contas com poderes a mais: {", ".join(extra)}' if extra else 'as outras contas não criam contas nem bases')))
    out.append(('REVER' if trust else 'OK', f'{name}: ' + ('aceita ligações da rede sem palavra-passe segura' if trust else 'exige palavra-passe a quem vem da rede')))
    return out


def mariadb(name, users):
    out = []
    # As contas mariadb.sys e mysql são internas e estão bloqueadas.
    people = [u for u in users if u[0] not in ('mariadb.sys', 'mysql', 'healthcheck')]
    remote = [f'{u[0]}@{u[1]}' for u in people if u[2] == 'Y' and u[1] not in ('localhost', '127.0.0.1', '::1')]
    out.append(('REVER' if remote else 'OK', f'{name}: ' + (f'administradores que podem entrar pela rede: {", ".join(remote)}' if remote else 'administração só a partir do próprio container')))
    extra = [u[0] for u in people if u[0] != 'root' and 'Y' in u[2:5]]
    out.append(('REVER' if extra else 'OK', f'{name}: ' + (f'contas com poderes a mais: {", ".join(sorted(set(extra)))}' if extra else 'a conta da aplicação não administra a base')))
    empty = [u[0] or 'anónima' for u in people if u[5] == '1' and u[1] not in ('localhost',)]
    out.append(('REVER' if empty else 'OK', f'{name}: ' + (f'contas sem palavra-passe: {", ".join(empty)}' if empty else 'nenhuma conta de rede sem palavra-passe')))
    return out


def review(item, sh=run):
    name, image = item['Name'].lstrip('/'), item['Config']['Image']
    run_in = lambda script: sh(*DOCKER, 'exec', item['Id'], 'sh', '-c', script)
    ports = [p for p, b in (item['NetworkSettings'].get('Ports') or {}).items() for x in b or [] if x['HostIp'] not in ('127.0.0.1', '::1')]
    out = [('REVER' if ports else 'OK', f'{name}: ' + ('porta aberta fora do servidor' if ports else 'sem porta fora do servidor'))]
    env = {e.split('=', 1)[0] for e in item['Config'].get('Env') or []}
    if 'postgres' in image:
        ask = lambda q: run_in(f'exec psql -X -At -F "|" -U "${{POSTGRES_USER:-postgres}}" -d "${{POSTGRES_DB:-postgres}}" -c "{q}"')
        roles, trust = ask(PG_ROLES), ask(PG_TRUST)
        return out + (postgres(name, rows(roles, '|'), rows(trust, '|')) if roles is not None and trust is not None else [('?', f'{name}: não respondeu')])
    secret = next((k for k in ('MARIADB_ROOT_PASSWORD', 'MYSQL_ROOT_PASSWORD') if k in env), None)
    if not secret:
        return out + [('?', f'{name}: a palavra-passe de administração não está disponível no container')]
    ask = lambda q: run_in(f'MYSQL_PWD="${secret}" exec $(command -v mariadb || command -v mysql) -N -B -uroot -e "{q}"')
    users = ask(MY_OPEN)
    if users is None:
        users = ask(MY_USERS)
    return out + (mariadb(name, rows(users, '\t')) if users is not None else [('?', f'{name}: não respondeu')])


def main():
    ids = (run(*DOCKER, 'ps', '-q') or '').split()
    items = json.loads(run(*DOCKER, 'container', 'inspect', *ids) or '[]') if ids else []
    found = [i for i in items if any(x in i['Config']['Image'] for x in ('postgres', 'mariadb', 'mysql'))]
    for i in sorted(found, key=lambda i: i['Name']):
        for level, text in review(i):
            print(f'{level:<6} {text}')
    if not found:
        print('Nenhuma base de dados a correr no Docker.')


if __name__ == '__main__':
    if os.getuid():
        sys.exit('Corre com sudo.')
    main()
