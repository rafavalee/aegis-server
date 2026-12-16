#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
sudo -v
old=aegis-dashboard-v10
preview=aegis-dashboard-v10-isolation-test
history="$HOME/aegis/telemetry-isolation-test"
source="$HOME/aegis/telemetry/preview-v10.sqlite"
origin=$(sudo docker exec "$old" printenv AEGIS_ORIGIN)
[[ "$origin" == https://*:8444 ]]
test -s "$source"
test -f Dockerfile.isolation

sudo docker stop "$preview" >/dev/null
sudo docker rename "$preview" "${preview}-previous-$(date +%s)"

python3 -I - "$source" "$history" <<'PY'
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

source, history = map(Path, sys.argv[1:])
history.mkdir(mode=0o700, exist_ok=True)
target = history / "host.sqlite"
with tempfile.TemporaryDirectory(dir=history) as stage:
    copy = Path(stage) / "host.sqlite"
    src = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
    dst = sqlite3.connect(copy)
    try:
        src.backup(dst)
        dst.execute("PRAGMA journal_mode=DELETE")
        if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError("SQLite history integrity check failed")
    finally:
        dst.close()
        src.close()
    previous = history / ("previous-" + Path(stage).name + ".sqlite")
    for suffix in ("", "-wal", "-shm"):
        old_file = Path(str(target) + suffix)
        if old_file.exists():
            old_file.rename(Path(str(previous) + suffix))
    os.replace(copy, target)
print("History copied and verified.")
PY

AEGIS_ORIGIN="$origin" bash start-v10-isolation-test.sh
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 --max-time 5   -o /dev/null -w 'New dashboard: HTTP %{http_code}\n' http://127.0.0.1:8102/login
sudo docker update --restart unless-stopped "$preview" >/dev/null
sudo tailscale serve --bg --https=8444 http://127.0.0.1:8102
sudo tailscale serve status
