#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" != "--confirm" || -z "${2:-}" ]]; then
  echo "Uso: $0 --confirm /ruta/al/backup.dump" >&2
  exit 2
fi
archivo="$2"
if [[ ! -f "$archivo" ]]; then
  echo "No existe el backup: $archivo" >&2
  exit 2
fi

echo "ADVERTENCIA: restaurar reemplaza datos de la base configurada."
read -r -p "Escribe RESTAURAR para continuar: " confirmacion
if [[ "$confirmacion" != "RESTAURAR" ]]; then
  echo "Restauración cancelada" >&2
  exit 1
fi
docker compose exec -T db sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error' \
  < "$archivo"
echo "Restauración completada. Ejecuta las migraciones y verifica /health."
