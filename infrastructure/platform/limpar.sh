#!/usr/bin/env bash
# Limpeza do Docker com lista à vista. ver | executar
# Só apaga imagens sem etiqueta que nenhum container usa e cache de construção com mais de 7 dias.
# Nunca apaga volumes, containers, imagens com etiqueta nem a versão anterior guardada pelo atualizar.sh.
set -euo pipefail
d() { sudo docker "$@"; }
sudo -v
used=$(d ps -aq | xargs -r sudo docker inspect -f '{{.Image}}' | sort -u)
mapfile -t loose < <(d images --filter dangling=true --no-trunc -q | sort -u)
free=()
for i in "${loose[@]}"; do [[ -z $i ]] || grep -qxF "$i" <<<"$used" || free+=("$i"); done
case "${1:-ver}" in
ver)
  echo "Imagens sem etiqueta e sem uso: ${#free[@]}"
  (( ${#free[@]} == 0 )) || d image inspect -f '{{slice .Id 7 19}}  {{.Created}}  {{.Size}} bytes' "${free[@]}"
  d system df
  echo 'Para apagar só as imagens acima e a cache com mais de 7 dias: bash limpar.sh executar';;
executar)
  (( ${#free[@]} == 0 )) || d image inspect -f '{{slice .Id 7 19}}  {{.Size}} bytes' "${free[@]}"
  read -rp "Escreve APAGAR para remover ${#free[@]} imagens e a cache antiga: " a
  [[ $a == APAGAR ]] || { echo 'Nada foi apagado.'; exit 0; }
  before=$(df --output=avail -B1M / | tail -1)
  # Sem --force: o Docker recusa sozinho uma imagem que entretanto passou a ser usada.
  for i in "${free[@]}"; do d image rm "$i" >/dev/null 2>&1 || echo "Ficou: ${i:7:12}, ainda é precisa."; done
  d builder prune -f --filter until=168h >/dev/null
  echo "Recuperados $(( $(df --output=avail -B1M / | tail -1) - before )) MiB.";;
*) echo 'ver | executar'; exit 2;;
esac
