#!/usr/bin/python3 -I
"""Recuperação controlada. Root, só no terminal, uma ação de cada vez e sempre aprovada por ti.
O dashboard propõe e não executa. Este programa lê a proposta mas não corre o comando que lá vem escrito: escolhe a ação por si,
a partir da lista fechada em /etc/aegis-autonomy/permitido.json.
Uso: aegis-agir [ver] | aegis-agir executar REGRA | aegis-agir registo"""
import contextlib, fcntl, json, os, re, sqlite3, subprocess, sys, tempfile, time
from pathlib import Path

ETC = Path('/etc/aegis-autonomy/permitido.json')
STATE = Path('/var/lib/aegis-autonomy')
PUBLIC = Path('/var/lib/aegis-shield/recuperacoes.json')
DEPLOY = Path('/home/aegis/aegis-deployment')
DOCKER = ['docker', '--host=unix:///var/run/docker.sock']
ENV = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C.UTF-8'}
# Nem com autorização na lista: bases de dados, o acesso ao próprio servidor e o dashboard.
NEVER = re.compile(r'(^|[-_])(db|database|mariadb|mysql|postgres|redis|valkey|tailscale)([-_]|$)|^aegis-(release|preview)-')
KINDS = {'site': 'reiniciar', 'tunnel': 'reiniciar', 'dns': 'pihole', 'collector': 'systemd', 'backup': 'systemd'}
UNITS = {'collector': ('restart', 'aegis-nexus.timer'), 'backup': ('start', 'cherie-backup.service')}
LIMIT, DAY, FRESH = 2, 86400, 900


def sh(*args, timeout=60):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=ENV, stdin=subprocess.DEVNULL)


