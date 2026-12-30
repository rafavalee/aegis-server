#!/usr/bin/env bash
# install.sh FICHEIRO.py INTERVALO [rede] [docker] | install.sh remove NOME
set -euo pipefail
cd "$(dirname "$0")"
(( EUID == 0 )) || { echo 'Corre com sudo.'; exit 1; }
if [[ ${1:-} == remove ]]; then
  N=${2:-}
  [[ $N =~ ^[a-z][a-z0-9-]{0,39}$ ]] || { echo 'Nome inválido.'; exit 2; }
  systemctl disable --now "aegis-ext-$N.timer" 2>/dev/null || true
  # Só estes quatro ficheiros. Sem nome, o comando para antes de apagar.
  rm -f "/etc/systemd/system/aegis-ext-${N:?}.service"
  rm -f "/etc/systemd/system/aegis-ext-${N:?}.timer"
  rm -f "/usr/local/lib/aegis-extensions/${N:?}.py"
  rm -f "/var/lib/aegis-shield/extensoes/${N:?}.json"
  systemctl daemon-reload; echo "Extensão $N retirada."; exit
fi
U=/etc/systemd/system; L=/usr/local/lib/aegis-extensions; D=/var/lib/aegis-shield/extensoes
N=$(basename "${1:-x}" .py)
[[ -f ${1:-} && $N =~ ^[a-z][a-z0-9-]{0,39}$ && $N != extension && ${2:-} =~ ^[1-9][0-9]*(min|h|d)$ ]] || { echo 'Uso: install.sh FICHEIRO.py INTERVALO (5min, 1h, 1d) | remove NOME'; exit 2; }
[[ -d /var/lib/aegis-shield ]] || { echo 'Falta /var/lib/aegis-shield. Instala primeiro o inventário Docker.'; exit 1; }
install -d -o root -g root -m 755 "$L"; install -d -o root -g 1000 -m 750 "$D"
install -o root -g root -m 644 extension.py "$1" "$L/"
# Por omissão, sem rede nem Docker. Quem precisar pede-o à vista de quem instala.
NET=true; HIDE='InaccessiblePaths=-/run/docker.sock'
for x in "${@:3}"; do case $x in rede) NET=false;; docker) HIDE='';; *) echo "Opção desconhecida: $x"; exit 2;; esac; done
cat >"$U/aegis-ext-$N.service" <<UNIT
[Unit]
Description=AEGIS extension $N
[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -B $L/$N.py
UMask=0077
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateNetwork=$NET
$HIDE
NoNewPrivileges=true
ReadWritePaths=$D
TimeoutStartSec=120
UNIT
cat >"$U/aegis-ext-$N.timer" <<UNIT
[Unit]
Description=AEGIS extension $N every $2
[Timer]
OnBootSec=2min
OnUnitInactiveSec=$2
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload; systemctl start "aegis-ext-$N.service"; systemctl enable --now "aegis-ext-$N.timer"
test -s "$D/$N.json" && echo "Extensão $N instalada. Vê em Shield, Servidor."
