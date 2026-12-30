#!/usr/bin/env bash
# Administrador da base do Nextcloud só a partir do próprio container. A imagem oficial aceita-o também pela rede dos containers.
# ver | aplicar | repor
# Bloqueia a conta root@'%', sem a apagar. O Nextcloud e as cópias usam outra conta e não param.
set -euo pipefail
[[ $(id -un) == aegis || ${TESTE:-} == 1 ]] || { echo 'Executa como aegis.'; exit 1; }
[[ ${1:-ver} =~ ^(ver|aplicar|repor)$ ]] || { echo 'ver | aplicar | repor'; exit 2; }
DB=${DB:-nextcloud-db-1}
sudo -v
# As palavras-passe ficam dentro do container. Pela ligação local, nunca pela rede.
root() { sudo docker exec -i "$DB" sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb --protocol=socket -uroot -NB' <<<"$1"; }
app() { [[ $(sudo docker exec "$DB" sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" exec mariadb -u"$MARIADB_USER" "$MARIADB_DATABASE" -NBe "SELECT 1"' </dev/null 2>/dev/null) == 1 ]]; }
locked() { [[ $(root "SELECT JSON_VALUE(Priv,'\$.account_locked') FROM mysql.global_priv WHERE User='root' AND Host='%'") == 1 ]]; }
[[ $(root "SELECT current_user()" 2>/dev/null) == root@localhost ]] || { echo 'O administrador local não respondeu. Nada foi alterado.'; exit 1; }
[[ $(root "SELECT count(*) FROM mysql.global_priv WHERE User='root' AND Host='%'") == 1 ]] || { echo 'OK  Não existe administrador com entrada pela rede.'; exit 0; }
case ${1:-ver} in
ver) if locked; then echo "OK     root@% está bloqueada."; else echo "REVER  root@% pode entrar a partir de outro container da mesma rede. Corre: bash base-root.sh aplicar"; fi;;
aplicar)
  app || { echo 'A conta da aplicação não respondeu. Nada foi alterado.'; exit 1; }
  root "ALTER USER 'root'@'%' ACCOUNT LOCK"
  if locked && app && [[ $(root 'SELECT current_user()') == root@localhost ]]; then echo 'BLOQUEADA. A aplicação e o administrador local continuam a entrar.'
  else root "ALTER USER 'root'@'%' ACCOUNT UNLOCK"; echo 'Não ficou como esperado. Voltei atrás.'; exit 1; fi;;
repor) root "ALTER USER 'root'@'%' ACCOUNT UNLOCK"; echo 'root@% voltou a poder entrar pela rede dos containers.';;
esac
