#!/usr/bin/env python3
"""Troca os sites desta instalação em todos os ficheiros que os usam. Só mexe no código, nunca no servidor.
Uso: personalizar.py                                             mostra os nomes atuais
     personalizar.py --sites A B C [--containers X Y Z]          muda-os"""
import argparse, os, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = 'dashboard/dashboard/site.mjs'
FILES = [SITE, 'dashboard/edge.py', 'dashboard/perimeter.py', 'dashboard/setup-edge.sh', 'infrastructure/notifications/notify.py', 'infrastructure/extensions/certificados.py']
HOST = re.compile(r'(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}')
NAME = re.compile('[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}')
LINES = {'sites': re.compile(r"(export const SITES=\[)([^\]]*)(\];)"), 'containers': re.compile(r'(export const SITE_CONTAINERS=\[)([^\]]*)(\];)')}


def current(root=ROOT):
    text = (root / SITE).read_text()
    return re.findall(r"'([^']+)'", LINES['sites'].search(text)[2]), [b.replace('\\', '') for b in re.findall(r'/\^(.+?)/', LINES['containers'].search(text)[2])]


def change(sites, containers=None, root=ROOT):
    old, _ = current(root)
    if len(sites) != 3 or len(set(sites)) != 3 or not all(HOST.fullmatch(s) for s in sites):
        raise ValueError('Indica três endereços diferentes, em minúsculas e sem https://')
    if containers is not None and (len(containers) != 3 or not all(NAME.fullmatch(c) for c in containers)):
        raise ValueError('Indica o início do nome de três containers')
    # Primeiro calcula tudo. Só escreve se todos os ficheiros tinham os nomes que se esperava.
    out = {}
    pattern = re.compile(r"(?<=')(" + '|'.join(map(re.escape, old)) + r")(?=')")
    for name in FILES:
        text = (root / name).read_text()
        if {m for m in pattern.findall(text)} - set(old) or not pattern.search(text):
            raise ValueError('Nomes inesperados em ' + name)
        out[name] = pattern.sub(lambda m: sites[old.index(m[0])], text)
    if containers:
        out[SITE] = LINES['containers'].sub(lambda m: m[1] + ','.join('/^' + c.replace('.', r'\.') + '/' for c in containers) + m[3], out[SITE])
    for name, text in out.items():
        path = root / name
        tmp = path.with_suffix(path.suffix + '.tmp')
        tmp.write_text(text)
        os.chmod(tmp, path.stat().st_mode)
        os.replace(tmp, path)
    return list(out)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--sites', nargs=3)
    p.add_argument('--containers', nargs=3)
    a = p.parse_args()
    try:
        if a.sites:
            print('Mudados:', *change([s.lower() for s in a.sites], a.containers), sep='\n  ')
            print('Confirma com: git diff  ·  cd dashboard && npm test')
        for site, box in zip(*current()):
            print(site, '·', box)
    except (OSError, ValueError, TypeError) as error:
        sys.exit(str(error) or 'Não foi possível ler os ficheiros.')
