#!/usr/bin/env bash
# Root. Depois de um arranque, dá DNS aos containers indicados que arrancaram antes da rede.
# O Docker copia o DNS do servidor quando o container arranca. Sem rede nesse momento, fica preso a 127.0.0.1 até reiniciar.
# Uso: container-dns.sh ver|corrigir CONTAINER...
set -euo pipefail
RESOLV=${AEGIS_RESOLV:-/etc/resolv.conf}
WAIT=${AEGIS_WAIT:-120}
mode=${1:-}; shift || true
[[ $mode == ver || $mode == corrigir ]] && (( $# )) || { echo 'ver|corrigir CONTAINER...'; exit 2; }
usable() { grep -E '^nameserver[[:space:]]' "$RESOLV" | grep -qvE '[[:space:]](127\.|::1)'; }
# "sem" quando o container só conhece o próprio endereço. Um container parado ou na rede do servidor não entra.
state() {
  local file
  file=$(docker inspect -f '{{if .State.Running}}{{.ResolvConfPath}}{{end}}' "$1" 2>/dev/null) || { echo ausente; return; }
  [[ -n $file && -r $file ]] || { echo parado; return; }
  if grep -Eq '^# ExtServers: \[(host\()?(127\.|::1)' "$file"; then echo sem; else echo com; fi
}
if [[ $mode == corrigir ]]; then
  for (( i=0; i<WAIT; i+=2 )); do usable && break; sleep 2; done
  usable || { echo 'O servidor ainda não tem DNS. Volto a tentar.'; exit 1; }
fi
bad=0
for name in "$@"; do
  now=$(state "$name")
  if [[ $now == sem && $mode == corrigir ]]; then
    echo "$name arrancou sem DNS. A reiniciar."
    docker restart "$name" >/dev/null
    now=$(state "$name")
  fi
  echo "$name: $now DNS"
  [[ $now != sem ]] || bad=1
done
exit "$bad"
