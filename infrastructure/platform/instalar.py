#!/usr/bin/env python3
"""Instalação guiada do AEGIS num Debian novo. Pergunta o que queres, mostra o plano e avança um passo de cada vez.

Uso: python3 -I -B instalar.py [plano | mudar]
Sem nada: continua onde ficou. O que já estiver instalado é reconhecido e saltado. Podes sair quando quiseres.
As escolhas ficam em ~/.config/aegis/instalacao.json, sem palavras-passe."""
import getpass, json, os, re, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import check

# Fica de fora o que é próprio do servidor original ou que se revê à mão.
SKIP = ('security', 'cherie', 'fleet')
QUESTIONS = (('nextcloud', 'Ficheiros, calendário e contactos (Nextcloud)', ('nextcloud', 'nextcloud-backup', 'probes', 'container-dns')),
             ('immich', 'Fotografias do telemóvel (Immich, precisa de 80 GiB livres)', ('immich',)),
             ('atmosphere', 'Sensor de temperatura ESP32 (Atmosphere)', ('atmosphere',)),
             ('notify', 'Avisos no Telegram, com um bot teu', ('notify',)),
             ('edge', 'Sites públicos atrás do Cloudflare, com credenciais tuas', ('edge', 'perimeter')),
             ('nexus-scan', 'Procurar equipamentos na rede de casa a cada 15 minutos', ('nexus-scan',)),
             ('autonomy', 'Recuperação de serviços, sempre com a tua aprovação', ('autonomy',)),
             ('portainer', 'Painel do Docker (Portainer)', ('portainer',)),
             ('pihole-boot', 'O servidor está ligado por Wi-Fi', ('pihole-boot',)),
             ('drills', 'Ensaio mensal das cópias de segurança', ('drills',)))
MANUAL = {'tailscale': 'Segue tailscale.com/download/linux. Depois, noutro terminal: sudo tailscale up'}


def valid(choice):
    ids = {i for i, _, _ in QUESTIONS}
    return (isinstance(choice, dict) and isinstance(choice.get('modulos'), list) and set(choice['modulos']) <= ids
            and re.fullmatch(r'(\d{1,3}\.){3}\d{1,3}', str(choice.get('ip'))) is not None
            and (choice.get('copias') is None or re.fullmatch(r'/[A-Za-z0-9._/-]{1,200}', str(choice['copias'])) is not None))


def chosen(components, modules):
    """O obrigatório, o que foi escolhido e tudo aquilo de que isso depende."""
    by = {c['id']: c for c in components}
    wanted = {c['id'] for c in components if not c.get('optional')} | {x for i, _, parts in QUESTIONS if i in modules for x in parts}
    while True:
        more = {a for i in wanted for a in by[i]['after']} - wanted
        if not more:
            break
        wanted |= more
    return [c for c in check.ordered(components) if c['id'] in wanted and c['id'] not in SKIP]


def command(component, choice, name):
    """O comando de um passo, ou None quando tens de ser tu a fazê-lo."""
    if component['id'] in MANUAL:
        return None
    text = component['install']
    if component['id'] == 'immich':
        text = 'bash infrastructure/immich/install.sh instalar && bash infrastructure/immich/install.sh backup' + (' ' + choice['copias'] + '/immich' if choice.get('copias') else '')
    if component['id'] == 'dashboard':
        if not name:
            return None
        text += ' && sudo tailscale serve --bg --https=8452 http://127.0.0.1:8110'
    text = text.replace('IP_DO_SERVIDOR', choice['ip']).replace('NOME.ts.net', name or 'NOME.ts.net')
    return text if re.match(r'(sudo |bash |aegis )', text) and 'NOME.ts.net' not in text else None


def tailnet():
    r = check.run('tailscale', 'status', '--json')
    try:
        name = json.loads(r.stdout)['Self']['DNSName'].rstrip('.')
    except (AttributeError, ValueError, KeyError, TypeError):
        return None
    return name if re.fullmatch(r'[a-z0-9-]+(\.[a-z0-9-]+)+', name) else None


def guess_ip():
    r = check.run('ip', '-o', '-4', 'route', 'get', '1.1.1.1')
    m = re.search(r'\bsrc (\S+)', r.stdout if r else '')
    return m[1] if m else ''


