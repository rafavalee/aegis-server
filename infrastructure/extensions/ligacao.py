#!/usr/bin/python3
"""Qualidade da ligação: perdas e atraso até ao router e tempo de resposta do Pi-hole. Só fala com a rede de casa."""
import re, secrets, socket, statistics, struct, subprocess, time
from extension import run


def gateway(text):
    found = re.search(r'^default via (\d{1,3}(?:\.\d{1,3}){3}) dev (\S+)', text, re.M)
    return found.groups() if found else None


def echo(text):
    loss, delay = re.search(r'([\d.]+)% packet loss', text), re.search(r'= [\d.]+/([\d.]+)/([\d.]+)/([\d.]+) ms', text)
    return (float(loss[1]) if loss else None, *(map(float, delay.groups()) if delay else (None, None, None)))


def ask(address, port=53, timeout=2):
    """Uma pergunta por pi.hole, que o Pi-hole responde sozinho. Devolve milissegundos."""
    key = secrets.randbits(16)
    packet = struct.pack('>6H', key, 0x0100, 1, 0, 0, 0) + b'\x02pi\x04hole\x00' + struct.pack('>2H', 1, 1)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        start = time.perf_counter()
        s.sendto(packet, (address, port))
        reply = s.recv(512)
    if len(reply) < 12 or struct.unpack('>H', reply[:2])[0] != key:
        raise OSError('Resposta inesperada')
    return 1000 * (time.perf_counter() - start)


def dns(address, tries=5, query=ask):
    good = []
    for _ in range(tries):
        try:
            good.append(query(address))
        except OSError:
            pass
    if not good:
        return 'review', 'O Pi-hole não respondeu a nenhuma de ' + str(tries) + ' perguntas', 'dig @IP pi.hole'
    value = statistics.median(good)
    return ('ok' if len(good) == tries and value < 50 else 'review'), f'DNS: {len(good)} de {tries} respostas, {value:.0f} ms'


def judge(where, loss, mean, peak, spread):
    if loss is None or loss == 100:
        return 'review', f'{where} não responde', 'Alguns routers ignoram o ping. Confirma antes de concluir'
    text = f'{where}: {loss:.0f}% de perdas, {mean:.0f} ms em média, {peak:.0f} ms no pior caso'
    return ('ok' if loss == 0 and mean < 20 and spread < 20 else 'review'), text


def collect():
    sh = lambda *a: subprocess.run(a, capture_output=True, text=True, timeout=40, env={'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C'}).stdout
    route = gateway(sh('ip', '-4', 'route', 'show', 'default'))
    if not route:
        return [('review', 'Sem saída para a rede')]
    own = re.search(r'\bsrc (\S+)', sh('ip', '-4', 'route', 'get', route[0]))
    out = [judge('Router', *echo(sh('ping', '-n', '-q', '-c', '20', '-i', '0.2', '-W', '1', route[0])))]
    out.append(dns(own[1]) if own else ('unknown', 'Endereço do servidor por confirmar'))
    signal = re.search(r'signal: (-\d+) dBm', sh('iw', 'dev', route[1], 'link')) if route[1].startswith('w') else None
    if signal:
        out.append(('ok' if int(signal[1]) >= -67 else 'review', f'Wi-Fi do servidor: {signal[1]} dBm'))
    return out


if __name__ == '__main__':
    run('ligacao', 'Qualidade da ligação', 900, collect)
