#!/usr/bin/env bash
# Corrige sozinho, em cada arranque, o Nextcloud que ligou antes da rede. ver | instalar | retirar
set -euo pipefail
cd "$(dirname "$0")"
L=/usr/local/lib/aegis-shield
U=/etc/systemd/system/aegis-container-dns.service
sudo -v
case "${1:-ver}" in
ver) sudo bash container-dns.sh ver nextcloud-app-1;;
instalar)
  sudo test -d "$L" || { echo "Falta $L."; exit 1; }
  sudo install -o root -g root -m 644 container-dns.sh "$L/container-dns.sh"
  sudo install -o root -g root -m 644 aegis-container-dns.service "$U"
  sudo systemctl daemon-reload
  sudo systemctl enable aegis-container-dns.service
  sudo systemctl start aegis-container-dns.service
  sudo journalctl -u aegis-container-dns.service -n 3 -o cat --no-pager
  echo 'Instalado. Só reinicia o Nextcloud se ele tiver arrancado sem DNS.';;
retirar)
  sudo systemctl disable aegis-container-dns.service 2>/dev/null || true
  sudo rm -f /etc/systemd/system/aegis-container-dns.service /usr/local/lib/aegis-shield/container-dns.sh
  sudo systemctl daemon-reload; echo 'Retirado.';;
*) echo 'ver | instalar | retirar'; exit 2;;
esac
