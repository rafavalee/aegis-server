#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
sudo install -d -m 755 /usr/local/lib/aegis-portainer
sudo install -m 644 portainer.py /usr/local/lib/aegis-portainer/
sudo systemd-analyze verify "$PWD"/aegis-portainer*.service "$PWD"/aegis-portainer.timer
sudo install -m 644 aegis-portainer*.service aegis-portainer.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable aegis-portainer-recover.service
sudo systemctl start aegis-portainer.service || { sudo journalctl -u aegis-portainer.service -n 18 --no-pager; exit 1; }
sudo journalctl -u aegis-portainer.service -n 12 --no-pager
