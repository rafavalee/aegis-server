#!/usr/bin/env bash
# Restauro da base da Chérie numa máquina virtual, só com a cópia que está no PC.
# Uso: bash cherie-vm.sh ~/cherie-latest.tar.gz        Pede a palavra-passe de recuperação da Chérie.
set -euo pipefail
umask 077
A=$(readlink -f "${1:-/nao/existe}"); [[ -f $A ]] || { echo 'Indica o ficheiro cherie-latest.tar.gz'; exit 2; }
sudo -v
# A máquina virtual tem o mesmo nome do servidor. Estes sinais só existem na produção.
if sudo test -e /etc/aegis-recovery || sudo docker ps -a --format '{{.Names}}' | grep -q '^cherie-'; then echo 'PAROU: isto parece o servidor de produção.'; exit 1; fi
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then echo 'PAROU: a máquina de ensaio não pode estar na tailnet.'; exit 1; fi
T0=$SECONDS; W=~/ensaio-cherie
[[ ! -e $W ]] || { echo "Já existe $W de um ensaio anterior. Muda-lhe o nome antes de repetir."; exit 1; }
mkdir "$W"; cd "$W"
tar -xzf "$A"
restic -r restic check --read-data
restic -r restic restore latest --tag cherie-full --target reposto
cd "$(dirname "$(find reposto -name SHA256SUMS | head -1)")"
sha256sum -c SHA256SUMS
R=$SECONDS; echo "Cópia aberta e verificada em $((R-T0)) s"
IMG=$(awk '$1=="/cherie-studio-dev-db-1"{print $2}' deployment.txt); [[ $IMG == postgres:* || $IMG == docker.io/library/postgres:* ]] || { echo "Imagem inesperada: $IMG"; exit 1; }
sudo docker pull -q "$IMG"
N=ensaio-cherie-db
trap 'sudo docker rm -f "$N" >/dev/null 2>&1 || true' EXIT
sudo docker run -d --name "$N" --network none -e POSTGRES_USER=restore_admin -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" "$IMG" >/dev/null
ok=0; for _ in $(seq 60); do if sudo docker exec "$N" pg_isready -q -h 127.0.0.1 -U restore_admin -d postgres; then ok=1; break; fi; sleep 1; done
(( ok )) || { echo 'A base de ensaio não arrancou.'; exit 1; }
sudo docker exec -i "$N" psql -X -q -v ON_ERROR_STOP=1 -U restore_admin -d postgres <roles.sql
sudo docker exec -i "$N" sh -c 'umask 077; cat >/tmp/db; pg_restore --exit-on-error --create -U restore_admin -d postgres /tmp/db' <database.dump
sql() { sudo docker exec -i "$N" psql -X -qAt -v ON_ERROR_STOP=1 -U restore_admin -d cherie -c "$1"; }
for t in Customer Product PrivatePhoto; do printf '%-14s %s linhas\n' "$t" "$(sql "SELECT count(*) FROM public.\"$t\"")"; done
[[ $(sql "SET ROLE cherie_catalog_reader; SELECT has_table_privilege('cherie_catalog_reader','public.\"Customer\"','SELECT')") == f ]] || { echo 'FALHOU: o catálogo consegue ler clientes.'; exit 1; }
echo 'O catálogo continua sem ler clientes.'
echo "RESTAURO DA BASE CONCLUÍDO em $((SECONDS-T0)) s, a contar da cópia. Idade da cópia:"
restic -r "$W/restic" snapshots --latest 1 --tag cherie-full | sed -n 3p
echo "Compara as linhas com a produção. No fim, apaga a máquina virtual: tem dados de clientes em $W."
