#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" != "--confirm" ]]; then
  echo "Uso: BACKUP_DIR=/ruta/segura $0 --confirm" >&2
  exit 2
fi
if [[ -z "${BACKUP_DIR:-}" ]]; then
  echo "BACKUP_DIR debe apuntar a almacenamiento externo al repositorio" >&2
  exit 2
fi

mkdir -p "$BACKUP_DIR"
archivo="$BACKUP_DIR/intelistock_$(date -u +%Y%m%dT%H%M%SZ).dump"
umask 077
docker compose exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' \
  > "$archivo"
chmod 600 "$archivo"
echo "Backup creado: $archivo"