class Executor:
    def __init__(self, etc=ETC, state=STATE, deploy=DEPLOY, run=sh, clock=time.time, sleep=time.sleep, owner=0, public=None):
        self.etc, self.state, self.deploy, self.run, self.now, self.sleep, self.owner = etc, state, deploy, run, clock, sleep, owner
        self.public = public

    def allowed(self):
        info = self.etc.lstat()
        if info.st_uid != self.owner or info.st_mode & 0o022 or not self.etc.is_file() or self.etc.is_symlink():
            raise RuntimeError('A lista de permissões tem de ser de root e só root a pode alterar')
        rules = json.loads(self.etc.read_text())
        if not isinstance(rules, dict) or set(rules) - set(KINDS):
            raise RuntimeError('Lista de permissões com regras desconhecidas')
        for rule, target in rules.items():
            if KINDS[rule] == 'systemd':
                if target != UNITS[rule][1]:
                    raise RuntimeError(f'A regra {rule} só pode ter {UNITS[rule][1]}')
            else:
                names = target if isinstance(target, list) else [target]
                if not names or any(not isinstance(n, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}', n) or NEVER.search(n) for n in names):
                    raise RuntimeError(f'A regra {rule} tem um container que nunca pode ser reiniciado por aqui')
        return rules

    def proposals(self):
        """O que a simulação faria agora. Só conta se o dashboard a tiver avaliado há pouco e o incidente continuar aberto."""
        key = json.loads((self.deploy / 'state.json').read_text())['active']
        if not re.fullmatch('[a-f0-9]{64}', key):
            raise RuntimeError('Estado da CLI inesperado')
        done = self.run(*DOCKER, 'container', 'inspect', '--format', '{{json .Mounts}}', key)
        if done.returncode:
            raise RuntimeError('O dashboard ativo não foi encontrado')
        folder = next(m['Source'] for m in json.loads(done.stdout) if m['Destination'] == '/history')
        path = Path(folder) / 'shield.sqlite'
        with contextlib.closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=5)) as db:
            ledger = json.loads(db.execute('SELECT body FROM shield_v1 WHERE id=1').fetchone()[0])
            rows = db.execute("SELECT l.rule,l.uid,l.title,l.action,l.at FROM au_log l WHERE l.verdict='faria' AND l.ended IS NULL AND l.id=(SELECT max(id) FROM au_log WHERE rule=l.rule AND uid=l.uid) ORDER BY l.id DESC").fetchall()
        if not 0 <= self.now() - ledger['latest']['dns'] < FRESH:
            raise RuntimeError('O dashboard não avalia a rede há mais de 15 minutos')
        live = {r['uid'] for r in ledger['rows'] if r.get('state') == 'active'}
        return [dict(rule=r, uid=u, title=t, action=a, at=at) for r, u, t, a, at in rows if u in live and r in KINDS]

    def target(self, proposal, allowed):
        """O alvo sai da lista. O texto da proposta só serve para escolher qual dos permitidos é."""
        rule = proposal['rule']
        if rule not in allowed:
            raise RuntimeError(f'A regra {rule} não está autorizada em {self.etc}')
        names = allowed[rule] if isinstance(allowed[rule], list) else [allowed[rule]]
        words = (proposal['action'] or '').split()
        found = [n for n in names if n in words]
        if len(found) != 1:
            raise RuntimeError('O alvo proposto não está autorizado')
        return found[0]

    def log(self):
        try:
            return [json.loads(l) for l in (self.state / 'registo.jsonl').read_text().splitlines()]
        except FileNotFoundError:
            return []

    def note(self, **entry):
        with (self.state / 'registo.jsonl').open('a') as f:
            f.write(json.dumps(dict(at=int(self.now()), **entry), ensure_ascii=False) + '\n')
            f.flush()
            os.fsync(f.fileno())
        self.publish()

    def publish(self):
        """Resumo para o dashboard, que só o lê. Falhar aqui nunca trava uma recuperação."""
        if self.public is None:
            return
        items, start = [], {}
        for e in self.log():
            if e['result'] == 'iniciado':
                start[e['target']] = len(items)
                items.append(dict(at=e['at'], target=e['target'], incident=e['incident'][:200], result='incompleto', seconds=None))
            elif e['target'] in start:
                i = items[start.pop(e['target'])]
                i.update(result=e['result'], seconds=e['at'] - i['at'])
        try:
            with tempfile.NamedTemporaryFile('w', dir=self.public.parent, prefix='.', delete=False) as f:
                json.dump(dict(schema=1, items=items[-50:]), f, ensure_ascii=False)
                os.fchmod(f.fileno(), 0o640)
                if os.geteuid() == 0:
                    os.fchown(f.fileno(), 0, 1000)
            os.replace(f.name, self.public)
        except OSError:
            print('Aviso: o resumo para o dashboard não foi atualizado.', file=sys.stderr)

    def container(self, name):
        done = self.run(*DOCKER, 'container', 'inspect', name)
        if done.returncode:
            raise RuntimeError(f'O container {name} não existe')
        s = json.loads(done.stdout)[0]
        return s['Id'], s['State']['Status'], (s['State'].get('Health') or {}).get('Status'), s['State']['StartedAt'], s['RestartCount']

    def act(self, rule, target):
        if KINDS[rule] == 'systemd':
            verb, unit = UNITS[rule]
            return self.run('systemctl', verb, unit, timeout=3600 if rule == 'backup' else 60).returncode == 0
        if KINDS[rule] == 'pihole':
            return self.run(*DOCKER, 'exec', target, 'pihole', 'enable').returncode == 0
        return self.run(*DOCKER, 'restart', '--time', '30', target, timeout=120).returncode == 0

    def confirm(self, rule, target, before):
        """Voltar a correr não chega: tem de ficar de pé, ser o mesmo container e passar a sua própria verificação."""
        if KINDS[rule] == 'systemd':
            verb, unit = UNITS[rule]
            want = 'success' if rule == 'backup' else 'active'
            return self.run('systemctl', 'show', '-P', 'Result' if rule == 'backup' else 'ActiveState', unit).stdout.strip() == want
        if KINDS[rule] == 'pihole':
            return 'enabled' in self.run(*DOCKER, 'exec', target, 'pihole', 'status').stdout
        good = 0
        for _ in range(40):
            self.sleep(3)
            key, status, health, started, count = self.container(target)
            ok = key == before[0] and started != before[3] and count == before[4] and status == 'running' and health in (None, 'healthy')
            good = good + 1 if ok else 0
            if good >= 7:
                return True
        return False

    def execute(self, rule, ask):
        allowed = self.allowed()
        found = [p for p in self.proposals() if p['rule'] == rule]
        if len(found) != 1:
            raise RuntimeError('Nenhuma proposta atual para essa regra' if not found else 'Há mais do que uma proposta para essa regra. Resolve à mão')
        p, target = found[0], self.target(found[0], allowed)
        recent = [e for e in self.log() if e['target'] == target and e['at'] > self.now() - DAY and e['result'] == 'iniciado']
        if len(recent) >= LIMIT:
            raise RuntimeError(f'Já houve {LIMIT} tentativas em 24 horas. Procura a causa antes de insistir')
        before = self.container(target) if KINDS[rule] != 'systemd' else None
        print(f"Incidente: {p['title']}\nAção:      {dict(reiniciar='reiniciar o container', pihole='ligar a filtragem em', systemd=UNITS.get(rule, ('',))[0] + ' da unidade')[KINDS[rule]]} {target}")
        if before:
            print(f"Agora:     {before[1]}{', ' + before[2] if before[2] else ''}")
        if ask(f'Para aprovar, escreve {target}: ').strip() != target:
            print('Não aprovado. Nada foi feito.')
            return None
        # Entre a pergunta e a resposta pode ter mudado tudo.
        if not any(q['uid'] == p['uid'] for q in self.proposals()):
            raise RuntimeError('O incidente resolveu-se entretanto. Nada foi feito')
        self.note(rule=rule, target=target, incident=p['title'], result='iniciado')
        done = self.act(rule, target)
        ok = done and self.confirm(rule, target, before)
        self.note(rule=rule, target=target, incident=p['title'], result='recuperado' if ok else 'falhou')
        print('Recuperado. O Shield encerra o incidente quando a sonda o confirmar.' if ok else 'NÃO recuperou. Não volto a tentar sozinho: vê os registos do serviço.')
        return ok


