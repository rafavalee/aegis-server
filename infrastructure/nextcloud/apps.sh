#!/usr/bin/env bash
# Calendário, contactos e notas no Nextcloud. ver | instalar | repor
# Para outras aplicações, escreve os nomes: bash apps.sh instalar passwords music
# Guarda a base antes de mexer. Repor desliga as aplicações sem apagar o que lá escreveste.
set -Eeuo pipefail
umask 077
APPS=(calendar contacts notes); (( $# < 2 )) || APPS=("${@:2}")
for a in "${APPS[@]}"; do [[ $a =~ ^[a-z][a-z0-9_]{1,63}$ ]] || { echo "Nome inválido: $a"; exit 2; }; done
D=$HOME/aegis/recovery/nextcloud-apps
[[ $(id -un) == aegis ]] || { echo 'Corre com o utilizador aegis, sem sudo.'; exit 1; }
sudo -v
one() { # Encontra um só container do projeto nextcloud, pelo serviço do Compose.
  local ids; mapfile -t ids < <(sudo docker ps -q --filter label=com.docker.compose.project=nextcloud --filter "label=com.docker.compose.service=$1")
  (( ${#ids[@]} == 1 )) || { echo "Não encontrei o container $1 do Nextcloud." >&2; return 1; }
  echo "${ids[0]}"
}
APP=$(one app); DB=$(one db)
occ() { sudo docker exec -u www-data "$APP" php occ --no-interaction "$@"; }
state() { occ app:list --output=json | python3 -c '
import json,sys
v=json.load(sys.stdin);on,off=v["enabled"],v["disabled"]
for a in sys.argv[1:]:print(a,"ligada "+str(on[a]) if a in on else "desligada" if a in off else "por instalar")' "${APPS[@]}"; }
web() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Host: localhost:8080' "http://127.0.0.1:8080$1"; }

case "${1:-ver}" in
ver) occ status; state;;
instalar)
  occ status --output=json | python3 -c 'import json,sys;v=json.load(sys.stdin);assert v["installed"] and not v["maintenance"] and not v.get("needsDbUpgrade"),"O Nextcloud está em manutenção ou por atualizar"'
  install -d -m 700 "$D"
  F=$D/antes-$(date +%Y%m%d-%H%M%S); mkdir "$F"
  occ app:list --output=json >"$F/apps.json"
  # A palavra-passe fica dentro do container: nunca passa pela linha de comandos.
  sudo docker exec "$DB" sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" exec mariadb-dump --single-transaction --quick -u"$MARIADB_USER" "$MARIADB_DATABASE"' | gzip -1 >"$F/base.sql.gz"
  gzip -dc "$F/base.sql.gz" | tail -c 200 | grep -q 'Dump completed' || { echo 'A cópia da base ficou incompleta. Nada foi instalado.'; exit 1; }
  echo "Base guardada em $F"
  for a in "${APPS[@]}"; do
    if occ app:list --output=json | python3 -c 'import json,sys;sys.exit(sys.argv[1] not in json.load(sys.stdin)["enabled"])' "$a"; then echo "$a já estava ligada"; continue; fi
    echo "$a" >>"$F/novas"
    occ app:enable "$a" 2>/dev/null || occ app:install "$a" || { echo "Falhou em $a. Para desfazer: bash apps.sh repor"; exit 1; }
  done
  state
  # Sem sessão tem de recusar: prova que o serviço existe e que está fechado.
  [[ $(web /remote.php/dav/) == 401 ]] && echo 'OK  Calendários e contactos respondem e pedem sessão' || { echo 'O serviço DAV não respondeu como esperado.'; exit 1; }
  P=$(occ config:system:get overwriteprotocol 2>/dev/null || true)
  [[ $P == https ]] || echo 'NOTA  overwriteprotocol não é https. Se o telemóvel não encontrar os calendários, usa o endereço completo do README.'
  ;;
repor)
  F=$(dirname "$(ls "$D"/antes-*/novas 2>/dev/null | tail -1)"); [[ -s $F/novas ]] || { echo 'Nada para desligar.'; exit 0; }
  while read -r a; do occ app:disable "$a"; done <"$F/novas"
  mv "$F/novas" "$F/desligadas"; state
  echo 'Desligadas. Os calendários, contactos e notas continuam guardados e voltam quando as ligares.'
  ;;
*) echo 'ver | instalar | repor'; exit 2;;
esac
