#!/usr/bin/env bash
# Wi-Fi do servidor. ver | instalar | ensaiar | retirar
# instalar não corta a ligação. ensaiar corta-a cerca de um minuto e tem um travão: se não voltar, desfaz e reinicia.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
L=/usr/local/lib/aegis-wifi; C=/etc/modprobe.d/aegis-wifi.conf
sudo -v
dev() { python3 -B -c 'import wifi;print(wifi.card() or "")'; }
case "${1:-ver}" in
ver)
  d=$(dev); [[ -n $d ]] && sudo iw dev "$d" get power_save
  systemctl list-timers --all aegis-wifi.timer --no-pager
  sudo cat /var/lib/aegis-wifi/estado.json 2>/dev/null && echo || echo 'Ainda sem leituras.'
  sudo journalctl -u aegis-wifi.service -u aegis-wifi-ensaio.service _COMM=python3 -n 15 -o short-iso --no-pager || true;;
instalar)
  python3 -B -m unittest test_wifi
  d=$(dev); [[ -n $d ]] || { echo 'PAROU: não encontrei uma só placa Wi-Fi.'; exit 1; }
  for x in iw ifup ifdown modprobe ping; do sudo sh -c "command -v $x" >/dev/null || { echo "PAROU: falta o programa $x."; exit 1; }; done
  g=$(ip -4 route show default dev "$d" | awk '/via/{print $3;exit}')
  [[ -n $g ]] && ping -c 3 -W 2 "$g" >/dev/null || { echo 'PAROU: o router não responde ao ping, e o vigia precisa disso.'; exit 1; }
  sudo ifquery "$d" >/dev/null 2>&1 || { echo "PAROU: $d não é gerida por /etc/network/interfaces."; exit 1; }
  sudo install -d -m 755 "$L"
  sudo install -m 644 wifi.py "$L/wifi.py"
  sudo install -m 644 aegis-wifi.service aegis-wifi.timer /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl start aegis-wifi.service
  sudo systemctl enable --now aegis-wifi.timer
  sudo iw dev "$d" get power_save | grep -q 'Power save: off' || { echo 'REVER: a poupança de energia continua ligada.'; exit 1; }
  echo 'INSTALADO. Poupança de energia desligada, vigia a correr a cada minuto.';;
ensaiar)
  [[ -f $L/wifi.py ]] || { echo 'Instala primeiro.'; exit 1; }
  sudo systemctl start aegis-wifi.service
  sudo grep -q '"module": "' /var/lib/aegis-wifi/estado.json || { echo 'PAROU: não sei que driver recarregar. Nada mudou.'; exit 1; }
  sudo systemctl stop aegis-wifi.timer
  # O travão fica no systemd, por isso não depende desta sessão SSH.
  sudo systemctl reset-failed aegis-wifi-travao.service aegis-wifi-ensaio.service 2>/dev/null || true
  sudo systemd-run --quiet --unit=aegis-wifi-travao --on-active=5min /bin/sh -c "rm -f $C; systemctl reboot"
  d=$(dev)
  # Esta opção só entra aqui, com o travão armado: assim nunca chega a um arranque sem ter sido provada.
  if [[ $(basename "$(readlink -f "/sys/class/net/$d/device/driver")") == rtl8723be ]] && sudo modinfo -p rtl8723be | grep -q '^fwlps:' && sudo modinfo -p rtl8723be | grep -q '^ips:'; then
    printf '# AEGIS: sem poupança de energia nesta placa.\noptions rtl8723be fwlps=0 ips=0\n' | sudo install -D -m 644 /dev/stdin "$C"
  fi
  sudo systemd-run --quiet --unit=aegis-wifi-ensaio /bin/sh -c "sleep 3; python3 -I -B $L/wifi.py recarregar && systemctl stop aegis-wifi-travao.timer && systemctl start aegis-wifi.timer"
  echo 'O Wi-Fi vai cair agora. Espera 2 minutos, volta a entrar e corre este programa com: ver'
  echo 'Se não voltar em 5 minutos, o servidor desfaz a opção do driver e reinicia sozinho.';;
retirar)
  sudo systemctl disable --now aegis-wifi.timer || true
  sudo rm -f "$C" /etc/systemd/system/aegis-wifi.service /etc/systemd/system/aegis-wifi.timer "$L/wifi.py"
  sudo systemctl daemon-reload
  d=$(dev); [[ -z $d ]] || sudo iw dev "$d" set power_save on
  echo 'Retirado. A rede fica como estava.';;
*) echo 'ver | instalar | ensaiar | retirar'; exit 2;;
esac
