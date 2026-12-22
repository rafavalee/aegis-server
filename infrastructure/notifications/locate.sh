#!/bin/bash
set -eu
# Fixed Docker query. No parameters or user files interpreted by this helper.
umask 022
target=/run/aegis-notify-live
stage=$(mktemp /run/aegis-notify-live.XXXXXXXX)
trap 'rm -f -- "$stage"' EXIT
docker_local() { /usr/bin/docker --host=unix:///var/run/docker.sock "$@"; }
ids=$(docker_local ps -q --no-trunc --filter label=dev.rafaelvale.aegis.managed=release)
if [[ "$ids" =~ ^[0-9a-f]{64}$ ]]; then
  docker_local inspect --type container --format '{{.Id}} {{range .Mounts}}{{if eq .Destination "/history"}}{{.Source}}{{end}}{{end}}' "$ids" >"$stage"
fi
chmod 644 "$stage"
mv -fT "$stage" "$target"
