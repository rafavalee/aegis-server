#!/usr/bin/env bash
set -eu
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
sensor=()
for label in /sys/class/hwmon/hwmon*/temp*_label; do
  [ -r "$label" ] || continue
  input="${label%_label}_input"
  if [ "$(cat "$label")" = 'Package id 0' ] && [ -r "$input" ]; then
    sensor=(--mount "type=bind,src=$(realpath "$input"),dst=/aegis-host/temperature,readonly")
    break
  fi
done
sudo docker build -f Dockerfile.dashboard -t aegis-dashboard:v7.1 . &&
sudo docker run -d --name aegis-dashboard-v7-1 --restart unless-stopped \
  --network host --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" \
  -e AEGIS_BIND=127.0.0.1 -e AEGIS_PORT=8098 -e "AEGIS_PIHOLE=${AEGIS_PIHOLE:-192.168.1.108}" \
  --mount "type=bind,src=$secret,dst=/run/secrets/pihole,readonly" \
  --mount type=bind,src=/proc/uptime,dst=/aegis-host/uptime,readonly \
  --mount type=bind,src=/proc/stat,dst=/aegis-host/stat,readonly \
  --mount type=bind,src=/proc/meminfo,dst=/aegis-host/meminfo,readonly \
  --mount type=bind,src=/etc/debian_version,dst=/aegis-host/rootfs,readonly "${sensor[@]}" \
  --mount "type=bind,src=$HOME/aegis/ensaios,dst=/ensaios,readonly" \
  --mount "type=bind,src=$HOME/aegis/monitoring/data,dst=/monitoring,readonly" aegis-dashboard:v7.1
