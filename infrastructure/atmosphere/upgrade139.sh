#!/bin/bash
# Atualiza só o coletor Atmosphere de V13.8 para V13.9. Não mexe em MQTT, ACL nem firmware.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd "$(dirname "$0")"
D=/etc/aegis-atmosphere
P=/usr/local/lib/aegis-atmosphere.py
S=/var/lib/aegis-atmosphere/settings.json
OLD=d5535d757236edb68cca8c68955879b2c2ba7eb54d61937d01870c13fc8bc170
[[ $EUID == 0 && -f $P && -d $D/private ]] || { echo "Executa com sudo no servidor preparado."; exit 1; }
exec 9>/run/aegis-atmosphere.lock
flock -n 9
python3 -I -c 'import ast;ast.parse(open("collector.py").read());import paho.mqtt.client'
cmp -s "$P" collector.py && { echo "Coletor já atualizado."; exit 0; }
[[ $(sha256sum "$P"|cut -d' ' -f1) == "$OLD" ]] || { echo "Coletor diferente da V13.8. Sem alterações."; exit 1; }
bk=$(mktemp -d "$D/private/pre139.XXXXXXXX")
cp -p "$P" "$bk/collector.py"
[[ ! -f $S ]] || cp -p "$S" "$bk/settings.json"
echo "Cópia privada em $bk"
restore(){
 trap - ERR
 echo 'A restaurar o coletor anterior.'
 cp -p "$bk/collector.py" "$P"
 systemctl restart aegis-atmosphere
 exit 1
}
trap restore ERR
install -m644 collector.py "$P"
systemctl restart aegis-atmosphere
for n in {1..40}; do
 if curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8123/device >/dev/null && curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8123/status | python3 -c 'import json,sys;sys.exit(not json.load(sys.stdin)["subscribed"])' 2>/dev/null; then
  echo 'Coletor V13.9 pronto'; exit 0
 fi
 sleep 1
done
restore
