#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test "$(id -un)" = aegis
sudo -v
base="$HOME/aegis/recovery/infrastructure"
repo="$base/daily-restic"
key=/etc/aegis-recovery/infrastructure.key
unit=aegis-infrastructure-backup
mkdir -p "$base"
sudo install -d -m 755 /usr/local/lib/aegis-infrastructure
sudo install -m 644 daily.py infrastructure-pilot.py /usr/local/lib/aegis-infrastructure/
sudo systemd-analyze verify "$PWD/$unit.service" "$PWD/$unit.timer"
if [[ ! -e "$repo/config" ]]; then
    if sudo test -e "$key"; then echo 'Existing key without repository. Stop.'; exit 1; fi
    echo 'Create the daily repository with your off-host recovery password.'
    restic -r "$repo" init
fi
if ! sudo test -s "$key"; then
    secret=$(mktemp "$base/.key.XXXXXXXX")
    trap 'rm -f -- "$secret"' EXIT
    python3 -I -c 'import secrets; print(secrets.token_hex(48))' > "$secret"
    echo 'Repeat the recovery password to add the automated key.'
    restic -r "$repo" key add --new-password-file "$secret"
    restic -r "$repo" --password-file "$secret" snapshots >/dev/null
    sudo install -m 600 -o root -g root "$secret" "$key"
    rm -f -- "$secret"
    trap - EXIT
fi
sudo install -m 644 "$unit.service" "$unit.timer" /etc/systemd/system/
sudo systemctl daemon-reload
if ! sudo systemctl start "$unit.service"; then
    sudo journalctl -u "$unit.service" -n 12 --no-pager
    exit 1
fi
sudo systemctl enable --now "$unit.timer"
sudo journalctl -u "$unit.service" -n 6 --no-pager
systemctl list-timers --all "$unit.timer" --no-pager
