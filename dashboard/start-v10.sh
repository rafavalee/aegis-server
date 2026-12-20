#!/usr/bin/env bash
set -euo pipefail
: "${AEGIS_ORIGIN:?Set a private HTTPS origin}" "${AEGIS_PIHOLE:?Set the local Pi-hole address}"
cd "$(dirname "$0")"
# This file supplies filesystem statistics for the Debian root partition.
if [ "$(stat -c %d /etc/debian_version)" != "$(stat -c %d /)" ]; then
  echo 'O ficheiro de medição pertence a outra partição. Verifica o ponto de montagem de /.' >&2
  exit 1
fi
secret_dir="$HOME/.config/aegis"
secret="$secret_dir/pihole.password"
if [ ! -s "$secret" ]; then
  install -d -m 700 "$secret_dir"
  read -rsp 'Palavra-passe de aplicação do Pi-hole: ' credential
  printf '\n'
  [ -n "$credential" ] || exit 1
  (umask 077; printf '%s' "$credential" > "$secret")
  unset credential
fi
history="$HOME/aegis/history-v10-preview"
install -d -m 700 "$history"
vault=()
if [ -s "$secret_dir/nextcloud.credentials" ]; then
  vault=(--mount "type=bind,src=$secret_dir/nextcloud.credentials,dst=/run/secrets/nextcloud,readonly")
fi
sensor=()
for label in /sys/class/hwmon/hwmon*/temp*_label; do
  [ -r "$label" ] || continue
  input="${label%_label}_input"
  if [ "$(cat "$label")" = 'Package id 0' ] && [ -r "$input" ]; then
    sensor=(--mount "type=bind,src=$(realpath "$input"),dst=/aegis-host/temperature,readonly")
    break
  fi
done
auth_file="$secret_dir/aegis.hash"
origin="${AEGIS_ORIGIN:?Set AEGIS_ORIGIN to your private HTTPS origin}"
sudo docker build -f Dockerfile.dashboard -t aegis-dashboard:v10-preview .
if [ ! -s "$auth_file" ]; then
  read -rsp 'Cria a palavra-passe do Aegis (mínimo 16 caracteres): ' aegis_password
  printf '\n'
  read -rsp 'Repete a palavra-passe: ' confirmation
  printf '\n'
  if [ "$aegis_password" != "$confirmation" ]; then
    echo 'As palavras-passe são diferentes.' >&2
    exit 1
  fi

  sudo -v
  temp_hash=$(mktemp "$secret_dir/.aegis-hash.XXXXXX")
  trap 'rm -f -- "$temp_hash"' EXIT
  printf '%s' "$aegis_password" |
    sudo -n docker run -i --rm --network none aegis-dashboard:v10-preview node --input-type=module -e '
      import { readFileSync } from "node:fs";
      import { passwordHash } from "./dashboard/password.mjs";
      try { console.log(await passwordHash(readFileSync(0, "utf8"))); }
      catch (error) { console.error(error.message); process.exitCode = 1; }
    ' > "$temp_hash"
  unset aegis_password confirmation
  mv -- "$temp_hash" "$auth_file"
fi
sudo docker run -d --name aegis-dashboard-v10-preview --restart=no \
  --network host --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" \
  -e AEGIS_BIND=127.0.0.1 -e AEGIS_PORT=8103 -e "AEGIS_PIHOLE=${AEGIS_PIHOLE:?Set AEGIS_PIHOLE}" \
  --mount "type=bind,src=$secret,dst=/run/secrets/pihole,readonly" \
  -e "AEGIS_ORIGIN=$origin" --mount "type=bind,src=$auth_file,dst=/run/secrets/aegis.hash,readonly" \
  -e AEGIS_HOST_HISTORY=/history/host.sqlite --mount "type=bind,src=$history,dst=/history" -e AEGIS_REPORT_DIR=/reports --mount "type=bind,src=$HOME/aegis/telemetry,dst=/reports,readonly" \
  "${vault[@]}" --mount type=bind,src=/proc/uptime,dst=/aegis-host/uptime,readonly \
  --mount type=bind,src=/proc/stat,dst=/aegis-host/stat,readonly \
  --mount type=bind,src=/proc/meminfo,dst=/aegis-host/meminfo,readonly \
  --mount type=bind,src=/etc/debian_version,dst=/aegis-host/rootfs,readonly "${sensor[@]}" \
  --mount "type=bind,src=$HOME/aegis/ensaios,dst=/ensaios,readonly" \
  --mount "type=bind,src=$HOME/aegis/monitoring/data,dst=/monitoring,readonly" aegis-dashboard:v10-preview
