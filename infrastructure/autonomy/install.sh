#!/usr/bin/env bash
# Executor da Autonomy. instalar | autorizar REGRA ALVO | retirar-regra REGRA | desligar
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
(( EUID == 0 )) || { echo 'Corre com sudo.'; exit 1; }
C=/etc/aegis-autonomy/permitido.json
edit() { python3 -I - "$C" "$@" <<'PY'
import json,os,sys
path,action,rule,*target=sys.argv[1:]
v=json.load(open(path))
if action=='mais':v[rule]=sorted({*(v.get(rule,[]) if isinstance(v.get(rule),list) else [v[rule]] if rule in v else []),target[0]}) if rule=='site' else target[0]
else:v.pop(rule,None)
tmp=path+'.tmp'
with open(tmp,'w') as f:json.dump(v,f,indent=1)
os.chmod(tmp,0o600);os.replace(tmp,path)
PY
}
case "${1:-}" in
instalar)
  install -d -o root -g root -m 700 /etc/aegis-autonomy /var/lib/aegis-autonomy
  install -o root -g root -m 755 agir.py /usr/local/sbin/aegis-agir
  # Começa sem autorização nenhuma: instalado, mas sem poder fazer nada.
  [[ -e $C ]] || { echo '{}' >"$C"; chmod 600 "$C"; }
  echo 'Instalado, sem nada autorizado. Exemplo: sudo bash install.sh autorizar site NOME_DO_CONTAINER';;
autorizar)
  [[ $# == 3 ]] || { echo 'autorizar REGRA ALVO'; exit 2; }
  cp -p "$C" "$C.anterior"; edit mais "$2" "$3"
  python3 -I -c 'import importlib.machinery as m,importlib.util as u,sys;l=m.SourceFileLoader("agir","/usr/local/sbin/aegis-agir");s=u.spec_from_loader("agir",l);a=u.module_from_spec(s);sys.dont_write_bytecode=True;l.exec_module(a);print("Autorizado:",a.Executor().allowed())' || { mv "$C.anterior" "$C"; echo 'Recusado. A lista ficou como estava.'; exit 1; }
  ;;
retirar-regra) [[ $# == 2 ]] || { echo 'retirar-regra REGRA'; exit 2; }; edit menos "$2"; cat "$C";;
desligar) echo '{}' >"$C"; echo 'Nada autorizado. O registo fica guardado.';;
*) echo 'instalar | autorizar REGRA ALVO | retirar-regra REGRA | desligar'; exit 2;;
esac
