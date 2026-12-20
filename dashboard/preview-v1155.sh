#!/usr/bin/env bash
# Execute from a user shell on the ASUS. Never source Docker environment values.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
old=aegis-dashboard-v11-5-4-preview
name=aegis-dashboard-v11-5-5-preview
image=aegis-dashboard:v11.5.5-preview
base="https://$(sudo tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))'):8452"
[[ "$base" =~ ^https://[a-zA-Z0-9.-]+\.ts\.net:8452$ ]] || exit 1
[[ "$(id -u):$(id -g)" == 1000:1000 ]] || { echo "Verificar o UID e GID antes de continuar."; exit 1; }
if sudo docker container inspect "$name" >/dev/null 2>&1 || [[ -n "$(ss -H -ltn 'sport = :8110')" ]]; then
  echo "Nome ou porta 8110 em uso. Nada substituído."; exit 1
fi
routes=$(sudo tailscale serve status)
if [[ "$routes" == *:8452* ]]; then echo "8452 já em uso"; exit 1; fi
pi=$(sudo docker inspect "$old" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^AEGIS_PIHOLE=//p')
[[ -n "$pi" ]] || { echo "Verificar AEGIS_PIHOLE na V11.5"; exit 1; }
# Only reuse explicitly approved read-only inputs. Never share a writable history.
mounts=()
while IFS='|' read -r src dst rw; do
  case "$dst" in
    /ensaios|/monitoring|/reports|/aegis-host/meminfo|/aegis-host/rootfs|/aegis-host/stat|/aegis-host/uptime|/aegis-host/temperature|/run/secrets/aegis.hash|/run/secrets/nextcloud|/run/secrets/pihole)
      [[ "$rw" == false && -e "$src" ]] || { echo "Rever montagem $dst"; exit 1; }
      mounts+=(--mount "type=bind,src=$src,dst=$dst,readonly");;
  esac
done < <(sudo docker inspect "$old" --format '{{range .Mounts}}{{printf "%s|%s|%t\n" .Source .Destination .RW}}{{end}}')
[[ ${#mounts[@]} -eq 22 ]] || { echo "Esperadas 11 montagens de leitura."; exit 1; }
sudo docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  --user 1000:1000 --tmpfs /tmp:rw,noexec,nosuid,size=32m,mode=1777 \
  -v "$PWD:/src:ro" -w /src aegis-dashboard:v11.5.4-preview node --test experiment.test.mjs recovery.test.mjs shield.test.mjs
sudo docker build -f Dockerfile.dashboard -t "$image" .
test -r /var/lib/aegis-perimeter/report.json
test -r /var/lib/aegis-shield/docker.json
python3 -B -m unittest -v test_edge.py
bash setup-edge.sh
dir="$HOME/aegis/history-v11-5-5"
install -d -m 700 "$dir"
# Take a consistent checkpoint without stopping or editing the previous preview.
python3 - "$HOME/aegis/history-v11-5-4/shield.sqlite" "$dir/shield.sqlite" <<'PYTHON'
import os,sqlite3,sys
from pathlib import Path
src,dst=map(Path,sys.argv[1:])
if not src.is_file(): raise SystemExit("V11.5.4 source not found")
if dst.exists() or dst.is_symlink(): raise SystemExit("V11.5.5 file exists. Refusing to overwrite.")
tmp=dst.with_suffix('.partial')
with tmp.open('xb'): pass
try:
    source=sqlite3.connect(src.as_uri()+'?mode=ro',uri=True)
    target=sqlite3.connect(tmp)
    source.backup(target)
    if target.execute('PRAGMA quick_check').fetchall()!=[('ok',)] or not target.execute('SELECT id FROM shield_v1 WHERE id=1').fetchone():
        raise SystemExit("Invalid Shield checkpoint")
    target.close()
    source.close()
    os.link(tmp,dst)
finally:
    tmp.unlink(missing_ok=True)
PYTHON
sudo docker run -d --name "$name" --network host --read-only --user 1000:1000 \
  --cap-drop ALL --security-opt no-new-privileges:true --restart unless-stopped \
  --memory 384m --pids-limit 128 --tmpfs /tmp:rw,noexec,nosuid,size=32m,mode=1777 \
  "${mounts[@]}" --mount type=bind,src=/var/lib/aegis-edge/public,dst=/edge,readonly --mount type=bind,src=/var/lib/aegis-perimeter,dst=/perimeter,readonly --mount type=bind,src=/var/lib/aegis-shield,dst=/shield,readonly --mount "type=bind,src=$dir,dst=/history" \
  -e AEGIS_BIND=127.0.0.1 -e AEGIS_PORT=8110 -e "AEGIS_ORIGIN=$base" \
  -e AEGIS_HOST_HISTORY=/history/host.sqlite -e AEGIS_SHIELD_DB=/history/shield.sqlite \
  -e AEGIS_REPORT_DIR=/reports -e "AEGIS_PIHOLE=$pi" "$image"
for n in {1..35}; do
  if [[ "$(sudo docker inspect --format '{{.State.Running}}' "$name")" == true ]] && curl -fsS -o /dev/null http://127.0.0.1:8110/login &&
    [[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8110/api/shield/incidents)" == 401 ]]; then
      echo "Login disponível, API protegida e base criada. URL após configurar Serve: $base"
      exit 0
  fi
  sleep 1
done
echo "Verificar os logs da V11.5.5 antes de configurar o Serve."
exit 1
