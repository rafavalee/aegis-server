#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
check_access(){
  python3 -B -m unittest test_access
  (cd ../notifications && python3 -B -m unittest test_notify)
  (cd ../../dashboard && python3 -B -m unittest test_edge)
}
check_report(){
  python3 -I -B - <<'PY'
import json,time,sys
from pathlib import Path
r=json.loads(Path('/var/lib/aegis-edge/public/access.json').read_text())
if not 0<=time.time()-r['at']<180:sys.exit('Relatório antigo')
j,t=r['journal'],r['tail']
print('Diário',j['totals'] if j else 'indisponível')
print('Tailscale',len(t['peers']) if t else 'indisponível','pares visíveis')
if not j or not t:sys.exit('Recolha incompleta. Verifica o diário do serviço.')
PY
}
case "${1:-check}" in
check) check_access;;
install)
  check_access
  getent group systemd-journal >/dev/null
  test -x /usr/bin/tailscale
  test -w /var/lib/aegis-edge/public
  sudo install -d -o root -g root -m 755 /usr/local/lib/aegis-access
  sudo install -o root -g root -m 644 access.py /usr/local/lib/aegis-access/
  sudo install -o root -g root -m 644 aegis-access.{service,timer} /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl start aegis-access.service
  check_report
  sudo systemctl enable --now aegis-access.timer
  ;;
relay)
  check_report
  sudo systemctl is-active --quiet aegis-notify.timer
  d=/usr/local/lib/aegis-notify
  sudo test -f "$d/notify.py"
  if ! sudo test -e "$d/notify.pre118"; then
    sudo install -o root -g root -m 644 "$d/notify.py" "$d/notify.pre118"
  fi
  stage=$(sudo mktemp "$d/.access.XXXXXXXX")
  sudo install -o root -g root -m 644 ../notifications/notify.py "$stage"
  sudo mv -fT "$stage" "$d/notify.py"
  ;;
status)
  sudo systemctl is-active aegis-access.timer aegis-notify.timer
  sudo journalctl -u aegis-access.service --no-pager -n 6
  check_report
  ;;
peers)
  python3 -B - <<'PY'
import access,json,subprocess
state=json.loads((access.ROOT/'seen.json').read_text())
d=json.loads(subprocess.check_output(['/usr/bin/tailscale','status','--json'],timeout=8))
for p in d['Peer'].values():
    ref=access.hmac.new(bytes.fromhex(state['key']),p['ID'].encode(),access.hashlib.sha256).hexdigest()[:12]
    print(ref,ascii(p.get('HostName','')))
PY
  ;;
disable)
  sudo systemctl disable --now aegis-access.timer
  sudo systemctl stop aegis-access.service
  ;;
*) echo 'check | install | relay | status | peers | disable'; exit 2;;
esac
