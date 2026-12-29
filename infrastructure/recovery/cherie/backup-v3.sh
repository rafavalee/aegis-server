#!/usr/bin/env bash
set -euo pipefail
umask 077
state=/var/lib/aegis-cherie-backup
out=/var/lib/aegis-cherie-export
base=/home/aegis/aegis/web-hosting
export RESTIC_REPOSITORY="$state/restic"
export RESTIC_PASSWORD_FILE=/etc/aegis-recovery/cherie-restic.password
export RESTIC_CACHE_DIR="$state/cache"
test -s "$RESTIC_PASSWORD_FILE"
test -s "$RESTIC_REPOSITORY/config"
test -d "$out"
exec 9>"$state/backup.lock"
flock -n 9
install -d -m 700 "$RESTIC_CACHE_DIR"
work=$(mktemp -d "$state/run.XXXXXXXX")
publish=
cleanup() {
  rm -rf -- "${work:?}"
  if [[ -n "$publish" ]]; then rm -rf -- "$publish"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
publish=$(mktemp -d "$out/.publish.XXXXXXXX")
cd "$work"

# Read the deployment with the same privileges as its owner.
runuser -u aegis -- tar -C "$base" --exclude=.git --exclude=node_modules \
  --exclude=.next --exclude=cherie-studio/backups -cf - cherie-studio cherie-gateway > deployment.tar
tar -tf deployment.tar > inventory
for item in cherie-studio/{.env,compose.yaml,compose.override.yaml,compose.catalog.yaml,compose.catalog-edge.yaml,Caddyfile.public,Dockerfile,package.json,prisma/schema.prisma} \
            cherie-gateway/{.env,compose.yaml,gateway.mjs,Caddyfile}; do
  grep -Fxq "$item" inventory || { echo "Missing $item" >&2; exit 1; }
  runuser -u aegis -- test -s "$base/$item"
  runuser -u aegis -- test ! -L "$base/$item"
done
grep -q '^cherie-studio/src/.' inventory
docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} {{index .Config.Labels "com.docker.compose.project.config_files"}}' \
  cherie-studio-dev-{app,catalog,catalog-proxy,db}-1 cherie-gateway-gateway-1 > deployment.txt
docker exec cherie-studio-dev-db-1 sh -ec '
  test "$POSTGRES_DB" = cherie
  exec pg_dump --username="$POSTGRES_USER" --dbname=cherie --format=custom
' > database.dump
docker exec -i cherie-studio-dev-db-1 pg_restore --list < database.dump > toc
for table in Customer Product PrivatePhoto ProductGalleryPhoto WebsiteDraft WebsitePublished; do
  grep -Fq " TABLE DATA public $table " toc || { echo "Missing table $table" >&2; exit 1; }
done
echo 'Deployment files and PostgreSQL archive index checked.'
docker exec cherie-studio-dev-db-1 sh -ec '
  exec pg_dumpall -U "$POSTGRES_USER" -l cherie --roles-only --no-role-passwords
' > roles.sql
grep -Fxq 'CREATE ROLE cherie;' roles.sql
grep -Fxq 'CREATE ROLE cherie_catalog_reader;' roles.sql
if grep -Eiq 'SCRAM-SHA-256[$]|md5[0-9a-f]{32}|PASSWORD[[:space:]]+' roles.sql; then
  echo 'Unexpected password material in role export' >&2
  exit 1
fi
sha256sum roles.sql database.dump deployment.tar deployment.txt > SHA256SUMS
restic backup --tag cherie-daily --tag cherie-full --tag cherie-roles roles.sql database.dump deployment.tar deployment.txt SHA256SUMS
restic check --read-data
restic restore latest --tag cherie-full --target "$work/restored"
cd "$work/restored"
cmp ../SHA256SUMS SHA256SUMS
sha256sum -c ../SHA256SUMS
cd "$state"
tar -czf "$publish/cherie-latest.tar.gz" restic
cd "$publish"
sha256sum cherie-latest.tar.gz | cut -d ' ' -f1 > cherie-latest.sha256
chgrp "$(id -gn aegis)" cherie-latest.{tar.gz,sha256}
chmod 640 cherie-latest.{tar.gz,sha256}
mv -f -- cherie-latest.tar.gz "$out/"
mv -f -- cherie-latest.sha256 "$out/"
echo 'Verified encrypted Chérie backup published.'
