#!/usr/bin/env bash
# No servidor central. instalar | juntar NOME ENDEREÇO [PORTA] | retirar NOME | ver | desinstalar
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
(( EUID == 0 )) || { echo 'Corre com sudo.'; exit 1; }
E=/etc/aegis-fleet
edit() { python3 -I - "$E/maquinas.json" "$@" <<'PY'
import json,os,sys
path,action,name,*rest=sys.argv[1:]
v=[m for m in json.load(open(path)) if m['name']!=name]
if action=='mais':v.append(dict(name=name,address=rest[0],port=int(rest[1])))
with open(path+'.tmp','w') as f:json.dump(v,f,indent=1)
os.chmod(path+'.tmp',0o600);os.replace(path+'.tmp',path)
PY
}
case "${1:-}" in
instalar)
  [[ -d /var/lib/aegis-shield ]] || { echo 'Falta o inventário do Shield.'; exit 1; }
  install -d -o root -g root -m 700 "$E" /usr/local/lib/aegis-fleet
  [[ -s $E/chave ]] || ssh-keygen -q -t ed25519 -N '' -C aegis-fleet -f "$E/chave"
  [[ -e $E/maquinas.json ]] || { echo '[]' >"$E/maquinas.json"; chmod 600 "$E/maquinas.json"; }
  touch "$E/conhecidas"
  install -o root -g root -m 644 collect.py /usr/local/lib/aegis-fleet/collect.py
  install -o root -g root -m 644 aegis-fleet.{service,timer} /etc/systemd/system/
  systemctl daemon-reload; systemctl enable --now aegis-fleet.timer; systemctl start aegis-fleet.service
  echo 'Na máquina nova, com a pasta infrastructure/fleet:'; echo "  sudo bash agent-install.sh '$(cat "$E/chave.pub")'"
  ;;
juntar)
  N=${2:-}; A=${3:-}; P=${4:-22}
  [[ $N =~ ^[a-z][a-z0-9-]{0,30}$ && $A =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && $P =~ ^[0-9]{1,5}$ ]] || { echo 'juntar NOME ENDEREÇO [PORTA]'; exit 2; }
  K=$(ssh-keyscan -T 8 -p "$P" -t ed25519 "$A" 2>/dev/null | grep -v '^#' || true); [[ -n $K ]] || { echo 'A máquina não respondeu.'; exit 1; }
  echo 'Compara com a impressão digital que a máquina mostrou:'; ssh-keygen -lf - <<<"$K"
  read -rp 'É igual? Escreve sim: ' R; [[ $R == sim ]] || { echo 'Nada foi alterado.'; exit 1; }
  grep -qxF "$K" "$E/conhecidas" || echo "$K" >>"$E/conhecidas"
  edit mais "$N" "$A" "$P"; systemctl start aegis-fleet.service; journalctl -u aegis-fleet -n 2 --no-pager -o cat
  ;;
retirar) [[ -n ${2:-} ]] || { echo 'retirar NOME'; exit 2; }; edit menos "$2"; systemctl start aegis-fleet.service; echo 'Na máquina: sudo bash agent-install.sh remover';;
ver) cat "$E/maquinas.json"; echo; python3 -I -c 'import json;[print(m["name"],m["error"] or "responde") for m in json.load(open("/var/lib/aegis-shield/frota.json"))["machines"]]';;
desinstalar)
  systemctl disable --now aegis-fleet.timer 2>/dev/null || true
  rm -f /etc/systemd/system/aegis-fleet.service /etc/systemd/system/aegis-fleet.timer /usr/local/lib/aegis-fleet/collect.py /var/lib/aegis-shield/frota.json
  systemctl daemon-reload; echo 'Retirado. A chave e a lista ficam em /etc/aegis-fleet.';;
*) echo 'instalar | juntar NOME ENDEREÇO [PORTA] | retirar NOME | ver | desinstalar'; exit 2;;
esac
