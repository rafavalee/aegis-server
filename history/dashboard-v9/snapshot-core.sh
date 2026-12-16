#!/usr/bin/env bash
set -euo pipefail
state_dir="$HOME/aegis/telemetry"
install -d -m 700 "$state_dir"
sudo -v

# Export only the fields displayed by the dashboard. Do not export env vars, labels or mounts.
containers=$(sudo -n timeout 10 docker ps -a --format $'{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}')
backups=$(sudo -n timeout 10 find /var/backups/aegis -maxdepth 1 -type f -name 'nextcloud-*.tar.gz' -printf '%T@\t%s\t%f\n' | sort -nr | sed -n '1,30p')

temp_file=$(mktemp "$state_dir/.inventory.XXXXXX")
trap 'rm -f -- "$temp_file"' EXIT
{
  date -u +'%Y-%m-%dT%H:%M:%SZ'
  printf '%s\n' "$containers"
  printf '\n'
  printf '%s\n' "$backups"
} > "$temp_file"
mv -- "$temp_file" "$state_dir/inventory.tsv"
printf 'Inventário atualizado em %s\n' "$state_dir/inventory.tsv"

if command -v tailscale >/dev/null && status=$(sudo -n timeout 8 tailscale status --json); then
  temp_file=$(mktemp "$state_dir/.link.XXXXXX")
  printf '{"measuredAt":"%s","status":%s}\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$status" > "$temp_file"
  mv -- "$temp_file" "$state_dir/link.json"
  printf 'Inventário Tailscale atualizado.\n'
fi