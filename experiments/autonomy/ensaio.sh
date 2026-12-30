#!/usr/bin/env bash
# Ensaio completo da recuperação controlada: falha real, deteção, proposta, a tua aprovação e confirmação.
# O portfólio fica fora do ar cerca de 20 minutos. A reposição fica agendada no systemd antes da falha.
# Uso: sudo bash ensaio.sh          sudo bash ensaio.sh repor
set -euo pipefail
LOG=${LOG:-/home/aegis/aegis/ensaios-diagnostico.tsv}
OUT=${OUT:-/home/aegis/aegis/ensaios-autonomy.tsv}
STEP=${STEP:-20}
WAIT=${WAIT:-105}
DIR=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
D=(docker --host=unix:///var/run/docker.sock)
UNIT=aegis-reposicao-autonomy
(( EUID == 0 )) || { echo 'Corre com sudo.'; exit 1; }
[[ ${1:-} == '' || ${1:-} == repor ]] || { echo 'Uso: sudo bash ensaio.sh [repor]'; exit 2; }
SITE=$("${D[@]}" ps -a --format '{{.Names}}' | grep -E '^rafael-vale-portfolio-portfolio' || true)
[[ $(wc -w <<<"$SITE") == 1 ]] || { echo 'Não encontrei um único container do portfólio. Nada foi alterado.'; exit 1; }
running() { [[ $("${D[@]}" inspect -f '{{.State.Running}}' "$SITE") == true ]]; }
restore() {
  running || "${D[@]}" start "$SITE" >/dev/null || true
  systemctl stop "$UNIT.timer" 2>/dev/null || true
  [[ ! -f /etc/aegis-autonomy/permitido.json ]] || bash "$DIR/infrastructure/autonomy/install.sh" desligar
  if running; then echo 'O portfólio está a correr.'; else echo "ATENÇÃO: corre já  sudo docker start $SITE"; fi
}
if [[ ${1:-} == repor ]]; then restore; exit 0; fi
running || { echo 'O portfólio já está parado. Nada foi alterado.'; exit 1; }
[[ -t 0 || ${TESTE:-} == 1 ]] || { echo 'Precisa de um terminal, para aprovares.'; exit 1; }

bash "$DIR/infrastructure/autonomy/install.sh" instalar
bash "$DIR/infrastructure/autonomy/install.sh" autorizar site "$SITE"
now=$(aegis-agir)
if grep -q '^Proposta' <<<"$now"; then echo "$now"; echo 'Já há uma proposta aberta. Resolve-a primeiro.'; bash "$DIR/infrastructure/autonomy/install.sh" desligar; exit 1; fi
trap restore EXIT
trap 'exit 1' INT TERM HUP
systemd-run --quiet --collect --unit="$UNIT" --on-active=45min "${D[@]}" start "$SITE"
"${D[@]}" stop -t 20 "$SITE" >/dev/null
T0=$(date +%s)
echo "$(date +%H:%M) · portfólio parado de propósito. Volta sozinho às $(date -d "@$((T0+2700))" +%H:%M), aconteça o que acontecer."
echo 'À espera da proposta. Costuma demorar 15 a 20 minutos. Vai receber um aviso no Telegram.'
found=
for (( i=0; i<WAIT; i++ )); do
  if aegis-agir 2>/dev/null | grep -q '^Proposta site:'; then found=1; break; fi
  sleep "$STEP"
done
[[ $found ]] || { echo 'Não houve proposta a tempo. Este também é um resultado: envia este texto.'; aegis-agir || true; exit 1; }
T1=$(date +%s)
printf '\a%s · proposta ao fim de %d min. Agora decides tu.\n\n' "$(date +%H:%M)" $(( (T1-T0)/60 ))
aegis-agir executar site || { echo 'A recuperação não foi feita ou não resultou.'; exit 1; }
running || { echo 'Não foi aprovada. Vou repor o portfólio.'; exit 1; }
T2=$(date +%s)
for (( i=0; i<WAIT; i++ )); do aegis-agir 2>/dev/null | grep -q '^Proposta site:' || break; sleep "$STEP"; done
T3=$(date +%s)
printf 'site\t%s\t%s\n' "$T0" "$T2" >>"$LOG"
[[ -f $OUT ]] || printf 'falha\tproposta\trecuperado\tencerrado\n' >"$OUT"
printf '%s\t%s\t%s\t%s\n' "$T0" "$T1" "$T2" "$T3" >>"$OUT"
chown aegis:aegis "$LOG" "$OUT" 2>/dev/null || true
echo
echo "RESULTADO"
echo "  Falha até proposta       $(( T1-T0 )) s"
echo "  Proposta até recuperado  $(( T2-T1 )) s, com a tua decisão incluída"
echo "  Fecho do incidente       $(( T3-T2 )) s depois"
echo "  Site fora do ar          $(( T2-T0 )) s"
aegis-agir registo
