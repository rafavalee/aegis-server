#!/usr/bin/env bash
set -euo pipefail
umask 077
sudo -v
prod=cherie-studio-dev-db-1
img=$(sudo docker inspect -f '{{.Image}}' "$prod")
work=$(mktemp -d)
db=
cleanup(){
  if [[ -n "$db" ]]; then sudo docker rm -f "$db" >/dev/null || echo "Check test container $db" >&2; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cd "$work"
repo(){ sudo restic -r /var/lib/aegis-cherie-backup/restic --password-file /etc/aegis-recovery/cherie-restic.password "$@"; }
snap=$(repo snapshots --json --tag cherie-full,cherie-roles | python3 -c 'import json,sys; print(max(json.load(sys.stdin),key=lambda s:s["time"])["id"])')
[[ $snap =~ ^[0-9a-f]{64}$ ]]
echo "Restic snapshot $snap"
repo dump "$snap" SHA256SUMS > sums
expected=$(awk '$2=="database.dump"{print $1}' sums)
[[ $expected =~ ^[a-f0-9]{64}$ ]]
db=$(sudo docker run -d --rm --pull never --network none --tmpfs /tmp:rw,size=256m --tmpfs /var/lib/postgresql/data:rw,size=512m   -e POSTGRES_USER=restore_admin -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" "$img")
for i in {1..60}; do
  if sudo docker exec "$db" pg_isready -q -h 127.0.0.1 -U restore_admin -d postgres; then break; fi
  sleep 1
done
sudo docker exec "$db" pg_isready -h 127.0.0.1 -U restore_admin -d postgres
testsql(){ sudo docker exec -i "$db" psql -X -qAt -v ON_ERROR_STOP=1 -U restore_admin -d "$1"; }
rolehash=$(awk '$2=="roles.sql"{print $1}' sums)
[[ $rolehash =~ ^[a-f0-9]{64}$ ]]
repo dump "$snap" roles.sql > roles.sql
printf '%s  roles.sql\n' "$rolehash" | sha256sum -c -
testsql postgres < roles.sql
sudo docker exec "$db" mkdir -m 700 /tmp/restore-input
repo dump "$snap" database.dump | sudo docker exec -i "$db" sh -ec 'umask 077; cat > /tmp/restore-input/db'
printf '%s  /tmp/restore-input/db\n' "$expected" | sudo docker exec -i "$db" sha256sum -c -
sudo docker exec "$db" pg_restore --exit-on-error --create -U restore_admin -d postgres /tmp/restore-input/db
echo 'PASS: database restored'
cat > access.sql <<'SQL'
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH roles AS (SELECT oid,rolname FROM pg_roles WHERE rolname IN ('cherie','cherie_catalog_reader')),
objects AS (SELECT c.oid,c.relname,c.relkind,c.relowner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S'))
SELECT line FROM (
SELECT concat_ws('|',rolname,'database',p,has_database_privilege(oid,current_database(),p)) line FROM roles CROSS JOIN unnest(ARRAY['CONNECT','CREATE','TEMP']) AS u(p)
UNION ALL
SELECT concat_ws('|',rolname,'schema',p,has_schema_privilege(oid,'public',p)) FROM roles CROSS JOIN unnest(ARRAY['USAGE','CREATE']) AS u(p)
UNION ALL
SELECT concat_ws('|',rolname,'table',relname,pg_get_userbyid(relowner),p,has_table_privilege(r.oid,o.oid,p)) FROM roles r CROSS JOIN objects o CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) AS u(p) WHERE relkind<>'S'
UNION ALL
SELECT concat_ws('|',rolname,'sequence',relname,p,has_sequence_privilege(r.oid,o.oid,p)) FROM roles r CROSS JOIN objects o CROSS JOIN unnest(ARRAY['SELECT','USAGE','UPDATE']) AS u(p) WHERE relkind='S'
UNION ALL
SELECT concat_ws('|',rolname,'column',relname,a.attname,p,has_column_privilege(r.oid,o.oid,a.attnum,p)) FROM roles r CROSS JOIN objects o JOIN pg_attribute a ON a.attrelid=o.oid CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS u(p) WHERE relkind<>'S' AND a.attnum>0 AND NOT a.attisdropped
) matrix ORDER BY line COLLATE "C";
COMMIT;
SQL
sudo docker exec -i "$prod" psql -X -qAt -v ON_ERROR_STOP=1 -U cherie -d cherie < access.sql > original
testsql cherie < access.sql > restored
grep -q '^cherie|table|Customer|' original
grep -q '^cherie_catalog_reader|table|CatalogSettings|' original
if ! cmp -s original restored; then
  diff -u original restored | head -40 || true
  echo 'STOP: access differs from current production' >&2
  exit 1
fi
echo "PASS: $(wc -l < restored) matching permission checks"
testsql cherie <<'SQL'
BEGIN READ ONLY;
SET LOCAL ROLE cherie;
SELECT 'Studio customers: ' || count(*) FROM public."Customer";
SET LOCAL ROLE cherie_catalog_reader;
SELECT 'Catalogue settings readable: ' || count(*) FROM public."CatalogSettings";
COMMIT;
SQL
if grep -Eq '^cherie_catalog_reader\|(table|column)\|.*\|(INSERT|UPDATE|DELETE|TRUNCATE)\|t$|^cherie_catalog_reader\|(table|column)\|Customer\|.*\|SELECT\|t$' restored; then
  echo 'REVIEW: catalogue write privileges or Customer read privileges detected' >&2
  exit 1
fi
echo 'PASS: restored database and checked Studio and catalogue permissions.'
