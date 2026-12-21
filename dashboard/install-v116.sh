#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
dir=/usr/local/lib/aegis-shield
live=$dir/edge.py
old=$dir/edge-pre-v116.py
unit=aegis-edge.service
drop=/etc/systemd/system/$unit.d
sudo -v
sudo test -f "$live"
replace_edge() {
  local stage
  stage=$(sudo mktemp "$dir/.edge-XXXXXXXX")
  sudo install -o root -g root -m 0644 "$1" "$stage"
  sudo mv -fT "$stage" "$live"
}
check_report() {
  sudo systemctl start "$unit" || return 1
  sudo python3 -I -B - <<'PY'
import json,time
with open('/var/lib/aegis-edge/public/report.json') as f:r=json.load(f)
if not (0<=time.time()-r['at']<180 and len(r['geo'])==len(r['probes'])==3):
    raise SystemExit('Relatório incompleto ou antigo')
for p,g in zip(r['probes'],r['geo']):
    print('HTTP',p.get('code'),'leituras',p['stats']['n'],'países',len(g) if g is not None else 'indisponível')
print('Telegram',r['telegram'])
PY
}
case "${1:-install}" in
install)
  git diff --quiet HEAD -- edge.py || exit 1
  python3 -B -m unittest test_edge
  sudo systemctl is-active --quiet aegis-edge.timer
  if ! sudo test -e "$old"; then
    sudo install -o root -g root -m 0644 "$live" "$old"
  fi
  replace_edge edge.py
  if ! check_report; then
    echo 'Falha de validação. A repor o coletor anterior.' >&2
    replace_edge "$old"
    sudo systemctl start "$unit"
    exit 1
  fi
  ;;
restore)
  sudo test -f "$old"
  replace_edge "$old"
  sudo systemctl start "$unit"
  ;;
telegram-on)
  sudo cmp -s edge.py "$live" || { echo 'Instala primeiro o coletor V11.6.'; exit 1; }
  sudo python3 -I -B - <<'PY'
import getpass,os,re,tempfile
t=getpass.getpass('Token do bot (oculto) ')
c=getpass.getpass('Chat ID (oculto) ')
if not re.fullmatch(r'[0-9]+:[a-zA-Z0-9_-]+',t) or not re.fullmatch(r'-?[0-9]+',c):
    raise SystemExit('Formato inválido')
with tempfile.NamedTemporaryFile('w',dir='/etc/aegis-edge',delete=False) as f:
    f.write(t+'\n'+c+'\n')
os.replace(f.name,'/etc/aegis-edge/telegram')
PY
  sudo mkdir -p "$drop"
  printf '%s\n' '[Service]' 'LoadCredential=telegram:/etc/aegis-edge/telegram' | sudo tee "$drop/80-telegram.conf" >/dev/null
  sudo systemctl daemon-reload
  echo 'Alertas HTTP ativados a partir da próxima recolha.'
  ;;
telegram-off)
  sudo rm -f "$drop/80-telegram.conf"
  sudo systemctl daemon-reload
  sudo rm -f /etc/aegis-edge/telegram
  ;;
*) echo 'install | restore | telegram-on | telegram-off'; exit 2;;
esac
