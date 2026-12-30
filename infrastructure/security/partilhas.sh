#!/usr/bin/env bash
# Tira o gateway das partilhas públicas da rede onde estão a base e o Redis do Nextcloud.
# ver      mostra as redes e testa a partilha. Não altera nada.
# aplicar  cria uma rede só para o gateway e o Nextcloud, troca os dois e confirma. Se algo falhar, repõe sozinho.
# repor    volta às redes de antes.
# O Nextcloud e as partilhas param alguns segundos. Os ficheiros e a base não são tocados.
set -Eeuo pipefail
umask 077
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || { echo 'Corre com o utilizador aegis, sem sudo.'; exit 1; }
HERE=$(dirname "$(readlink -f "$0")")
G=aegis-share-gateway-1; A=nextcloud-app-1; NET=partilhas-aegis
# O Docker escolhe a saída de cada container pela ordem do nome das redes. Com este nome, o Nextcloud continua a sair pela rede de sempre
# e vê os pedidos a chegar do mesmo endereço. A rede não é interna porque é por ela que a porta 127.0.0.1:8181 do gateway continua aberta.
S=${SHARE_DIR:-$HOME/aegis-share}; N=${NEXTCLOUD_DIR:-$HOME/aegis/nextcloud}; K=$HOME/aegis/partilhas
PORTAL=${PORTAL-https://share.rafaelvale.dev}
die() { echo "PAROU: $*"; exit 1; }
d() { sudo docker "$@" </dev/null; }
label() { d inspect -f "{{index .Config.Labels \"com.docker.compose.$2\"}}" "$1"; }
compose() { local dir=$1 name; shift; name=nextcloud; [[ $dir == "$S" ]] && name=aegis-share; sudo docker compose -p "$name" --project-directory "$dir" -f "$dir/compose.yaml" "$@" </dev/null; }
nets() { d inspect -f '{{range $n,$v := .NetworkSettings.Networks}}{{$n}} {{end}}' "$1"; }
front() { [[ -z $PORTAL ]] || curl -s -o /dev/null -m 15 -w '%{http_code}' "$PORTAL" || true; }
route_of() { d exec "$A" cat /proc/net/route | awk '$2=="00000000"{print $3}'; }
nextcloud_ok() { d exec -u www-data "$A" php occ status --output=json 2>/dev/null | python3 -I -c 'import json,sys;v=json.load(sys.stdin);sys.exit(not(v["installed"] and not v["maintenance"] and not v.get("needsDbUpgrade")))' 2>/dev/null; }
sums() { # Uma linha por partilha: código e soma do ficheiro. O endereço da partilha nunca é escrito.
  local p t; t=$(mktemp)
  while read -r p; do printf '%s ' "$(curl -s -m 60 -o "$t" -w '%{http_code}' "http://127.0.0.1:8181$p" || true)"; sha256sum <"$t" | cut -c1-64; done < <(sudo sed -nE 's#^\s*location = (/s/[A-Za-z0-9]+) .*#\1#p' "$S/nginx.conf")
  rm -f "$t"
}
until_ok() { local i; for i in $(seq "${WAIT:-45}"); do "$@" && return 0; sleep 2; done; return 1; }
same_shares() { [[ $(sums) == "$BEFORE" ]]; }
same_front() { [[ $(front) == "$FRONT" ]]; }
back() {
  local bad=0
  sudo cp -p "$K/share.yaml" "$S/compose.yaml"; sudo cp -p "$K/nextcloud.yaml" "$N/compose.yaml"
  compose "$N" up -d --no-deps --no-build --pull never app >/dev/null 2>&1 || bad=1
  compose "$S" up -d --no-deps --no-build --pull never gateway >/dev/null 2>&1 || bad=1
  until_ok nextcloud_ok || bad=1
  d network rm "$NET" >/dev/null 2>&1 || true
  (( bad )) && { echo "ATENÇÃO: algo não voltou. Envia: sudo docker ps -a ; sudo docker logs --tail 40 $A"; return 1; }
  echo 'Reposto: as redes estão como antes.'
}
limits() { [[ ! -f $HOME/aegis-github/infrastructure/platform/limites.sh ]] || bash "$HOME/aegis-github/infrastructure/platform/limites.sh" aplicar | grep -E 'aplicado|APLICADO|ATENÇÃO|recusou' || true; }

sudo -v
for c in "$G" "$A"; do [[ $(d inspect -f '{{.State.Running}}' "$c" 2>/dev/null) == true ]] || die "$c não está a correr."; done
case ${1:-ver} in
ver)
  for c in "$G" "$A"; do echo "$c: $(nets "$c")"; done
  echo 'Partilhas, código de resposta:'; sums | cut -d' ' -f1
  nextcloud_ok && echo 'Nextcloud bem.' || echo 'REVER: o Nextcloud não está bem.';;
repor)
  [[ -s $K/share.yaml && -s $K/nextcloud.yaml ]] || die 'Não há nada para repor.'
  back; limits; rm -f "$K/feito";;
