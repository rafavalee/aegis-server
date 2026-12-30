#!/usr/bin/env bash
# Liga o UFW sem risco de perder o SSH: se não confirmares em 3 minutos, desliga-se sozinho.
# Uso, com sudo: firewall.sh ver | ligar | confirmar | desligar
set -euo pipefail
FUSE=aegis-firewall-rede
[[ $EUID == 0 ]] || { echo 'Executa com sudo.'; exit 1; }
command -v ufw >/dev/null || { echo 'O UFW não está instalado: sudo apt install ufw'; exit 1; }
active() { LC_ALL=C ufw status | grep -q '^Status: active'; }
lan() {
  local dev
  dev=$(ip -4 route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -1)
  ip -4 route show dev "$dev" scope link | grep -oE '^(10|172|192)\.[0-9.]+/[0-9]+' | head -1
}
case "${1:-ver}" in
ver) LC_ALL=C ufw status verbose;;
ligar)
  active && { echo 'O UFW já está ativo. Sem alterações.'; exit 0; }
  NET=$(lan)
  [[ $NET =~ ^[0-9.]+/[0-9]+$ ]] || { echo 'Não reconheci a rede de casa. Sem alterações.'; exit 1; }
  echo "Rede de casa: $NET"
  systemctl stop "$FUSE.timer" 2>/dev/null || true
  # Primeiro a segurança: a reversão fica agendada antes de qualquer mudança.
  systemd-run --quiet --collect --unit="$FUSE" --on-active=180s "$(command -v ufw)" --force disable
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow from "$NET" to any port 22 proto tcp comment 'SSH em casa' >/dev/null
  ufw allow from "$NET" to any port 53 comment 'Pi-hole em casa' >/dev/null
  ufw allow from "$NET" to any port 8883 proto tcp comment 'ESP32' >/dev/null
  ip link show tailscale0 >/dev/null 2>&1 && ufw allow in on tailscale0 comment 'Tailscale' >/dev/null
  ufw --force enable
  echo 'Ligado. Abre AGORA outra janela e entra por SSH.'
  echo 'Se entrares: sudo bash firewall.sh confirmar. Se não fizeres nada, desliga-se em 3 minutos.'
  ;;
confirmar)
  active || { echo 'O UFW não está ativo.'; exit 1; }
  systemctl stop "$FUSE.timer" 2>/dev/null || true
  echo 'Confirmado. O UFW fica ligado, também depois de reiniciar.'
  ;;
desligar) systemctl stop "$FUSE.timer" 2>/dev/null || true; ufw --force disable;;
*) echo 'ver | ligar | confirmar | desligar'; exit 2;;
esac
