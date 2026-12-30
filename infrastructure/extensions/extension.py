"""Valida e publica o relatório de uma extensão, com o mesmo contrato que o dashboard exige."""
import json, os, re, sys, tempfile, time
from pathlib import Path

DEST = Path('/var/lib/aegis-shield/extensoes')
LEVELS = ('ok', 'review', 'unknown')


def line(value, limit):
    return isinstance(value, str) and value.strip() and len(value) <= limit and not re.search(r'[\x00-\x1f\x7f]', value)


def report(name, every, items, now=None):
    if not line(name, 60) or type(every) is not int or not 60 <= every <= 31 * 86400:
        raise ValueError('Nome ou intervalo inválido')
    rows = [dict(level=level, text=text, how=rest[0] if rest else None) for level, text, *rest in items]
    if not 1 <= len(rows) <= 50 or not all(r['level'] in LEVELS and line(r['text'], 200) and (r['how'] is None or line(r['how'], 200)) for r in rows):
        raise ValueError('Linha inválida')
    return dict(schema=1, name=name, at=int(now or time.time()), every=every, items=rows)


def publish(id, data, dest=DEST, group=1000):
    if not re.fullmatch('[a-z][a-z0-9-]{0,39}', id):
        raise ValueError('Identificador inválido')
    with tempfile.NamedTemporaryFile('w', dir=dest, prefix='.', delete=False) as f:
        json.dump(data, f, ensure_ascii=False)
        os.fchmod(f.fileno(), 0o640)
        if os.geteuid() == 0:
            os.fchown(f.fileno(), 0, group)  # O grupo que o dashboard usa.
    os.replace(f.name, dest / (id + '.json'))


def run(id, name, every, collect):
    """Uma falha publica 'por confirmar' em vez de deixar o último estado bom à vista."""
    try:
        data = report(name, every, collect())
    except Exception as error:
        data = report(name, every, [('unknown', 'A recolha falhou: ' + type(error).__name__)])
    if '--ver' in sys.argv:
        print(json.dumps(data, ensure_ascii=False, indent=1))
    else:
        publish(id, data)
