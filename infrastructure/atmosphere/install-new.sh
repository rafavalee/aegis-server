#!/usr/bin/env bash
# Atmosphere num servidor novo, com certificados e credenciais novos. Recusa mexer numa instalação existente.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd "$(dirname "$0")"
D=/etc/aegis-atmosphere
M=/etc/mosquitto/atmosphere
P=/usr/local/lib/aegis-atmosphere.py
R=/home/aegis/aegis/telemetry
ip=${1:-}
[[ $EUID == 0 && -n $ip ]] || { echo 'Uso: sudo bash install-new.sh IP_DO_SERVIDOR'; exit 2; }
for x in "$D" "$M" "$P" /etc/systemd/system/aegis-atmosphere{,-mqtt}.service "$R/.atmosphere-control"; do
  [[ ! -e $x ]] || { echo "Já existe $x. Sem alterações."; exit 1; }
done
for c in openssl mosquitto mosquitto_passwd; do command -v $c >/dev/null || { echo 'Instala primeiro: sudo apt install mosquitto openssl python3-paho-mqtt'; exit 1; }; done
python3 -I -c 'import paho.mqtt.client' || { echo 'Instala primeiro: sudo apt install python3-paho-mqtt'; exit 1; }
[[ -d $R ]] || { echo 'Corre primeiro aegis init.'; exit 1; }
ip -o -4 addr show | grep -Fq " $ip/" || { echo "Este servidor não tem o endereço $ip."; exit 1; }
work=$(mktemp -d)
python3 -I provision.py "$ip" "$work/new"
undo() {
  trap - ERR
  systemctl disable --now aegis-atmosphere aegis-atmosphere-mqtt 2>/dev/null || true
  rm -f /etc/systemd/system/aegis-atmosphere{,-mqtt}.service "$P" "$R/.atmosphere-control"
  rm -rf -- "$D" "$M" "$work"
  systemctl daemon-reload
  echo 'Falhou. Tudo o que este script criou foi retirado.'
  exit 1
}
trap undo ERR INT TERM
id -u aegis-atmo >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin aegis-atmo
install -d -o root -g aegis-atmo -m 750 "$D"
install -d -o root -g root -m 700 "$D/private"
install -d -o root -g mosquitto -m 750 "$M"
(cd "$work/new"
 install -o root -g root -m 600 ca.key ca.crt server.key server.crt server.csr ext passwd device reader secrets.h "$D/private/"
 install -o root -g aegis-atmo -m 640 ca.crt reader control "$D/"
 install -o root -g mosquitto -m 640 server.key server.crt passwd acl mosquitto.conf "$M/"
 install -o root -g root -m 644 collector.py "$P"
 install -o 1000 -g 1000 -m 600 control "$R/.atmosphere-control")
install -o root -g root -m 644 aegis-atmosphere{,-mqtt}.service /etc/systemd/system/
# O broker do pacote escuta sem TLS. Não é usado.
systemctl disable --now mosquitto.service 2>/dev/null || true
systemctl daemon-reload
systemctl enable --now aegis-atmosphere-mqtt aegis-atmosphere
ready=
for _ in {1..40}; do
  if curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:8123/status | python3 -c 'import json,sys;sys.exit(not json.load(sys.stdin)["subscribed"])' 2>/dev/null; then ready=1; break; fi
  sleep 1
done
[[ $ready ]] || undo
trap - ERR INT TERM
rm -rf -- "$work"
python3 -I check_mqtt.py
echo 'Broker e coletor prontos. Falta o ESP32:'
echo ' 1. Copia o conteúdo de /etc/aegis-atmosphere/private/secrets.h para a pasta do firmware e preenche o Wi-Fi.'
echo " 2. Confirma o IP $ip em Atmosphere138.ino e envia o firmware por USB."
echo 'O secrets.h tem a palavra-passe do sensor: nunca o ponhas no Git.'
