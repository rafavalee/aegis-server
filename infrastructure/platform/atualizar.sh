#!/usr/bin/env bash
# Atualiza a imagem de um container do Compose, um de cada vez, e volta à anterior se algo falhar.
# Uso: bash atualizar.sh ver
#      bash atualizar.sh CONTAINER [ENDEREÇO]     O endereço, se existir, tem de responder como antes da atualização.
#      bash atualizar.sh corrigir CONTAINER [ENDEREÇO]   Quando a imagem publicada ainda traz pacotes antigos: aplica-lhe as correções do Alpine ou do Debian.
#      bash atualizar.sh repor CONTAINER
# O Portainer guarda os seus dados num volume e pode mudá-los ao arrancar: para esse, copia o volume antes e repõe-o se voltar atrás.
# Bases de dados e o Nextcloud ficam de fora: podem mudar os dados ao arrancar, e aí voltar à imagem anterior não chega. Para esses, atualizar-nextcloud.sh.
set -euo pipefail
WAIT=${WAIT:-90}
KEEP=$HOME/aegis/atualizacoes
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || { echo 'Executa como aegis.'; exit 1; }
d() { sudo docker "$@"; }
label() { d inspect -f "{{index .Config.Labels \"com.docker.compose.$2\"}}" "$1"; }
refused() { [[ $1 =~ (^|[-_])(db|database|mariadb|mysql|postgres)([-_]|$) || $1 =~ nextcloud-app || $1 =~ ^aegis-(release|preview)- || $1 =~ ^immich ]]; }
code() { [[ -z $1 ]] || curl -s -o /dev/null -m 15 -w '%{http_code}' "$1" || true; }

compose() { # Os mesmos ficheiros e a mesma pasta com que o container foi criado. Com todos os perfis, senão alguns serviços não existem.
  local c=$1 f files=(); shift
  IFS=, read -ra f <<<"$FILES"
  for f in "${f[@]}"; do files+=(-f "$f"); done
  sudo docker compose --profile '*' -p "$PROJECT" --project-directory "$DIR" "${files[@]}" "$@"
}
load() {
  d inspect "$1" >/dev/null 2>&1 || { echo "O container $1 não existe."; exit 1; }
  PROJECT=$(label "$1" project); SERVICE=$(label "$1" service); DIR=$(label "$1" project.working_dir); FILES=$(label "$1" project.config_files); HASH=$(label "$1" config-hash)
  [[ -n $PROJECT && -n $SERVICE && -n $DIR && -n $FILES ]] || { echo "$1 não foi criado pelo Compose."; exit 1; }
  REF=$(d inspect -f '{{.Config.Image}}' "$1"); OLD=$(d inspect -f '{{.Image}}' "$1")
}
healthy() { # De pé 5 leituras seguidas, sem reinícios, e com a verificação própria positiva se a tiver.
  local good=0 s i
  for (( i=0; i<WAIT; i+=2 )); do
    s=$(d inspect -f '{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$1" 2>/dev/null || true)
    if [[ $s == 'running 0 healthy' ]]; then good=$((good+1)); else good=0; fi
    (( good >= 5 )) && return 0
    sleep 2
  done
  return 1
}
answers() { # O mesmo código HTTP de antes. Dá até um minuto ao túnel ou à página para voltarem.
  [[ -n $1 ]] || return 0
  local i; for i in $(seq 12); do [[ $(code "$1") == "$2" ]] && return 0; sleep "${PAUSE:-5}"; done; return 1
}
keeps_data() { [[ $1 =~ portainer || ${COPIA:-} == 1 ]]; }
volumes() { d inspect -f '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name .Source}}{{end}}{{end}}' "$1" | sed '/^$/d'; }
save_data() { # Com o container parado, para a cópia não apanhar um ficheiro a meio.
  local name path
  sudo rm -rf -- "${KEEP:?}/$1.dados"; sudo install -d -m 700 "$KEEP/$1.dados"
  d stop -t 20 "$1" >/dev/null || return 1
  while read -r name path; do sudo tar --numeric-owner -cf "$KEEP/$1.dados/$name.tar" -C "$path" . && sudo tar -tf "$KEEP/$1.dados/$name.tar" >/dev/null || return 1; done < <(volumes "$1")
}
load_data() {
  local name path
  sudo test -d "$KEEP/$1.dados" || return 0
  d stop -t 20 "$1" >/dev/null || true
  while read -r name path; do
    sudo test -s "$KEEP/$1.dados/$name.tar" && [[ $path == */volumes/$name/_data ]] || continue
    sudo find "$path" -mindepth 1 -delete && sudo tar --numeric-owner -xf "$KEEP/$1.dados/$name.tar" -C "$path"
  done < <(volumes "$1")
  echo 'Dados repostos como estavam antes da atualização.'
}
back() {
  echo "A repor a versão anterior de $1."
  load_data "$1"
  d tag "$2" "$REF"
  compose "$1" up -d --no-deps --no-build --pull never "$SERVICE" >/dev/null 2>&1 || true
  if healthy "$1"; then echo 'Versão anterior reposta e a correr.'; else echo "ATENÇÃO: $1 não voltou. Envia o resultado de: sudo docker logs --tail 40 $1"; return 1; fi
}

fix() { # Uma camada nova por cima da imagem em uso, com os pacotes do sistema atualizados. O programa e o utilizador ficam iguais.
  local base user tool how
  base="aegis-anterior/$(tr 'A-Z' 'a-z' <<<"$1"):guardada"; user=$(d image inspect -f '{{.Config.User}}' "$OLD")
  tool=$(sudo docker run --rm --pull never --network none --user 0 --entrypoint sh "$OLD" -c 'command -v apk || command -v apt-get' </dev/null 2>/dev/null || true)
  case $tool in
    */apk) how='apk upgrade --no-cache';;
    */apt-get) how='apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get -y -qq upgrade && rm -rf /var/lib/apt/lists/*';;
    *) echo "A imagem de $1 não tem pacotes do Alpine nem do Debian. Nada foi alterado."; return 1;;
  esac
  d tag "$OLD" "$base"
  printf 'FROM %s\nUSER 0\nRUN %s\nUSER %s\nLABEL aegis.corrigida="%s"\n' "$base" "$how" "${user:-0}" "$(date -I)" | sudo docker build -q --pull=false --no-cache -t "$REF" - >/dev/null 2>&1 \
    || { d tag "$OLD" "$REF"; echo 'As correções não se instalaram. Nada foi alterado.'; return 1; }
}

