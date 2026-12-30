#!/usr/bin/env bash
# Atualiza o MariaDB e o Nextcloud, dentro da mesma versão principal e só depois de uma cópia completa e verificada.
# ver        descarrega as imagens e diz o que mudaria. Os serviços não param.
# atualizar  faz a cópia, atualiza a base e depois a aplicação. O Nextcloud para alguns minutos.
# Se a base falhar, volta a imagem anterior. Se a aplicação falhar antes de mexer nos dados, também. Depois disso para e diz qual é a cópia.
set -euo pipefail
WAIT=${WAIT:-600}
WEB=${WEB:-http://127.0.0.1:8080}
KEEP=$HOME/aegis/atualizacoes
BACKUPS=/var/backups/aegis-nextcloud
COMPARE=$(dirname "$(readlink -f "$0")")/compose-diff.py; [[ -f $COMPARE ]] || COMPARE=$HOME/AEGIS-Comparar.py
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || { echo 'Executa como aegis.'; exit 1; }
[[ ${1:-ver} == ver || ${1:-ver} == atualizar ]] || { echo 'ver | atualizar'; exit 2; }
d() { sudo docker "$@"; }
die() { echo "PAROU: $*" >&2; exit 1; }
one() {
  local ids; mapfile -t ids < <(d ps -q --filter label=com.docker.compose.project=nextcloud --filter "label=com.docker.compose.service=$1")
  (( ${#ids[@]} == 1 )) || die "Não encontrei um único container $1 do Nextcloud."
  d inspect -f '{{.Name}}' "${ids[0]}" | tr -d /
}
label() { d inspect -f "{{index .Config.Labels \"com.docker.compose.$2\"}}" "$1"; }
compose() {
  local f files=(); IFS=, read -ra f <<<"$FILES"; for f in "${f[@]}"; do files+=(-f "$f"); done
  sudo docker compose --profile '*' -p nextcloud --project-directory "$DIR" "${files[@]}" "$@"
}
version() { d image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" | version_of "$2"; }
# O MariaDB escreve 1:12.3.3+maria~ubu2404. O número antes dos dois pontos não é a versão.
version_of() { sed -nE "s/^$1_VERSION=([0-9]+:)?([0-9]+(\.[0-9]+)+).*/\2/p" | head -1; }
occ() { d exec -u www-data "$APP" php occ --no-interaction "$@" 2>/dev/null; }
status() { occ status --output=json | python3 -c 'import json,sys
v=json.load(sys.stdin);print(v["version"]);sys.exit(not(v["installed"] and not v["maintenance"] and not v.get("needsDbUpgrade")))'; }
apps() { occ app:list --output=json | python3 -c 'import json,sys;print("\n".join(sorted(json.load(sys.stdin)["enabled"])))'; }
base_ok() { # Uma pergunta com a conta da aplicação, sem escrever a palavra-passe na linha de comandos.
  local i; for (( i=0; i<120; i+=3 )); do
    [[ $(d exec "$DB" sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" exec mariadb -u"$MARIADB_USER" "$MARIADB_DATABASE" -N -B -e "SELECT 1"' 2>/dev/null || true) == 1 ]] && return 0; sleep "${PAUSE:-3}"
  done; return 1; }
app_ok() { local i v; for (( i=0; i<WAIT; i+=5 )); do if v=$(status 2>/dev/null) && [[ $(curl -s -o /dev/null -m 10 -w '%{http_code}' "$WEB/status.php" || true) == 200 ]]; then echo "$v"; return 0; fi; sleep "${PAUSE:-5}"; done; return 1; }
same_line() { [[ -n $1 && -n $2 && $(cut -d. -f"$3" <<<"$1") == "$(cut -d. -f"$3" <<<"$2")" ]]; }

sudo -v
APP=$(one app); DB=$(one db)
DIR=$(label "$APP" project.working_dir); FILES=$(label "$APP" project.config_files)
APP_REF=$(d inspect -f '{{.Config.Image}}' "$APP"); DB_REF=$(d inspect -f '{{.Config.Image}}' "$DB")
APP_OLD=$(d inspect -f '{{.Image}}' "$APP"); DB_OLD=$(d inspect -f '{{.Image}}' "$DB")
for c in "$APP" "$DB"; do
  s=$(label "$c" service); now=$(compose config --hash "$s" 2>/dev/null | awk -v s="$s" '$1==s{print $2}' || true)
  if [[ -z $now || $now != "$(label "$c" config-hash)" ]]; then
    # Outra versão do Compose pode assinar a mesma configuração de outra forma. Só conta uma diferença real.
    diff=$(python3 -I "$COMPARE" "$c" 2>/dev/null || true)
    if [[ $(wc -l <<<"$diff") == 2 && $diff == *'nenhuma diferença visível'* ]]; then echo "$c: assinatura diferente, configuração igual."
    else echo "$diff"; die "O Compose do Nextcloud mudou desde que $c foi criado. Nada foi alterado."; fi
  fi
done
NOW=$(status) || die 'O Nextcloud não está em bom estado. Nada foi alterado.'
# Uma etiqueta própria, antes de descarregar, garante que as imagens em uso não desaparecem.
d tag "$APP_OLD" aegis-em-uso/nextcloud-app:agora; d tag "$DB_OLD" aegis-em-uso/nextcloud-db:agora
d pull -q "$APP_REF" >/dev/null && d pull -q "$DB_REF" >/dev/null || die 'Não consegui descarregar as imagens. Os serviços não foram alterados.'
APP_NEW=$(d image inspect -f '{{.Id}}' "$APP_REF"); DB_NEW=$(d image inspect -f '{{.Id}}' "$DB_REF")
A1=$(version "$APP_OLD" NEXTCLOUD); A2=$(version "$APP_NEW" NEXTCLOUD); B1=$(version "$DB_OLD" MARIADB); B2=$(version "$DB_NEW" MARIADB)
# Sem as quatro versões completas não há como garantir que a versão principal se mantém.
for v in "$A1" "$A2" "$B1" "$B2"; do [[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+ ]] || { d tag "$APP_OLD" "$APP_REF"; d tag "$DB_OLD" "$DB_REF"; die 'Não consegui ler as versões das imagens. Nada foi alterado.'; }; done
DO_APP= DO_DB=
if [[ $APP_NEW == "$APP_OLD" ]]; then echo "Nextcloud $A1: já é a imagem mais recente."
elif same_line "$A1" "$A2" 1; then DO_APP=1; echo "Nextcloud $A1 → $A2"; else echo "Nextcloud $A1 → $A2: muda a versão principal. Fica de fora."; fi
if [[ $DB_NEW == "$DB_OLD" ]]; then echo "MariaDB $B1: já é a imagem mais recente."
elif same_line "$B1" "$B2" 1,2; then DO_DB=1; echo "MariaDB $B1 → $B2"; else echo "MariaDB $B1 → $B2: muda a série. Fica de fora."; fi
# A etiqueta já aponta para a imagem nova. Se alguém recriar o container, tem de encontrar a que está em uso.
restore_tags() { d tag "$APP_OLD" "$APP_REF"; d tag "$DB_OLD" "$DB_REF"; }
[[ $DO_APP ]] || d tag "$APP_OLD" "$APP_REF"
[[ $DO_DB ]] || d tag "$DB_OLD" "$DB_REF"
if [[ -z $DO_APP$DO_DB ]]; then echo 'Nada a fazer.'; exit 0; fi
if [[ ${1:-ver} == ver ]]; then restore_tags; echo 'Só vi. Para atualizar: bash atualizar-nextcloud.sh atualizar'; exit 0; fi
trap 'c=$?; trap - ERR; restore_tags || true; echo "FALHOU na linha $LINENO, código $c. Envia este texto."; exit 1' ERR

echo 'A fazer a cópia completa. O Nextcloud fica em manutenção durante esse tempo.'
before=$(sudo find "$BACKUPS" -mindepth 1 -maxdepth 1 -type d -name 'nextcloud-*' -printf '%f\n' | sort | tail -1)
sudo systemctl start aegis-nextcloud-backup.service || { restore_tags; die 'A cópia falhou. Nada foi atualizado.'; }
copy=$(sudo find "$BACKUPS" -mindepth 1 -maxdepth 1 -type d -name 'nextcloud-*' -printf '%f\n' | sort | tail -1)
[[ -n $copy && $copy != "$before" ]] || { restore_tags; die 'Não apareceu uma cópia nova. Nada foi atualizado.'; }
echo "Cópia verificada: $BACKUPS/$copy"
status >/dev/null || { restore_tags; die 'O Nextcloud não voltou bem da cópia. Nada foi atualizado.'; }
apps >"${TMPDIR:-/tmp}/apps-antes.$$"
mkdir -p "$KEEP"; d tag "$APP_OLD" aegis-anterior/nextcloud-app:guardada; d tag "$DB_OLD" aegis-anterior/nextcloud-db:guardada
printf '%s %s %s %s\n' "$APP_OLD" "$DB_OLD" "$copy" "$(date -Is)" >"$KEEP/nextcloud"

if [[ $DO_DB ]]; then
  echo "MariaDB: a passar para $B2"
  if ! compose up -d --no-deps --no-build --pull never "$(label "$DB" service)" >/dev/null 2>&1 || ! base_ok || ! app_ok >/dev/null; then
    echo 'A base nova não respondeu bem. A voltar à anterior.'
    restore_tags; compose up -d --no-deps --no-build --pull never db >/dev/null 2>&1 || true
    base_ok && app_ok >/dev/null && die 'MariaDB anterior reposto. O Nextcloud está a funcionar e não foi atualizado.'
    die "A base não voltou. Não mexas em mais nada e envia este texto. Cópia: $BACKUPS/$copy"
  fi
  echo 'MariaDB a responder.'
fi
if [[ $DO_APP ]]; then
  echo "Nextcloud: a passar para $A2. A própria imagem atualiza os ficheiros e a base."
  if ! compose up -d --no-deps --no-build --pull never "$(label "$APP" service)" >/dev/null 2>&1 || ! got=$(app_ok); then
    # O ficheiro version.php diz se os dados já passaram para a versão nova. Uma imagem antiga recusa dados novos.
    data=$(d exec "$APP" php -r 'require "/var/www/html/version.php"; echo implode(".", $OC_Version);' 2>/dev/null || true)
    if [[ $data == "$NOW" ]]; then
      echo 'Falhou antes de mexer nos dados. A voltar à imagem anterior.'
      d tag "$APP_OLD" "$APP_REF"; compose up -d --no-deps --no-build --pull never app >/dev/null 2>&1 || true
      app_ok >/dev/null && die 'Versão anterior reposta e a funcionar.'
    fi
    die "O Nextcloud não ficou pronto. Não apagues nada e envia este texto com: sudo docker logs --tail 40 $APP    Cópia: $BACKUPS/$copy"
  fi
  echo "Nextcloud $got a responder."
fi
trap - ERR
lost=$(comm -23 "${TMPDIR:-/tmp}/apps-antes.$$" <(apps) || true); rm -f "${TMPDIR:-/tmp}/apps-antes.$$"
[[ -z $lost ]] || echo "ATENÇÃO: ficaram desligadas: $(tr '\n' ' ' <<<"$lost")"
[[ $(curl -s -o /dev/null -m 10 -w '%{http_code}' -H 'Host: localhost:8080' "$WEB/remote.php/dav/" || true) == 401 ]] && echo 'Calendários e contactos respondem e pedem sessão.'
# O painel de atualizações lê uma vez por dia. Pede já uma leitura nova, se a extensão existir.
sudo systemctl start --no-block aegis-ext-imagens.service 2>/dev/null || true
echo "ATUALIZADO. Cópia de antes: $BACKUPS/$copy"