def main(argv, e=None, ask=input):
    e = e or Executor(public=PUBLIC)
    action = argv[1] if len(argv) > 1 else 'ver'
    if action == 'registo' and len(argv) == 2:
        e.publish()
        for r in e.log()[-30:]:
            print(time.strftime('%d/%m %H:%M', time.localtime(r['at'])), r['result'], r['target'], '·', r['incident'])
    elif action == 'ver' and len(argv) <= 2:
        allowed, found = e.allowed(), e.proposals()
        print('Autorizado:', ', '.join(f'{k} ({v if isinstance(v, str) else ", ".join(v)})' for k, v in allowed.items()) or 'nada')
        for p in found:
            print(f"Proposta {p['rule']}: {p['title']}")
        print('Para executar: sudo aegis-agir executar REGRA' if found else 'Sem propostas neste momento.')
    elif action == 'executar' and len(argv) == 3 and argv[2] in KINDS:
        if ask is input and not sys.stdin.isatty():
            raise RuntimeError('A aprovação tem de ser dada num terminal')
        with open(e.state / 'trinco', 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return 1 if e.execute(argv[2], ask) is False else 0
    else:
        raise RuntimeError(__doc__.split('Uso: ')[1])
    return 0


if __name__ == '__main__':
    os.umask(0o077)
    try:
        sys.exit(main(sys.argv))
    except FileNotFoundError as error:
        sys.exit('Desligado: falta ' + str(error.filename))
    except BlockingIOError:
        sys.exit('Já há uma ação em curso.')
    except (EOFError, KeyboardInterrupt):
        sys.exit('\nNão aprovado. Nada foi feito.')
    except (RuntimeError, OSError, ValueError, KeyError, TypeError, StopIteration, sqlite3.Error, subprocess.TimeoutExpired) as error:
        sys.exit('Parado: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
