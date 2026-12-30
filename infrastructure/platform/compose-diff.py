#!/usr/bin/python3 -I
"""O que mudou no Compose desde que um container foi criado. Nunca mostra valores de variáveis, só os nomes.
Uso: python3 -I compose-diff.py CONTAINER [CONTAINER...]"""
import json, subprocess, sys

P = 'com.docker.compose.'


def sh(*args):
    r = subprocess.run(['sudo', 'docker', *args], capture_output=True, text=True, timeout=60)
    if r.returncode:
        raise RuntimeError('docker ' + args[0] + ' falhou')
    return r.stdout


def pairs(value):
    if isinstance(value, dict):
        return {k: '' if v is None else str(v) for k, v in value.items()}
    return dict((x.split('=', 1) + [''])[:2] for x in value or [])


def compare(box, image, wanted, project):
    """box e image vêm do docker inspect, wanted do docker compose config."""
    out, host = [], box['HostConfig']
    have, base, want = pairs(box['Config'].get('Env')), pairs(image['Config'].get('Env')), pairs(wanted.get('environment'))
    for k in sorted(want):
        if k not in have:
            out.append(f'variável nova: {k}')
        elif have[k] != want[k]:
            out.append(f'variável com outro valor: {k}')
    out += [f'variável retirada: {k}' for k in sorted(have) if k not in want and base.get(k) != have[k]]
    if wanted.get('image') != box['Config']['Image']:
        out.append(f"imagem: {box['Config']['Image']} → {wanted.get('image')}")

    def ports(rows):
        return sorted(rows)
    old = ports(f"{b.get('HostIp') or '0.0.0.0'}:{b['HostPort']}→{p}" for p, bs in (host.get('PortBindings') or {}).items() for b in bs or [])
    new = ports(f"{p.get('host_ip') or '0.0.0.0'}:{p.get('published', '')}→{p['target']}/{p.get('protocol', 'tcp')}" for p in wanted.get('ports') or [])
    if old != new:
        out.append(f"portas: {', '.join(old) or 'nenhuma'} → {', '.join(new) or 'nenhuma'}")
    old = sorted((m.get('Name') if m['Type'] == 'volume' else m.get('Source'), m['Destination'], bool(m['RW'])) for m in box['Mounts'] if m['Type'] in ('volume', 'bind'))
    names = wanted.get('_volumes', {})
    new = sorted((names.get(v.get('source'), f"{project}_{v.get('source')}") if v['type'] == 'volume' else v.get('source'), v['target'], not v.get('read_only')) for v in wanted.get('volumes') or [] if v['type'] in ('volume', 'bind'))
    for v in old:
        if v not in new:
            out.append(f'volume retirado ou diferente: {v[0]} em {v[1]}')
    for v in new:
        if v not in old:
            out.append(f'volume novo ou diferente: {v[0]} em {v[1]}')
    if (wanted.get('restart') or 'no') != (host['RestartPolicy']['Name'] or 'no'):
        out.append(f"reinício: {host['RestartPolicy']['Name'] or 'no'} → {wanted.get('restart') or 'no'}")
    if wanted.get('command') is not None and list(wanted['command']) != list(box['Config'].get('Cmd') or []):
        out.append('comando de arranque diferente')
    if wanted.get('entrypoint') is not None and list(wanted['entrypoint']) != list(box['Config'].get('Entrypoint') or []):
        out.append('programa de arranque diferente')
    for key, old, new in (('utilizador', box['Config'].get('User') or image['Config'].get('User') or '', wanted.get('user') or image['Config'].get('User') or ''),
                          ('raiz só de leitura', bool(host.get('ReadonlyRootfs')), bool(wanted.get('read_only'))), ('privilegiado', bool(host.get('Privileged')), bool(wanted.get('privileged'))),
                          ('capacidades dadas', sorted(c.removeprefix('CAP_') for c in host.get('CapAdd') or []), sorted(c.removeprefix('CAP_') for c in wanted.get('cap_add') or [])),
                          ('capacidades retiradas', sorted(c.removeprefix('CAP_') for c in host.get('CapDrop') or []), sorted(c.removeprefix('CAP_') for c in wanted.get('cap_drop') or [])),
                          ('nomes extra', sorted(h.replace('=', ':', 1) for h in host.get('ExtraHosts') or []), sorted(h.replace('=', ':', 1) for h in wanted.get('extra_hosts') or [])),
                          ('DNS', list(host.get('Dns') or []), list(wanted.get('dns') or [])), ('tmpfs', sorted(host.get('Tmpfs') or {}), sorted(t.split(':')[0] for t in wanted.get('tmpfs') or []))):
        if old != new:
            out.append(f'{key}: {old or "nada"} → {new or "nada"}')
    if (wanted.get('healthcheck') or {}).get('test') and wanted['healthcheck']['test'] != (box['Config'].get('Healthcheck') or {}).get('Test'):
        out.append('verificação de saúde diferente')
    mine = lambda v, skip={}: sorted(k for k, x in pairs(v).items() if not k.startswith('com.docker.') and skip.get(k) != x)
    if mine(box['Config'].get('Labels'), pairs(image['Config'].get('Labels'))) != mine(wanted.get('labels'), pairs(image['Config'].get('Labels'))):
        out.append('etiquetas diferentes')
    limit = int(wanted.get('mem_limit') or (((wanted.get('deploy') or {}).get('resources') or {}).get('limits') or {}).get('memory') or 0)
    if limit != host.get('Memory', 0):
        out.append(f"limite de memória: {host.get('Memory', 0)} → {limit}")
    if sorted(wanted.get('security_opt') or []) != sorted(host.get('SecurityOpt') or []):
        out.append(f"segurança: {host.get('SecurityOpt') or []} → {wanted.get('security_opt') or []}")
    old = sorted((box['NetworkSettings'].get('Networks') or {}))
    new = sorted(wanted.get('_networks') or [f'{project}_default'])
    if old != new and not wanted.get('network_mode'):
        out.append(f"redes: {', '.join(old)} → {', '.join(new)}")
    return out


