#!/usr/bin/python3 -I
"""Mede a recuperação da Atmosphere.
  sudo python3 -I reconnect.py broker     reinicia o broker e mede o regresso das leituras
  python3 -I reconnect.py watch 10        regista as mudanças de estado durante 10 minutos"""
import json, subprocess, sys, time, urllib.request

BROKER = 'aegis-atmosphere-mqtt'
OPEN = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def status():
    try:
        with OPEN.open('http://127.0.0.1:8123/status', timeout=3) as r:
            return json.load(r)
    except (OSError, ValueError):
        return None


def stamp():
    return time.strftime('%H:%M:%S')


def watch(minutes, read=status, clock=time.time, sleep=time.sleep):
    end, last, seen = clock() + minutes * 60, None, []
    while clock() < end:
        s = read()
        state = s['state'] if s else 'coletor sem resposta'
        if state != last:
            print(stamp(), state, flush=True)
            seen.append(state)
            last = state
        sleep(5)
    return seen


def broker(read=status, run=subprocess.run, clock=time.time, sleep=time.sleep, limit=180):
    before = read()
    if not before or before['state'] != 'online':
        sys.exit('A Atmosphere não está online. Nada foi reiniciado.')
    started = clock()
    print(stamp(), 'a reiniciar o broker', flush=True)
    try:
        run(['systemctl', 'restart', BROKER], check=True, timeout=30)
        subscribed = None
        while clock() - started < limit:
            s = read()
            if s and s['subscribed'] and subscribed is None:
                subscribed = clock() - started
                print(stamp(), f'coletor ligado ao fim de {subscribed:.0f} s', flush=True)
            if s and s['latest'] and s['latest']['ts'] > started + 1:
                print(stamp(), f'PASS primeira leitura do ESP32 ao fim de {clock() - started:.0f} s')
                return True
            sleep(2)
        print(f'FALHA sem leitura nova em {limit} s')
        return False
    finally:
        # Garante que o broker fica a correr, mesmo com erro ou Ctrl+C.
        run(['systemctl', 'start', BROKER], check=False, timeout=30)


if __name__ == '__main__':
    if sys.argv[1:] == ['broker']:
        sys.exit(0 if broker() else 1)
    if len(sys.argv) == 3 and sys.argv[1] == 'watch' and sys.argv[2].isdigit():
        watch(int(sys.argv[2]))
    else:
        sys.exit(__doc__)
