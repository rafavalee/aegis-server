#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd "$(dirname "$0")"
A=aegis-atmosphere
D=/etc/$A
B=$A-mqtt
P=/usr/local/lib/$A.py
L=/etc/mosquitto/atmosphere/acl
[[ $EUID == 0 && -f $D/managed134 && -f $P && -f $L ]]
exec 9>/run/aegis-atmosphere.lock
flock -n 9
active=$1
[[ $active =~ ^[a-f0-9]{64}$ ]]
R=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/reports"}}{{.Source}}{{end}}{{end}}' "$active")
[[ -d $R && $R != / && $R != /etc && $R == /* ]]
python3 -I -c 'import ast,sys;ast.parse(open("collector.py").read());import paho.mqtt.client'
if ! cmp -s "$P" collector.py; then
 [[ $(sha256sum "$P"|cut -d' ' -f1) == 2dcba2955aa834932f4ee195bccd8554c9429b94cf87beb313c45d18d724223c ]] || { echo "Coletor diferente da V13.4. Sem alterações."; exit 1; }
fi
if ! cmp -s "$L" acl; then
 [[ $(sha256sum "$L"|cut -d' ' -f1) == 326e8dc411e9ff6da9eb1aa4ed8a86c84482aea401de61afaded69bf35c4012d ]] || { echo "ACL personalizada. Sem alterações."; exit 1; }
fi
bk=$(mktemp -d "$D/private/pre138.XXXXXXXX")
cp -p "$P" "$bk/collector.py"
cp -p "$L" "$bk/acl"
echo "Cópia privada do coletor e ACL em $bk"
if [[ ! -s $D/control ]]; then
 openssl rand -hex 32 >"$bk/key"
 install -g aegis-atmo -m640 "$bk/key" "$D/control"
fi
python3 -I - "$R" "$D/control" <<'PY'
import os,sys,pathlib,tempfile
p=pathlib.Path(sys.argv[1])/'.atmosphere-control'
key=pathlib.Path(sys.argv[2]).read_bytes()
if p.is_symlink() or (p.exists() and p.read_bytes()!=key):sys.exit('Conflito no destino do token')
with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as t:
 t.write(key)
 os.fchown(t.fileno(),1000,1000)
os.replace(t.name,p)
PY
docker exec --user 1000 "$active" test -r /reports/.atmosphere-control
restore(){
 trap - ERR
 echo 'A restaurar o coletor e a ACL anteriores.'
 cp -p "$bk/collector.py" "$P"
 cp -p "$bk/acl" "$L"
 systemctl restart "$B" "$A"
 exit 1
}
trap restore ERR
install -m640 -g mosquitto acl "$L"
install -m644 collector.py "$P"
systemctl restart "$B" "$A"
for n in {1..40}; do
 if curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8123/device >/dev/null && curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8123/status | python3 -c 'import json,sys;sys.exit(not json.load(sys.stdin)["subscribed"])' 2>/dev/null; then
 echo 'Coletor e MQTT V13.8 prontos'; exit 0
 fi
 sleep 1
done
restore
