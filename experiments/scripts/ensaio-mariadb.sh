#!/usr/bin/env bash
set -euo pipefail
scenario=${1:-mariadb}
case "$scenario" in
  mariadb|independentes) ;;
  *) echo "Uso: bash ensaio-mariadb.sh [mariadb|independentes]" >&2; exit 1 ;;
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
function sample() {
  db_row=$(bash "$HOME/probe-mariadb.sh")
  web_row=$("${node_run[@]}" /app/probe.mjs /data/observations.sqlite http://127.0.0.1:8081/status.php)
  printf '%s\n%s\n' "$db_row" "$web_row"
}
function mark() {
  printf '%s\t%s\n' "$(date -u +%FT%T.%3NZ)" "$1" | tee -a "$AEGIS_PROBE_DATA/actions.tsv"
}
function healthy() {
  [[ "$db_row" == *'"state":"up"'* && "$web_row" == *'"state":"up"'* ]]
}
sample
healthy || { echo "A cópia de teste precisa de estar operacional antes do ensaio."; exit 1; }
sleep 2
sample
healthy || exit 1

function restore_services() {
  sudo docker start "$db" >/dev/null
  if [[ "$scenario" == independentes ]]; then
    sudo docker start "$app" >/dev/null
  fi
}
trap restore_services EXIT
trap 'exit 130' INT TERM HUP
if [[ "$scenario" == independentes ]]; then
  mark nextcloud_stop_requested
  sudo docker stop "$app"
  mark nextcloud_stop_completed
fi
mark stop_requested
sudo docker stop "$db"
mark stop_completed
sample
sleep 2
sample
mark start_requested
sudo docker start "$db"
mark start_completed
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
      trap - EXIT
      mark recovered
      exit 0
    fi
  fi
  sleep 2
done
echo "Recuperação por confirmar. Consulta as últimas observações."
exit 1
