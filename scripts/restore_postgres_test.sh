#!/usr/bin/env bash
set -euo pipefail

# Prueba de restauración en base temporal para validar integridad del backup cifrado.
BACKUP_FILE="${1:?Uso: $0 <ruta_backup.sql.gz.enc>}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TEST_DB="intelistock_restore_check"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: Define BACKUP_PASSPHRASE para descifrar el backup." >&2
  exit 1
fi

if [ ! -f "$BACKUP_FILE" ]; then
  echo "ERROR: No existe el archivo $BACKUP_FILE" >&2
  exit 1
fi

docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  "psql -U \"\$POSTGRES_USER\" -d postgres -c 'DROP DATABASE IF EXISTS ${TEST_DB};' && psql -U \"\$POSTGRES_USER\" -d postgres -c 'CREATE DATABASE ${TEST_DB};'"

openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$BACKUP_FILE" \
  | gunzip \
  | docker compose -f "$COMPOSE_FILE" exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d ${TEST_DB} -v ON_ERROR_STOP=1 >/dev/null"

docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  "psql -U \"\$POSTGRES_USER\" -d postgres -c 'DROP DATABASE IF EXISTS ${TEST_DB};'"

echo "Prueba de restauración exitosa para: $BACKUP_FILE"
