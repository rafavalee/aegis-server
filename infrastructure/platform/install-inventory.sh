#!/usr/bin/env bash
# Inventário Docker filtrado. Antes, esta instalação só existia dentro de um script antigo de preview.
set -euo pipefail
cd "$(dirname "$0")/../../dashboard"
[[ $(id -un) == aegis ]] || { echo 'Executa como aegis.'; exit 1; }
sudo -v
[[ -d /var/lib/aegis-shield ]] || { echo 'Corre primeiro aegis init.'; exit 1; }
sudo install -d -o root -g root -m 755 /usr/local/lib/aegis-shield
sudo install -o root -g root -m 644 docker-report.py /usr/local/lib/aegis-shield/
sudo install -o root -g root -m 644 aegis-shield-docker.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start aegis-shield-docker.service
sudo systemctl enable --now aegis-shield-docker.timer
test -s /var/lib/aegis-shield/docker.json
echo 'Inventário Docker instalado.'
