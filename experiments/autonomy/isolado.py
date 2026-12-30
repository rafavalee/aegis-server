#!/usr/bin/python3 -I
"""Root. Ensaio do executor da Autonomy com o Docker verdadeiro e containers descartáveis, sem rede.
Prova o que não se deve provocar na produção: insistir num serviço que não volta, passar do limite, alvos proibidos e uma aprovação errada.
Uso: sudo python3 -I isolado.py"""
import contextlib, importlib.util, io, json, os, secrets, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('agir_ensaio', ROOT / 'infrastructure/autonomy/agir.py')
agir = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agir)
STAY = 'trap "exit 0" TERM; while :; do sleep 1; done'


def docker(*args):
    return subprocess.run([*agir.DOCKER, *args], capture_output=True, text=True, timeout=60, env=agir.ENV, stdin=subprocess.DEVNULL)


class Trial(agir.Executor):
    """Só a origem da proposta é inventada. A escolha do alvo, a aprovação, a ação e a confirmação são as verdadeiras."""
    open = True

    def proposals(self):
        return [dict(rule='site', uid='ensaio', title='Falha provocada no ensaio', action='sudo docker restart ' + self.name, at=0)] if self.open else []


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    image = docker('inspect', '-f', '{{.Image}}', 'nextcloud-redis-1').stdout.strip() or (sys.argv[1] if len(sys.argv) > 1 else '')
    if not image:
        sys.exit('Indica uma imagem local com sh.')
    checks, made = [], []

    def box(kind, command):
        name = f'aegis-ensaio-{kind}-{secrets.token_hex(3)}'
        r = docker('run', '-d', '--pull', 'never', '--name', name, '--network', 'none', '--memory', '64m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--entrypoint', 'sh', image, '-c', command)
        made.append(name)
        if r.returncode:
            raise RuntimeError('O container de ensaio não arrancou')
        return name

    def check(text, ok):
        checks.append(ok)
        print('PASS ' if ok else 'FALHA', text, flush=True)

    def attempt(e, answer):
        """O resultado, ou a razão por que parou."""
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                return e.execute('site', lambda _: answer)
            except RuntimeError as error:
                return str(error)

    try:
        with tempfile.TemporaryDirectory(prefix='aegis-ensaio-') as folder:
            def executor(name, allow=None):
                etc = Path(folder) / 'permitido.json'
                etc.write_text(json.dumps({'site': allow or name}))
                state = Path(folder) / name
                state.mkdir(exist_ok=True)
                e = Trial(etc=etc, state=state)
                e.name = name
                return e
            good = box('bom', STAY)
            docker('stop', '-t', '2', good)
            e = executor(good)
            check('Um nome mal escrito não aprova nada', attempt(e, 'outro') is None and docker('inspect', '-f', '{{.State.Running}}', good).stdout.strip() == 'false' and not e.log())
            check('Um container parado volta e fica de pé', attempt(e, good) is True and docker('inspect', '-f', '{{.State.Running}}', good).stdout.strip() == 'true')
            check('O registo tem o início e o fim', [x['result'] for x in e.log()] == ['iniciado', 'recuperado'])
            e.open = False
            check('Sem proposta atual não há ação', 'Nenhuma proposta' in str(attempt(e, good)))

            bad = box('mau', 'sleep 1; exit 3')
            e = executor(bad)
            check('Um container que não volta é dado como falhado', attempt(e, bad) is False)
            check('Não insistiu sozinho: uma aprovação, uma tentativa', [x['result'] for x in e.log()] == ['iniciado', 'falhou'])
            attempt(e, bad)
            check('À terceira vez em 24 horas recusa', 'tentativas em 24 horas' in str(attempt(e, bad)) and len(e.log()) == 4)
            check('Uma base de dados nunca é aceite, nem na lista', 'nunca pode' in str(attempt(executor(good, 'ensaio-db-1'), good)))
            check('Um alvo fora da lista é recusado', 'não está autorizado' in str(attempt(executor(good, 'outro-site-1'), good)))
    finally:
        for name in made:
            docker('rm', '-f', name)
    left = docker('ps', '-a', '--filter', 'name=aegis-ensaio-', '--format', '{{.Names}}').stdout.split()
    check('Os containers de ensaio foram apagados', not left)
    print(f'{sum(checks)} de {len(checks)} verificações certas. A produção não foi tocada.')
    sys.exit(0 if all(checks) else 1)


if __name__ == '__main__':
    os.umask(0o077)
    main()
