#!/bin/bash
# Acrescenta o estado em falta ao backup diário. Executa uma cópia de imediato.
# Se falhar, retira o que acrescentou e o backup volta ao comportamento anterior.
set -Eeuo pipefail
umask 022
cd "$(dirname "$0")"
L=/usr/local/lib/aegis-infrastructure
U=aegis-infrastructure-backup
C=/etc/systemd/system/$U.service.d/60-state.conf
[[ $EUID == 0 && -f $L/with-debian.py ]] || { echo "Executa com sudo no servidor preparado."; exit 1; }
if [[ -e $C ]]; then
 # Já instalado: só atualiza a lista do que é copiado, guardando a anterior para repor.
 cmp -s export-state.py "$L/export-state.py" && { echo "Já instalado e atualizado."; exit 0; }
 cp -p "$L/export-state.py" "$L/export-state.py.bak"
 install -m644 export-state.py "$L/"
 if systemctl start $U.service; then
  journalctl -u $U.service -n 6 --no-pager
  echo 'Lista do estado atualizada.'
  exit 0
 fi
 mv "$L/export-state.py.bak" "$L/export-state.py"
 journalctl -u $U.service -n 12 --no-pager || true
 echo 'Falhou. Lista anterior reposta.'
 exit 1
fi
systemctl cat $U.service | grep -q with-debian.py || { echo "Unidade diferente do esperado. Sem alterações."; exit 1; }
restore(){
 trap - ERR
 rm -f "$C" "$L/export-state.py" "$L/with-state.py"
 systemctl daemon-reload
 journalctl -u $U.service -n 12 --no-pager || true
 echo 'Falhou. Backup anterior reposto.'
 exit 1
}
trap restore ERR
install -m644 export-state.py with-state.py "$L/"
install -D -m644 60-state.conf "$C"
systemctl daemon-reload
systemctl start $U.service
trap - ERR
journalctl -u $U.service -n 6 --no-pager
echo 'Estado incluído no backup diário.'
