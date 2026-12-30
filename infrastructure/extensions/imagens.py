#!/usr/bin/python3
"""Atualizações disponíveis: compara cada imagem em uso com a que o registo publica agora com a mesma etiqueta. Não descarrega nada."""
import http.client, json, socket, subprocess
from urllib.parse import quote
from extension import run

DOCKER = ['docker', '--host=unix:///var/run/docker.sock']


class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(self.timeout)
        self.sock.connect('/run/docker.sock')


def sh(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=60, check=True, env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'}).stdout


def published(name):
    """O resumo que o registo anuncia para esta etiqueta. O próprio Docker faz a pergunta."""
    link = Local('docker', timeout=20)
    try:
        link.request('GET', '/distribution/' + quote(name, safe='/:@') + '/json')
        reply = link.getresponse()
        return json.loads(reply.read())['Descriptor']['digest'] if reply.status == 200 else None
    finally:
        link.close()


def judge(images, ask):
    old, unsure, same, here = [], [], 0, 0
    for name, digests in sorted(images.items()):
        if not digests or '@' in name or name.startswith('sha256:'):
            here += 1  # Construída aqui ou presa a um resumo: não há nada a comparar.
            continue
        try:
            now = ask(name)
        except (OSError, ValueError, KeyError, http.client.HTTPException):
            now = None
        if now is None:
            unsure.append(name)
        elif any(d.endswith('@' + now) for d in digests):
            same += 1
        else:
            old.append(name)
    out = [('review', f'Atualização disponível: {n}'[:200], 'bash ~/aegis-github/infrastructure/platform/atualizar.sh ver') for n in old]
    if unsure:
        out.append(('unknown', ('Sem resposta do registo: ' + ', '.join(unsure))[:200]))
    out.append(('ok', f'{same} imagens iguais às publicadas, {here} construídas aqui ou fixas'))
    return out


def collect():
    names = sorted(set(sh(*DOCKER, 'ps', '--format', '{{.Image}}').split()))
    return judge({n: json.loads(sh(*DOCKER, 'image', 'inspect', '--format', '{{json .RepoDigests}}', n)) for n in names}, published)


if __name__ == '__main__':
    run('imagens', 'Atualizações de imagens', 86400, collect)
