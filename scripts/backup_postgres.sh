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

umask 077
mkdir -p "$BACKUP_DIR"
destino="$BACKUP_DIR/intelistock_$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$destino"

worker_activo=0
if docker compose ps --status running --services | grep -qx worker; then
  worker_activo=1
  docker compose stop worker
fi
restaurar_worker() {
  if [[ "$worker_activo" == "1" ]]; then
    docker compose start worker >/dev/null
  fi
}
trap restaurar_worker EXIT

docker compose exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' \
  > "$destino/postgres.dump"
docker compose run --rm --no-deps -T api \
  tar -C /app/ml/models -czf - . \
  > "$destino/ml_models.tar.gz"
(
  cd "$destino"
  sha256sum postgres.dump ml_models.tar.gz > SHA256SUMS
)
chmod 600 "$destino/postgres.dump" "$destino/ml_models.tar.gz" "$destino/SHA256SUMS"
echo "Backup coordinado creado: $destino"