def check(name):
    box = json.loads(sh('inspect', name))[0]
    label = box['Config']['Labels']
    project, service = label[P + 'project'], label[P + 'service']
    args = ['compose', '--profile', '*', '-p', project, '--project-directory', label[P + 'project.working_dir']]
    for f in label[P + 'project.config_files'].split(','):
        args += ['-f', f]
    done = dict(l.split() for l in sh(*args, 'config', '--hash', '*').splitlines() if len(l.split()) == 2)
    if done.get(service) == label[P + 'config-hash']:
        return ['igual: pode ser atualizado']
    full = json.loads(sh(*args, 'config', '--format', 'json'))
    if service not in full['services']:
        return ['o serviço já não existe no Compose']
    wanted = full['services'][service]
    wanted['_volumes'] = {k: v.get('name') for k, v in (full.get('volumes') or {}).items()}
    wanted['_networks'] = [(full.get('networks') or {}).get(n, {}).get('name') or f'{project}_{n}' for n in (wanted.get('networks') or {})]
    out = compare(box, json.loads(sh('image', 'inspect', box['Image']))[0], wanted, project)
    made = label.get(P + 'version', '?')
    return out or [f'nenhuma diferença visível nas partes que comparo. O container foi criado pelo Compose {made}, que pode calcular a assinatura de outra forma']


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    for n in sys.argv[1:]:
        try:
            print(n, *check(n), sep='\n  ')
        except (RuntimeError, KeyError, ValueError, IndexError, subprocess.TimeoutExpired) as error:
            print(n, 'não consegui comparar: ' + (str(error) if isinstance(error, RuntimeError) else type(error).__name__), sep='\n  ')
