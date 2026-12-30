#!/usr/bin/env bash
# Sondas do Nextcloud e da MariaDB. Só para um servidor novo: não mexe numa instalação existente.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(id -un) == aegis ]] || { echo 'Executa como aegis.'; exit 1; }
for u in aegis-nextcloud-probe aegis-mariadb-probe; do
  [[ ! -e /etc/systemd/system/$u.service ]] || { echo "$u já existe. Sem alterações."; exit 1; }
done
sudo -v
sudo docker ps --format '{{.Names}}' | grep -q '^nextcloud' || { echo 'Instala primeiro o Nextcloud.'; exit 1; }
install -d -m 700 "$HOME/aegis/monitoring/data"
sudo docker pull --quiet node:24-bookworm-slim >/dev/null
sudo install -d -o root -g root -m 755 /usr/local/libexec/aegis
sudo install -o root -g root -m 644 scripts/monitoring/probe-mariadb.sh scripts/monitoring/probe-nextcloud.mjs /usr/local/libexec/aegis/
sudo install -o root -g root -m 644 infrastructure/systemd/aegis-{nextcloud,mariadb}-probe.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start aegis-nextcloud-probe.service
sudo systemctl start aegis-mariadb-probe.service
sudo systemctl enable --now aegis-nextcloud-probe.timer aegis-mariadb-probe.timer
test -s "$HOME/aegis/monitoring/data/observations.sqlite"
echo 'Sondas instaladas.'
