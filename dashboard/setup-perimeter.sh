#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
sudo install -d -m 700 /etc/aegis-perimeter
if ! sudo test -s /etc/aegis-perimeter/cf || [[ ${1:-} == --rotate ]]; then
  sudo python3 -I - <<'PY'
import os,getpass,re,tempfile
os.umask(0o077)
a=getpass.getpass('Cloudflare Account ID (oculto): ').strip()
t=getpass.getpass('Token Cloudflare Tunnel Read (oculto): ').strip()
if not re.fullmatch('[a-fA-F0-9]{32}',a) or not re.fullmatch('[a-zA-Z0-9_.-]{20,256}',t): raise SystemExit('Formato inválido')
with tempfile.NamedTemporaryFile('w',dir='/etc/aegis-perimeter',delete=False) as f:
    f.write(a+'\n'+t+'\n')
os.replace(f.name,'/etc/aegis-perimeter/cf')
PY
fi
sudo install -d -m 755 /usr/local/lib/aegis-shield
sudo install -m 644 perimeter.py /usr/local/lib/aegis-shield/
sudo install -m 644 aegis-perimeter.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start aegis-perimeter.service
sudo systemctl enable --now aegis-perimeter.timer
python3 -I - <<'PY'
import json
with open('/var/lib/aegis-perimeter/report.json') as f: r=json.load(f)
for h,v in r['routes'].items():print(h, v or 'sem correspondência exata')
print('Locais ignorados:',r['local'])
PY
