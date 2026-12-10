#!/usr/bin/env bash
set -euo pipefail

# Prueba no destructiva de un backup: descifra y autentica, verifica sumas,
# restaura la base en una base temporal y comprueba que cada artefacto activo
# que esa base referencia está en el archivo de modelos.
# No toca la base operativa ni el volumen de modelos.
BACKUP_FILE="${1:?Uso: $0 <intelistock_*.tar.gpg|.tar.enc>}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TEST_DB="intelistock_restore_check"
dc() { docker compose -f "$COMPOSE_FILE" "$@"; }

umask 077
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/backup_lib.sh
. "$SCRIPTS/backup_lib.sh"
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

# Las rutas activas se consultan en la base restaurada (no solo en el manifiesto).
dc exec -T db sh -c \
  "psql -U \"\$POSTGRES_USER\" -d ${TEST_DB} -tAc 'SELECT ruta_relativa FROM modelos_artefactos WHERE activo ORDER BY 1'" \
  | sed '/^$/d' > "$TRABAJO/activos_restaurados.txt"
verificar_requeridos "$TRABAJO/activos_restaurados.txt" "$TRABAJO/backup/ml_models.tar.gz"
ACTIVOS="$(grep -c . "$TRABAJO/activos_restaurados.txt" || true)"
ARCHIVADOS="$(tar -tzf "$TRABAJO/backup/ml_models.tar.gz" | grep -c '\.joblib$' || true)"
echo "Prueba de restauración exitosa: base restaurada en temporal; ${ACTIVOS} artefactos activos presentes (${ARCHIVADOS} archivados)."
