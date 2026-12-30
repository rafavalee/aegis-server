#!/usr/bin/env bash
set -eu

aegis_home=${AEGIS_PROBE_HOME:-$HOME}
probe_user=${AEGIS_PROBE_USER:-$(id -u):$(id -g)}
admin=()
if (( EUID != 0 )); then
  sudo -v
  admin=(sudo -n)
fi

observed_at=$(date -u +'%Y-%m-%dT%H:%M:%S.%3NZ')
started_ms=$(date +%s%3N)

db_filters=(
  --filter label=com.docker.compose.project=nextcloud
  --filter label=com.docker.compose.service=db
)
if ! running=$("${admin[@]}" timeout -k 2s 5s docker ps -q "${db_filters[@]}" </dev/null); then
  reason=observer_error
elif [ -z "$running" ]; then
  reason=container_not_running
elif [[ "$running" == *$'\n'* ]]; then
  reason=observer_error
elif result=$("${admin[@]}" timeout -k 2s 5s docker exec "$running" sh -c '
  MYSQL_PWD="$MARIADB_PASSWORD" mariadb --protocol=socket --connect-timeout=3 --user="$MARIADB_USER" --database="$MARIADB_DATABASE" --batch --skip-column-names -e "SELECT 1"
' </dev/null) && [ "$result" = 1 ]; then
  reason=ready
else
  reason=query_failed
fi

duration_ms=$(( $(date +%s%3N) - started_ms ))
docker_args=(
  --pull never --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m
  --rm
  --network none
  --user "$probe_user"
  --mount "type=bind,src=/usr/local/libexec/aegis/probe-nextcloud-hardened.mjs,dst=/app/probe-nextcloud.mjs,readonly"
  --mount "type=bind,src=$aegis_home/aegis/monitoring/data,dst=/data"
)
"${admin[@]}" timeout -k 2s 20s docker run "${docker_args[@]}" node:24-bookworm-slim node /app/probe-nextcloud.mjs /data/observations.sqlite --record-mariadb "$reason" "$observed_at" "$duration_ms" </dev/null
