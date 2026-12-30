#!/usr/bin/env bash
# Cópias do Nextcloud e do Immich prontas para o PC vir buscar. ver | instalar | agora | retirar
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
sudo -v
case "${1:-ver}" in
ver) systemctl list-timers --all aegis-pc-export.timer --no-pager; ls -l /var/lib/aegis-pc/para-o-pc 2>/dev/null || echo 'Ainda sem cópias prontas.';;
instalar)
  python3 -B -m unittest test_exportar
  sudo install -d -o root -g root -m 755 /usr/local/lib/aegis-pc
  sudo install -o root -g root -m 644 exportar.py /usr/local/lib/aegis-pc/exportar.py
  sudo install -o root -g root -m 644 aegis-pc-export.service aegis-pc-export.timer /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now aegis-pc-export.timer;;
agora)
  sudo systemctl start aegis-pc-export.service && r=0 || r=1
  sudo journalctl -u aegis-pc-export.service -n 8 -o cat --no-pager; ls -l /var/lib/aegis-pc/para-o-pc; exit "$r";;
retirar) sudo systemctl disable --now aegis-pc-export.timer; echo 'Desligado. As cópias e a chave ficam onde estão.';;
*) echo 'ver | instalar | agora | retirar'; exit 2;;
esac
