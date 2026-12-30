#!/usr/bin/env bash
# Provoca falhas conhecidas e regista quando. Corre no servidor, com sudo.
# Antes de cada falha fica agendada a reposição no systemd: acontece mesmo que este script morra.
set -euo pipefail
LOG=${LOG:-/home/aegis/aegis/ensaios-diagnostico.tsv}
MIN=${MIN:-60}
PIHOLE=${PIHOLE:-pihole-pihole-1}
D=(docker --host=unix:///var/run/docker.sock)
[[ $EUID == 0 ]] || { echo 'Executa com sudo.'; exit 1; }
site() { "${D[@]}" ps --format '{{.Names}}' | grep -E '^rafael-vale-portfolio-portfolio' || true; }
SITE=$(site)
[[ $(wc -w <<<"$SITE") == 1 ]] || { echo 'Não encontrei um único container do portfólio. Nada foi alterado.'; exit 1; }
"${D[@]}" inspect "$PIHOLE" >/dev/null
systemctl is-active --quiet aegis-nexus.timer || { echo 'O coletor Nexus não está ativo. Nada foi alterado.'; exit 1; }

later() { # nome, minutos, comando
  systemd-run --quiet --collect --unit="aegis-reposicao-$1" --on-active="$(( $2 * MIN ))s" "${@:3}"
}
restore() {
  "${D[@]}" start "$SITE" >/dev/null || true
  "${D[@]}" exec "$PIHOLE" pihole enable >/dev/null || true
  systemctl start aegis-nexus.timer || true
  systemctl stop aegis-reposicao-{site,filtro,rede}.timer 2>/dev/null || true
}
trap restore EXIT
trap 'exit 1' INT TERM HUP
cut_site() { later site 16 "${D[@]}" start "$SITE"; "${D[@]}" stop -t 20 "$SITE" >/dev/null; }
cut_filter() { later filtro 16 "${D[@]}" exec "$PIHOLE" pihole enable; "${D[@]}" exec "$PIHOLE" pihole disable "$(( 16 * MIN ))s" >/dev/null; }
cut_network() { later rede 22 systemctl start aegis-nexus.timer; systemctl stop aegis-nexus.timer; }
trial() { # nome, minutos, falhas
  local from to
  echo "$(date +%H:%M) · $1 durante $2 min"
  from=$(date +%s)
  for cut in "${@:3}"; do "$cut"; done
  sleep $(( $2 * MIN ))
  restore
  to=$(date +%s)
  printf '%s\t%s\t%s\n' "$1" "$from" "$to" >>"$LOG"
  echo "$(date +%H:%M) · reposto"
}
pause() { sleep $(( 12 * MIN )); }

case "${1:-}" in
filtro) trial filtro 6 cut_filter;;
site) trial site 14 cut_site;;
rede) trial rede 20 cut_network;;
sobreposto) trial sobreposto 14 cut_site cut_filter;;
todos)
  trial filtro 6 cut_filter; pause
  trial site 14 cut_site; pause
  trial rede 20 cut_network; pause
  trial sobreposto 14 cut_site cut_filter
  echo 'Ensaio terminado.';;
repor) echo 'Tudo reposto.';;
*) trap - EXIT; echo 'filtro | site | rede | sobreposto | todos | repor'; exit 2;;
esac
