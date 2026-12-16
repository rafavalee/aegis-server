#!/bin/bash
set -euo pipefail
umask 077
dir=/run/aegis-debian-export
install -d -o root -g aegis -m 0750 "$dir"
tmp=$(mktemp "$dir/.debian.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
cd /
paths=(etc/network/interfaces etc/ssh/sshd_config etc/ssh/sshd_config.d
       etc/ufw etc/default/ufw etc/default/tailscaled etc/fstab
       home/aegis/.ssh/authorized_keys)
for path in etc/network/interfaces.d etc/docker/daemon.json             etc/systemd/system/aegis-* etc/systemd/system/cherie-backup.{service,timer}             usr/local/lib/aegis-infrastructure usr/local/lib/aegis-recovery             usr/local/libexec/aegis usr/local/sbin/aegis-cherie-backup; do
    if [[ -e "$path" || -L "$path" ]]; then paths+=("$path"); fi
done
tar -czf "$tmp" -- "${paths[@]}"
tar -tzf "$tmp" >/dev/null
chgrp aegis "$tmp"
chmod 0640 "$tmp"
mv -fT -- "$tmp" "$dir/debian.tar.gz"
echo 'Debian configuration archive verified.'
