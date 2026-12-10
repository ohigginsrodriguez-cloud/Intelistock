#!/usr/bin/env bash
set -euo pipefail

# Prueba no destructiva de un backup v2: descifra, verifica sumas, restaura la
# base en una base temporal y comprueba que el archivo de modelos se puede leer.
# No toca la base operativa ni el volumen de modelos.
BACKUP_FILE="${1:?Uso: $0 <intelistock_*.tar.enc>}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TEST_DB="intelistock_restore_check"
dc() { docker compose -f "$COMPOSE_FILE" "$@"; }

TRABAJO="$(mktemp -d)"
trap 'rm -rf "$TRABAJO"; dc exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -qc \"DROP DATABASE IF EXISTS ${TEST_DB};\"" >/dev/null 2>&1 || true' EXIT

"$(dirname "$0")/decrypt_backup.sh" "$BACKUP_FILE" "$TRABAJO/backup"

dc exec -T db sh -c \
  "psql -U \"\$POSTGRES_USER\" -d postgres -qc 'DROP DATABASE IF EXISTS ${TEST_DB};' && psql -U \"\$POSTGRES_USER\" -d postgres -qc 'CREATE DATABASE ${TEST_DB};'"
dc exec -T db sh -c \
  "pg_restore -U \"\$POSTGRES_USER\" -d ${TEST_DB} --no-owner --exit-on-error" \
  < "$TRABAJO/backup/postgres.dump"
dc exec -T db sh -c \
  "psql -U \"\$POSTGRES_USER\" -d ${TEST_DB} -tAc 'SELECT version_num FROM alembic_version'"

ESPERADOS="$(grep '^artefactos_ml=' "$TRABAJO/backup/MANIFEST.txt" | cut -d= -f2)"
ENCONTRADOS="$(tar -tzf "$TRABAJO/backup/ml_models.tar.gz" | grep -c '\.joblib$' || true)"
if [ "$ESPERADOS" != "$ENCONTRADOS" ]; then
  echo "ERROR: el manifiesto declara $ESPERADOS artefactos y el archivo contiene $ENCONTRADOS." >&2
  exit 1
fi
echo "Prueba de restauración exitosa: base restaurada en temporal y $ENCONTRADOS artefactos legibles."
