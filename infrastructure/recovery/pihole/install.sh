#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
unit=aegis-infrastructure-backup.service
lib=/usr/local/lib/aegis-infrastructure
conf=/etc/systemd/system/$unit.d/40-pihole.conf
test -f "$lib/daily.py"
sudo -v
sudo test ! -e "$conf" || { echo 'Already installed; inspect service logs.'; exit 1; }
sudo install -o root -g root -m 644 export.sh "$lib/export-pihole.sh"
sudo install -o root -g root -m 644 with-pihole.py "$lib/"
sudo install -D -o root -g root -m 644 40-pihole.conf "$conf"
if ! (sudo systemctl daemon-reload && sudo systemctl start "$unit"); then
    sudo journalctl -u "$unit" -n 16 --no-pager
    sudo rm -f -- "$conf"
    sudo systemctl daemon-reload
    echo 'Original backup configuration restored.'
    exit 1
fi
sudo journalctl -u "$unit" -n 12 --no-pager
