#!/usr/bin/env bash
# Immich privado. verificar | instalar | backup [PASTA] | publicar | despublicar | parar | arrancar | estado
set -Eeuo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")"
H=/home/aegis/aegis/immich
PORT=8454
[[ $(id -un) == aegis ]] || { echo 'Corre com o utilizador aegis, sem sudo.'; exit 1; }
dc() { sudo docker compose --project-directory "$H" -f "$H/compose.yaml" "$@"; }

check() {
  local bad=0 mem free arch
  mem=$(awk '/MemAvailable/{print int($2/1048576)}' /proc/meminfo); free=$(df --output=avail -BG "$HOME" | tail -1 | tr -dc 0-9); arch=$(uname -m)
  say() { if eval "$2"; then echo "OK     $1"; else echo "FALTA  $1"; bad=1; fi; }
  say "Memória disponível: $mem GiB, precisa de 3" "(( mem >= 3 ))"
  say "Disco livre: $free GiB, precisa de 80" "(( free >= 80 ))"
  say "Processador $arch" "[[ $arch == x86_64 || $arch == aarch64 ]]"
  say 'Porta 2283 livre ou já do Immich' "[[ -f $H/compose.yaml ]] || ! ss -ltnH 'sport = :2283' | grep -q ."
  say 'restic instalado' 'command -v restic >/dev/null || sudo test -x /usr/local/bin/restic'
  say 'Tailscale ligado' 'tailscale status >/dev/null 2>&1'
  if grep -qw sse4_2 /proc/cpuinfo && grep -qw popcnt /proc/cpuinfo; then echo 'NOTA   O processador suporta o reconhecimento, se um dia houver mais memória'; else echo 'NOTA   Sem suporte para o reconhecimento de caras e objetos'; fi
  return $bad
}

wait_up() {
  echo 'À espera do Immich. O primeiro arranque pode demorar uns minutos.'
  for _ in $(seq 90); do
    curl -fsS --max-time 4 http://127.0.0.1:2283/api/server/ping 2>/dev/null | grep -q pong && { echo 'O Immich responde.'; return 0; }
    sleep 4
  done
  dc ps; dc logs --tail 30 server; echo 'Não respondeu em 6 minutos.'; return 1
}

case "${1:-}" in
verificar) sudo -v; check;;
instalar)
  sudo -v; check || { echo 'Nada foi alterado.'; exit 1; }
  install -d -m 700 "$H"
  install -m 600 compose.yaml "$H/compose.yaml"
  if [[ ! -s $H/.env ]]; then printf 'DB_PASSWORD=%s\nML=false\n' "$(openssl rand -hex 24)" >"$H/.env"; fi
  dc config -q
  # Uma imagem de cada vez: o registo do GitHub recusa muitos pedidos em simultâneo.
  for try in 1 2 3; do dc --parallel 1 pull && break; (( try < 3 )) || { echo 'As imagens não chegaram. Nada foi arrancado. Repete daqui a uns minutos.'; exit 1; }; sleep 20; done
  dc up -d
  wait_up
  echo 'Segue-se: bash install.sh backup, e só depois bash install.sh publicar'
  ;;
backup)
  sudo -v; [[ -f $H/compose.yaml ]] || { echo 'Instala primeiro o Immich.'; exit 1; }
  R=${2:-/var/lib/aegis-immich/restic}
  [[ $R == /* && $R != *[\"\\]* ]] || { echo 'Indica uma pasta absoluta.'; exit 2; }
  if [[ $(sudo stat -c %d "$(dirname "$R")" 2>/dev/null || stat -c %d /) == $(stat -c %d "$H") ]]; then
    echo 'ATENÇÃO: a cópia fica no mesmo disco. Protege de apagares por engano, não de uma avaria. Mantém os originais no telemóvel até haver outro disco.'
  fi
  sudo install -d -o root -g root -m 700 /etc/aegis-recovery /var/lib/aegis-immich /usr/local/lib/aegis-immich
  if ! sudo test -s /etc/aegis-recovery/immich.key; then
    openssl rand -hex 32 | sudo tee /etc/aegis-recovery/immich.key >/dev/null; sudo chmod 600 /etc/aegis-recovery/immich.key
    echo 'Criei uma chave de recuperação nova. Guarda-a fora do servidor, sem a colar no chat:  sudo cat /etc/aegis-recovery/immich.key'
  fi
  printf '{"repositorio": "%s"}\n' "$R" | sudo tee /etc/aegis-recovery/immich.json >/dev/null
  sudo install -o root -g root -m 644 backup.py /usr/local/lib/aegis-immich/backup.py
  sudo install -o root -g root -m 644 aegis-immich-backup.{service,timer} /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl start aegis-immich-backup.service || { sudo journalctl -u aegis-immich-backup -n 15 --no-pager; exit 1; }
  sudo python3 -I -B /usr/local/lib/aegis-immich/backup.py ensaiar
  sudo systemctl enable --now aegis-immich-backup.timer
  ;;
publicar)
  # O primeiro a entrar fica administrador: cria a conta pelo túnel antes de abrir à tailnet.
  curl -fsS --max-time 5 http://127.0.0.1:2283/api/server/config | grep -q '"isInitialized":true' || {
    echo 'Cria primeiro a tua conta de administrador. No PC:'; echo '  ssh -L 2283:127.0.0.1:2283 aegis@aegis-server'; echo 'Abre http://localhost:2283 e repete este comando.'; exit 1; }
  sudo tailscale serve status 2>/dev/null | grep -q ":$PORT" && ! sudo tailscale serve status | grep -A3 ":$PORT" | grep -q 2283 && { echo "A porta $PORT já serve outra coisa."; exit 1; }
  sudo tailscale serve --bg --https=$PORT http://127.0.0.1:2283
  sudo tailscale serve status
  ;;
despublicar) sudo tailscale serve --https=$PORT off;;
parar) dc stop;;
arrancar) dc up -d; wait_up;;
estado) dc ps; sudo python3 -I -B /usr/local/lib/aegis-immich/backup.py estado 2>/dev/null || echo 'Backup por instalar.';;
*) echo 'verificar | instalar | backup [PASTA] | publicar | despublicar | parar | arrancar | estado'; exit 2;;
esac
