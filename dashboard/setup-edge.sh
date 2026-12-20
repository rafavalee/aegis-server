#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
sudo install -d -m 700 /etc/aegis-edge
if [[ ${1:-} == --rotate ]] || ! sudo test -s /etc/aegis-edge/analytics; then
sudo python3 -I -B - <<'PY'
import getpass,os,re,tempfile
ids=[getpass.getpass('Zone ID de '+h+' (oculto): ').strip().lower() for h in ('rafaelvale.dev','cheriejewelrystore.com')]
if len(set(ids))!=2 or not all(re.fullmatch('[a-f0-9]{32}',x) for x in ids):raise SystemExit('Verifica os dois Zone IDs.')
key=getpass.getpass('Token Zone Analytics Read (oculto): ').strip()
if not key or not key.isascii() or not key.isprintable() or ' ' in key:raise SystemExit('Token inválido.')
with tempfile.NamedTemporaryFile('w',dir='/etc/aegis-edge',delete=False) as f:
    f.write('\n'.join(ids+[key])+'\n')
os.replace(f.name,'/etc/aegis-edge/analytics')
PY
fi
sudo install -m 0644 edge.py /usr/local/lib/aegis-shield/edge.py
sudo install -m 0644 aegis-edge.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start aegis-edge.service
sudo systemctl enable --now aegis-edge.timer
python3 -I -B - <<'PY'
import json
d=json.load(open('/var/lib/aegis-edge/public/report.json'))
for h,p,m in zip(('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com'),d['probes'],d['traffic']):
    print(h,'HTTP',p.get('code','?'),'esperado',p['expected'],'Analytics',m.get('error','OK'))
print('Eventos por zona', [w.get('total','indisponível') for w in d['waf']])
PY
