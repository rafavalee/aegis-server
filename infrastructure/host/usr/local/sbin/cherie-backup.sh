#!/bin/bash
set -Eeuo pipefail
umask 077

DB="cherie-studio-dev-db-1"
DEST="/var/backups/cherie-studio"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$DEST"
chmod 700 "$DEST"

TEMP="$(mktemp -d "$DEST/.partial.XXXXXXXX")"
trap 'rm -rf -- "$TEMP"' EXIT

echo "A aguardar PostgreSQL..."

for i in $(seq 1 60); do
  if docker exec "$DB" pg_isready \
    -h 127.0.0.1 -U cherie -d cherie >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

docker exec "$DB" pg_isready \
  -h 127.0.0.1 -U cherie -d cherie

echo "Backup da base de dados..."

docker exec "$DB" \
  pg_dump -U cherie -d cherie -Fc \
  > "$TEMP/database.dump"

echo "Backup das roles e permissoes..."

docker exec "$DB" \
  pg_dumpall -U cherie --globals-only \
  > "$TEMP/globals.sql"

test -s "$TEMP/database.dump"
test -s "$TEMP/globals.sql"

echo "Validar backup..."

docker exec -i "$DB" \
  pg_restore -l < "$TEMP/database.dump" > /dev/null

docker exec -i "$DB" \
  pg_restore --file=/dev/null \
  < "$TEMP/database.dump"

(
  cd "$TEMP"
  sha256sum database.dump globals.sql > SHA256SUMS
  sha256sum -c SHA256SUMS
)

mv -T "$TEMP" "$DEST/backup-$STAMP"

find "$DEST" -mindepth 1 -maxdepth 1 \
  -type d -name 'backup-*' -mtime +29 \
  -exec rm -rf -- {} +

echo "BACKUP CONCLUIDO: $DEST/backup-$STAMP"
