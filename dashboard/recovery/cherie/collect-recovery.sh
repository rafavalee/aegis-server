#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
dir="$HOME/aegis/telemetry"
test -d "$dir"
tmp=$(mktemp "$dir/.recovery.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
sudo /usr/bin/python3 -I recovery.py > "$tmp"
python3 -I - "$tmp" <<'PY'
import json, sys
with open(sys.argv[1]) as source:
    data = json.load(source)
print("Timer:", data["timer"], "| Service:", data["result"], "| SHA-256:", data["archive"]["verified"])
print("Snapshots:", data["count"], "| Latest:", data["snapshots"][:1])
PY
mv -- "$tmp" "$dir/recovery.json"
