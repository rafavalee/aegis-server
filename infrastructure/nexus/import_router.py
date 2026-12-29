"""Importa a lista de equipamentos do router, copiada à mão para um CSV: nome,mac,ip,ligacao
O ficheiro publicado não contém MAC completos."""
import csv, ipaddress, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import neighbors as nx

DEST = Path('/var/lib/aegis-edge/public/router.json')


def read(lines, secret, vendors):
    rows, seen = [], set()
    reader = csv.DictReader(lines)
    if [x.strip().lower() for x in reader.fieldnames or []] != ['nome', 'mac', 'ip', 'ligacao']:
        raise RuntimeError('A primeira linha tem de ser: nome,mac,ip,ligacao')
    reader.fieldnames = ['nome', 'mac', 'ip', 'ligacao']
    for n, row in enumerate(reader, 2):
        digits = ''.join(c for c in (row['mac'] or '').lower() if c in '0123456789abcdef')
        mac = ':'.join(digits[i:i + 2] for i in range(0, 12, 2))
        if len(digits) != 12 or not nx.usable(mac):
            raise RuntimeError(f'Linha {n}: MAC inválido.')
        try:
            address = str(ipaddress.ip_address((row['ip'] or '').strip())) if (row['ip'] or '').strip() else None
        except ValueError:
            raise RuntimeError(f'Linha {n}: IP inválido.') from None
        if mac in seen:
            raise RuntimeError(f'Linha {n}: MAC repetido.')
        seen.add(mac)
        rows.append(dict(nx.identity(mac, secret, vendors), ip=address,
                         name=(row['nome'] or '').strip()[:60] or None, link=(row['ligacao'] or '').strip()[:30] or None))
    if not 0 < len(rows) <= 128:
        raise RuntimeError('São aceites entre 1 e 128 equipamentos.')
    return rows


def main(argv):
    if len(argv) != 2:
        raise RuntimeError('Uso: import_router.py lista.csv')
    with open(argv[1], encoding='utf-8-sig', newline='') as f:
        rows = read(f, nx.key(), nx.vendor_names())
    nx.save(DEST, dict(at=int(time.time()), devices=rows))
    print(len(rows), 'equipamentos importados. Podes apagar o CSV.')


if __name__ == '__main__':
    try:
        main(sys.argv)
    except (RuntimeError, OSError, UnicodeDecodeError) as error:
        sys.exit(str(error))
