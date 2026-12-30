#!/usr/bin/env bash
# Coletor do estado do servidor. install | remove
set -euo pipefail
cd "$(dirname "$0")"
L=/usr/local/lib/aegis-shield
U=/etc/systemd/system
sudo -v
case "${1:-install}" in
install)
  sudo test -d "$L" && sudo test -d /var/lib/aegis-shield || { echo 'Falta o inventário Docker. Corre primeiro infrastructure/platform/install-inventory.sh'; exit 1; }
  sudo install -o root -g root -m 644 posture.py "$L/posture.py"
  sudo install -o root -g root -m 644 aegis-posture.{service,timer} "$U/"
  sudo systemctl daemon-reload
  sudo systemctl start aegis-posture.service
  sudo systemctl enable --now aegis-posture.timer
  sudo python3 -I -c 'import json,time;r=json.load(open("/var/lib/aegis-shield/posture.json"));assert 0<=time.time()-r["at"]<180;print("Verificações",len(r["checks"]),"redes",len(r["networks"]),"containers",len(r["containers"]))'
  ;;
remove)
  sudo systemctl disable --now aegis-posture.timer 2>/dev/null || true
  sudo rm -f "$U"/aegis-posture.{service,timer} "$L/posture.py" /var/lib/aegis-shield/posture.json
  sudo systemctl daemon-reload
  echo 'Coletor retirado.'
  ;;
*) echo 'install | remove'; exit 2;;
esac
