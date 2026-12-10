#!/usr/bin/env bash
set -euo pipefail

# Backup coordinado y cifrado: PostgreSQL + artefactos de ML + manifiesto.
#
# Produce ${BACKUP_DIR}/intelistock_<UTC>.tar.enc con:
#   postgres.dump      pg_dump en formato personalizado (pg_restore)
#   ml_models.tar.gz   contenido de /app/ml/models (modelos publicados)
#   MANIFEST.txt       fecha, revisión Alembic y conteo de artefactos
#   SHA256SUMS         integridad de los tres archivos anteriores
#
# Descifrar:  scripts/decrypt_backup.sh <archivo.tar.enc> <directorio>
# Restaurar:  scripts/restore_postgres.sh --confirm <directorio>
#
# Requiere BACKUP_PASSPHRASE. No incluye secretos de .env (respáldalos aparte).
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/intelistock_${TIMESTAMP}.tar.enc"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: Define BACKUP_PASSPHRASE antes de ejecutar el backup." >&2
  exit 1
fi

dc() { docker compose -f "$COMPOSE_FILE" "$@"; }

mkdir -p "$BACKUP_DIR"
TRABAJO="$(mktemp -d)"
trap 'rm -rf "$TRABAJO"' EXIT
chmod 700 "$TRABAJO"

dc exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-acl' \
  > "$TRABAJO/postgres.dump"

# Los artefactos se leen del mismo volumen que usan API y worker.
dc run --rm --no-deps -T api python -c \
  'import sys, tarfile; t=tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz"); t.add("/app/ml/models", arcname="."); t.close()' \
  > "$TRABAJO/ml_models.tar.gz"

REVISION="$(dc run --rm --no-deps -T migrate alembic current 2>/dev/null | tail -n 1 | awk '{print $1}')"
ARTEFACTOS="$(tar -tzf "$TRABAJO/ml_models.tar.gz" | grep -c '\.joblib$' || true)"
{
  echo "creado_utc=${TIMESTAMP}"
  echo "alembic=${REVISION:-desconocida}"
  echo "artefactos_ml=${ARTEFACTOS}"
  echo "formato=intelistock-backup-v2"
} > "$TRABAJO/MANIFEST.txt"

for archivo in postgres.dump ml_models.tar.gz; do
  if [ ! -s "$TRABAJO/$archivo" ]; then
    echo "ERROR: $archivo quedó vacío; el backup se descarta." >&2
    exit 1
  fi
done

(cd "$TRABAJO" && sha256sum postgres.dump ml_models.tar.gz MANIFEST.txt > SHA256SUMS)

tar -C "$TRABAJO" -cf - postgres.dump ml_models.tar.gz MANIFEST.txt SHA256SUMS \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -pass env:BACKUP_PASSPHRASE -out "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "ERROR: El archivo de backup quedó vacío: $OUT_FILE" >&2
  exit 1
fi

find "$BACKUP_DIR" -name 'intelistock_*.tar.enc' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup cifrado creado: $OUT_FILE"
cat "$TRABAJO/MANIFEST.txt"
