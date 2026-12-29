#!/usr/bin/env bash
set -euo pipefail
scenario=${1:-mariadb}
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
case "$scenario" in
  mariadb|independentes|independentes-overlap) ;;
  *) echo "Uso: bash ensaio-mariadb.sh [mariadb|independentes|independentes-overlap]" >&2; exit 1 ;;
esac
umask 077
cd "$HOME"
sudo -v
mkdir -p aegis/ensaios
exec 9> aegis/ensaios/.mariadb.lock
flock -n 9 || { echo "Outro ensaio está ativo."; exit 1; }
export AEGIS_PROBE_PROJECT=aegis-restore
AEGIS_PROBE_DATA=$(mktemp -d "$HOME/aegis/ensaios/$scenario-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
export AEGIS_PROBE_DATA
echo "Ensaio: $AEGIS_PROBE_DATA"
db=aegis-restore-db-1
app=aegis-restore-app-1
test "$(sudo docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$db")" = aegis-restore
test "$(sudo docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$db")" = db
test "$(sudo docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$app")" = aegis-restore
test "$(sudo docker port "$app" 80/tcp)" = 127.0.0.1:8081
grep -q AEGIS_PROBE_PROJECT "$HOME/probe-mariadb.sh"

node_run=(sudo docker run --rm --network host --user "$(id -u):$(id -g)"
  -v "$HOME/probe-nextcloud.mjs:/app/probe.mjs:ro" -v "$AEGIS_PROBE_DATA:/data" node:24-bookworm-slim node)
probe_url=http://127.0.0.1:8081/status.php
function sample() {
  db_row=$(bash "$HOME/probe-mariadb.sh")
  web_row=$("${node_run[@]}" /app/probe.mjs /data/observations.sqlite "$probe_url")
  printf '%s\n%s\n' "$db_row" "$web_row"
}
function mark() {
  printf '%s\t%s\n' "$(date -u +%FT%T.%3NZ)" "$1" | tee -a "$AEGIS_PROBE_DATA/actions.tsv"
}
function healthy() {
  [[ "$db_row" == *'"state":"up"'* && "$web_row" == *'"state":"up"'* ]]
}
fixture=
db_stopped=0
app_stopped=0
function restore_services() {
  if (( db_stopped )); then sudo docker start "$db" >/dev/null || true; fi
  if (( app_stopped )); then sudo docker start "$app" >/dev/null || true; fi
  if [[ -n "$fixture" ]]; then
    rm -f -- "$AEGIS_PROBE_DATA/local-http-500"
    sudo docker stop "$fixture" >/dev/null || true
  fi
}
trap restore_services EXIT
trap 'exit 130' INT TERM HUP

if [[ "$scenario" == independentes-overlap ]]; then
  fixture="aegis-overlap-${AEGIS_PROBE_DATA##*-}"
  sudo docker run -d --rm --name "$fixture" --network host --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$script_dir/overlap-http-fixture.mjs,dst=/app/fixture.mjs,readonly" \
    --mount "type=bind,src=$AEGIS_PROBE_DATA,dst=/data,readonly" \
    node:24-bookworm-slim node /app/fixture.mjs >/dev/null
  probe_url=http://127.0.0.1:8182/status.php
  fixture_ready=0
  for attempt in {1..10}; do
    if [[ "$(curl -s --max-time 2 -o /dev/null -w '%{http_code}' "$probe_url")" == 200 ]]; then
      fixture_ready=1
      break
    fi
    sleep 1
  done
  (( fixture_ready )) || { echo "A sonda de laboratório não ficou disponível."; exit 1; }

  # Verify the application's separate failure before collecting the comparison trace.
  preflight_dir=$(mktemp -d "$AEGIS_PROBE_DATA/preflight.XXXXXX")
  preflight_db=$(AEGIS_PROBE_DATA="$preflight_dir" bash "$HOME/probe-mariadb.sh")
  [[ "$preflight_db" == *'"state":"up"'* ]] || exit 1
  : > "$AEGIS_PROBE_DATA/local-http-500"
  [[ "$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$probe_url")" == 500 ]]
  [[ "$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8081/status.php)" == 200 ]]
  mark independent_http_500_verified
  rm -- "$AEGIS_PROBE_DATA/local-http-500"
fi

sample
healthy || { echo "A cópia de teste precisa de estar operacional antes do ensaio."; exit 1; }
sleep 2
sample
healthy || exit 1

if [[ "$scenario" == independentes ]]; then
  mark nextcloud_stop_requested
  app_stopped=1
  sudo docker stop "$app"
  mark nextcloud_stop_completed
fi
mark stop_requested
db_stopped=1
sudo docker stop "$db"
mark stop_completed
if [[ "$scenario" == independentes-overlap ]]; then
  : > "$AEGIS_PROBE_DATA/local-http-500"
  mark nextcloud_stop_completed
fi
sample
sleep 2
sample
mark start_requested
sudo docker start "$db"
mark start_completed
db_stopped=0
if [[ "$scenario" == independentes-overlap ]]; then
  rm -- "$AEGIS_PROBE_DATA/local-http-500"
  mark nextcloud_start_completed
fi
if [[ "$scenario" == independentes ]]; then
  mark nextcloud_start_requested
  sudo docker start "$app"
  mark nextcloud_start_completed
fi
for attempt in {1..12}; do
  sample
  if healthy; then
    sleep 2
    sample
    if healthy; then
      restore_services
      trap - EXIT
      mark recovered
      exit 0
    fi
  fi
  sleep 2
done
echo "Recuperação por confirmar. Consulta as últimas observações."
exit 1
