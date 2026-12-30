#!/usr/bin/python3 -I
"""Root. Confirma o isolamento entre containers, a partir de dentro da rede de cada um. Só tenta abrir ligações: não envia nada.
Uso: sudo python3 -I isolamento.py"""
import json, os, subprocess, sys

DOCKER = ['docker', '--host=unix:///var/run/docker.sock']
ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C.UTF-8'}
STORES = {'mariadb': 3306, 'mysql': 3306, 'postgres': 5432, 'redis': 6379, 'valkey': 6379}
PROBE = """import json,socket,sys
out=[]
for ip,port in json.loads(sys.argv[1]):
    try:socket.create_connection((ip,port),1.5).close();out.append(True)
    except OSError:out.append(False)
print(json.dumps(out))"""


def run(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=90, env=ENV, stdin=subprocess.DEVNULL)


def describe(item):
    """O essencial de um container: projeto, tipo de base, endereços e o que lhe dá poder sobre o servidor."""
    config, host = item['Config'], item['HostConfig']
    image = config['Image'].lower() + ' ' + ' '.join(e.split('=')[0].lower() for e in config.get('Env') or [])
    port = next((p for k, p in STORES.items() if k in image), None)
    return dict(name=item['Name'].lstrip('/'), pid=item['State']['Pid'], project=(config.get('Labels') or {}).get('com.docker.compose.project'), port=port,
                ips=[n['IPAddress'] for n in (item['NetworkSettings'].get('Networks') or {}).values() if n.get('IPAddress')], hostnet=host['NetworkMode'] == 'host',
                power=[t for t, bad in (('modo privilegiado', host['Privileged']), ('socket do Docker', any(m['Source'].endswith('docker.sock') for m in item['Mounts'])),
                                        ('processos do servidor', host.get('PidMode') == 'host')) if bad])


def matrix(boxes, probe):
    """[(quem, base, mesmo projeto)] para cada ligação que abriu."""
    stores = [b for b in boxes if b['port'] and b['ips']]
    out = []
    for b in boxes:
        targets = [(s, ip) for s in stores if s is not b for ip in s['ips']]
        if b['hostnet'] or not targets:
            continue
        opened = {s['name']: s for (s, _), ok in zip(targets, probe(b['pid'], [(ip, s['port']) for s, ip in targets])) if ok}
        out += [(b['name'], s['name'], b['project'] is not None and b['project'] == s['project']) for s in opened.values()]
    return out


def judge(boxes, links):
    lines = []
    cross = [(a, s) for a, s, same in links if not same]
    lines += [('REVER', f'{a} chega a {s}, que é de outro projeto') for a, s in cross]
    lines.append(('OK', f'{len(links) - len(cross)} ligações a bases, só dentro do próprio projeto') if not cross else ('VER', f'{len(links) - len(cross)} ligações a bases dentro do próprio projeto'))
    lines += [('VER', f"{b['name']}: {', '.join(b['power'])}. Confirma que é mesmo preciso") for b in boxes if b['power']]
    if not any(b['power'] for b in boxes):
        lines.append(('OK', 'Nenhum container manda no servidor'))
    shared = [b['name'] for b in boxes if b['hostnet']]
    lines.append(('VER' if shared else 'OK', 'Usam a rede do servidor: ' + ', '.join(shared) if shared else 'Todos têm rede própria'))
    return lines


def probe(pid, targets):
    r = run('nsenter', '-t', str(pid), '-n', sys.executable, '-I', '-c', PROBE, json.dumps(targets))
    if r.returncode:
        raise RuntimeError('Não consegui entrar na rede de um container')
    return json.loads(r.stdout)


def main():
    if os.geteuid():
        sys.exit('Corre com sudo.')
    ids = run(*DOCKER, 'ps', '-q').stdout.split()
    boxes = [describe(i) for i in json.loads(run(*DOCKER, 'container', 'inspect', *ids).stdout)] if ids else []
    lines = judge(boxes, matrix(boxes, probe))
    for level, text in lines:
        print(f'{level:<6} {text}')
    print(f'{len(boxes)} containers testados a partir de dentro. Não prova que nenhum outro caminho exista.')


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        sys.exit('FALHOU: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
