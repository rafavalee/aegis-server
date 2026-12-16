#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
test "$(id -un)" = aegis
test -d "$HOME/aegis/telemetry"
sudo -v
sudo systemd-analyze verify "$PWD/aegis-recovery-status.service" "$PWD/aegis-recovery-status.timer"
dest=/usr/local/lib/aegis-recovery
sudo install -d -o root -g root -m 755 "$dest"
sudo install -o root -g root -m 644 recovery.py publish-recovery.py "$dest/"
sudo install -o root -g root -m 644 aegis-recovery-status.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start aegis-recovery-status.service
sudo systemctl enable --now aegis-recovery-status.timer
sudo journalctl -u aegis-recovery-status.service -n 5 --no-pager
systemctl list-timers --all aegis-recovery-status.timer --no-pager
