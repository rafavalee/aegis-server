#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
unit=aegis-infrastructure-backup.service
lib=/usr/local/lib/aegis-infrastructure
conf=/etc/systemd/system/$unit.d/50-debian.conf
sudo -v
sudo test -f "$lib/with-pihole.py"
sudo test ! -e "$conf"
sudo install -o root -g root -m 644 export-debian.sh with-debian.py "$lib/"
sudo install -D -o root -g root -m 644 50-debian.conf "$conf"
if ! (sudo systemctl daemon-reload && sudo systemctl start "$unit"); then
    sudo journalctl -u "$unit" -n 16 --no-pager
    sudo rm -f -- "$conf"
    sudo systemctl daemon-reload
    exit 1
fi
sudo journalctl -u "$unit" -n 12 --no-pager