aplicar)
  [[ $(nets "$G") != *"$NET"* ]] || { echo 'Já está separado.'; exit 0; }
  [[ $(label "$G" project) == aegis-share && $(label "$A" project) == nextcloud ]] || die 'Os containers não são destes projetos.'
  # Recriar tem de dar exatamente o mesmo container, menos a rede. Senão, esta mudança traria outras atrás.
  for x in "$G gateway $S" "$A app $N"; do read -r c s dir <<<"$x"
    [[ $(label "$c" project.config_files) == "$dir/compose.yaml" ]] || die "$c foi criado com outro ficheiro."
    [[ $(compose "$dir" config --hash "$s" | awk '{print $2}') == "$(label "$c" config-hash)" ]] || die "O Compose de $c mudou desde que ele foi criado."
    [[ $(d image inspect -f '{{.Id}}' "$(d inspect -f '{{.Config.Image}}' "$c")") == "$(d inspect -f '{{.Image}}' "$c")" ]] || die "Há uma imagem mais nova de $c à espera. Atualiza-a primeiro."
  done
  nextcloud_ok || die 'O Nextcloud não está bem.'
  BEFORE=$(sums); FRONT=$(front)
  [[ -n $BEFORE ]] || die 'Não encontrei nenhuma partilha para testar.'
  ! grep -qv '^200 ' <<<"$BEFORE" || die 'Uma partilha já não abria antes. Resolve isso primeiro.'
  echo "Antes: $(wc -l <<<"$BEFORE") partilha(s) a abrir, Nextcloud bem."
  mkdir -p "$K"; sudo cat "$S/compose.yaml" >"$K/share.yaml"; sudo cat "$N/compose.yaml" >"$K/nextcloud.yaml"
  chmod --reference="$S/compose.yaml" "$K/share.yaml"; chmod --reference="$N/compose.yaml" "$K/nextcloud.yaml"
  python3 -I - "$K" <<'PY'
import pathlib, sys
k = pathlib.Path(sys.argv[1])
def change(name, *pairs):
    s = (k / name).read_text()
    for old, new in pairs:
        if s.count(old) != 1:
            sys.exit(f'PAROU: {name} não tem a forma que eu esperava. Nada foi alterado.')
        s = s.replace(old, new)
    (k / ('novo-' + name)).write_text(s)
change('share.yaml', ('    name: nextcloud_default\n', '    name: partilhas-aegis\n'))
change('nextcloud.yaml', ('    volumes:\n      - nextcloud:/var/www/html\n', '    networks:\n      default: {}\n      partilhas: {}\n    volumes:\n      - nextcloud:/var/www/html\n'),
       ('\nvolumes:\n  database:\n', '\nnetworks:\n  # Só o gateway das partilhas e o Nextcloud. A base e o Redis ficam na rede default.\n  partilhas:\n    external: true\n    name: partilhas-aegis\n\nvolumes:\n  database:\n'))
PY
  # O sinal pode chegar a meio de um comando silenciado, e o terminal pode já não existir. A reposição corre na mesma.
  STEP='a preparar as redes'; ROUTE=$(route_of)
  exec 3>&1
  trap 'c=$?; set +e; trap - EXIT; trap "" HUP INT TERM PIPE; exec >&3 2>&3; echo "FALHOU: $STEP. A repor."; back; exit 1' EXIT
  trap 'exit 130' HUP INT TERM
  d network inspect "$NET" >/dev/null 2>&1 || d network create --label aegis.uso=partilhas "$NET" >/dev/null
  sudo tee "$N/compose.yaml" <"$K/novo-nextcloud.yaml" >/dev/null; sudo tee "$S/compose.yaml" <"$K/novo-share.yaml" >/dev/null
  compose "$N" config -q; compose "$S" config -q
  echo 'Nextcloud: a ligar à rede nova.'; STEP='o Nextcloud não arrancou'
  compose "$N" up -d --no-deps --no-build --pull never app >/dev/null 2>&1
  STEP='o Nextcloud não ficou bem'; until_ok nextcloud_ok
  STEP='a saída de rede do Nextcloud mudou'; [[ -n $ROUTE && $(route_of) == "$ROUTE" ]]
  STEP='a partilha não abriu com o Nextcloud nas duas redes'; until_ok same_shares
  echo 'Gateway: a mudar de rede.'; STEP='o gateway não arrancou'
  compose "$S" up -d --no-deps --no-build --pull never gateway >/dev/null 2>&1
  STEP='a partilha não abriu com o gateway na rede nova'; until_ok same_shares
  STEP='o endereço público respondeu de outra forma'; until_ok same_front
  STEP='as redes não ficaram como previsto'; [[ $(nets "$G") != *nextcloud_default* && $(nets "$A") == *nextcloud_default* ]]
  STEP='o teste de isolamento não passou'; R=$(sudo python3 -I "$HERE/isolamento.py")
  if grep -q "$G chega a" <<<"$R"; then exit 1; fi
  trap - EXIT HUP INT TERM
  date -Is >"$K/feito"
  limits
  sed 's/^/  /' <<<"$R"
  echo 'SEPARADO. As partilhas abrem iguais e o gateway já não chega à base nem ao Redis.'
  echo "Para voltar atrás: bash $0 repor";;
*) sed -n '2,6p' "$0"; exit 2;;
esac
