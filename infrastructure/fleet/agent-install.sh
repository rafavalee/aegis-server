#!/usr/bin/env bash
# Na máquina nova: sudo bash agent-install.sh 'CHAVE PÚBLICA' | sudo bash agent-install.sh remover
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
(( EUID == 0 )) || { echo 'Corre com sudo.'; exit 1; }
if [[ ${1:-} == remover ]]; then
  userdel aegis-agent 2>/dev/null || true
  rm -f /usr/local/lib/aegis-agent.py /var/lib/aegis-agent/.ssh/authorized_keys
  echo 'Agente retirado.'; exit
fi
[[ ${1:-} =~ ^ssh-ed25519\ [A-Za-z0-9+/=]{68}(\ [A-Za-z0-9@._-]+)?$ ]] || { echo 'Indica a chave pública que o servidor central mostrou, entre plicas.'; exit 2; }
[[ -x /usr/bin/python3 ]] || { echo 'Falta o python3.'; exit 1; }
id aegis-agent >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/aegis-agent --shell /bin/sh aegis-agent
# Sem palavra-passe possível, mas com a conta ativa para a chave ser aceite.
usermod -p '*' aegis-agent
install -o root -g root -m 644 agent.py /usr/local/lib/aegis-agent.py
install -d -o root -g aegis-agent -m 750 /var/lib/aegis-agent /var/lib/aegis-agent/.ssh
# Esta chave só consegue correr o agente: sem terminal, sem túneis e sem outros comandos.
printf 'restrict,command="/usr/bin/python3 -I -B /usr/local/lib/aegis-agent.py" %s\n' "$1" >/var/lib/aegis-agent/.ssh/authorized_keys
chown root:aegis-agent /var/lib/aegis-agent/.ssh/authorized_keys; chmod 640 /var/lib/aegis-agent/.ssh/authorized_keys
su aegis-agent -c '/usr/bin/python3 -I -B /usr/local/lib/aegis-agent.py' | python3 -I -c 'import json,sys;v=json.load(sys.stdin);print("O agente responde:",v["system"])'
sshd -T 2>/dev/null | grep -Ei '^(allowusers|allowgroups) ' && echo 'ATENÇÃO: o SSH desta máquina limita quem entra. Acrescenta aegis-agent.' || true
echo 'Impressão digital desta máquina, para confirmares no servidor central:'
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
