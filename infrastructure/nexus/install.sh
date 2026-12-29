#!/usr/bin/env bash
# Coletor passivo do Nexus. A descoberta ativa é opcional e só liga com "scan-on".
set -euo pipefail
cd "$(dirname "$0")"
L=/usr/local/lib/aegis-nexus
python=(/usr/bin/python3 -I -B)
case "${1:-check}" in
check) python3 -B -m unittest test_nexus;;
install)
  bash ./install.sh check
  test -x /usr/sbin/ip
  test -w /var/lib/aegis-edge/public
  sudo install -d -o root -g root -m 755 "$L"
  sudo install -o root -g root -m 644 neighbors.py scan.py import_router.py "$L/"
  sudo install -o root -g root -m 644 aegis-nexus.{service,timer} aegis-nexus-scan.{service,timer} /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl start aegis-nexus.service
  sudo systemctl enable --now aegis-nexus.timer
  sudo journalctl -u aegis-nexus.service --no-pager -n 2
  ;;
import)
  [[ -f "${2:-}" ]] || { echo 'Uso: install.sh import lista.csv'; exit 2; }
  "${python[@]}" "$L/import_router.py" "$2"
  ;;
scan-on)
  command -v nmap >/dev/null || { echo 'Instala primeiro: sudo apt install nmap'; exit 1; }
  where=$("${python[@]}" "$L/scan.py" onde)
  echo "Rede: $where"
  read -r -p 'O servidor vai perguntar, de 15 em 15 minutos, quem está nesta rede. É a tua rede de casa? [escreve sim] ' ok
  [[ $ok == sim ]] || { echo 'Nada foi ligado.'; exit 1; }
  sudo install -d -o root -g root -m 755 /etc/aegis-nexus
  printf '%s\n' "$where" | sudo tee /etc/aegis-nexus/home.json >/dev/null
  sudo systemctl start aegis-nexus-scan.service
  sudo systemctl enable --now aegis-nexus-scan.timer
  sudo journalctl -u aegis-nexus-scan.service --no-pager -n 2
  ;;
scan-off)
  sudo systemctl disable --now aegis-nexus-scan.timer
  sudo rm -f /etc/aegis-nexus/home.json /var/lib/aegis-nexus/scan.json
  echo 'Descoberta ativa desligada.'
  ;;
status)
  systemctl is-active aegis-nexus.timer || true
  systemctl is-active aegis-nexus-scan.timer || true
  sudo journalctl -u aegis-nexus.service -u aegis-nexus-scan.service --no-pager -n 6
  ;;
remove)
  sudo systemctl disable --now aegis-nexus.timer aegis-nexus-scan.timer
  sudo rm -f /etc/systemd/system/aegis-nexus{,-scan}.{service,timer} /var/lib/aegis-edge/public/{nexus,router}.json
  sudo systemctl daemon-reload
  echo 'Coletor retirado. A chave fica em /var/lib/aegis-nexus.'
  ;;
*) echo 'check | install | import lista.csv | scan-on | scan-off | status | remove'; exit 2;;
esac
