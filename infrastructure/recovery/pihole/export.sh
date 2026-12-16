#!/usr/bin/env bash
set -euo pipefail
umask 077
name=pihole-pihole-1
image=$(docker inspect --format '{{.Image}}' "$name")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
docker exec "$name" sh -ec '
  umask 077
  dir=$(mktemp -d)
  trap '\''rm -rf -- "$dir"'\'' EXIT
  cd "$dir"
  pihole-FTL --teleporter >&2
  set -- *.zip
  test "$#" -eq 1
  cat "$1"
' > "$work/original.zip"
python3 -I - "$work" <<'PY'
import sys, zipfile, sqlite3
from pathlib import Path
w=Path(sys.argv[1])
with zipfile.ZipFile(w/'original.zip') as src, zipfile.ZipFile(w/'config.zip','w',zipfile.ZIP_DEFLATED) as dst:
    for name in ('etc/pihole/pihole.toml','etc/pihole/gravity.db'):
        data=src.read(name)
        dst.writestr(name,data)
        if name.endswith('.db'):
            db=sqlite3.connect(':memory:')
            db.deserialize(data)
            assert db.execute('pragma integrity_check').fetchall()==[('ok',)]
            tables=('group','adlist','adlist_by_group','domainlist','domainlist_by_group','client','client_by_group')
            import json

            expected={t:sorted(map(repr,db.execute(f'SELECT * FROM "{t}"'))) for t in tables}
            (w/'expected.json').write_text(json.dumps(expected))
PY
# Fresh container with no network, published ports or production volumes.
docker run --rm --network none -i --entrypoint sh "$image" -ec '
  umask 077
  mkdir -p /etc/pihole
  schema=/etc/.pihole/advanced/Templates/gravity.db.sql
  test -s "$schema" || { echo "Missing gravity schema in test image" >&2; exit 1; }
  pihole-FTL sqlite3 -batch -bail /etc/pihole/gravity.db < "$schema" >&2
  cat >/tmp/config.zip
  pihole-FTL --teleporter /tmp/config.zip >&2
  test -s /etc/pihole/gravity.db
  pihole-FTL sqlite3 -batch -bail /etc/pihole/gravity.db ".backup /tmp/restored.db" >&2
  cat /tmp/restored.db
' < "$work/config.zip" > "$work/restored.db"
python3 -I - "$work" <<'PY'
import json,sys,sqlite3
from pathlib import Path
w=Path(sys.argv[1])
db=sqlite3.connect((w/'restored.db').resolve().as_uri()+'?mode=ro',uri=True)
if db.execute('pragma integrity_check').fetchall()!=[('ok',)]:
    sys.exit('SQLite integrity check failed')
for table,rows in json.loads((w/'expected.json').read_text()).items():
    actual=sorted(map(repr,db.execute(f'SELECT * FROM "{table}"')))
    if actual!=rows:
        sys.exit('Restore differs: '+table)
    print(table,len(actual))
print('PASS: isolated Pi-hole import; seven configuration tables match')
PY

install -d -o root -g aegis -m 0750 /run/aegis-pihole-export
install -o root -g aegis -m 0640 "$work/config.zip" /run/aegis-pihole-export/teleporter.zip
