#!/usr/bin/env bash
set -euo pipefail

# Backup cifrado de PostgreSQL con retención configurable.
# Requiere BACKUP_PASSPHRASE en el entorno.
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/intelistock_${TIMESTAMP}.sql.gz.enc"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: Define BACKUP_PASSPHRASE antes de ejecutar el backup." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl' \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -pass env:BACKUP_PASSPHRASE -out "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "ERROR: El archivo de backup quedó vacío: $OUT_FILE" >&2
  exit 1
fi

find "$BACKUP_DIR" -name 'intelistock_*.sql.gz.enc' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup cifrado creado: $OUT_FILE"