class Guide:
    def __init__(self, host, path, ask=input, say=print, run=None, name=tailnet, ip=guess_ip):
        self.host, self.path, self.ask, self.say, self.name, self.ip = host, path, ask, say, name, ip
        self.run = run or (lambda text: subprocess.run(['bash', '-c', text], cwd=ROOT).returncode)
        self.components = json.loads((HERE / 'components.json').read_text())

    def yes(self, text, default=True):
        answer = self.ask(f"{text} [{'S/n' if default else 's/N'}] ").strip().lower()
        return default if not answer else answer in ('s', 'sim', 'y')

    def load(self):
        try:
            choice = json.loads(self.path.read_text())
        except (OSError, ValueError):
            return None
        return choice if valid(choice) else None

    def question(self):
        self.say('Escolhe o que queres instalar. Podes mudar depois com: python3 -I -B instalar.py mudar\n')
        modules = [i for i, text, _ in QUESTIONS if self.yes(text + '?', i in ('drills', 'autonomy'))]
        found = self.ip()
        while True:
            ip = self.ask(f'IP deste servidor na rede de casa [{found}]: ').strip() or found
            copies = None
            if 'immich' in modules:
                self.say('As cópias no mesmo disco protegem de um engano, não de uma avaria.')
                copies = self.ask('Pasta de outro disco para as cópias das fotografias, ou Enter para usar este: ').strip().rstrip('/') or None
            choice = dict(versao=1, modulos=modules, ip=ip, copias=copies)
            if valid(choice):
                break
            self.say('O IP ou a pasta não estão certos. Tenta outra vez.')
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with open(os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
            json.dump(choice, f, ensure_ascii=False, indent=1)
        return choice

    def missing(self, component, running):
        lacks, unsure = check.inspect(component, self.host, running)
        return lacks + unsure

    def plan(self, choice):
        """[(componente, o que falta, comando)]"""
        running, name = self.host.containers(), self.name()
        return [(c, self.missing(c, running), command(c, choice, name)) for c in chosen(self.components, choice['modulos'])]

    def show(self, choice):
        for n, (c, lacks, text) in enumerate(self.plan(choice), 1):
            self.say(f"{n:>3}. {'feito   ' if not lacks else 'por fazer' if text else 'és tu    '} {c['name']}" + ('' if not lacks or not text else f'\n       {text}'))

    def credentials(self):
        """O dashboard precisa de uma palavra-passe de aplicação do Nextcloud. Fica num ficheiro que só tu lês."""
        self.say('Cria a conta em http://localhost:8080. Depois, em Definições pessoais, Segurança, cria uma palavra-passe de aplicação chamada AEGIS.')
        user, secret = self.ask('Utilizador do Nextcloud: ').strip(), getpass.getpass('Palavra-passe de aplicação (oculta): ').strip()
        if not user or not secret or re.search(r'[:/\\\s]', user):
            return self.say('Ficou por guardar. Podes repetir.')
        path = self.path.parent / 'nextcloud.credentials'
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
            f.write(user + '\n' + secret + '\n')

    def advance(self, choice):
        blocked = [text for state, text in check.base(self.host.facts()) if state == check.MISSING]
        if blocked:
            self.say('Corrige primeiro isto no servidor:\n  ' + '\n  '.join(blocked))
            return 1
        steps = [c['id'] for c, _, _ in self.plan(choice)]
        for n, i in enumerate(steps, 1):
            # Cada passo é lido outra vez: o anterior pode ter mudado o que falta neste.
            c, lacks, text = next(x for x in self.plan(choice) if x[0]['id'] == i)
            if not lacks:
                continue
            self.say(f"\nPasso {n} de {len(steps)}: {c['name']}")
            if c.get('gap'):
                self.say('Atenção: ' + c['gap'])
            if i == 'nextcloud' and all('credentials' in x for x in lacks):
                self.credentials()
            elif text is None:
                self.say(MANUAL.get(i, c['install']))
                self.ask('Carrega em Enter quando estiver feito. ')
            else:
                self.say('  ' + text)
                answer = self.ask('Enter para correr, s para sair: ').strip().lower()
                if answer:
                    self.say('Ficou aqui. Para continuar, corre outra vez o mesmo comando.')
                    return 2
                code = self.run(text)
                if code:
                    self.say(f'O passo terminou com o código {code}. Nada do que já estava feito mudou. Corrige e corre outra vez.')
                    return 1
                if i == 'nextcloud':
                    self.credentials()
            left = self.missing(c, self.host.containers())
            if left:
                self.say('Ainda falta: ' + ', '.join(left) + '\nCorrige e corre outra vez o mesmo comando.')
                return 1
            self.say('Confirmado.')
        self.say('\nTudo o que escolheste está instalado. Confirma com: aegis doctor\nPara ligar o segundo fator: python3 -I -B infrastructure/security/mfa.py ligar')
        return 0


def main(argv):
    if argv not in ([], ['plano'], ['mudar']):
        sys.exit(__doc__.split('\n\n', 1)[1].strip())
    guide = Guide(check.Host(), Path.home() / '.config/aegis/instalacao.json')
    if check.run('sudo', '-n', 'true') is None or check.run('sudo', '-n', 'true').returncode:
        subprocess.run(['sudo', '-v'], check=True)
    choice = None if argv == ['mudar'] else guide.load()
    choice = choice or guide.question()
    if argv == ['plano']:
        return guide.show(choice)
    guide.show(choice)
    return guide.advance(choice)


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except (KeyboardInterrupt, EOFError):
        sys.exit('\nParaste aqui. Para continuar, corre outra vez o mesmo comando.')
    except subprocess.CalledProcessError:
        sys.exit('Precisa de sudo.')