FIX=; if [[ ${1:-} == corrigir ]]; then FIX=1; shift; fi
sudo -v
case "${1:-}" in
ver)
  d ps --format '{{.Names}}' | sort | while read -r c; do
    REF=$(d inspect -f '{{.Config.Image}}' "$c" </dev/null)
    if refused "$c"; then note='fora deste programa'
    elif [[ -z $(label "$c" project </dev/null) ]]; then note='não é do Compose'
    elif [[ $(d image inspect -f '{{len .RepoDigests}}' "$REF" 2>/dev/null </dev/null || echo 0) == 0 ]]; then note='construída aqui: não se descarrega'
    else note='pode ser atualizada'; fi
    printf '%-40s %-48s %s\n' "$c" "$REF" "$note"
  done;;
repor)
  C=${2:?Indica o container}; load "$C"
  [[ -s $KEEP/$C ]] || { echo 'Não há versão anterior guardada.'; exit 1; }
  read -r PREV _ <"$KEEP/$C"; d image inspect "$PREV" >/dev/null; back "$C" "$PREV";;
''|-*) sed -n '3,6p' "$0"; exit 2;;
*)
  C=$1; URL=${2:-}
  if refused "$C"; then echo "$C fica de fora: precisa de uma cópia dos dados e de um passo próprio."; exit 1; fi
  load "$C"
  [[ $REF != *@sha256:* && $REF != sha256:* ]] || { echo "$C usa uma imagem fixa. Muda-a no Compose."; exit 1; }
  # Se o ficheiro mudou desde que o container foi criado, atualizar também aplicaria essa mudança.
  if ! NOW=$(compose "$C" config --hash "$SERVICE" 2>&1); then
    # O texto do Compose pode citar o .env: mostra só a parte que diz o que falta.
    echo "O Compose de $C não abre como foi criado. Nada foi alterado."
    echo "  Pasta: $DIR"; echo "  Ficheiros: $FILES"
    grep -oE 'no such file or directory|required variable [A-Za-z0-9_]+|variable is not set|permission denied|no such service[^"]*|unknown flag[^"]*|yaml: line [0-9]+' <<<"$NOW" | sort -u | sed 's/^/  Motivo: /'
    exit 1
  fi
  NOW=$(awk -v s="$SERVICE" '$1==s{print $2}' <<<"$NOW")
  [[ -n $NOW && $NOW == "$HASH" ]] || { echo "O Compose de $C mudou desde que ele foi criado. Nada foi alterado: revê primeiro essa diferença."; exit 1; }
  healthy "$C" || [[ $(d inspect -f '{{.State.Running}}' "$C") == true ]] || { echo "$C não está a correr. Nada foi alterado."; exit 1; }
  BEFORE=$(code "$URL")
  if [[ -n $URL ]]; then [[ $BEFORE =~ ^[234] ]] || { echo "$URL já não respondia antes. Nada foi alterado."; exit 1; }; echo "Antes: $URL responde $BEFORE"; fi
  if [[ $FIX ]]; then fix "$C" || exit 1
  else d pull -q "$REF" >/dev/null || { echo 'Não consegui descarregar a imagem. Nada foi alterado.'; exit 1; }; fi
  NEW=$(d image inspect -f '{{.Id}}' "$REF")
  [[ $NEW != "$OLD" ]] || { echo "$C já tem a versão mais recente de $REF."; exit 0; }
  mkdir -p "$KEEP"; printf '%s %s %s\n' "$OLD" "$REF" "$(date -Is)" >"$KEEP/$C"
  # Uma etiqueta própria impede que uma limpeza do Docker apague a versão anterior.
  d tag "$OLD" "aegis-anterior/$(tr 'A-Z' 'a-z' <<<"$C"):guardada"
  if keeps_data "$C"; then
    if ! save_data "$C"; then d start "$C" >/dev/null || true; d tag "$OLD" "$REF"; echo "Não consegui copiar os dados. $C voltou a arrancar e nada foi atualizado."; exit 1; fi
    echo "Dados de $C copiados."
  else sudo rm -rf -- "${KEEP:?}/$C.dados"; fi
  echo "$C: a trocar ${OLD:7:12} por ${NEW:7:12}"
  if compose "$C" up -d --no-deps --no-build --pull never "$SERVICE" >/dev/null 2>&1 && [[ $(d inspect -f '{{.Image}}' "$C") == "$NEW" ]] && healthy "$C" && answers "$URL" "$BEFORE"; then
    echo "ATUALIZADO. $C está a correr${URL:+ e $URL responde $BEFORE}."
    echo "Para voltar atrás: bash $0 repor $C"
    # O painel de atualizações lê uma vez por dia. Pede já uma leitura nova, se a extensão existir.
    sudo systemctl start --no-block aegis-ext-imagens.service 2>/dev/null || true
  else
    echo 'A versão nova não passou na verificação.'; back "$C" "$OLD"; exit 1
  fi;;
esac
