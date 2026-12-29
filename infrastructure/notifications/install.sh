#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
dir=/usr/local/lib/aegis-notify
case "${1:-check}" in
check)
  python3 -B -m unittest -v test_notify test_maintenance
  bash -n locate.sh
  ;;
enable)
  bash ./install.sh check
  sudo -v
  if sudo grep -rqs 'LoadCredential=telegram:' /etc/systemd/system/aegis-edge.service{,.d}; then
    echo 'Desativa primeiro o Telegram HTTP antigo com bash dashboard/install-v116.sh telegram-off'
    exit 1
  fi
  sudo install -d -o root -g root -m 755 "$dir"
  sudo install -o root -g root -m 644 notify.py maintenance.py locate.sh "$dir/"
  sudo install -o root -g root -m 644 aegis-notify.{service,timer} /etc/systemd/system/
  sudo install -d -m 700 /etc/aegis-notify
  sudo bash "$dir/locate.sh"
  python3 -B -c 'import notify,time; notify.load(time.time()); print("Produção V11.7 confirmada")'
  sudo python3 -I -B - <<'PY'
import os,getpass,re,tempfile,sys
if not os.path.exists('/dev/tty'):sys.exit('Usa uma sessão interativa')
t=getpass.getpass('Token Telegram (oculto) ')
c=getpass.getpass('Chat ID (oculto) ')
if not re.fullmatch(r'[0-9]+:[a-zA-Z0-9_-]+',t) or not re.fullmatch('-?[0-9]+',c):sys.exit('Formato inválido')
with tempfile.NamedTemporaryFile('w',dir='/etc/aegis-notify',delete=False) as f:f.write(t+'\n'+c+'\n')
os.replace(f.name,'/etc/aegis-notify/bot')
PY
  sudo systemctl daemon-reload
  sudo systemctl enable --now aegis-notify.timer
  sudo systemctl start aegis-notify.service
  sudo journalctl -u aegis-notify.service --no-pager -n 5
  ;;
update)
  bash ./install.sh check
  sudo test -f "$dir/notify.py"
  sudo install -o root -g root -m 644 "$dir/notify.py" "$dir/notify.pre1171"
  sudo install -o root -g root -m 644 maintenance.py "$dir/maintenance.py"
  stage=$(sudo mktemp "$dir/.notify.XXXXXXXX")
  sudo install -o root -g root -m 644 notify.py "$stage"
  sudo mv -fT "$stage" "$dir/notify.py"
  ;;
diagnose|test-message)
  sudo systemd-run --quiet --wait --pipe --collect -p User=aegis -p LoadCredential=bot:/etc/aegis-notify/bot \
    /usr/bin/python3 -I -B -c 'import sys;sys.path.insert(0,"/usr/local/lib/aegis-notify");import notify
sys.exit(notify.diagnose(sys.argv[1]=="test-message"))' "$1"
  ;;
status)
  sudo systemctl is-active aegis-notify.timer || true
  sudo journalctl -u aegis-notify.service --no-pager -n 8
  ;;
disable)
  sudo systemctl disable --now aegis-notify.timer
  sudo systemctl stop aegis-notify.service
  sudo rm -f /etc/aegis-notify/bot
  python3 -B - <<'PY'
import notify,json,time,tempfile,os
p=notify.PUBLIC
d=json.loads(p.read_text()) if p.exists() else dict(count=0,last=None)
d.update(state='off',at=int(time.time()))
with tempfile.NamedTemporaryFile('w',dir=p.parent,delete=False) as f:json.dump(d,f)
os.replace(f.name,p)
PY
  ;;
*) echo 'check | update | diagnose | enable | test-message | status | disable'; exit 2;;
esac
