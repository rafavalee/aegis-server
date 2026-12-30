#!/usr/bin/env python3
"""Mantém o Wi-Fi do servidor de pé. Corre a cada minuto como root e só mexe na placa Wi-Fi.

Desliga a poupança de energia da placa. Se a ligação ficar em baixo, volta a pedi-la e, se não chegar,
recarrega o driver. Nunca reinicia o servidor e não toca nas palavras-passe nem na configuração da rede.
"""
import json, os, pathlib, re, subprocess, sys, time

NET = pathlib.Path('/sys/class/net')
STATE = pathlib.Path('/var/lib/aegis-wifi/estado.json')
WAITS = (0, 180, 300, 600, 900)   # Espera antes de cada tentativa. Depois da última, de 15 em 15 minutos.
MISSES = 2                        # Verificações seguidas em falha antes de mexer.


def sh(*cmd, limit=20):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=limit, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout
    except (OSError, subprocess.TimeoutExpired):
        return 1, ''


def card(net=NET):
    found = sorted({p.parent.name for k in ('wireless', 'phy80211') for p in net.glob('*/' + k)})
    return found[0] if len(found) == 1 else None


def route(text):
    """Placa e gateway da rota IPv4 principal."""
    m = re.search(r'^default via (\d+(?:\.\d+){3}) dev (\S+)', text, re.M)
    return (m[2], m[1]) if m else (None, None)


def decide(state, ok, now):
    """Devolve o estado novo e o que fazer: nada, religar ou recarregar."""
    s = dict(state)
    if ok:
        if s.get('since'):
            s['last'] = dict(start=s['since'], end=now, tries=s.get('tries', 0))
        return dict(s, misses=0, tries=0, since=None, tried=None), 'nada'
    s['misses'] = s.get('misses', 0) + 1
    s['since'] = s.get('since') or now
    if s['misses'] < MISSES:
        return s, 'nada'
    n = s.get('tries', 0)
    if s.get('tried') and 0 <= now - s['tried'] < WAITS[min(n, len(WAITS) - 1)]:
        return s, 'nada'
    s.update(tries=n + 1, tried=now)
    return s, 'religar' if n == 0 else 'recarregar'


def driver(dev):
    link = NET / dev / 'device/driver/module'
    return os.path.basename(os.path.realpath(link)) if link.exists() else None


def reconnect(dev, module=None):
    sh('ifdown', '--force', dev, limit=40)
    if module:
        sh('modprobe', '-r', module, limit=30)
        time.sleep(2)
        sh('modprobe', module, limit=30)
        for _ in range(15):
            if (NET / dev).exists():
                break
            time.sleep(1)
    # Se o Debian já a ligou sozinho ao aparecer, isto não faz nada.
    sh('ifup', dev, limit=90)


def alive(dev, gate):
    if not dev or not gate:
        return False
    try:
        if (NET / dev / 'carrier').read_text().strip() != '1':
            return False
    except OSError:
        return False
    return sh('ping', '-c', '3', '-W', '2', '-I', dev, gate)[0] == 0


def load():
    try:
        v = json.loads(STATE.read_text())
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def save(s):
    STATE.parent.mkdir(mode=0o755, exist_ok=True)
    tmp = STATE.with_suffix('.tmp')
    tmp.write_text(json.dumps(s))
    os.replace(tmp, STATE)


def awake(dev):
    """A poupança de energia volta a ligar-se sempre que a placa reinicia."""
    if 'Power save: on' in sh('iw', 'dev', dev, 'get', 'power_save')[1]:
        sh('iw', 'dev', dev, 'set', 'power_save', 'off')
        print('Poupança de energia do Wi-Fi desligada.')


def main():
    s = load()
    dev = card() or s.get('dev')
    out, gate = route(sh('ip', '-4', 'route', 'show', 'default')[1])
    if out and out != dev:
        return save(dict(s, misses=0, tries=0, since=None, tried=None))   # O servidor já sai por cabo.
    if out == dev and gate:
        s.update(dev=dev, gate=gate, module=driver(dev) or s.get('module'))
    if not s.get('gate'):
        return print('Ainda não vi a ligação a funcionar. Nada a fazer.')
    ok = alive(dev, s['gate'])
    if ok:
        awake(dev)
    s, what = decide(s, ok, int(time.time()))
    save(s)
    if what != 'nada':
        print(f"Wi-Fi em baixo há {int(time.time()) - s['since']} s. Tentativa {s['tries']}: {what}.", flush=True)
        reconnect(dev, s.get('module') if what == 'recarregar' else None)
        print('Resultado:', 'ligação de volta.' if alive(dev, s['gate']) else 'ainda em baixo.')


if __name__ == '__main__':
    if sys.argv[1:] == ['recarregar']:      # Só para o ensaio, com o servidor a responder.
        v = load()
        if not (v.get('dev') and v.get('module') and v.get('gate')):
            sys.exit('Falta uma leitura normal antes do ensaio.')
        reconnect(v['dev'], v['module'])
        for _ in range(30):
            if alive(v['dev'], v['gate']):
                awake(v['dev']); print('Ensaio: a ligação voltou.'); sys.exit(0)
            time.sleep(2)
        sys.exit('Ensaio: a ligação não voltou.')
    main()
