#!/usr/bin/env bash
# Teto de memória e de processos por container. Um serviço com uma falha deixa de poder parar o servidor inteiro.
# ver       mostra o que cada container usa e o teto proposto. Não altera nada.
# aplicar   põe os tetos com os containers a correr. Nada reinicia.
# repor     volta a dar toda a memória aos containers que este programa limitou.
# O teto é o triplo do que o container usa agora, com um mínimo por tipo. Quem já tem um teto fica como está.
# Vale até o container ser recriado, por exemplo numa atualização. Depois, repete aplicar.
set -euo pipefail
KEEP=$HOME/aegis/limites
MIB=1048576
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || { echo 'Executa como aegis.'; exit 1; }
[[ ${1:-ver} =~ ^(ver|aplicar|repor)$ ]] || { sed -n '3,5p' "$0"; exit 2; }
d() { sudo docker "$@" </dev/null; }
floor() { # MiB. As bases e o Nextcloud guardam muito em memória quando há trabalho.
  case $1 in *nextcloud-app*) echo 2048;; *immich*) echo 2048;; *db*|*mariadb*|*postgres*) echo 1024;; *redis*|*gateway*|*tunnel*|*proxy*) echo 256;; *) echo 512;; esac
}
used() { # O que o container ocupa agora, sem a cache de ficheiros. MiB, arredondado para cima.
  d stats --no-stream --format '{{.MemUsage}}' "$1" | python3 -I -c '
import re, sys
n, unit = re.match(r"([0-9.]+)([KMGT]?i?B)", sys.stdin.read()).groups()
print(int(float(n) * {"B": 1, "KiB": 1024, "MiB": 1024**2, "GiB": 1024**3}[unit] / 1048576) + 1)'
}
sudo -v
TOTAL=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
if [[ ${1:-ver} == repor ]]; then
  [[ -s $KEEP ]] || { echo 'Nada para repor.'; exit 0; }
  while read -r id name; do
    # O Docker não aceita tirar um teto a um container a correr. Toda a memória do servidor dá o mesmo resultado.
    if [[ $(d inspect -f '{{.Id}}' "$name" 2>/dev/null || true) == "$id" ]]; then d update --memory "${TOTAL}m" --memory-swap "$((TOTAL*2))m" --pids-limit -1 "$name" >/dev/null; echo "$name: sem teto próprio"
    else echo "$name: foi recriado, já não tem o teto"; fi
  done <"$KEEP"
  rm -f "$KEEP"; exit 0
fi
[[ ${1:-ver} == ver ]] || mkdir -p "$(dirname "$KEEP")"
printf '%-38s %10s %10s\n' Container 'Usa agora' Teto
bad=0
while read -r c; do
  read -r id has < <(d inspect -f '{{.Id}} {{.HostConfig.Memory}}' "$c")
  now=$(used "$c")
  if (( has > 0 && has < TOTAL*MIB )); then printf '%-38s %6d MiB %6d MiB  já existia\n' "$c" "$now" $((has/MIB)); continue; fi
  want=$(( (now*3+63)/64*64 )); low=$(floor "$c"); (( want >= low )) || want=$low
  if (( want >= TOTAL )); then printf '%-38s %6d MiB  usa demais para um teto seguro\n' "$c" "$now"; continue; fi
  printf '%-38s %6d MiB %6d MiB' "$c" "$now" "$want"
  if [[ ${1:-ver} == aplicar ]]; then
    if d update --memory "${want}m" --memory-swap "$((want*2))m" --pids-limit 1024 "$c" >/dev/null 2>&1; then echo '  aplicado'; sed -i "\\# $c\$#d" "$KEEP" 2>/dev/null || true; echo "$id $c" >>"$KEEP"
    else echo '  o Docker recusou, fica sem teto'; bad=1; fi
  else echo '  por aplicar'; fi
done < <(d ps --format '{{.Names}}' | sort)
if [[ ${1:-ver} == aplicar ]]; then
  sleep "${PAUSE:-10}"
  while read -r id name; do
    [[ $(d inspect -f '{{.State.Running}} {{.State.OOMKilled}}' "$name") == 'true false' ]] || { echo "ATENÇÃO: $name não está bem. Corre: bash limites.sh repor"; bad=1; }
  done <"$KEEP"
  (( bad )) || echo 'APLICADO. Todos os containers continuam a correr.'
fi
exit "$bad"
