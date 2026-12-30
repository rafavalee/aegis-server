#!/usr/bin/env bash
# Ensaio mensal de restauro e o resumo que o dashboard mostra. ver | instalar | agora | retirar
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
sudo -v
case "${1:-ver}" in
ver) systemctl list-timers --all aegis-ensaio.timer --no-pager; sudo journalctl -u aegis-ensaio.service -n 8 -o cat --no-pager;;
instalar)
  python3 -B -m unittest test_ensaio test_publish test_nextcloud
  sudo install -d -o root -g root -m 755 /usr/local/lib/aegis-ensaio
  sudo install -o root -g root -m 644 ensaio.py nextcloud.py atmosphere.py ../cherie/verify-v3.sh /usr/local/lib/aegis-ensaio/
  # O leitor antigo fica ao lado, para o repor se for preciso.
  if sudo test -f /usr/local/lib/aegis-drill-status.py && ! sudo test -f /usr/local/lib/aegis-drill-status.anterior; then
    sudo cp -p /usr/local/lib/aegis-drill-status.py /usr/local/lib/aegis-drill-status.anterior
  fi
  sudo install -o root -g root -m 644 publish.py /usr/local/lib/aegis-drill-status.py
  sudo install -o root -g root -m 644 aegis-ensaio.service aegis-ensaio.timer /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now aegis-ensaio.timer
  sudo systemctl start aegis-drill-status.service
  echo 'Instalado. Corre no dia 2 de cada mês. Para ensaiar já: bash install.sh agora';;
agora)
  sudo systemctl start aegis-ensaio.service && r=0 || r=1
  sudo journalctl -u aegis-ensaio.service -n 12 -o cat --no-pager
  sudo systemctl start aegis-drill-status.service; exit "$r";;
retirar)
  # O código fica em /usr/local/lib/aegis-ensaio, sem nada que o corra. Os registos dos ensaios também ficam.
  sudo systemctl disable --now aegis-ensaio.timer 2>/dev/null || true
  if sudo test -f /usr/local/lib/aegis-drill-status.anterior; then sudo mv /usr/local/lib/aegis-drill-status.anterior /usr/local/lib/aegis-drill-status.py; fi
  echo 'Desligado. O dashboard voltou ao leitor anterior.';;
*) echo 'ver | instalar | agora | retirar'; exit 2;;
esac
