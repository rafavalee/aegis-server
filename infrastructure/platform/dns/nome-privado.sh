#!/usr/bin/env bash
# O servidor passa a reconhecer o seu próprio nome da tailnet. ver | instalar | retirar
# Só acrescenta uma linha marcada a /etc/hosts. Não muda o DNS, a rede, o Tailscale nem o SSH.
set -euo pipefail
FILE=${FILE:-/etc/hosts}
MARK='# AEGIS nome privado'
[[ ${1:-ver} =~ ^(ver|instalar|retirar)$ ]] || { echo 'ver | instalar | retirar'; exit 2; }
sudo -v
read -r NAME IP < <(tailscale status --json | python3 -I -c '
import json, re, sys
s = json.load(sys.stdin)["Self"]
name, ip = s["DNSName"].rstrip("."), next(i for i in s["TailscaleIPs"] if "." in i)
if re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", name) and re.fullmatch(r"100(\.\d{1,3}){3}", ip): print(name, ip)') || true
[[ -n ${NAME:-} && -n ${IP:-} ]] || { echo 'O Tailscale não disse o nome e o endereço deste servidor. Nada foi alterado.'; exit 1; }
without() { grep -vF "$MARK" "$FILE" || true; }
write() { # Escreve no mesmo ficheiro, depois de guardar uma cópia, e nunca deixa o ficheiro vazio.
  local text=$1
  [[ $text == *localhost* ]] || { echo 'O ficheiro ficaria sem localhost. Nada foi alterado.'; exit 1; }
  sudo cp -p "$FILE" "$FILE.aegis"
  printf '%s\n' "$text" | sudo tee "$FILE" >/dev/null
}
case ${1:-ver} in
ver)
  if grep -qF "$IP $NAME $MARK" "$FILE"; then echo 'OK     O servidor conhece o seu nome privado.'
  elif getent hosts "$NAME" >/dev/null; then echo 'OK     O nome privado já resolve por outra via.'
  else echo 'FALTA  O servidor não resolve o seu nome privado. Corre: bash nome-privado.sh instalar'; fi;;
instalar)
  if grep -vF "$MARK" "$FILE" | grep -qwF "$NAME"; then echo 'Já existe uma linha tua com este nome. Nada foi alterado.'; exit 0; fi
  write "$(without)
$IP $NAME $MARK"
  if [[ $(getent hosts "$NAME" | awk '{print $1; exit}') == "$IP" || $FILE != /etc/hosts ]]; then echo 'INSTALADO. O nome privado resolve no próprio servidor.'
  else sudo cp -p "$FILE.aegis" "$FILE"; echo 'O nome não resolveu. Voltei atrás.'; exit 1; fi;;
retirar) write "$(without)"; echo 'Retirado.';;
esac
