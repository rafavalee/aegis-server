#!/usr/bin/env bash
# Serviços de base num servidor novo. docker | pihole IP | nextcloud | portainer | nextcloud-backup | pihole-boot IP
# Cada um recusa continuar se já existir. Nada aqui substitui nem apaga uma instalação.
set -euo pipefail
HERE=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
die() { echo "PAROU: $*" >&2; exit 1; }
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || die 'Corre com o utilizador aegis, sem sudo.'
d() { sudo docker "$@"; }
address() { [[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && ip -o -4 address show | grep -Fq " inet $1/" || die "O endereço $1 não é deste servidor."; }
fresh() { ! d ps -a --format '{{.Names}}' | grep -q "^$1-" || die "Já existem containers $1. Nada foi alterado."; }
place() { # Uma pasta por serviço, com o Compose do repositório.
  F=$HOME/aegis/$1; [[ ! -e $F/compose.yaml ]] || die "Já existe $F/compose.yaml. Nada foi alterado."
  install -d -m 700 "$F"; install -m 600 "$HERE/$1/compose.yaml" "$F/compose.yaml"
}
up() { d compose -p "$1" --project-directory "$F" -f "$F/compose.yaml" up -d; }
sudo -v
case "${1:-}" in
docker)
  ! command -v docker >/dev/null || die 'O Docker já está instalado.'
  # shellcheck disable=SC1091
  . /etc/os-release; [[ $ID == debian ]] || die 'Só para Debian. Segue docs.docker.com/engine/install'
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $VERSION_CODENAME stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  sudo docker run --rm hello-world | grep -m1 Hello;;
pihole)
  IP=${2:?Indica o IP deste servidor}; address "$IP"; fresh pihole
  ! ss -lnuH "sport = :53" | grep -Fq "$IP:53" || die "A porta 53 de $IP já está ocupada."
  place pihole; sed -i "s/192\.0\.2\.108/$IP/" "$F/compose.yaml"; up pihole
  echo 'Escolhe a palavra-passe de administração do Pi-hole. Vazia deixa-o sem palavra-passe.'
  d exec -it pihole-pihole-1 pihole setpassword;;
portainer) fresh portainer; place portainer; up portainer; echo 'Abre https://localhost:9443 pelo túnel SSH nos próximos minutos e cria a conta.';;
nextcloud)
  fresh nextcloud; place nextcloud
  # As palavras-passe nascem aqui e só existem neste ficheiro. Entram na cópia de segurança do servidor.
  (umask 077; printf 'DB_ROOT_PASSWORD=%s\nDB_PASSWORD=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" >"$F/.env")
  up nextcloud
  echo 'Abre http://localhost:8080 pelo túnel SSH e cria a conta de administrador.';;
nextcloud-backup)
  S=$HERE/host/usr/local/sbin/aegis-nextcloud-backup
  [[ ! -e /usr/local/sbin/aegis-nextcloud-backup ]] || die 'Já está instalado.'
  # O instalador confirma uma cópia existente. Num servidor novo, faz-se primeiro a primeira.
  sudo bash "$S" auto; sudo bash "$S" install;;
pihole-boot)
  IP=${2:?Indica o IP deste servidor}; address "$IP"; U=/etc/systemd/system/aegis-pihole-boot.service
  sudo test ! -e "$U" || die 'Já está instalado.'
  CARD=$(ip -o -4 address show | awk -v a="$IP/" 'index($4,a)==1{print $2; exit}'); [[ $CARD =~ ^[a-zA-Z0-9._-]+$ ]] || die 'Não encontrei a placa de rede.'
  sed "s/wlp3s0/$CARD/; s/192\.0\.2\.108/$IP/" "$HERE/systemd/aegis-pihole-boot.service" | sudo tee "$U" >/dev/null
  sudo systemctl daemon-reload; sudo systemctl enable aegis-pihole-boot.service;;
*) sed -n 2p "$0"; exit 2;;
esac
