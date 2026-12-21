#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
dir=/usr/local/lib/aegis-notify
marker=/etc/aegis-notify-daily
swap(){
  local stage
  stage=$(sudo mktemp "$dir/.notify.XXXXXXXX")
  sudo install -o root -g root -m 644 "$1" "$stage"
  sudo mv -fT "$stage" "$dir/notify.py"
}
case "${1:-status}" in
install)
  python3 -B -m unittest test_notify
  sudo test -f "$dir/notify.py"
  if ! sudo test -e "$dir/notify.pre119";then
    sudo install -o root -g root -m 644 "$dir/notify.py" "$dir/notify.pre119"
  fi
  swap notify.py
  echo 'Central instalada. O temporizador usa a versão nova no próximo ciclo.'
  ;;
daily-on) sudo install -o root -g root -m 644 /dev/null "$marker"; echo 'Resumo diário ativado a partir das 08:00 UTC.';;
daily-off) sudo rm -f "$marker";echo 'Resumo diário desativado.';;
restore)
  sudo test -f "$dir/notify.pre119"
  swap "$dir/notify.pre119"
  sudo rm -f "$marker"
  ;;
status)
  sudo systemctl is-active aegis-notify.timer
  sudo journalctl -u aegis-notify.service --no-pager -n 5
  if sudo test -f "$marker";then echo 'Resumo diário solicitado';else echo 'Resumo diário desligado';fi
  ;;
*) exit 2;;
esac
